import { cookies } from 'next/headers';
import { after } from 'next/server';
import { COOKIE_NAME, verifySession } from '@/lib/auth';
import { runJob } from '@/lib/jobs';
import { jobStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** A job whose runner stopped writing this long ago is taken over on the next poll. */
const STALE_MS = 9_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function allowed(): Promise<boolean> {
  const jar = await cookies();
  return verifySession(jar.get(COOKIE_NAME)?.value);
}

/**
 * Reads a background answer: GET /api/job?id=...&cursor=N returns the chunks
 * written since N, plus the job state. The browser calls this again after a
 * reload, a lock screen or a network drop and picks the answer up where it is.
 */
export async function GET(req: Request) {
  if (!(await allowed())) return json({ error: 'unauthorized' }, 401);

  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || '').replace(/[^a-zA-Z0-9]/g, '');
  const cursor = Math.max(0, Math.min(200_000, Number(url.searchParams.get('cursor')) || 0));
  if (!id) return json({ error: 'bad id' }, 400);

  const store = jobStore();
  const snapshot = await store.read(id, cursor).catch(() => null);
  if (!snapshot) return json({ error: 'gone' }, 404);

  // If the function that was writing this answer was killed (deploy, timeout,
  // cold eviction), the next poll revives it from the text already stored, so
  // the answer still finishes instead of hanging on "بيكتب".
  if (snapshot.meta.status === 'running' && Date.now() - snapshot.meta.at > STALE_MS) {
    const input = await store.getInput(id).catch(() => null);
    if (input) {
      const resume = () => runJob(id, input, { resume: true }).catch(() => {});
      try {
        after(resume);
      } catch {
        void resume();
      }
    }
  }

  return json({
    chunks: snapshot.chunks,
    cursor: cursor + snapshot.chunks.length,
    status: snapshot.meta.status,
    error: snapshot.meta.error,
    partial: snapshot.meta.partial,
    fallback: !!snapshot.meta.fallback,
    model: snapshot.meta.model || null,
    at: snapshot.meta.at,
    startedAt: snapshot.meta.startedAt,
  });
}

/** Stops a background answer but keeps the text written so far. */
export async function POST(req: Request) {
  if (!(await allowed())) return json({ error: 'unauthorized' }, 401);

  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || '').replace(/[^a-zA-Z0-9]/g, '');
  if (!id) return json({ error: 'bad id' }, 400);

  const snapshot = await jobStore().read(id, 0).catch(() => null);
  if (!snapshot) return json({ ok: false, error: 'gone' }, 404);

  await jobStore().cancel(id).catch(() => {});
  return json({ ok: true, status: snapshot.meta.status });
}
