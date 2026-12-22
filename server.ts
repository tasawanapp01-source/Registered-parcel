import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// ---------------------------------------------------------------------------
// Configuration (private keys strictly from process.env)
// ---------------------------------------------------------------------------
const DEFAULT_PUBLIC_SUPABASE_URL = 'https://dfzucqnxvncbfnmtugcd.supabase.co';
const DEFAULT_PUBLIC_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRmenVjcW54dm5jYmZubXR1Z2NkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2NDk2NzAsImV4cCI6MjExMDIyNTY3MH0.IJh0qq6OYQBShuUvZYjabJFpozzB9BN4R4JEy13fIqI';

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  DEFAULT_PUBLIC_SUPABASE_URL;

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  DEFAULT_PUBLIC_SUPABASE_ANON_KEY;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const AUTO_CLOUD_OWNER_ID = 'tasawan_app01_pcccr_ac_th';

const supabaseServer: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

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
    // Compare against dummy buffer of same length to avoid early-return timing hints
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------------------------------------------------------------
// Scrypt Password Hashing
// Format: scrypt$<saltHex:32 chars / 16 bytes>$<hashHex:128 chars / 64 bytes>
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

  // Legacy plaintext compatibility: verify safely, then auto-upgrade to scrypt hash on success
  const normalizedStored = normalizePassword(storedPassword);
  const exactOk = timingSafeStringEqual(normalizedStored, normalizedInput);
  const trimmedOk = !exactOk && timingSafeStringEqual(normalizedStored.trim(), trimmedInput);

  if (exactOk || trimmedOk) {
    return { matched: true, needsUpgrade: true };
  }
  return { matched: false, needsUpgrade: false };
}

// ---------------------------------------------------------------------------
// Signed Session Tokens (HMAC-SHA256 Bearer tokens)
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

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti);
  }
}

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
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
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
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

// ---------------------------------------------------------------------------
// Server-Side Login Rate Limiting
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
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string, normUser: string): { limited: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const userKey = `${ip}::${normUser}`;

  const uBucket = failedUserIpBuckets.get(userKey);
  if (uBucket) {
    if (uBucket.resetAt <= now) {
      failedUserIpBuckets.delete(userKey);
    } else if (uBucket.count >= MAX_FAILS_PER_USER_IP) {
      return {
        limited: true,
        retryAfterSeconds: Math.max(1, Math.ceil((uBucket.resetAt - now) / 1000)),
      };
    }
  }

  const iBucket = failedIpBuckets.get(ip);
  if (iBucket) {
    if (iBucket.resetAt <= now) {
      failedIpBuckets.delete(ip);
    } else if (iBucket.count >= MAX_FAILS_PER_IP) {
      return {
        limited: true,
        retryAfterSeconds: Math.max(1, Math.ceil((iBucket.resetAt - now) / 1000)),
      };
    }
  }

  return { limited: false, retryAfterSeconds: 0 };
}

function recordFailedAttempt(ip: string, normUser: string): void {
  const now = Date.now();
  const userKey = `${ip}::${normUser}`;

  const uBucket = failedUserIpBuckets.get(userKey);
  if (!uBucket || uBucket.resetAt <= now) {
    failedUserIpBuckets.set(userKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    uBucket.count += 1;
  }

  const iBucket = failedIpBuckets.get(ip);
  if (!iBucket || iBucket.resetAt <= now) {
    failedIpBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    iBucket.count += 1;
  }
}

function clearFailedAttempts(ip: string, normUser: string): void {
  failedUserIpBuckets.delete(`${ip}::${normUser}`);
}

// ---------------------------------------------------------------------------
// Database helpers & Safe DTO Mapping (never returns passwords or hashes)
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

function isTimeoutError(error: unknown): boolean {
  const msg = (
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : error instanceof Error
      ? error.message
      : String(error || '')
  ).toLowerCase();
  return msg.includes('timeout') || msg.includes('timed out') || msg.includes('aborted');
}

async function withTimeout<T>(promise: PromiseLike<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout: ${label} exceeded ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function queryMemberRowsWithRetry(
  fn: () => PromiseLike<{ data: unknown; error: unknown }>,
  timeoutMs = 8_000,
  maxRetries = 2
): Promise<Record<string, unknown>[]> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      const res = await withTimeout(fn(), timeoutMs, 'supabase_members');
      if (res.error) throw res.error;
      return (Array.isArray(res.data) ? res.data : []) as Record<string, unknown>[];
    } catch (err) {
      lastError = err;
      if (isTableMissingError(err)) throw err;
      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Auth Middleware
// ---------------------------------------------------------------------------
interface AuthenticatedRequest extends Request {
  authMember?: SafeMemberDto;
  authTokenPayload?: SessionTokenPayload;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      success: false,
      status: 'unauthorized',
      message: 'กรุณาเข้าสู่ระบบใหม่อีกครั้งเพื่อยืนยันสิทธิ์',
    });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({
      success: false,
      status: 'unauthorized',
      message: 'เซสชันหมดอายุหรือข้อมูลไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่',
    });
    return;
  }

  try {
    const rows = await queryMemberRowsWithRetry(
      () =>
        supabaseServer
          .from('members')
          .select('*')
          .eq('member_id', payload.sub)
          .limit(1),
      7_000,
      1
    );

    if (rows.length === 0) {
      res.status(401).json({
        success: false,
        status: 'unauthorized',
        message: 'ไม่พบบัญชีผู้ใช้งานนี้ในระบบ กรุณาเข้าสู่ระบบใหม่',
      });
      return;
    }

    const dto = mapRowToSafeMemberDto(rows[0]);
    if (!dto.active) {
      res.status(403).json({
        success: false,
        status: 'account_disabled',
        message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งานชั่วคราว',
      });
      return;
    }

    req.authMember = dto;
    req.authTokenPayload = payload;
    next();
  } catch (err) {
    res.status(503).json({
      success: false,
      status: isTimeoutError(err) ? 'timeout' : 'network_error',
      message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อตรวจสอบสิทธิ์ได้ในขณะนี้',
    });
  }
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (!req.authMember || req.authMember.role !== 'ผู้ดูแลระบบ') {
      res.status(403).json({
        success: false,
        status: 'forbidden',
        message: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถจัดการสมาชิกได้',
      });
      return;
    }
    next();
  });
}

// ---------------------------------------------------------------------------
// Server Bootstrap
// ---------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Allow explicitly allowlisted cross-origin frontends (never wildcard) for Bearer-token API access
  const allowedOrigins = new Set(
    String(process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => {
        if (!origin) return false;
        try {
          const parsed = new URL(origin);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      })
  );

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const reqOrigin =
      typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (reqOrigin && allowedOrigins.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Periodic cleanup of expired revoked tokens
  setInterval(pruneRevokedTokens, 30 * 60 * 1000).unref();

  // 1. Auth DB readiness & first-run setup check
  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    try {
      const { count, error } = await withTimeout(
        supabaseServer.from('members').select('member_id', { count: 'exact', head: true }),
        8_000,
        'auth_status_check'
      );

      if (error) {
        if (isTableMissingError(error)) {
          res.json({
            ready: false,
            dbStatus: 'schema_missing',
            needsSetup: false,
            message: 'ยังไม่ได้สร้างตารางสมาชิกในฐานข้อมูล Supabase (กรุณารัน setup.sql)',
          });
          return;
        }
        res.status(503).json({
          ready: false,
          dbStatus: 'error',
          needsSetup: false,
          message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลสมาชิกได้ในขณะนี้',
        });
        return;
      }

      const memberCount = typeof count === 'number' ? count : 0;
      res.json({
        ready: true,
        dbStatus: 'ready',
        needsSetup: memberCount === 0,
        message:
          memberCount === 0
            ? 'ยังไม่มีบัญชีผู้ดูแลระบบ กรุณาตั้งค่าบัญชีผู้ดูแลระบบเริ่มต้น'
            : 'เชื่อมต่อระบบยืนยันตัวตนพร้อมใช้งาน',
      });
    } catch (err) {
      res.status(503).json({
        ready: false,
        dbStatus: isTimeoutError(err) ? 'error' : 'error',
        needsSetup: false,
        message: isTimeoutError(err)
          ? 'การเชื่อมต่อฐานข้อมูลหมดเวลา (Timeout) สามารถกดลองใหม่ได้'
          : 'ไม่สามารถเชื่อมต่อฐานข้อมูลสมาชิกได้ในขณะนี้',
      });
    }
  });

  // 2. One-time initial Admin setup (only succeeds when public.members is completely empty)
  app.post('/api/auth/setup-admin', async (req: Request, res: Response) => {
    try {
      const username = cleanDisplayUsername(req.body?.username);
      const password = normalizePassword(req.body?.password);
      const fullName = String(req.body?.fullName ?? '').trim().slice(0, 150) || 'ผู้ดูแลระบบหลัก';

      if (!username || normalizeUsername(username).length < 2) {
        res.status(400).json({
          success: false,
          status: 'validation_error',
          message: 'กรุณาระบุชื่อผู้ใช้งานอย่างน้อย 2 ตัวอักษร',
        });
        return;
      }
      if (!password.trim() || password.length < 6 || password.length > 100) {
        res.status(400).json({
          success: false,
          status: 'validation_error',
          message: 'กรุณากำหนดรหัสผ่านความยาว 6-100 ตัวอักษร',
        });
        return;
      }

      const { count, error: countErr } = await withTimeout(
        supabaseServer.from('members').select('member_id', { count: 'exact', head: true }),
        8_000,
        'setup_check_count'
      );

      if (countErr) {
        if (isTableMissingError(countErr)) {
          res.status(503).json({
            success: false,
            status: 'schema_missing',
            message: 'ยังไม่ได้สร้างตารางสมาชิกในฐานข้อมูล Supabase (กรุณารัน setup.sql)',
          });
          return;
        }
        throw countErr;
      }

      if ((count ?? 0) > 0) {
        res.status(409).json({
          success: false,
          status: 'setup_locked',
          message: 'ระบบมีบัญชีผู้ดูแลอยู่แล้ว กรุณาเข้าสู่ระบบตามปกติ',
        });
        return;
      }

      const hashedPassword = await hashPasswordScrypt(password);
      const nowIso = new Date().toISOString();
      const memberId = 'admin_default';

      const newRow = {
        member_id: memberId,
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

      const { error: insertErr } = await withTimeout(
        supabaseServer.from('members').insert([newRow]),
        8_000,
        'setup_insert_admin'
      );
      if (insertErr) throw insertErr;

      const safeMember = mapRowToSafeMemberDto(newRow);
      const token = signSessionToken({
        memberId: safeMember.memberId,
        role: safeMember.role,
        username: safeMember.username,
      });

      res.status(201).json({
        success: true,
        status: 'success',
        message: 'สร้างบัญชีผู้ดูแลระบบเริ่มต้นและเข้ารหัสรหัสผ่านสำเร็จ',
        member: safeMember,
        token,
      });
    } catch (err) {
      res.status(503).json({
        success: false,
        status: isTimeoutError(err) ? 'timeout' : 'network_error',
        message: 'ไม่สามารถสร้างบัญชีผู้ดูแลระบบเริ่มต้นได้ กรุณาลองใหม่อีกครั้ง',
      });
    }
  });

  // 3. Server-side Login with Scrypt verification & automatic legacy plaintext migration
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;

    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({
        success: false,
        status: 'validation_error',
        message: 'กรุณากรอกชื่อผู้ใช้งาน (Username) และรหัสผ่าน (Password) ให้ครบถ้วน',
      });
      return;
    }

    const normUser = normalizeUsername(rawUsername);
    const displayUser = cleanDisplayUsername(rawUsername);
    const normPass = normalizePassword(rawPassword);

    if (!normUser || !normPass.trim()) {
      res.status(400).json({
        success: false,
        status: 'validation_error',
        message: 'กรุณากรอกชื่อผู้ใช้งาน (Username) และรหัสผ่าน (Password) ให้ครบถ้วน',
      });
      return;
    }

    const clientIp = getClientIp(req);
    const limitCheck = checkRateLimit(clientIp, normUser);
    if (limitCheck.limited) {
      res.status(429).json({
        success: false,
        status: 'rate_limited',
        retryAfterSeconds: limitCheck.retryAfterSeconds,
        message: `ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอ ${limitCheck.retryAfterSeconds} วินาทีแล้วลองใหม่`,
      });
      return;
    }

    try {
      const escapedPattern = escapePostgresLikePattern(displayUser);

      let candidateRows = (
        await queryMemberRowsWithRetry(
          () =>
            supabaseServer
              .from('members')
              .select('*')
              .ilike('username', escapedPattern)
              .limit(10),
          8_000,
          2
        )
      ).filter((row) => normalizeUsername(row.username) === normUser);

      // Fallback for legacy usernames stored with surrounding spaces or different Unicode normalization
      if (candidateRows.length === 0) {
        const allRows = await queryMemberRowsWithRetry(
          () => supabaseServer.from('members').select('*').limit(500),
          8_000,
          1
        );
        candidateRows = allRows.filter((row) => normalizeUsername(row.username) === normUser);
      }

      if (candidateRows.length === 0) {
        recordFailedAttempt(clientIp, normUser);
        res.status(401).json({
          success: false,
          status: 'invalid_credentials',
          message:
            'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบตัวอักษร ตัวพิมพ์เล็ก-ใหญ่ และแป้นพิมพ์ภาษาอีกครั้ง',
        });
        return;
      }

      const matchedEntries: Array<{ row: Record<string, unknown>; needsUpgrade: boolean }> = [];
      for (const row of candidateRows) {
        const verification = await verifyPasswordAgainstStored(
          normPass,
          typeof row.password === 'string' ? row.password : ''
        );
        if (verification.matched) {
          matchedEntries.push({ row, needsUpgrade: verification.needsUpgrade });
        }
      }

      if (matchedEntries.length === 0) {
        recordFailedAttempt(clientIp, normUser);
        res.status(401).json({
          success: false,
          status: 'invalid_credentials',
          message:
            'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบตัวอักษร ตัวพิมพ์เล็ก-ใหญ่ และแป้นพิมพ์ภาษาอีกครั้ง',
        });
        return;
      }

      const activeEntry = matchedEntries.find((entry) => entry.row.active !== false);
      if (!activeEntry) {
        res.status(403).json({
          success: false,
          status: 'account_disabled',
          message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ',
        });
        return;
      }

      clearFailedAttempts(clientIp, normUser);

      let finalRow = activeEntry.row;
      // Seamless automatic upgrade: hash legacy plaintext password with scrypt immediately on login
      if (activeEntry.needsUpgrade) {
        try {
          const passwordToHash =
            normalizePassword(String(finalRow.password ?? '')).trim() === normPass.trim() &&
            normalizePassword(String(finalRow.password ?? '')) !== normPass
              ? normPass.trim()
              : normPass;
          const upgradedHash = await hashPasswordScrypt(passwordToHash);
          const { error: upgradeErr } = await withTimeout(
            supabaseServer
              .from('members')
              .update({
                password: upgradedHash,
                updated_at: new Date().toISOString(),
              })
              .eq('member_id', String(finalRow.member_id)),
            6_000,
            'upgrade_password_hash'
          );
          if (!upgradeErr) {
            finalRow = { ...finalRow, password: upgradedHash };
          }
        } catch {
          // Allow login to proceed; hash upgrade can be retried on next login or via admin tool
        }
      }

      const safeMember = mapRowToSafeMemberDto(finalRow);
      const token = signSessionToken({
        memberId: safeMember.memberId,
        role: safeMember.role,
        username: safeMember.username,
      });

      res.json({
        success: true,
        status: 'success',
        message: 'เข้าสู่ระบบสำเร็จ',
        member: safeMember,
        token,
        passwordUpgraded: activeEntry.needsUpgrade && safeMember.hasHashedPassword,
      });
    } catch (err) {
      if (isTableMissingError(err)) {
        res.status(503).json({
          success: false,
          status: 'schema_missing',
          message: 'ฐานข้อมูลยังไม่ได้สร้างตารางสมาชิก (กรุณารันไฟล์ setup.sql ใน Supabase ก่อน)',
        });
        return;
      }
      const timedOut = isTimeoutError(err);
      res.status(503).json({
        success: false,
        status: timedOut ? 'timeout' : 'network_error',
        message: timedOut
          ? 'การเชื่อมต่อฐานข้อมูลใช้เวลานานเกินไป (Timeout) กรุณาตรวจสอบอินเทอร์เน็ตแล้วกดลองใหม่อีกครั้ง'
          : 'ไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อตรวจสอบสิทธิ์ได้ในขณะนี้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
      });
    }
  });

  // 4. Current authenticated session check
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      success: true,
      member: req.authMember,
    });
  });

  // 5. Logout (revoke active Bearer token)
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifySessionToken(token);
      if (payload) {
        revokedTokens.set(payload.jti, payload.exp);
      }
    }
    res.json({ success: true });
  });

  // 6. Admin: List members safely (includes hasHashedPassword boolean, NEVER returns passwords/hashes)
  app.get('/api/members/list', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const rows = await queryMemberRowsWithRetry(
        () => supabaseServer.from('members').select('*').limit(500),
        8_000,
        1
      );
      const members = rows.map(mapRowToSafeMemberDto);
      res.json({
        success: true,
        members,
        legacyCount: members.filter((m) => !m.hasHashedPassword).length,
      });
    } catch (err) {
      res.status(503).json({
        success: false,
        message: isTimeoutError(err)
          ? 'การโหลดรายชื่อสมาชิกหมดเวลา กรุณาลองใหม่อีกครั้ง'
          : 'ไม่สามารถดึงรายชื่อสมาชิกได้ในขณะนี้',
      });
    }
  });

  // 7. Admin: Create or update member with server-side scrypt password hashing
  app.post('/api/members/upsert', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body ?? {};
      const inputMemberId =
        typeof body.memberId === 'string' && body.memberId.trim()
          ? sanitizeId(body.memberId, 64)
          : '';
      const username = cleanDisplayUsername(body.username);
      const normUser = normalizeUsername(username);
      const fullName = String(body.fullName ?? '').trim().slice(0, 150);
      const rawRole = String(body.role ?? 'เจ้าหน้าที่');
      const role: SafeMemberDto['role'] = VALID_ROLES.has(rawRole)
        ? (rawRole as SafeMemberDto['role'])
        : 'เจ้าหน้าที่';
      const rawPassword = typeof body.password === 'string' ? normalizePassword(body.password) : '';

      if (!normUser) {
        res.status(400).json({ success: false, message: 'กรุณากรอกชื่อผู้ใช้งาน (Username)' });
        return;
      }
      if (!fullName) {
        res.status(400).json({ success: false, message: 'กรุณากรอกชื่อ-นามสกุล / ตำแหน่ง' });
        return;
      }

      // Check existing member if updating
      let existingRow: Record<string, unknown> | null = null;
      if (inputMemberId) {
        const found = await queryMemberRowsWithRetry(
          () => supabaseServer.from('members').select('*').eq('member_id', inputMemberId).limit(1),
          7_000,
          1
        );
        if (found.length > 0) existingRow = found[0];
      }

      // Check duplicate username across all members
      const allRows = await queryMemberRowsWithRetry(
        () => supabaseServer.from('members').select('member_id, username').limit(500),
        7_000,
        1
      );
      const duplicate = allRows.find(
        (r) =>
          normalizeUsername(r.username) === normUser &&
          String(r.member_id) !== (existingRow ? String(existingRow.member_id) : inputMemberId)
      );
      if (duplicate) {
        res.status(409).json({
          success: false,
          message: 'ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว กรุณาเลือกชื่ออื่น',
        });
        return;
      }

      let storedPassword = existingRow && typeof existingRow.password === 'string'
        ? existingRow.password
        : '';

      if (!existingRow) {
        // Creating new member requires a password
        if (!rawPassword.trim() || rawPassword.length < 4 || rawPassword.length > 100) {
          res.status(400).json({
            success: false,
            message: 'กรุณากำหนดรหัสผ่านความยาวอย่างน้อย 4 ตัวอักษร',
          });
          return;
        }
        storedPassword = await hashPasswordScrypt(rawPassword);
      } else if (rawPassword.length > 0) {
        // Updating password: validate & hash with scrypt
        if (!rawPassword.trim() || rawPassword.length < 4 || rawPassword.length > 100) {
          res.status(400).json({
            success: false,
            message: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 4 ตัวอักษร',
          });
          return;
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

      const { error: saveErr } = await withTimeout(
        supabaseServer.from('members').upsert([rowToSave], { onConflict: 'member_id' }),
        8_000,
        'upsert_member'
      );
      if (saveErr) throw saveErr;

      res.json({
        success: true,
        member: mapRowToSafeMemberDto(rowToSave),
      });
    } catch (err) {
      res.status(503).json({
        success: false,
        message: isTimeoutError(err)
          ? 'บันทึกข้อมูลสมาชิกหมดเวลา กรุณาลองใหม่อีกครั้ง'
          : 'ไม่สามารถบันทึกข้อมูลสมาชิกได้ กรุณาตรวจสอบการเชื่อมต่อฐานข้อมูล',
      });
    }
  });

  // 8. Admin: Delete member (protects last active admin)
  app.post('/api/members/delete', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const memberId = sanitizeId(req.body?.memberId, 64);
      if (!req.body?.memberId || !memberId) {
        res.status(400).json({ success: false, message: 'ไม่พบรหัสสมาชิกที่ต้องการลบ' });
        return;
      }

      const allRows = await queryMemberRowsWithRetry(
        () => supabaseServer.from('members').select('member_id, role, active').limit(500),
        7_000,
        1
      );
      const target = allRows.find((r) => String(r.member_id) === memberId);
      if (!target) {
        res.status(404).json({ success: false, message: 'ไม่พบบัญชีสมาชิกที่ต้องการลบ' });
        return;
      }

      const remainingAdmins = allRows.filter(
        (r) =>
          String(r.member_id) !== memberId &&
          String(r.role) === 'ผู้ดูแลระบบ' &&
          r.active !== false
      );
      if (String(target.role) === 'ผู้ดูแลระบบ' && remainingAdmins.length === 0) {
        res.status(400).json({
          success: false,
          message: 'ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายของระบบได้',
        });
        return;
      }

      const { error: delErr } = await withTimeout(
        supabaseServer.from('members').delete().eq('member_id', memberId),
        8_000,
        'delete_member'
      );
      if (delErr) throw delErr;

      res.json({ success: true });
    } catch (err) {
      res.status(503).json({
        success: false,
        message: 'ไม่สามารถลบข้อมูลสมาชิกได้ในขณะนี้',
      });
    }
  });

  // 9. Admin: Batch upgrade all remaining legacy plaintext passwords to scrypt hashes
  app.post(
    '/api/members/hash-legacy',
    requireAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const rows = await queryMemberRowsWithRetry(
          () => supabaseServer.from('members').select('*').limit(500),
          9_000,
          1
        );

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
          const { error: updErr } = await withTimeout(
            supabaseServer
              .from('members')
              .update({
                password: hashed,
                updated_at: new Date().toISOString(),
              })
              .eq('member_id', String(row.member_id)),
            7_000,
            'hash_legacy_member'
          );
          if (!updErr) {
            upgradedCount += 1;
          }
        }

        const refreshedRows = await queryMemberRowsWithRetry(
          () => supabaseServer.from('members').select('*').limit(500),
          8_000,
          1
        );
        const members = refreshedRows.map(mapRowToSafeMemberDto);

        res.json({
          success: true,
          upgradedCount,
          alreadyHashedCount,
          members,
          message:
            upgradedCount > 0
              ? `เข้ารหัสรหัสผ่านเดิมจำนวน ${upgradedCount} บัญชีสำเร็จ`
              : 'ทุกบัญชีได้รับการเข้ารหัสรหัสผ่านเรียบร้อยแล้ว',
        });
      } catch (err) {
        res.status(503).json({
          success: false,
          message: 'ไม่สามารถเข้ารหัสรหัสผ่านเดิมได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
        });
      }
    }
  );

  // Unknown API routes return clean JSON 404 instead of SPA index.html
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
