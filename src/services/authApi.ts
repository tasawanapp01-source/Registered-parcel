import { AppMenuKey, Member, MemberRole } from '../types/parcel';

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

const RAW_AUTH_API_BASE = (import.meta.env.VITE_AUTH_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

const AUTH_API_BASE = (() => {
  if (!RAW_AUTH_API_BASE) return '';
  try {
    const parsed = new URL(RAW_AUTH_API_BASE);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return RAW_AUTH_API_BASE;
  } catch {
    return '';
  }
})();

function buildAuthUrl(path: string): string {
  return `${AUTH_API_BASE}${path}`;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit,
  timeoutMs = 12_000
): Promise<{ ok: boolean; status: number; data: T | null; isHtmlOrMissing: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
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

function isAbortOrTimeout(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') return true;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return msg.includes('timeout') || msg.includes('abort');
}

export async function apiGetAuthStatus(): Promise<ServerAuthStatusResponse> {
  try {
    const res = await fetchJsonWithTimeout<ServerAuthStatusResponse>(
      buildAuthUrl('/api/auth/status'),
      { method: 'GET' },
      10_000
    );
    if (res.isHtmlOrMissing || !res.data) {
      return {
        ready: false,
        dbStatus: 'error',
        needsSetup: false,
        message: 'ไม่พบเซิร์ฟเวอร์ยืนยันตัวตนในสภาพแวดล้อมนี้ (กรุณาใช้งานผ่านเซิร์ฟเวอร์หลักของระบบ)',
      };
    }
    return res.data;
  } catch (err) {
    return {
      ready: false,
      dbStatus: 'error',
      needsSetup: false,
      message: isAbortOrTimeout(err)
        ? 'การเชื่อมต่อฐานข้อมูลหมดเวลา (Timeout) สามารถกดลองใหม่ได้'
        : 'ไม่สามารถติดต่อเซิร์ฟเวอร์ยืนยันตัวตนได้ในขณะนี้ กรุณาตรวจสอบการเชื่อมต่อ',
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
      const res = await fetchJsonWithTimeout<ServerLoginResponse>(
        buildAuthUrl('/api/auth/login'),
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        },
        13_000
      );

      if (slowTimer) clearTimeout(slowTimer);

      if (res.isHtmlOrMissing || !res.data) {
        return {
          success: false,
          status: 'server_unavailable',
          message: 'ไม่พบเซิร์ฟเวอร์ยืนยันตัวตนในสภาพแวดล้อมนี้ กรุณาเปิดผ่านเซิร์ฟเวอร์หลักของระบบ',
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
    const res = await fetchJsonWithTimeout<ServerLoginResponse>(
      buildAuthUrl('/api/auth/setup-admin'),
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      12_000
    );
    if (res.isHtmlOrMissing || !res.data) {
      return {
        success: false,
        status: 'server_unavailable',
        message: 'ไม่พบเซิร์ฟเวอร์ยืนยันตัวตนในสภาพแวดล้อมนี้',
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
    await fetchJsonWithTimeout<{ success: boolean }>(
      buildAuthUrl('/api/auth/logout'),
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
  const res = await fetchJsonWithTimeout<{
    success: boolean;
    members?: Member[];
    legacyCount?: number;
    message?: string;
  }>(
    buildAuthUrl('/api/members/list'),
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
    10_000
  );
  if (res.isHtmlOrMissing || !res.data || !res.data.success) {
    return {
      success: false,
      members: [],
      legacyCount: 0,
      message: res.data?.message || 'ไม่สามารถดึงรายชื่อสมาชิกจากเซิร์ฟเวอร์ได้',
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
  const res = await fetchJsonWithTimeout<{
    success: boolean;
    member?: Member;
    message?: string;
  }>(
    buildAuthUrl('/api/members/upsert'),
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    },
    12_000
  );
  if (res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      message: 'ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลสมาชิกได้',
    };
  }
  return res.data;
}

export async function apiDeleteMember(
  token: string,
  memberId: string
): Promise<{ success: boolean; message?: string }> {
  const res = await fetchJsonWithTimeout<{
    success: boolean;
    message?: string;
  }>(
    buildAuthUrl('/api/members/delete'),
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ memberId }),
    },
    10_000
  );
  if (res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      message: 'ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อลบข้อมูลสมาชิกได้',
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
  const res = await fetchJsonWithTimeout<{
    success: boolean;
    upgradedCount?: number;
    alreadyHashedCount?: number;
    members?: Member[];
    message?: string;
  }>(
    buildAuthUrl('/api/members/hash-legacy'),
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    },
    25_000
  );
  if (res.isHtmlOrMissing || !res.data) {
    return {
      success: false,
      upgradedCount: 0,
      alreadyHashedCount: 0,
      message: 'ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อเข้ารหัสรหัสผ่านเดิมได้',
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
