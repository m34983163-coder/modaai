import { NextResponse } from 'next/server';
import { COOKIE_NAME, SESSION_MAX_AGE, signSession } from '@/lib/auth';
import { claimCode, findSpec, singleUseIsStored } from '@/lib/invite';
import { claimDynamicInvite, invitesAreStored, normalizeUserId } from '@/lib/invites';

export const runtime = 'nodejs';

const USED = 'الرمز ده اتستخدم قبل كده. كل رمز بيشتغل مرة واحدة.';
const WRONG = 'الرمز مش صح. اتأكد من الرمز اللي وصلك.';
const LINK_USED = 'الدعوة دي اتستخدمت قبل كده. كل رابط دعوة بيشتغل لشخص واحد بس، اطلب دعوة جديدة من صاحبها.';

export async function POST(req: Request) {
  let code = '';
  let rawUserId: unknown = null;
  try {
    const body: any = await req.json();
    code = String(body?.code ?? '');
    rawUserId = body?.userId;
  } catch {
    code = '';
  }
  const userId = normalizeUserId(rawUserId);
  const clean = code.trim().toLowerCase();

  // The fixed codes from before keep working exactly as they did.
  const spec = findSpec(code);
  if (spec) {
    const claim = await claimCode(spec);
    if (claim !== 'ok') {
      return NextResponse.json({ ok: false, error: 'used', message: USED }, { status: 403 });
    }
    return signed(spec.code, userId, singleUseIsStored());
  }

  // Otherwise it may be one of the three single-use links a user shared.
  const claim = await claimDynamicInvite(clean);
  if (claim === 'unknown') {
    return NextResponse.json({ ok: false, error: 'wrong', message: WRONG }, { status: 401 });
  }
  if (claim === 'used') {
    return NextResponse.json({ ok: false, error: 'used', message: LINK_USED }, { status: 403 });
  }
  return signed(clean, userId, invitesAreStored());
}

function signed(code: string, userId: string | null, stored: boolean) {
  const res = NextResponse.json({ ok: true, singleUseStored: stored, userId });
  res.cookies.set(COOKIE_NAME, signSession(code, userId), {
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
