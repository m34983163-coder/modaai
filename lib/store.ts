import { kvConfig, kvPipeline, type KvConfig } from './kv';

/**
 * Where a running answer lives. The answer is generated on the server and its
 * text is written here chunk by chunk, so the client can leave the page and
 * come back to a stream that is still running (or already finished).
 *
 * With Upstash / Vercel KV configured the store is Redis: it survives restarts
 * and is shared by every instance. Without it the store is a module-level Map,
 * which keeps the app working but only for the instance that started the job.
 */

export type JobStatus = 'running' | 'done' | 'error';

export type JobMeta = {
  status: JobStatus;
  error: string | null;
  partial: boolean;
  /** True when this answer came from the free fallback provider. */
  fallback?: boolean;
  /** Which model is being tried right now, so the app can say so. */
  model?: string | null;
  at: number;
  startedAt: number;
};

export type JobSnapshot = { chunks: string[]; meta: JobMeta };

export type JobStore = {
  persistent: boolean;
  create(id: string): Promise<void>;
  /** The request that started the job, kept so a dead run can be resumed. */
  setInput(id: string, input: unknown): Promise<void>;
  getInput(id: string): Promise<any | null>;
  /** True when this caller is now the only runner of the job. */
  acquire(id: string): Promise<boolean>;
  release(id: string): Promise<void>;
  append(id: string, text: string): Promise<void>;
  touch(id: string): Promise<void>;
  /** Records which model is being tried, so the waiting screen can name it. */
  note(id: string, patch: { model?: string }): Promise<void>;
  finish(
    id: string,
    patch: { status: JobStatus; error?: string | null; partial?: boolean; fallback?: boolean },
  ): Promise<void>;
  read(id: string, cursor: number): Promise<JobSnapshot | null>;
  cancel(id: string): Promise<void>;
  isCancelled(id: string): Promise<boolean>;
};

export const JOB_TTL_SECONDS = 6 * 60 * 60;
/** One answer can hold a lot of text; this only guards against runaway loops. */
const MAX_JOB_CHARS = 400_000;

const keyChunks = (id: string) => `rekoai:job:${id}:c`;
const keyMeta = (id: string) => `rekoai:job:${id}:m`;
const keyCancel = (id: string) => `rekoai:job:${id}:x`;
const keyInput = (id: string) => `rekoai:job:${id}:i`;
const keyLease = (id: string) => `rekoai:job:${id}:r`;

/** How long a runner holds the job before another request may take it over. */
export const LEASE_SECONDS = 20;

function freshMeta(): JobMeta {
  const now = Date.now();
  return { status: 'running', error: null, partial: false, at: now, startedAt: now };
}

function parseMeta(raw: unknown): JobMeta {
  if (typeof raw !== 'string' || !raw) return freshMeta();
  try {
    const parsed = JSON.parse(raw);
    return {
      status: parsed?.status === 'done' || parsed?.status === 'error' ? parsed.status : 'running',
      error: typeof parsed?.error === 'string' ? parsed.error : null,
      partial: !!parsed?.partial,
      fallback: !!parsed?.fallback,
      model: typeof parsed?.model === 'string' ? parsed.model : null,
      at: Number(parsed?.at) || Date.now(),
      startedAt: Number(parsed?.startedAt) || Date.now(),
    };
  } catch {
    return freshMeta();
  }
}

/* ------------------------------ Redis store ------------------------------ */

function redisStore(cfg: KvConfig): JobStore {
  const save = async (id: string, meta: JobMeta) => {
    await kvPipeline(cfg, [
      ['SET', keyMeta(id), JSON.stringify(meta)],
      ['EXPIRE', keyMeta(id), JOB_TTL_SECONDS],
    ]);
  };

  return {
    persistent: true,
    async create(id) {
      await save(id, freshMeta());
    },
    async setInput(id, input) {
      await kvPipeline(cfg, [
        ['SET', keyInput(id), JSON.stringify(input)],
        ['EXPIRE', keyInput(id), JOB_TTL_SECONDS],
      ]);
    },
    async getInput(id) {
      const [raw] = await kvPipeline(cfg, [['GET', keyInput(id)]]);
      if (typeof raw !== 'string' || !raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async acquire(id) {
      const [ok] = await kvPipeline(cfg, [['SET', keyLease(id), String(Date.now()), 'NX', 'EX', LEASE_SECONDS]]);
      return ok === 'OK';
    },
    async release(id) {
      await kvPipeline(cfg, [['DEL', keyLease(id)]]);
    },
    async append(id, text) {
      if (!text) return;
      await kvPipeline(cfg, [
        ['RPUSH', keyChunks(id), text],
        ['EXPIRE', keyChunks(id), JOB_TTL_SECONDS],
      ]);
    },
    async touch(id) {
      const [raw] = await kvPipeline(cfg, [
        ['GET', keyMeta(id)],
        ['EXPIRE', keyLease(id), LEASE_SECONDS],
      ]);
      const meta = parseMeta(raw);
      meta.at = Date.now();
      if (meta.status !== 'running') return;
      await save(id, meta);
    },
    async note(id, patch) {
      const [raw] = await kvPipeline(cfg, [['GET', keyMeta(id)]]);
      const meta = parseMeta(raw);
      if (typeof patch.model === 'string') meta.model = patch.model;
      meta.at = Date.now();
      await save(id, meta);
    },
    async finish(id, patch) {
      const [raw] = await kvPipeline(cfg, [['GET', keyMeta(id)]]);
      const meta = parseMeta(raw);
      const next: JobMeta = {
        ...meta,
        status: patch.status,
        error: patch.error ?? null,
        partial: !!patch.partial,
        fallback: !!patch.fallback,
        at: Date.now(),
      };
      await save(id, next);
    },
    async read(id, cursor) {
      const [chunks, raw] = await kvPipeline(cfg, [
        ['LRANGE', keyChunks(id), Math.max(0, cursor), '-1'],
        ['GET', keyMeta(id)],
      ]);
      if (raw == null && (!Array.isArray(chunks) || chunks.length === 0)) return null;
      return {
        chunks: Array.isArray(chunks) ? chunks.map((c: unknown) => String(c)) : [],
        meta: parseMeta(raw),
      };
    },
    async cancel(id) {
      await kvPipeline(cfg, [
        ['SET', keyCancel(id), '1'],
        ['EXPIRE', keyCancel(id), 300],
      ]);
    },
    async isCancelled(id) {
      const [flag] = await kvPipeline(cfg, [['GET', keyCancel(id)]]);
      return flag != null && flag !== '';
    },
  };
}

/* ------------------------------ Memory store ----------------------------- */

type MemoryJob = { chunks: string[]; meta: JobMeta; chars: number; cancel: boolean; input: unknown; lease: number };

const memoryJobs = new Map<string, MemoryJob>();

function pruneMemory() {
  const cutoff = Date.now() - JOB_TTL_SECONDS * 1000;
  for (const [id, job] of memoryJobs) {
    if (job.meta.at < cutoff) memoryJobs.delete(id);
  }
  while (memoryJobs.size > 40) {
    const oldest = Array.from(memoryJobs.entries()).sort((a, b) => a[1].meta.at - b[1].meta.at)[0];
    if (!oldest) break;
    memoryJobs.delete(oldest[0]);
  }
}

function memoryStore(): JobStore {
  const ensure = (id: string): MemoryJob => {
    let job = memoryJobs.get(id);
    if (!job) {
      job = { chunks: [], meta: freshMeta(), chars: 0, cancel: false, input: null, lease: 0 };
      memoryJobs.set(id, job);
      pruneMemory();
    }
    return job;
  };

  return {
    persistent: false,
    async create(id) {
      memoryJobs.set(id, { chunks: [], meta: freshMeta(), chars: 0, cancel: false, input: null, lease: 0 });
      pruneMemory();
    },
    async setInput(id, input) {
      ensure(id).input = input;
    },
    async getInput(id) {
      return memoryJobs.get(id)?.input ?? null;
    },
    async acquire(id) {
      const job = ensure(id);
      const now = Date.now();
      if (job.lease > now) return false;
      job.lease = now + LEASE_SECONDS * 1000;
      return true;
    },
    async release(id) {
      const job = memoryJobs.get(id);
      if (job) job.lease = 0;
    },
    async append(id, text) {
      if (!text) return;
      const job = ensure(id);
      job.chunks.push(text);
      job.chars += text.length;
      job.meta.at = Date.now();
      while (job.chars > MAX_JOB_CHARS && job.chunks.length > 1) {
        const dropped = job.chunks.shift() || '';
        job.chars -= dropped.length;
      }
    },
    async touch(id) {
      const job = ensure(id);
      job.lease = Date.now() + LEASE_SECONDS * 1000;
      if (job.meta.status === 'running') job.meta.at = Date.now();
    },
    async note(id, patch) {
      const job = ensure(id);
      if (typeof patch.model === 'string') job.meta.model = patch.model;
    },
    async finish(id, patch) {
      const job = ensure(id);
      job.meta.status = patch.status;
      job.meta.error = patch.error ?? null;
      job.meta.partial = !!patch.partial;
      job.meta.fallback = !!patch.fallback;
      job.meta.at = Date.now();
    },
    async read(id, cursor) {
      const job = memoryJobs.get(id);
      if (!job) return null;
      return { chunks: job.chunks.slice(Math.max(0, cursor)), meta: { ...job.meta } };
    },
    async cancel(id) {
      ensure(id).cancel = true;
    },
    async isCancelled(id) {
      return !!memoryJobs.get(id)?.cancel;
    },
  };
}

/* ------------------------------- selection ------------------------------- */

export function jobStore(): JobStore {
  const cfg = kvConfig();
  return cfg ? redisStore(cfg) : memoryStore();
}

export function jobsArePersistent(): boolean {
  return !!kvConfig();
}

/** Best effort: a store hiccup must never kill an answer that is in flight. */
export async function safe<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}
