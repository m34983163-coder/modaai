import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { UNLOCK_COOKIE, UNLOCK_MAX_AGE, checkPassword, signUnlock, verifyUnlock } from '@/lib/unlock';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Whether this browser is already unlocked (used when the app loads). */
export async function GET() {
  const jar = await cookies();
  return json({ unlocked: verifyUnlock(jar.get(UNLOCK_COOKIE)?.value) });
}

export async function POST(req: Request) {
  let password = '';
  try {
    const body: any = await req.json();
    password = String(body?.password ?? '');
  } catch {
    password = '';
  }

  if (!password) {
    return json({ ok: false, error: 'empty', message: 'اكتب كلمة السر الأول.' }, 400);
  }

  if (!checkPassword(password)) {
    return json({ ok: false, error: 'wrong', message: 'كلمة السر مش صح. جرّب تاني.' }, 401);
  }

  const res = json({ ok: true, maxAge: UNLOCK_MAX_AGE });
  res.cookies.set(UNLOCK_COOKIE, signUnlock(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: UNLOCK_MAX_AGE,
  });
  return res;
}

/** Lock coding mode again on this device. */
export async function DELETE() {
  const res = json({ ok: true });
  res.cookies.set(UNLOCK_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
