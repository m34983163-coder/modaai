import crypto from 'crypto';

/**
 * The premium coding-mode lock. The activation code is checked on the server and
 * remembered in a signed http-only cookie, so the browser can never just flip a
 * flag to get into coding mode, and /api/chat refuses a coding request without
 * it. The interface calls it «كود التفعيل»; the value is the same secret as
 * before (CODING_PASSWORD, or coding2010 when it is not set).
 */

export const UNLOCK_COOKIE = 'rekoai_coding';
export const UNLOCK_VERSION = '1';
/** 12 hours: long enough not to nag him, short enough to expire overnight. */
export const UNLOCK_MAX_AGE = 12 * 60 * 60;

export function codingPassword(): string {
  const fromEnv = process.env.CODING_PASSWORD;
  const value = typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : 'coding2010';
  return value;
}

function secret(): string {
  return (
    (process.env.INVITE_SECRET ||
      process.env.GEMINI_API_KEY ||
      process.env.ANTHROPIC_API_KEY ||
      'rekoai-local-secret-v4') + '|coding'
  );
}

function mac(payload: string): string {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

/** Compares in constant time so the answer cannot leak the password length. */
export function checkPassword(input: unknown): boolean {
  const expected = crypto.createHash('sha256').update(codingPassword()).digest();
  const given = crypto.createHash('sha256').update(String(input ?? '')).digest();
  try {
    return crypto.timingSafeEqual(expected, given);
  } catch {
    return false;
  }
}

export function signUnlock(): string {
  const payload = `${UNLOCK_VERSION}|${Date.now()}`;
  const body = Buffer.from(payload, 'utf8').toString('base64url');
  return `${body}.${mac(payload)}`;
}

export function verifyUnlock(token?: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const given = token.slice(dot + 1);
  let payload = '';
  try {
    payload = Buffer.from(body, 'base64url').toString('utf8');
  } catch {
    return false;
  }
  const expected = mac(payload);
  if (expected.length !== given.length) return false;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))) return false;
  } catch {
    return false;
  }
  const [version, ts] = payload.split('|');
  if (version !== UNLOCK_VERSION) return false;
  const age = Date.now() - Number(ts);
  if (!Number.isFinite(age) || age < 0 || age > UNLOCK_MAX_AGE * 1000) return false;
  return true;
}
