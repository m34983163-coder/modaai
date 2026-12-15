import crypto from 'crypto';
import { answerDeltas, readableError } from './ai';
import type { ChatMsg } from './prompts';
import { jobStore } from './store';

/**
 * A background answer. The chat route starts one and returns its id at once;
 * the work then runs on the server, writing text into the job store, so a
 * closed tab, a locked phone or a reload cannot kill it.
 */

export type JobInput = {
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  speedFirst: boolean;
};

/** How long one job may run. Kept under the route's maxDuration. */
export const JOB_BUDGET_MS = Math.min(
  280_000,
  Math.max(20_000, Number(process.env.REKOAI_JOB_MS) || 52_000),
);

/** A pass that stopped at the token ceiling gets picked up again. */
const MAX_PASSES = 3;
const MIN_PASS_MS = 7_000;

const CONTINUE_PROMPT =
  'كمّل الرد من النقطة اللي وقف عندها بالظبط. متكررش أي حاجة اتقالت، ومتعملش مقدمة جديدة، وكمّل بنفس الأسلوب والتنسيق.';

export function newJobId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
}

function isTimeout(err: any): boolean {
  const name = String(err?.name || '');
  return name === 'TimeoutError' || name === 'AbortError' || /aborted|timeout/i.test(String(err?.message || ''));
}

/**
 * Writes one answer into the job store. `resume` is used when a previous run
 * died mid-answer: the text already written is kept and the model is asked to
 * carry on from it.
 */
export async function runJob(id: string, input: JobInput, opts?: { resume?: boolean }): Promise<void> {
  const store = jobStore();
  const deadline = Date.now() + JOB_BUDGET_MS;

  const owned = await store.acquire(id).catch(() => false);
  if (!owned) return;

  // While the model is thinking there are no chunks to write, so the meta is
  // refreshed on its own timer; the client uses it to tell "still working"
  // from "the server went away".
  const heartbeat = setInterval(() => {
    void store.touch(id).catch(() => {});
  }, 4_000);
  if (typeof (heartbeat as any).unref === 'function') (heartbeat as any).unref();

  let full = '';
  let partial = false;
  let error: string | null = null;
  let cancelled = false;
  let resume = !!opts?.resume;

  if (resume) {
    const snapshot = await store.read(id, 0).catch(() => null);
    full = (snapshot?.chunks || []).join('');
    if (!full) resume = false;
  }

  try {
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      const remaining = deadline - Date.now();
      if (remaining < MIN_PASS_MS) {
        partial = full.length > 0;
        break;
      }

      const continuing = pass > 0 || resume;
      const messages: ChatMsg[] = continuing
        ? [...input.messages, { role: 'assistant', content: full }, { role: 'user', content: CONTINUE_PROMPT }]
        : input.messages;
      resume = false;

      const signal = AbortSignal.timeout(Math.min(remaining - 1_200, 46_000));
      let finish = '';
      let passText = '';
      let buffer = '';
      let lastFlush = Date.now();

      const flush = async () => {
        if (!buffer) return;
        const chunk = buffer;
        buffer = '';
        await store.append(id, chunk).catch(() => {});
      };

      try {
        for await (const ev of answerDeltas({
          system: input.system,
          messages,
          maxTokens: input.maxTokens,
          speedFirst: input.speedFirst,
          signal,
          deadline,
        })) {
          if (ev.text) {
            passText += ev.text;
            full += ev.text;
            buffer += ev.text;
          }
          if (ev.finishReason) finish = ev.finishReason;

          if (buffer.length >= 48 || (buffer && Date.now() - lastFlush > 200)) {
            lastFlush = Date.now();
            await flush();
            if (await store.isCancelled(id).catch(() => false)) {
              cancelled = true;
              break;
            }
          }
        }
      } catch (err) {
        await flush();
        if (await store.isCancelled(id).catch(() => false)) {
          cancelled = true;
          break;
        }
        if (isTimeout(err) && passText) {
          // Ran out of time mid-answer: keep the text and continue if we can.
          partial = true;
          if (Date.now() < deadline - MIN_PASS_MS - 1_000) continue;
          break;
        }
        throw err;
      }

      await flush();
      if (cancelled) break;

      const truncated = /max_tokens|MAX_TOKENS/i.test(finish);
      if (!truncated) break;
      if (Date.now() < deadline - MIN_PASS_MS - 2_000) continue;
      partial = true;
      break;
    }

    if (!full && !cancelled) {
      error = 'الموديل رجع رد فاضي. جرّب تسأل تاني أو تقصّر السؤال.';
    }
  } catch (err) {
    error = readableError(err);
  } finally {
    clearInterval(heartbeat);
    await store.release(id).catch(() => {});
  }

  await store
    .finish(id, { status: error ? 'error' : 'done', error, partial: partial && !error })
    .catch(() => {});
}
