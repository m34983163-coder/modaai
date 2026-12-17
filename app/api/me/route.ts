import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE_NAME, SESSION_MAX_AGE, readSession, signSession } from '@/lib/auth';
import { normalizeUserId } from '@/lib/invites';
import { registerUser } from '@/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  };
}

/** The device id this session carries, if it has been linked yet. */
export async function GET() {
  const jar = await cookies();
  const session = readSession(jar.get(COOKIE_NAME)?.value);
  if (!session) return json({ ok: false, error: 'unauthorized' }, 401);
  return json({ ok: true, userId: session.userId });
}

/**
 * Links this device's id to the session, once. The id is what the three invite
 * links belong to, so a session that already has one keeps it: a second call
 * cannot switch to a fresh id and get three more invites.
 */
export async function POST(req: Request) {
  const jar = await cookies();
  const session = readSession(jar.get(COOKIE_NAME)?.value);
  if (!session) return json({ ok: false, error: 'unauthorized' }, 401);

  if (session.userId) return json({ ok: true, userId: session.userId, linked: false });

  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const userId = normalizeUserId(body?.userId);
  if (!userId) return json({ ok: false, error: 'bad id' }, 400);

  // Counted in the daily share: one person per device id.
  await registerUser(userId).catch(() => {});

  const res = json({ ok: true, userId, linked: true });
  res.cookies.set(COOKIE_NAME, signSession(session.code, userId), cookieOptions());
  return res;
}
