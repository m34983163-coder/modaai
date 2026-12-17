import { cookies } from 'next/headers';
import { after } from 'next/server';
import { COOKIE_NAME, readSession } from '@/lib/auth';
import { UNLOCK_COOKIE, verifyUnlock } from '@/lib/unlock';
import { buildSystemPrompt, sliceDoc, trimHistory, type ChatMsg, type Mode } from '@/lib/prompts';
import { studyModel } from '@/lib/models';
import { registerUser, reserveAnswer } from '@/lib/usage';
import { parseDataUrl } from '@/lib/ai';
import { JOB_BUDGET_MS, newJobId, runJob } from '@/lib/jobs';
import { jobsArePersistent, jobStore } from '@/lib/store';

export const runtime = 'nodejs';
/** The answer keeps running after this response is sent, up to this ceiling. */
export const maxDuration = 300;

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
  const session = readSession(jar.get(COOKIE_NAME)?.value);
  if (!session) return json({ error: 'unauthorized' }, 401);
  const userId = session.userId;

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
  // Coding mode always gets the strongest model and takes no personal share; it
  // still draws from the project's daily budget for that model.
  const coding = mode === 'code';
  const chosen = coding ? studyModel('vip') : studyModel(payload?.model);
  let account: { userId: string; model: typeof chosen.id; via: 'primary' | 'fallback' } | undefined;

  // Carrying a long answer on is part of the same answer, so it is not charged
  // a second time. It only counts as a continuation when the request really
  // carries a partial answer to continue from.
  const msgs: any[] = Array.isArray(payload?.messages) ? payload.messages : [];
  const lastAssistant = [...msgs].reverse().find((m) => m?.role === 'assistant');
  const continuation =
    payload?.continuation === true &&
    typeof lastAssistant?.content === 'string' &&
    lastAssistant.content.length > 200;

  // A silent attempt that the app cancelled and re-asked is not charged again.
  const retryOf = typeof payload?.retryOf === 'string' ? payload.retryOf.replace(/[^a-zA-Z0-9]/g, '') : '';
  let freeRetry = false;
  if (retryOf && userId) {
    const prev = await jobStore()
      .getInput(retryOf)
      .catch(() => null);
    const owner = prev?.account?.userId;
    if (prev && (owner === userId || !prev.account)) freeRetry = true;
  }

  if (userId) {
    await registerUser(userId);
    if (continuation || freeRetry) {
      account = undefined;
    } else {
      const reserve = await reserveAnswer(userId, chosen.id, { skipPersonal: coding });
      if (!reserve.ok) {
        const other = chosen.id === 'rekoen' ? 'Reko.vip' : 'Rekoen';
        const message =
          reserve.reason === 'project'
            ? `خلصت حصة ${chosen.label} النهاردة لكل الناس. كمّل بكرة، أو جرّب ${other} لو لسه فيه حصة.`
            : `خلصت حصتك النهاردة من ${chosen.label}. جرّب ${other}، أو كمّل بكرة.`;
        return json({ error: 'quota', model: chosen.id, reason: reserve.reason, message }, 403);
      }
      account = { userId, model: chosen.id, via: reserve.via };
    }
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
    // A full answer, not a teaser. 8192 is the output ceiling of the flash
    // models the app picks; a model with a smaller one is stepped down in
    // lib/ai.ts rather than failing the request.
    maxTokens: 8192,
    speedFirst: mode === 'chat' || mode === 'code',
    prefer: chosen.prefer,
    account,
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
