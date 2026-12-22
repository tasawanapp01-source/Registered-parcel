import { AppMenuKey, Member, MemberRole } from '../types/parcel';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, checkSupabaseStatus } from './supabase';

export type ServerAuthStatusKind =
  | 'success'
  | 'validation_error'
  | 'invalid_credentials'
  | 'account_disabled'
  | 'rate_limited'
  | 'setup_locked'
  | 'unauthorized'
  | 'forbidden'
  | 'timeout'
  | 'network_error'
  | 'schema_missing'
  | 'server_unavailable';

export interface ServerAuthStatusResponse {
  ready: boolean;
  dbStatus: 'ready' | 'error' | 'schema_missing';
  needsSetup: boolean;
  message: string;
}

export interface ServerLoginResponse {
  success: boolean;
  status: ServerAuthStatusKind;
  message: string;
  member?: Member;
  token?: string;
  retryAfterSeconds?: number;
  passwordUpgraded?: boolean;
}

export interface ServerMemberPayload {
  memberId?: string;
  username: string;
  password?: string;
  fullName: string;
  role: MemberRole;
  allowedMenus: AppMenuKey[];
  useCustomMenus: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  active: boolean;
}

const SUPABASE_EDGE_AUTH_BASE = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/auth-api`;

let preferSupabaseEdge = false;

export function resetAuthApiFallback(): void {
  preferSupabaseEdge = false;
}

function buildLocalAuthUrl(path: string): string {
  return path;
}

function buildEdgeAuthUrl(path: string): string {
  const edgePath = path.replace(/^\/api/, '');
  return `${SUPABASE_EDGE_AUTH_BASE}${edgePath}`;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit,
  timeoutMs = 12_000,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: T | null; isHtmlOrMissing: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const hasBody = options.body !== undefined && options.body !== null;
  const headers: Record<string, string> = {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(extraHeaders || {}),
    ...((options.headers as Record<string, string> | undefined) || {}),
  };

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        data: null,
        isHtmlOrMissing: true,
      };
    }
    const data = (await res.json()) as T;
    return { ok: res.ok, status: res.status, data, isHtmlOrMissing: false };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAuthApi<T>(
  path: string,
  options: RequestInit,
  timeoutMs = 12_000
): Promise<{ ok: boolean; status: number; data: T | null; isHtmlOrMissing: boolean; usedEdge: boolean; edgeNotDeployed?: boolean }> {
  const edgeHeaders = { apikey: SUPABASE_PUBLISHABLE_KEY };

  if (!preferSupabaseEdge) {
    const localRes = await fetchJsonWithTimeout<T>(buildLocalAuthUrl(path), options, timeoutMs);
    if (!localRes.isHtmlOrMissing && localRes.status !== 404) {
      return { ...localRes, usedEdge: false };
    }
    // Static host (e.g., GitHub Pages) returns HTML/404 for /api/* — switch automatically to Supabase Edge Function
    preferSupabaseEdge = true;
  }

  const edgeRes = await fetchJsonWithTimeout<T>(
    buildEdgeAuthUrl(path),
    options,
    timeoutMs,
    edgeHeaders
  );
  const edgeNotDeployed = edgeRes.status === 404;
  return { ...edgeRes, usedEdge: true, edgeNotDeployed };
}

function isAbortOrTimeout(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') return true;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return msg.includes('timeout') || msg.includes('abort');
}

const EDGE_MISSING_MESSAGE =
  'เชื่อมต่อฐานข้อมูล Supabase สำเร็จ แต่ยังไม่พบฟังก์ชัน auth-api สำหรับเข้าสู่ระบบ (เพิ่ม SUPABASE_ACCESS_TOKEN ใน GitHub Secrets แล้วสั่ง Run Workflow 1 ครั้ง)';

export async function apiGetAuthStatus(): Promise<ServerAuthStatusResponse> {
  try {
    const res = await fetchAuthApi<ServerAuthStatusResponse>(
      '/api/auth/status',
      { method: 'GET' },
      10_000
    );
    if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
      const dbCheck = await checkSupabaseStatus().catch(() => null);
      return {
        ready: false,
        dbStatus: dbCheck?.schemaMissing ? 'schema_missing' : 'error',
        needsSetup: false,
        message:
          dbCheck && !dbCheck.connectionFailed
            ? EDGE_MISSING_MESSAGE
            : 'ไม่พบฟังก์ชันยืนยันตัวตน auth-api บน Supabase (กรุณา Deploy supabase/functions/auth-api 1 ครั้ง)',
      };
    }
    return res.data;
  } catch (err) {
    if (preferSupabaseEdge && !isAbortOrTimeout(err)) {
      const dbCheck = await checkSupabaseStatus().catch(() => null);
      if (dbCheck && !dbCheck.connectionFailed) {
        return {
          ready: false,
          dbStatus: 'error',
          needsSetup: false,
          message: EDGE_MISSING_MESSAGE,
        };
      }
    }
    return {
      ready: false,
      dbStatus: 'error',
      needsSetup: false,
      message: isAbortOrTimeout(err)
        ? 'การเชื่อมต่อฐานข้อมูลหมดเวลา (Timeout) สามารถกดลองใหม่ได้'
        : 'ไม่สามารถติดต่อระบบยืนยันตัวตนบน Supabase ได้ในขณะนี้ กรุณาตรวจสอบการเชื่อมต่อ',
    };
  }
}

export async function apiLogin(
  username: string,
  password: string,
  onStatusChange?: (phase: 'checking' | 'slow' | 'retrying', attempt: number) => void
): Promise<ServerLoginResponse> {
  const maxRetries = 2;
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    onStatusChange?.(attempt === 1 ? 'checking' : 'retrying', attempt);
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      onStatusChange?.('slow', attempt);
    }, 2_200);

    try {
      const res = await fetchAuthApi<ServerLoginResponse>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        },
        13_000
      );

      if (slowTimer) clearTimeout(slowTimer);

      if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
        return {
          success: false,
          status: 'server_unavailable',
          message: 'ไม่พบฟังก์ชันยืนยันตัวตน auth-api บน Supabase (กรุณา Deploy supabase/functions/auth-api 1 ครั้ง)',
        };
      }

      // If server returned a transient 503 network/timeout, retry cleanly
      if (
        res.status === 503 &&
        (res.data.status === 'network_error' || res.data.status === 'timeout') &&
        attempt <= maxRetries
      ) {
        onStatusChange?.('retrying', attempt);
        await new Promise((r) => setTimeout(r, 700 * attempt));
        continue;
      }

      return res.data;
    } catch (err) {
      if (slowTimer) clearTimeout(slowTimer);
      lastError = err;
      if (attempt <= maxRetries) {
        onStatusChange?.('retrying', attempt);
        await new Promise((r) => setTimeout(r, 700 * attempt));
        continue;
      }
    }
  }

  if (slowTimer) clearTimeout(slowTimer);
  const timedOut = isAbortOrTimeout(lastError);
  if (!timedOut && preferSupabaseEdge) {
    const dbCheck = await checkSupabaseStatus().catch(() => null);
    if (dbCheck && !dbCheck.connectionFailed) {
      return {
        success: false,
        status: 'server_unavailable',
        message: EDGE_MISSING_MESSAGE,
      };
    }
  }
  return {
    success: false,
    status: timedOut ? 'timeout' : 'network_error',
    message: timedOut
      ? 'การเชื่อมต่อฐานข้อมูลใช้เวลานานเกินไป (Timeout) กรุณาตรวจสอบอินเทอร์เน็ตแล้วกดลองใหม่อีกครั้ง'
      : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบสิทธิ์ได้ในขณะนี้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
  };
}

export async function apiSetupInitialAdmin(input: {
  username: string;
  password: string;
  fullName: string;
}): Promise<ServerLoginResponse> {
  try {
    const res = await fetchAuthApi<ServerLoginResponse>(
      '/api/auth/setup-admin',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      12_000
    );
    if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
      return {
        success: false,
        status: 'server_unavailable',
        message: 'ไม่พบฟังก์ชันยืนยันตัวตน auth-api บน Supabase (กรุณา Deploy supabase/functions/auth-api 1 ครั้ง)',
      };
    }
    return res.data;
  } catch (err) {
    return {
      success: false,
      status: isAbortOrTimeout(err) ? 'timeout' : 'network_error',
      message: 'ไม่สามารถสร้างบัญชีผู้ดูแลระบบเริ่มต้นได้ กรุณาลองใหม่อีกครั้ง',
    };
  }
}

export async function apiLogout(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetchAuthApi<{ success: boolean }>(
      '/api/auth/logout',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
      5_000
    );
  } catch {
    // Ignore logout network error; local in-memory token is cleared immediately
  }
}

export async function apiListMembers(token: string): Promise<{
  success: boolean;
  members: Member[];
  legacyCount: number;
  message?: string;
}> {
  const res = await fetchAuthApi<{
    success: boolean;
    members?: Member[];
    legacyCount?: number;
    message?: string;
  }>(
    '/api/members/list',
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
    10_000
  );
  if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data || !res.data.success) {
    return {
      success: false,
      members: [],
      legacyCount: 0,
      message: res.data?.message || 'ไม่สามารถดึงรายชื่อสมาชิกจากระบบยืนยันตัวตนได้',
    };
  }
  return {
    success: true,
    members: res.data.members || [],
    legacyCount: res.data.legacyCount || 0,
  };
}

export async function apiUpsertMember(
  token: string,
  payload: ServerMemberPayload
): Promise<{ success: boolean; member?: Member; message?: string }> {
  const res = await fetchAuthApi<{
    success: boolean;
    member?: Member;
    message?: string;
  }>(
    '/api/members/upsert',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    },
    12_000
  );
  if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      message: 'ไม่สามารถติดต่อระบบยืนยันตัวตนเพื่อบันทึกข้อมูลสมาชิกได้',
    };
  }
  return res.data;
}

export async function apiDeleteMember(
  token: string,
  memberId: string
): Promise<{ success: boolean; message?: string }> {
  const res = await fetchAuthApi<{
    success: boolean;
    message?: string;
  }>(
    '/api/members/delete',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ memberId }),
    },
    10_000
  );
  if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      message: 'ไม่สามารถติดต่อระบบยืนยันตัวตนเพื่อลบข้อมูลสมาชิกได้',
    };
  }
  return res.data;
}

export async function apiHashLegacyPasswords(token: string): Promise<{
  success: boolean;
  upgradedCount: number;
  alreadyHashedCount: number;
  members?: Member[];
  message: string;
}> {
  const res = await fetchAuthApi<{
    success: boolean;
    upgradedCount?: number;
    alreadyHashedCount?: number;
    members?: Member[];
    message?: string;
  }>(
    '/api/members/hash-legacy',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    },
    25_000
  );
  if (res.edgeNotDeployed || res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      upgradedCount: 0,
      alreadyHashedCount: 0,
      message: 'ไม่สามารถติดต่อระบบยืนยันตัวตนเพื่อเข้ารหัสรหัสผ่านเดิมได้',
    };
  }
  return {
    success: Boolean(res.data.success),
    upgradedCount: res.data.upgradedCount ?? 0,
    alreadyHashedCount: res.data.alreadyHashedCount ?? 0,
    members: res.data.members,
    message: res.data.message || '',
  };
}
