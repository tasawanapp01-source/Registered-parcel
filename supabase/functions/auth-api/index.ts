import { createClient } from 'npm:@supabase/supabase-js@2';
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SUPABASE_KEY =
  Deno.env.get('SUPABASE_SECRET_KEY') ||
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  '';

const SESSION_SECRET = (() => {
  const configured = Deno.env.get('SESSION_SECRET')?.trim();
  if (configured && configured.length >= 16) return configured;
  if (SUPABASE_KEY) {
    return crypto
      .createHmac('sha256', SUPABASE_KEY)
      .update('spms-edge-session-v1')
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
})();

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const AUTO_CLOUD_OWNER_ID = 'tasawan_app01_pcccr_ac_th';

let cachedSupabaseServer: ReturnType<typeof createClient> | null = null;
function getSupabaseServer() {
  if (!cachedSupabaseServer) {
    cachedSupabaseServer = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedSupabaseServer;
}

const ALL_VALID_MENUS = [
  'inbound',
  'parcel-list',
  'tracking',
  'manifest',
  'students',
  'dashboard',
  'parcel-rate-limit',
  'bulk-delete',
  'backup-restore',
  'members',
  'deliverables',
] as const;

const VALID_MENU_SET = new Set<string>(ALL_VALID_MENUS);
const VALID_ROLES = new Set<string>(['ผู้ดูแลระบบ', 'เจ้าหน้าที่', 'ครู', 'ผู้ใช้']);

// ---------------------------------------------------------------------------
// CORS helper (Bearer-token only, zero cookies, no wildcard '*')
// ---------------------------------------------------------------------------
const CUSTOM_ALLOWED_ORIGINS = new Set(
  String(Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => {
      if (!o) return false;
      try {
        const parsed = new URL(o);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    })
);

const DEFAULT_ALLOWED_ORIGINS = new Set<string>([
  'https://tasawanapp01-source.github.io',
]);

function resolveAllowedOrigin(originHeader: string | null): string | null {
  if (!originHeader) return null;
  const normalized = originHeader.trim().replace(/\/+$/, '');
  if (!normalized) return null;

  if (DEFAULT_ALLOWED_ORIGINS.has(normalized) || CUSTOM_ALLOWED_ORIGINS.has(normalized)) {
    return normalized;
  }

  try {
    const parsed = new URL(normalized);
    const hostname = parsed.hostname.toLowerCase();
    // Allow localhost for local development
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return normalized;
    }
  } catch {
    return null;
  }
  return null;
}

function buildCorsHeaders(req: Request): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  const allowedOrigin = resolveAllowedOrigin(req.headers.get('origin'));
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, apikey, x-client-info');
  }
  return headers;
}

function jsonResponse(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildCorsHeaders(req),
  });
}

// ---------------------------------------------------------------------------
// Normalization & Security Helpers
// ---------------------------------------------------------------------------
function normalizeUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .trim()
    .toLowerCase();
}

function cleanDisplayUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .trim()
    .slice(0, 80);
}

function normalizePassword(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .normalize('NFC');
}

function sanitizeId(raw: unknown, maxLen = 64): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '');
  return (cleaned || `mem_${Date.now()}`).slice(0, maxLen);
}

function sanitizeMenus(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter((item): item is string => typeof item === 'string' && VALID_MENU_SET.has(item))
    )
  ).slice(0, 20);
}

function escapePostgresLikePattern(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------------------------------------------------------------
// Scrypt Password Hashing (compatible with server.ts scrypt$<salt>$<hash>)
// ---------------------------------------------------------------------------
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_LENGTH = 16;
const SCRYPT_PREFIX = 'scrypt$';
const SCRYPT_FORMAT_REGEX = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/i;

function isScryptHash(stored: unknown): stored is string {
  return typeof stored === 'string' && SCRYPT_FORMAT_REGEX.test(stored.trim());
}

async function hashPasswordScrypt(plainPassword: string): Promise<string> {
  const normalized = normalizePassword(plainPassword);
  const salt = crypto.randomBytes(SCRYPT_SALT_LENGTH);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(normalized, salt, SCRYPT_KEY_LENGTH, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${SCRYPT_PREFIX}${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function verifyPasswordAgainstStored(
  inputPassword: string,
  storedPassword: string
): Promise<{ matched: boolean; needsUpgrade: boolean }> {
  const normalizedInput = normalizePassword(inputPassword);
  const trimmedInput = normalizedInput.trim();
  if (!trimmedInput || typeof storedPassword !== 'string' || !storedPassword) {
    return { matched: false, needsUpgrade: false };
  }

  const trimmedStored = storedPassword.trim();
  const match = SCRYPT_FORMAT_REGEX.exec(trimmedStored);
  if (match) {
    const salt = Buffer.from(match[1], 'hex');
    const expectedKey = Buffer.from(match[2], 'hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(normalizedInput, salt, SCRYPT_KEY_LENGTH, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (derived.length === expectedKey.length && crypto.timingSafeEqual(derived, expectedKey)) {
      return { matched: true, needsUpgrade: false };
    }
    return { matched: false, needsUpgrade: false };
  }

  const normalizedStored = normalizePassword(storedPassword);
  const exactOk = timingSafeStringEqual(normalizedStored, normalizedInput);
  const trimmedOk = !exactOk && timingSafeStringEqual(normalizedStored.trim(), trimmedInput);
  return exactOk || trimmedOk
    ? { matched: true, needsUpgrade: true }
    : { matched: false, needsUpgrade: false };
}

// ---------------------------------------------------------------------------
// Signed Bearer Session Tokens (HMAC-SHA256)
// ---------------------------------------------------------------------------
interface SessionTokenPayload {
  sub: string;
  role: string;
  username: string;
  iat: number;
  exp: number;
  jti: string;
}

const revokedTokens = new Map<string, number>();

function signSessionToken(member: { memberId: string; role: string; username: string }): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    sub: member.memberId,
    role: member.role,
    username: member.username,
    iat: now,
    exp: now + TOKEN_TTL_MS,
    jti: crypto.randomBytes(16).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    if (!timingSafeStringEqual(sig, expectedSig)) return null;

    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;
    if (
      !decoded ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.role !== 'string' ||
      typeof decoded.exp !== 'number' ||
      typeof decoded.jti !== 'string'
    ) {
      return null;
    }
    if (decoded.exp <= Date.now()) return null;
    if (revokedTokens.has(decoded.jti)) return null;
    return decoded as SessionTokenPayload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

// ---------------------------------------------------------------------------
// Rate Limiting (per isolate instance)
// ---------------------------------------------------------------------------
interface AttemptBucket {
  count: number;
  resetAt: number;
}
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_FAILS_PER_USER_IP = 5;
const MAX_FAILS_PER_IP = 25;
const failedUserIpBuckets = new Map<string, AttemptBucket>();
const failedIpBuckets = new Map<string, AttemptBucket>();

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return 'unknown';
}

function checkRateLimit(ip: string, normUser: string): { limited: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const userKey = `${ip}::${normUser}`;
  const uBucket = failedUserIpBuckets.get(userKey);
  if (uBucket) {
    if (uBucket.resetAt <= now) failedUserIpBuckets.delete(userKey);
    else if (uBucket.count >= MAX_FAILS_PER_USER_IP) {
      return { limited: true, retryAfterSeconds: Math.max(1, Math.ceil((uBucket.resetAt - now) / 1000)) };
    }
  }
  const iBucket = failedIpBuckets.get(ip);
  if (iBucket) {
    if (iBucket.resetAt <= now) failedIpBuckets.delete(ip);
    else if (iBucket.count >= MAX_FAILS_PER_IP) {
      return { limited: true, retryAfterSeconds: Math.max(1, Math.ceil((iBucket.resetAt - now) / 1000)) };
    }
  }
  return { limited: false, retryAfterSeconds: 0 };
}

function recordFailedAttempt(ip: string, normUser: string): void {
  const now = Date.now();
  const userKey = `${ip}::${normUser}`;
  const u = failedUserIpBuckets.get(userKey);
  if (!u || u.resetAt <= now) failedUserIpBuckets.set(userKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
  else u.count += 1;
  const i = failedIpBuckets.get(ip);
  if (!i || i.resetAt <= now) failedIpBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
  else i.count += 1;
}

function clearFailedAttempts(ip: string, normUser: string): void {
  failedUserIpBuckets.delete(`${ip}::${normUser}`);
}

// ---------------------------------------------------------------------------
// Safe Member DTO (never returns password or hash)
// ---------------------------------------------------------------------------
interface SafeMemberDto {
  memberId: string;
  username: string;
  password: '';
  hasHashedPassword: boolean;
  fullName: string;
  role: 'ผู้ดูแลระบบ' | 'เจ้าหน้าที่' | 'ครู' | 'ผู้ใช้';
  allowedMenus: string[];
  useCustomMenus: boolean;
  canEdit: boolean;
  canDelete: boolean;
  active: boolean;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

function mapRowToSafeMemberDto(row: Record<string, unknown>): SafeMemberDto {
  const rawRole = String(row.role || 'เจ้าหน้าที่');
  const role: SafeMemberDto['role'] =
    rawRole === 'ผู้ดูแลระบบ'
      ? 'ผู้ดูแลระบบ'
      : rawRole === 'ครู'
      ? 'ครู'
      : rawRole === 'ผู้ใช้'
      ? 'ผู้ใช้'
      : 'เจ้าหน้าที่';

  let allowedMenus = sanitizeMenus(row.allowed_menus);
  if (role === 'ผู้ดูแลระบบ') {
    allowedMenus = Array.from(new Set([...allowedMenus, ...ALL_VALID_MENUS]));
  }

  return {
    memberId: String(row.member_id || ''),
    username: String(row.username || ''),
    password: '',
    hasHashedPassword: isScryptHash(row.password),
    fullName: String(row.full_name || ''),
    role,
    allowedMenus,
    useCustomMenus: Boolean(row.use_custom_menus),
    canEdit: row.can_edit !== undefined ? Boolean(row.can_edit) : role !== 'ครู',
    canDelete: row.can_delete !== undefined ? Boolean(row.can_delete) : role === 'ผู้ดูแลระบบ',
    active: row.active !== false,
    ownerId: String(row.owner_id || AUTO_CLOUD_OWNER_ID),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

function isTableMissingError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toUpperCase()
      : '';
  const msg = (
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : error instanceof Error
      ? error.message
      : String(error || '')
  ).toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

async function authenticateRequest(req: Request): Promise<
  | { ok: true; member: SafeMemberDto; payload: SessionTokenPayload }
  | { ok: false; response: Response }
> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'unauthorized', message: 'กรุณาเข้าสู่ระบบใหม่อีกครั้งเพื่อยืนยันสิทธิ์' },
        401
      ),
    };
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'unauthorized', message: 'เซสชันหมดอายุหรือข้อมูลไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' },
        401
      ),
    };
  }

  const { data, error } = await getSupabaseServer()
    .from('members')
    .select('*')
    .eq('member_id', payload.sub)
    .limit(1);

  if (error) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'network_error', message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อตรวจสอบสิทธิ์ได้ในขณะนี้' },
        503
      ),
    };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  if (rows.length === 0) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'unauthorized', message: 'ไม่พบบัญชีผู้ใช้งานนี้ในระบบ กรุณาเข้าสู่ระบบใหม่' },
        401
      ),
    };
  }
  const dto = mapRowToSafeMemberDto(rows[0]);
  if (!dto.active) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'account_disabled', message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งานชั่วคราว' },
        403
      ),
    };
  }
  return { ok: true, member: dto, payload };
}

async function requireAdmin(req: Request): Promise<
  | { ok: true; member: SafeMemberDto; payload: SessionTokenPayload }
  | { ok: false; response: Response }
> {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authRes;
  if (authRes.member.role !== 'ผู้ดูแลระบบ') {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { success: false, status: 'forbidden', message: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถจัดการสมาชิกได้' },
        403
      ),
    };
  }
  return authRes;
}

function normalizeRoutePath(pathname: string): string {
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  return cleaned
    .replace(/^\/functions\/v1\/auth-api/, '')
    .replace(/^\/auth-api/, '')
    .replace(/^\/api/, '') || '/';
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Edge Function Entrypoint
// ---------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return jsonResponse(
      req,
      { ready: false, dbStatus: 'error', success: false, message: 'ยังไม่ได้ตั้งค่า SUPABASE_URL หรือคีย์ฝั่งเซิร์ฟเวอร์ใน Edge Function' },
      503
    );
  }

  const url = new URL(req.url);
  const route = normalizeRoutePath(url.pathname);

  // 1. Auth Status
  if (req.method === 'GET' && (route === '/' || route === '/status' || route === '/auth/status')) {
    try {
      const { count, error } = await getSupabaseServer()
        .from('members')
        .select('member_id', { count: 'exact', head: true });
      if (error) {
        if (isTableMissingError(error)) {
          return jsonResponse(req, {
            ready: false,
            dbStatus: 'schema_missing',
            needsSetup: false,
            message: 'ยังไม่ได้สร้างตารางสมาชิกในฐานข้อมูล Supabase (กรุณารัน setup.sql)',
          });
        }
        return jsonResponse(
          req,
          { ready: false, dbStatus: 'error', needsSetup: false, message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลสมาชิกได้ในขณะนี้' },
          503
        );
      }
      const memberCount = typeof count === 'number' ? count : 0;
      return jsonResponse(req, {
        ready: true,
        dbStatus: 'ready',
        needsSetup: memberCount === 0,
        message:
          memberCount === 0
            ? 'ยังไม่มีบัญชีผู้ดูแลระบบ กรุณาตั้งค่าบัญชีผู้ดูแลระบบเริ่มต้น'
            : 'เชื่อมต่อระบบยืนยันตัวตนพร้อมใช้งาน',
      });
    } catch {
      return jsonResponse(
        req,
        { ready: false, dbStatus: 'error', needsSetup: false, message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลสมาชิกได้ในขณะนี้' },
        503
      );
    }
  }

  // 2. Setup initial admin
  if (req.method === 'POST' && (route === '/setup-admin' || route === '/auth/setup-admin')) {
    try {
      const body = await readJsonBody(req);
      const username = cleanDisplayUsername(body.username);
      const password = normalizePassword(body.password);
      const fullName = String(body.fullName ?? '').trim().slice(0, 150) || 'ผู้ดูแลระบบหลัก';

      if (!username || normalizeUsername(username).length < 2) {
        return jsonResponse(req, { success: false, status: 'validation_error', message: 'กรุณาระบุชื่อผู้ใช้งานอย่างน้อย 2 ตัวอักษร' }, 400);
      }
      if (!password.trim() || password.length < 6 || password.length > 100) {
        return jsonResponse(req, { success: false, status: 'validation_error', message: 'กรุณากำหนดรหัสผ่านความยาว 6-100 ตัวอักษร' }, 400);
      }

      const { count, error: countErr } = await getSupabaseServer()
        .from('members')
        .select('member_id', { count: 'exact', head: true });
      if (countErr) {
        if (isTableMissingError(countErr)) {
          return jsonResponse(req, { success: false, status: 'schema_missing', message: 'ยังไม่ได้สร้างตารางสมาชิกในฐานข้อมูล Supabase (กรุณารัน setup.sql)' }, 503);
        }
        throw countErr;
      }
      if ((count ?? 0) > 0) {
        return jsonResponse(req, { success: false, status: 'setup_locked', message: 'ระบบมีบัญชีผู้ดูแลอยู่แล้ว กรุณาเข้าสู่ระบบตามปกติ' }, 409);
      }

      const hashedPassword = await hashPasswordScrypt(password);
      const nowIso = new Date().toISOString();
      const newRow = {
        member_id: 'admin_default',
        username,
        password: hashedPassword,
        full_name: fullName,
        role: 'ผู้ดูแลระบบ',
        allowed_menus: [...ALL_VALID_MENUS],
        use_custom_menus: false,
        can_edit: true,
        can_delete: true,
        active: true,
        owner_id: AUTO_CLOUD_OWNER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const { error: insertErr } = await getSupabaseServer().from('members').insert([newRow]);
      if (insertErr) throw insertErr;

      const safeMember = mapRowToSafeMemberDto(newRow);
      const token = signSessionToken({
        memberId: safeMember.memberId,
        role: safeMember.role,
        username: safeMember.username,
      });
      return jsonResponse(req, {
        success: true,
        status: 'success',
        message: 'สร้างบัญชีผู้ดูแลระบบเริ่มต้นและเข้ารหัสรหัสผ่านสำเร็จ',
        member: safeMember,
        token,
      }, 201);
    } catch {
      return jsonResponse(req, { success: false, status: 'network_error', message: 'ไม่สามารถสร้างบัญชีผู้ดูแลระบบเริ่มต้นได้ กรุณาลองใหม่อีกครั้ง' }, 503);
    }
  }

  // 3. Login
  if (req.method === 'POST' && (route === '/login' || route === '/auth/login')) {
    const body = await readJsonBody(req);
    const rawUsername = body.username;
    const rawPassword = body.password;
    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      return jsonResponse(req, { success: false, status: 'validation_error', message: 'กรุณากรอกชื่อผู้ใช้งาน (Username) และรหัสผ่าน (Password) ให้ครบถ้วน' }, 400);
    }
    const normUser = normalizeUsername(rawUsername);
    const displayUser = cleanDisplayUsername(rawUsername);
    const normPass = normalizePassword(rawPassword);
    if (!normUser || !normPass.trim()) {
      return jsonResponse(req, { success: false, status: 'validation_error', message: 'กรุณากรอกชื่อผู้ใช้งาน (Username) และรหัสผ่าน (Password) ให้ครบถ้วน' }, 400);
    }

    const clientIp = getClientIp(req);
    const limitCheck = checkRateLimit(clientIp, normUser);
    if (limitCheck.limited) {
      return jsonResponse(
        req,
        {
          success: false,
          status: 'rate_limited',
          retryAfterSeconds: limitCheck.retryAfterSeconds,
          message: `ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอ ${limitCheck.retryAfterSeconds} วินาทีแล้วลองใหม่`,
        },
        429
      );
    }

    try {
      const escapedPattern = escapePostgresLikePattern(displayUser);
      const { data: ilikeData, error: ilikeErr } = await getSupabaseServer()
        .from('members')
        .select('*')
        .ilike('username', escapedPattern)
        .limit(10);
      if (ilikeErr) throw ilikeErr;

      let candidateRows = ((Array.isArray(ilikeData) ? ilikeData : []) as Record<string, unknown>[])
        .filter((row) => normalizeUsername(row.username) === normUser);

      if (candidateRows.length === 0) {
        const { data: allData, error: allErr } = await getSupabaseServer().from('members').select('*').limit(500);
        if (allErr) throw allErr;
        candidateRows = ((Array.isArray(allData) ? allData : []) as Record<string, unknown>[])
          .filter((row) => normalizeUsername(row.username) === normUser);
      }

      if (candidateRows.length === 0) {
        recordFailedAttempt(clientIp, normUser);
        return jsonResponse(req, {
          success: false,
          status: 'invalid_credentials',
          message: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบตัวอักษร ตัวพิมพ์เล็ก-ใหญ่ และแป้นพิมพ์ภาษาอีกครั้ง',
        }, 401);
      }

      const matchedEntries: Array<{ row: Record<string, unknown>; needsUpgrade: boolean }> = [];
      for (const row of candidateRows) {
        const verification = await verifyPasswordAgainstStored(
          normPass,
          typeof row.password === 'string' ? row.password : ''
        );
        if (verification.matched) matchedEntries.push({ row, needsUpgrade: verification.needsUpgrade });
      }
      if (matchedEntries.length === 0) {
        recordFailedAttempt(clientIp, normUser);
        return jsonResponse(req, {
          success: false,
          status: 'invalid_credentials',
          message: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบตัวอักษร ตัวพิมพ์เล็ก-ใหญ่ และแป้นพิมพ์ภาษาอีกครั้ง',
        }, 401);
      }

      const activeEntry = matchedEntries.find((e) => e.row.active !== false);
      if (!activeEntry) {
        return jsonResponse(req, {
          success: false,
          status: 'account_disabled',
          message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ',
        }, 403);
      }

      clearFailedAttempts(clientIp, normUser);
      let finalRow = activeEntry.row;
      if (activeEntry.needsUpgrade) {
        try {
          const passwordToHash =
            normalizePassword(String(finalRow.password ?? '')).trim() === normPass.trim() &&
            normalizePassword(String(finalRow.password ?? '')) !== normPass
              ? normPass.trim()
              : normPass;
          const upgradedHash = await hashPasswordScrypt(passwordToHash);
          const { error: upgradeErr } = await getSupabaseServer()
            .from('members')
            .update({ password: upgradedHash, updated_at: new Date().toISOString() })
            .eq('member_id', String(finalRow.member_id));
          if (!upgradeErr) finalRow = { ...finalRow, password: upgradedHash };
        } catch {
          // ignore upgrade error during login
        }
      }

      const safeMember = mapRowToSafeMemberDto(finalRow);
      const token = signSessionToken({
        memberId: safeMember.memberId,
        role: safeMember.role,
        username: safeMember.username,
      });
      return jsonResponse(req, {
        success: true,
        status: 'success',
        message: 'เข้าสู่ระบบสำเร็จ',
        member: safeMember,
        token,
        passwordUpgraded: activeEntry.needsUpgrade && safeMember.hasHashedPassword,
      });
    } catch (err) {
      if (isTableMissingError(err)) {
        return jsonResponse(req, { success: false, status: 'schema_missing', message: 'ฐานข้อมูลยังไม่ได้สร้างตารางสมาชิก (กรุณารันไฟล์ setup.sql ใน Supabase ก่อน)' }, 503);
      }
      return jsonResponse(req, { success: false, status: 'network_error', message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อตรวจสอบสิทธิ์ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง' }, 503);
    }
  }

  // 4. Current user
  if (req.method === 'GET' && (route === '/me' || route === '/auth/me')) {
    const authRes = await authenticateRequest(req);
    if (!authRes.ok) return authRes.response;
    return jsonResponse(req, { success: true, member: authRes.member });
  }

  // 5. Logout
  if (req.method === 'POST' && (route === '/logout' || route === '/auth/logout')) {
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifySessionToken(token);
      if (payload) revokedTokens.set(payload.jti, payload.exp);
    }
    return jsonResponse(req, { success: true });
  }

  // 6. List members (Admin)
  if (req.method === 'GET' && route === '/members/list') {
    const authRes = await requireAdmin(req);
    if (!authRes.ok) return authRes.response;
    try {
      const { data, error } = await getSupabaseServer().from('members').select('*').limit(500);
      if (error) throw error;
      const members = ((Array.isArray(data) ? data : []) as Record<string, unknown>[]).map(mapRowToSafeMemberDto);
      return jsonResponse(req, {
        success: true,
        members,
        legacyCount: members.filter((m) => !m.hasHashedPassword).length,
      });
    } catch {
      return jsonResponse(req, { success: false, message: 'ไม่สามารถดึงรายชื่อสมาชิกได้ในขณะนี้' }, 503);
    }
  }

  // 7. Upsert member (Admin)
  if (req.method === 'POST' && route === '/members/upsert') {
    const authRes = await requireAdmin(req);
    if (!authRes.ok) return authRes.response;
    try {
      const body = await readJsonBody(req);
      const inputMemberId = typeof body.memberId === 'string' && body.memberId.trim() ? sanitizeId(body.memberId, 64) : '';
      const username = cleanDisplayUsername(body.username);
      const normUser = normalizeUsername(username);
      const fullName = String(body.fullName ?? '').trim().slice(0, 150);
      const rawRole = String(body.role ?? 'เจ้าหน้าที่');
      const role: SafeMemberDto['role'] = VALID_ROLES.has(rawRole) ? (rawRole as SafeMemberDto['role']) : 'เจ้าหน้าที่';
      const rawPassword = typeof body.password === 'string' ? normalizePassword(body.password) : '';

      if (!normUser) return jsonResponse(req, { success: false, message: 'กรุณากรอกชื่อผู้ใช้งาน (Username)' }, 400);
      if (!fullName) return jsonResponse(req, { success: false, message: 'กรุณากรอกชื่อ-นามสกุล / ตำแหน่ง' }, 400);

      let existingRow: Record<string, unknown> | null = null;
      if (inputMemberId) {
        const { data, error } = await getSupabaseServer().from('members').select('*').eq('member_id', inputMemberId).limit(1);
        if (error) throw error;
        if (Array.isArray(data) && data.length > 0) existingRow = data[0] as Record<string, unknown>;
      }

      const { data: allRowsData, error: allRowsErr } = await getSupabaseServer().from('members').select('member_id, username').limit(500);
      if (allRowsErr) throw allRowsErr;
      const allRows = (Array.isArray(allRowsData) ? allRowsData : []) as Record<string, unknown>[];
      const duplicate = allRows.find(
        (r) =>
          normalizeUsername(r.username) === normUser &&
          String(r.member_id) !== (existingRow ? String(existingRow.member_id) : inputMemberId)
      );
      if (duplicate) {
        return jsonResponse(req, { success: false, message: 'ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว กรุณาเลือกชื่ออื่น' }, 409);
      }

      let storedPassword = existingRow && typeof existingRow.password === 'string' ? existingRow.password : '';
      if (!existingRow) {
        if (!rawPassword.trim() || rawPassword.length < 4 || rawPassword.length > 100) {
          return jsonResponse(req, { success: false, message: 'กรุณากำหนดรหัสผ่านความยาวอย่างน้อย 4 ตัวอักษร' }, 400);
        }
        storedPassword = await hashPasswordScrypt(rawPassword);
      } else if (rawPassword.length > 0) {
        if (!rawPassword.trim() || rawPassword.length < 4 || rawPassword.length > 100) {
          return jsonResponse(req, { success: false, message: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 4 ตัวอักษร' }, 400);
        }
        storedPassword = await hashPasswordScrypt(rawPassword);
      }

      let allowedMenus = sanitizeMenus(body.allowedMenus);
      if (role === 'ผู้ดูแลระบบ') {
        allowedMenus = Array.from(new Set([...allowedMenus, ...ALL_VALID_MENUS]));
      } else if (allowedMenus.length === 0) {
        allowedMenus = role === 'ครู' ? ['inbound', 'tracking'] : ['inbound', 'parcel-list', 'tracking', 'manifest'];
      }

      const memberId = existingRow
        ? String(existingRow.member_id)
        : inputMemberId || sanitizeId(`mem_${Date.now()}_${Math.floor(Math.random() * 1000)}`, 64);
      const nowIso = new Date().toISOString();
      const rowToSave = {
        member_id: memberId,
        username,
        password: storedPassword,
        full_name: fullName,
        role,
        allowed_menus: allowedMenus,
        use_custom_menus: Boolean(body.useCustomMenus),
        can_edit: body.canEdit !== undefined ? Boolean(body.canEdit) : role !== 'ครู',
        can_delete: body.canDelete !== undefined ? Boolean(body.canDelete) : role === 'ผู้ดูแลระบบ',
        active: body.active !== false,
        owner_id: existingRow ? String(existingRow.owner_id || AUTO_CLOUD_OWNER_ID) : AUTO_CLOUD_OWNER_ID,
        created_at: existingRow ? String(existingRow.created_at || nowIso) : nowIso,
        updated_at: nowIso,
      };
      const { error: saveErr } = await getSupabaseServer().from('members').upsert([rowToSave], { onConflict: 'member_id' });
      if (saveErr) throw saveErr;
      return jsonResponse(req, { success: true, member: mapRowToSafeMemberDto(rowToSave) });
    } catch {
      return jsonResponse(req, { success: false, message: 'ไม่สามารถบันทึกข้อมูลสมาชิกได้ กรุณาตรวจสอบการเชื่อมต่อฐานข้อมูล' }, 503);
    }
  }

  // 8. Delete member (Admin)
  if (req.method === 'POST' && route === '/members/delete') {
    const authRes = await requireAdmin(req);
    if (!authRes.ok) return authRes.response;
    try {
      const body = await readJsonBody(req);
      const memberId = sanitizeId(body.memberId, 64);
      if (!body.memberId || !memberId) {
        return jsonResponse(req, { success: false, message: 'ไม่พบรหัสสมาชิกที่ต้องการลบ' }, 400);
      }
      const { data: allRowsData, error: allErr } = await getSupabaseServer().from('members').select('member_id, role, active').limit(500);
      if (allErr) throw allErr;
      const allRows = (Array.isArray(allRowsData) ? allRowsData : []) as Record<string, unknown>[];
      const target = allRows.find((r) => String(r.member_id) === memberId);
      if (!target) {
        return jsonResponse(req, { success: false, message: 'ไม่พบบัญชีสมาชิกที่ต้องการลบ' }, 404);
      }
      const remainingAdmins = allRows.filter(
        (r) => String(r.member_id) !== memberId && String(r.role) === 'ผู้ดูแลระบบ' && r.active !== false
      );
      if (String(target.role) === 'ผู้ดูแลระบบ' && remainingAdmins.length === 0) {
        return jsonResponse(req, { success: false, message: 'ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายของระบบได้' }, 400);
      }
      const { error: delErr } = await getSupabaseServer().from('members').delete().eq('member_id', memberId);
      if (delErr) throw delErr;
      return jsonResponse(req, { success: true });
    } catch {
      return jsonResponse(req, { success: false, message: 'ไม่สามารถลบข้อมูลสมาชิกได้ในขณะนี้' }, 503);
    }
  }

  // 9. Batch hash legacy passwords (Admin)
  if (req.method === 'POST' && route === '/members/hash-legacy') {
    const authRes = await requireAdmin(req);
    if (!authRes.ok) return authRes.response;
    try {
      const { data, error } = await getSupabaseServer().from('members').select('*').limit(500);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      let upgradedCount = 0;
      let alreadyHashedCount = 0;
      for (const row of rows) {
        const currentPw = typeof row.password === 'string' ? row.password : '';
        if (isScryptHash(currentPw)) {
          alreadyHashedCount += 1;
          continue;
        }
        if (!currentPw) continue;
        const hashed = await hashPasswordScrypt(normalizePassword(currentPw));
        const { error: updErr } = await getSupabaseServer()
          .from('members')
          .update({ password: hashed, updated_at: new Date().toISOString() })
          .eq('member_id', String(row.member_id));
        if (!updErr) upgradedCount += 1;
      }
      const { data: refreshed } = await getSupabaseServer().from('members').select('*').limit(500);
      const members = ((Array.isArray(refreshed) ? refreshed : []) as Record<string, unknown>[]).map(mapRowToSafeMemberDto);
      return jsonResponse(req, {
        success: true,
        upgradedCount,
        alreadyHashedCount,
        members,
        message:
          upgradedCount > 0
            ? `เข้ารหัสรหัสผ่านเดิมจำนวน ${upgradedCount} บัญชีสำเร็จ`
            : 'ทุกบัญชีได้รับการเข้ารหัสรหัสผ่านเรียบร้อยแล้ว',
      });
    } catch {
      return jsonResponse(req, { success: false, message: 'ไม่สามารถเข้ารหัสรหัสผ่านเดิมได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง' }, 503);
    }
  }

  return jsonResponse(req, { success: false, message: 'API route not found' }, 404);
});
