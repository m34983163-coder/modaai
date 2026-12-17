import { cookies } from 'next/headers';
import { after } from 'next/server';
import { COOKIE_NAME, verifySession } from '@/lib/auth';
import { UNLOCK_COOKIE, verifyUnlock } from '@/lib/unlock';
import { buildSystemPrompt, sliceDoc, trimHistory, type ChatMsg, type Mode } from '@/lib/prompts';
import { parseDataUrl } from '@/lib/ai';
import { JOB_BUDGET_MS, newJobId, runJob } from '@/lib/jobs';
import { jobsArePersistent, jobStore } from '@/lib/store';

export const runtime = 'nodejs';
/** The answer keeps running after this response is sent, up to this ceiling. */
export const maxDuration = 60;

const MODES: Mode[] = ['chat', 'summary', 'quiz', 'plan', 'code'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (err: any) {
    const message = String(err?.message || err || 'unknown').slice(0, 240);
    return json({ error: 'route', message }, 500);
  }
}

async function handle(req: Request) {
  const jar = await cookies();
  if (!verifySession(jar.get(COOKIE_NAME)?.value)) return json({ error: 'unauthorized' }, 401);

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }

  const rawMessages: ChatMsg[] = Array.isArray(payload?.messages)
    ? payload.messages
        .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m: any) => ({
          role: m.role,
          content: m.content,
          images: Array.isArray(m.images) ? m.images.filter((x: any) => typeof x === 'string') : undefined,
        }))
    : [];

  // Photos are downscaled in the browser; this is the server-side guard on
  // count and total size so a request can never exceed the platform limit.
  let imageBudget = 3_200_000;
  const messages: ChatMsg[] = trimHistory(rawMessages, 8).map((m) => {
    if (!m.images || !m.images.length) return m;
    const kept: string[] = [];
    for (const img of m.images.slice(0, 4)) {
      const parsed = parseDataUrl(img);
      if (!parsed || parsed.data.length > imageBudget) continue;
      imageBudget -= parsed.data.length;
      kept.push(img);
    }
    return { ...m, images: kept.length ? kept : undefined };
  });

  if (!messages.length) return json({ error: 'no messages' }, 400);

  const mode: Mode = MODES.includes(payload?.mode) ? payload.mode : 'chat';

  // Coding mode is the premium feature: the cookie is set by /api/unlock after
  // the server checks the activation code, so a client cannot just send
  // mode: 'code'.
  if (mode === 'code' && !verifyUnlock(jar.get(UNLOCK_COOKIE)?.value)) {
    return json({ error: 'locked', message: 'وضع البرمجة مقفول. افتحه بكود التفعيل الأول.' }, 403);
  }
  const docName = typeof payload?.docName === 'string' && payload.docName ? payload.docName.slice(0, 120) : null;
  const docRaw = typeof payload?.docText === 'string' ? payload.docText : '';
  const docText = docRaw ? sliceDoc(docRaw, mode === 'chat' ? 14000 : 26000) : null;

  const system = buildSystemPrompt({
    levelId: payload?.levelId,
    trackId: payload?.trackId,
    docName,
    docText,
    mode,
  });

  const jobId = newJobId();
  const input = {
    system,
    messages,
    // A full answer, not a teaser: the budget is raised well past the old cap.
    maxTokens: mode === 'chat' || mode === 'code' ? 4096 : 5120,
    speedFirst: mode === 'chat' || mode === 'code',
  };

  const store = jobStore();
  await store.create(jobId).catch(() => {});
  // Kept with the job so the answer can be picked up again if this run dies.
  await store.setInput(jobId, input).catch(() => {});

  const work = () => runJob(jobId, input).catch(() => {});
  try {
    // Keeps the function alive after the response, which is what makes the
    // answer survive the browser closing.
    after(work);
  } catch {
    void work();
  }

  return json({
    jobId,
    persistent: jobsArePersistent(),
    budgetMs: JOB_BUDGET_MS,
  });
}
