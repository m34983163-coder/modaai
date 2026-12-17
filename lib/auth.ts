import crypto from 'crypto';

export const COOKIE_NAME = 'rekoai_session';
/** Bump this to sign everyone out (old cookies fail verification). */
export const SESSION_VERSION = '2';
const MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

export type Session = {
  /** The invite code this session was opened with. */
  code: string;
  /** The device id the three invite links belong to, once it is linked. */
  userId: string | null;
};

function secret(): string {
  return (
    process.env.INVITE_SECRET ||
    process.env.GEMINI_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    'rekoai-local-secret-v4'
  );
}

function mac(payload: string): string {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

/**
 * The user id rides in the same signed payload as the code, appended after it.
 * Cookies issued before v13 have three parts and still verify; they simply have
 * no user id until the app links one (POST /api/me), which never signs anyone out.
 */
export function signSession(code: string, userId?: string | null): string {
  const payload = `${SESSION_VERSION}|${Date.now()}|${code.toLowerCase()}|${(userId || '').toLowerCase()}`;
  const body = Buffer.from(payload, 'utf8').toString('base64url');
  return `${body}.${mac(payload)}`;
}

export function readSession(token?: string | null): Session | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const given = token.slice(dot + 1);
  let payload = '';
  try {
    payload = Buffer.from(body, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expected = mac(payload);
  if (expected.length !== given.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))) return null;
  } catch {
    return null;
  }
  const [version, ts, code, userId] = payload.split('|');
  if (version !== SESSION_VERSION) return null;
  const age = Date.now() - Number(ts);
  if (!code || !Number.isFinite(age) || age < 0 || age > MAX_AGE_SECONDS * 1000) return null;
  const clean = typeof userId === 'string' ? userId.trim().toLowerCase() : '';
  return { code, userId: /^[a-z0-9]{8,40}$/.test(clean) ? clean : null };
}

export function verifySession(token?: string | null): boolean {
  return !!readSession(token);
}

export const SESSION_MAX_AGE = MAX_AGE_SECONDS;
