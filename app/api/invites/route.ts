import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE_NAME, readSession } from '@/lib/auth';
import { INVITES_PER_USER, createInvite, invitesAreStored, listInvites } from '@/lib/invites';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function currentUserId(): Promise<string | null> {
  const jar = await cookies();
  const session = readSession(jar.get(COOKIE_NAME)?.value);
  return session?.userId ?? null;
}

/** The three slots: which are free, which are used, and when. */
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return json({ ok: false, error: 'unlinked' }, 409);

  const invites = await listInvites(userId);
  // Slots nobody has created yet still count: they are invites he can still send.
  const remaining = INVITES_PER_USER - invites.filter((item) => item.usedAt).length;
  return json({
    ok: true,
    userId,
    total: INVITES_PER_USER,
    remaining,
    stored: invitesAreStored(),
    invites,
  });
}

/** Claims one slot. The fourth call is refused here, not in the browser. */
export async function POST() {
  const userId = await currentUserId();
  if (!userId) return json({ ok: false, error: 'unlinked' }, 409);

  const result = await createInvite(userId);
  if (result.ok) {
    return json({
      ok: true,
      invite: result.invite,
      remaining: result.remaining,
      stored: invitesAreStored(),
    });
  }
  if (result.reason === 'limit') {
    return json({ ok: false, error: 'limit', message: 'التلات دعوات بتوعك خلصوا. مفيش دعوات جديدة.' }, 403);
  }
  return json({ ok: false, error: 'unavailable', message: 'مش قادر أعمل دعوة دلوقتي. جرّب تاني.' }, 503);
}
