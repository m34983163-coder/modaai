import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE_NAME, readSession } from '@/lib/auth';
import { usageFor } from '@/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** How many answers each model has left for this person today. */
export async function GET() {
  const jar = await cookies();
  const session = readSession(jar.get(COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!session.userId) {
    return NextResponse.json({ ok: false, error: 'unlinked' }, { status: 409 });
  }

  const models = await usageFor(session.userId);
  return NextResponse.json(
    { ok: true, models },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
