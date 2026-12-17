/**
 * Daily allowances, counted per person and for the whole project.
 *
 * The free tier Google gives is per project, so there are two ceilings:
 *   - each person gets floor(project total / registered people) answers a day,
 *     recomputed every day (a new person shrinks tomorrow's share, never
 *     today's running answer), and
 *   - the project total itself is the hard ceiling: once the day's answers for
 *     a model are gone, that model stops for everyone, even if a person still
 *     had some of their own share left.
 *
 * Everything resets at Cairo midnight. Counts are kept in KV; without KV they
 * live in this instance's memory so the app still works on one server.
 */
import { kvConfig, kvPipeline } from './kv';
import { anthropicKey, fallbackConfig, geminiKey } from './ai';
import {
  FALLBACK_DAILY_ANSWERS,
  STUDY_MODELS,
  TOKENS_PER_ANSWER_ESTIMATE,
  shareFor,
  type StudyModelId,
} from './models';

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The Cairo date key, e.g. 2026-12-17. Resets at local midnight. */
export function dayKey(now: number = Date.now()): string {
  try {
    return DAY_FORMAT.format(new Date(now));
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

const USERS_KEY = 'rekoai:users';
const personAnswers = (userId: string, day: string, model: StudyModelId) => `rekoai:u:${userId}:ans:${day}:${model}`;
const personTokens = (userId: string, day: string, model: StudyModelId) => `rekoai:u:${userId}:tok:${day}:${model}`;
const projectAnswers = (day: string, model: StudyModelId) => `rekoai:proj:${day}:${model}:ans`;
const projectTokens = (day: string, model: StudyModelId) => `rekoai:proj:${day}:${model}:tok`;
/** The free fallback is one quota for the whole project, shared by both names. */
const fallbackAnswers = (day: string) => `rekoai:proj:${day}:fallback:ans`;
const TTL_SECONDS = 2 * 24 * 60 * 60;

// In-memory mirror for a server without KV.
const memPeople = new Set<string>();
const memCount = new Map<string, number>();

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

async function readNumbers(keys: string[]): Promise<number[]> {
  const cfg = kvConfig();
  if (cfg) {
    try {
      const results = await kvPipeline(
        cfg,
        keys.map((key) => ['GET', key]),
      );
      return results.map(num);
    } catch {
      /* fall through */
    }
  }
  return keys.map((key) => memCount.get(key) || 0);
}

async function bump(keys: Array<{ key: string; by: number }>): Promise<void> {
  const cfg = kvConfig();
  if (cfg) {
    try {
      const commands: (string | number)[][] = [];
      for (const { key, by } of keys) {
        commands.push(['INCRBY', key, String(by)]);
        commands.push(['EXPIRE', key, String(TTL_SECONDS)]);
      }
      await kvPipeline(cfg, commands);
      return;
    } catch {
      /* fall through */
    }
  }
  for (const { key, by } of keys) memCount.set(key, (memCount.get(key) || 0) + by);
}

/** Counts this device as a person using the app, once. */
export async function registerUser(userId: string): Promise<void> {
  if (!userId) return;
  memPeople.add(userId);
  const cfg = kvConfig();
  if (!cfg) return;
  try {
    await kvPipeline(cfg, [['SADD', USERS_KEY, userId]]);
  } catch {
    /* the count falls back to this instance's memory */
  }
}

async function peopleCount(): Promise<number> {
  const cfg = kvConfig();
  if (cfg) {
    try {
      const [count] = await kvPipeline(cfg, [['SCARD', USERS_KEY]]);
      const n = num(count);
      if (n > 0) return n;
    } catch {
      /* fall through */
    }
  }
  return Math.max(1, memPeople.size);
}

export type UsageEntry = {
  id: StudyModelId;
  label: string;
  hint: string;
  /** How many answers this person gets today on this model. */
  share: number;
  /** How many this person has used today. */
  used: number;
  /** Answers this person can still get today, fallback included. */
  left: number;
  /** The same, counting only Gemini. */
  primaryLeft: number;
  /** How many the free fallback still has for everyone today. */
  fallbackLeft: number;
  /** Whether a fallback key is configured at all. */
  fallbackArmed: boolean;
  /** Answers the whole project has left today on this model. */
  projectLeft: number;
  /** True when the model cannot be used any more today. */
  locked: boolean;
  /** Why it is locked: this person's share, or the project's budget. */
  reason: 'person' | 'project' | null;
};

export async function usageFor(userId: string, now: number = Date.now()): Promise<UsageEntry[]> {
  const day = dayKey(now);
  const people = await peopleCount();
  const keys: string[] = [];
  for (const model of STUDY_MODELS) {
    keys.push(personAnswers(userId, day, model.id), projectAnswers(day, model.id), projectTokens(day, model.id));
  }
  keys.push(fallbackAnswers(day));
  const values = await readNumbers(keys);
  const fallbackUsed = values[values.length - 1] || 0;
  const armed = !!fallbackConfig();
  const fallbackLeft = armed ? Math.max(0, FALLBACK_DAILY_ANSWERS - fallbackUsed) : 0;
  // With no Gemini key at all there is nothing to reserve on that side, so the
  // fallback's own daily number is the only allowance that is really there.
  const primaryArmed = !!(geminiKey() || anthropicKey());

  return STUDY_MODELS.map((model, index) => {
    const mine = values[index * 3] || 0;
    const projectUsed = values[index * 3 + 1] || 0;
    const projectTokensUsed = values[index * 3 + 2] || 0;
    const share = shareFor(model, people);

    const projectLeftByAnswers = Math.max(0, model.dailyAnswers - projectUsed);
    const projectLeftByTokens = Math.max(
      0,
      Math.ceil((model.dailyAnswers * TOKENS_PER_ANSWER_ESTIMATE - projectTokensUsed) / TOKENS_PER_ANSWER_ESTIMATE),
    );
    const projectLeft = primaryArmed ? Math.min(projectLeftByAnswers, projectLeftByTokens) : 0;
    const personLeft = Math.max(0, share - mine);
    const primaryLeft = Math.max(0, Math.min(personLeft, projectLeft));
    // The fallback has its own daily number, so it keeps the model usable after
    // the Gemini side of the day is gone.
    const left = primaryLeft + fallbackLeft;

    const reason: 'person' | 'project' | null =
      left > 0 ? null : projectLeft <= 0 ? 'project' : personLeft <= 0 ? 'person' : null;

    return {
      id: model.id,
      label: model.label,
      hint: model.hint,
      share,
      used: mine,
      left,
      primaryLeft,
      fallbackLeft,
      fallbackArmed: armed,
      projectLeft,
      locked: left <= 0,
      reason,
    };
  });
}

export type ReserveResult = {
  ok: boolean;
  /** Why it was refused, when it was. */
  reason: 'person' | 'project' | null;
  /** Which provider this answer is expected to come from. */
  via: 'primary' | 'fallback';
  /** Answers still available after this call. */
  left: number;
};

/**
 * Takes one answer from the allowance before the job starts, so two requests
 * at the same moment cannot both pass the check. When the Gemini side is gone
 * the free fallback's own daily number keeps the model usable.
 */
export async function reserveAnswer(
  userId: string,
  model: StudyModelId,
  opts?: { skipPersonal?: boolean },
): Promise<ReserveResult> {
  const entries = await usageFor(userId);
  const entry = entries.find((item) => item.id === model);
  if (!entry) return { ok: false, reason: 'project', via: 'primary', left: 0 };

  // Coding mode has no personal share: only the project budget can stop it.
  const primaryLeft = opts?.skipPersonal ? entry.projectLeft : entry.primaryLeft;
  const day = dayKey();

  if (primaryLeft <= 0) {
    if (entry.fallbackLeft <= 0) {
      const reason = opts?.skipPersonal ? 'project' : entry.reason || 'project';
      return { ok: false, reason, via: 'primary', left: 0 };
    }
    await bump([{ key: fallbackAnswers(day), by: 1 }]);
    return { ok: true, reason: null, via: 'fallback', left: Math.max(0, entry.fallbackLeft - 1) };
  }

  const keys = [{ key: projectAnswers(day, model), by: 1 }];
  if (!opts?.skipPersonal) keys.push({ key: personAnswers(userId, day, model), by: 1 });
  await bump(keys);

  return { ok: true, reason: null, via: 'primary', left: Math.max(0, primaryLeft - 1) + entry.fallbackLeft };
}

/** Gives back a Gemini answer that the fallback ended up serving instead. */
export async function refundAnswer(
  userId: string,
  model: StudyModelId,
  opts?: { skipPersonal?: boolean },
  now: number = Date.now(),
): Promise<void> {
  const day = dayKey(now);
  const keys = [{ key: projectAnswers(day, model), by: -1 }];
  if (!opts?.skipPersonal) keys.push({ key: personAnswers(userId, day, model), by: -1 });
  await bump(keys);
}

/** Counts one answer against the fallback's own daily number. */
export async function addFallbackAnswer(now: number = Date.now()): Promise<void> {
  await bump([{ key: fallbackAnswers(dayKey(now)), by: 1 }]);
}

/** Real tokens reported by the model, kept as the backstop for the project ceiling. */
export async function addUsage(userId: string, model: StudyModelId, tokens: number, now: number = Date.now()): Promise<void> {
  const amount = Math.max(0, Math.round(tokens || 0));
  if (!amount) return;
  const day = dayKey(now);
  await bump([
    { key: personTokens(userId, day, model), by: amount },
    { key: projectTokens(day, model), by: amount },
  ]);
}
