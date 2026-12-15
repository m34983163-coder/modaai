import crypto from 'crypto';

export const COOKIE_NAME = 'rekoai_session';
/** Bump this to sign everyone out (old cookies fail verification). */
export const SESSION_VERSION = '2';
const MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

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

export function signSession(code: string): string {
  const payload = `${SESSION_VERSION}|${Date.now()}|${code.toLowerCase()}`;
  const body = Buffer.from(payload, 'utf8').toString('base64url');
  return `${body}.${mac(payload)}`;
}

export function verifySession(token?: string | null): boolean {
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
  const [version, ts, code] = payload.split('|');
  if (version !== SESSION_VERSION) return false;
  const age = Date.now() - Number(ts);
  if (!code || !Number.isFinite(age) || age < 0 || age > MAX_AGE_SECONDS * 1000) return false;
  return true;
}

export const SESSION_MAX_AGE = MAX_AGE_SECONDS;
