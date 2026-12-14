import { NextResponse } from 'next/server';
import { COOKIE_NAME, SESSION_MAX_AGE, signSession } from '@/lib/auth';
import { claimCode, findSpec, singleUseIsStored } from '@/lib/invite';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let code = '';
  try {
    const body: any = await req.json();
    code = String(body?.code ?? '');
  } catch {
    code = '';
  }

  const spec = findSpec(code);
  if (!spec) {
    return NextResponse.json(
      { ok: false, error: 'wrong', message: 'الرمز مش صح. اتأكد من الرمز اللي وصلك.' },
      { status: 401 },
    );
  }

  const claim = await claimCode(spec);
  if (claim !== 'ok') {
    return NextResponse.json(
      { ok: false, error: 'used', message: 'الرمز ده اتستخدم قبل كده. كل رمز بيشتغل مرة واحدة.' },
      { status: 403 },
    );
  }

  const res = NextResponse.json({ ok: true, singleUseStored: singleUseIsStored() });
  res.cookies.set(COOKIE_NAME, signSession(spec.code), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
