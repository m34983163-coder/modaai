import { singleUseIsStored } from '@/lib/invite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public: tells the UI whether one-time codes are really one-time here. */
export async function GET() {
  return Response.json(
    { singleUseStored: singleUseIsStored() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
