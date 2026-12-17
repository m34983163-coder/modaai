import crypto from 'crypto';
import { answerDeltas, readableError } from './ai';
import type { ChatMsg } from './prompts';
import { jobStore } from './store';
import { addFallbackAnswer, addUsage, refundAnswer } from './usage';
import type { StudyModelId } from './models';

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
  /** Which class of model the student picked (Rekoen / Reko.vip / coding). */
  prefer?: 'lite' | 'best' | null;
  /** Whose daily allowance this answer is charged to, when it is charged. */
  account?: { userId: string; model: StudyModelId; via?: 'primary' | 'fallback' };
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
  /** Tokens this answer actually cost, summed over every pass. */
  let tokens = 0;
  /** The very first write goes out at once so the answer starts on screen fast. */
  let flushes = 0;
  let error: string | null = null;
  let cancelled = false;
  /** True when the free fallback produced this answer instead of Gemini. */
  let servedByFallback = false;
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
        flushes += 1;
        await store.append(id, chunk).catch(() => {});
      };

      try {
        for await (const ev of answerDeltas({
          system: input.system,
          messages,
          maxTokens: input.maxTokens,
          speedFirst: input.speedFirst,
          prefer: input.prefer,
          signal,
          deadline,
        })) {
          if (ev.text) {
            passText += ev.text;
            full += ev.text;
            buffer += ev.text;
          }
          if (ev.via === 'fallback') servedByFallback = true;
          if (ev.usage?.total) tokens += ev.usage.total;
          if (ev.finishReason) finish = ev.finishReason;

          // The browser reads the answer every couple of seconds, so writing to
          // the store every 48 characters was pure overhead: one write per ~2s
          // (or per 400 characters) is just as live and costs far less quota.
          if (buffer && (flushes === 0 || buffer.length >= 400 || Date.now() - lastFlush > 2000)) {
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

  // Charge the answer to the student's daily allowance once it is written.
  if (tokens > 0 && input.account) {
    await addUsage(input.account.userId, input.account.model, tokens).catch(() => {});
  }

  // The allowance reserved this answer on the Gemini side; if the fallback is
  // what actually wrote it, give that back and count it on the fallback instead.
  if (servedByFallback && input.account) {
    if (input.account.via === 'primary') {
      await refundAnswer(input.account.userId, input.account.model, { skipPersonal: false }).catch(() => {});
    }
    if (input.account.via !== 'fallback') {
      await addFallbackAnswer().catch(() => {});
    }
  }

  await store
    .finish(id, {
      status: error ? 'error' : 'done',
      error,
      partial: partial && !error,
      fallback: servedByFallback,
    })
    .catch(() => {});
}
