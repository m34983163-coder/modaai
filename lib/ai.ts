import type { ChatMsg } from './prompts';

export type Provider = 'gemini' | 'anthropic';

/** Key variable names an earlier version of this app (or a template) may have used. */
const GEMINI_KEYS = [
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GOOGLE_GENAI_API_KEY',
  'GEMINI_KEY',
  'GEMINI_API',
  'GOOGLE_AI_STUDIO_KEY',
  'AI_API_KEY',
];

const ANTHROPIC_KEYS = ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'];
const ANTHROPIC_FALLBACKS = ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'];

const GEMINI_BASE = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
const CACHE_MS = 30 * 60 * 1000;
/**
 * A model that has not produced a single word by now is treated as stalled and
 * the next one is tried, instead of leaving the student on «يكتب».
 */
const FIRST_TOKEN_MS = 20_000;
const COOLDOWN_MS = 3 * 60 * 1000;

type Discovery = {
  at: number;
  models: string[];
  error: string | null;
};

let discoveryCache: Discovery | null = null;
let discoveryPromise: Promise<Discovery> | null = null;
const coolDown = new Map<string, number>();
const noThinking = new Set<string>();

function findKey(names: string[]): { name: string; value: string } | null {
  for (const name of names) {
    const value = (process.env[name] || '').trim();
    if (value) return { name, value };
  }
  return null;
}

export function geminiKey() {
  return findKey(GEMINI_KEYS);
}

export function anthropicKey() {
  return findKey(ANTHROPIC_KEYS);
}

/**
 * The free fallback provider: any OpenAI-compatible endpoint, OpenRouter's free
 * Nemotron by default. One key, one daily quota shared by both study models.
 */
export function fallbackConfig(): { key: string; base: string; model: string } | null {
  const key = (process.env.OPENROUTER_API_KEY || process.env.FALLBACK_API_KEY || '').trim();
  if (!key) return null;
  const base = (process.env.FALLBACK_BASE_URL || 'https://openrouter.ai/api/v1').trim().replace(/\/$/, '');
  const model = (process.env.FALLBACK_MODEL || 'nvidia/nemotron-3.5-super-vl:free').trim();
  return { key, base, model };
}

/** An error that still carries the provider's HTTP status. */
function taggedError(status: number, body: string): Error {
  const err: any = new Error(describeError(status, body));
  err.status = status;
  err.body = (body || '').slice(0, 200);
  return err;
}

/**
 * Whether a failure is worth trying the free fallback for: the free quota ran
 * out, the model was busy, the request was too big, or the network died. A
 * refusal of the question itself and a rejected key are not.
 */
function fallbackWorthy(err: any): boolean {
  if (!err || err.refusal) return false;
  const status = Number(err?.status || 0);
  if (!status) return true;
  if (status === 413 || status === 429 || status === 503 || status === 500 || status === 502 || status === 504) return true;
  return /quota|rate limit|exceed|busy|overload|الحصة|مشغول/.test(String(err?.message || ''));
}

export function preferredModel(): string | null {
  const raw = (process.env.AI_MODEL || process.env.GEMINI_MODEL || process.env.MODEL_NAME || '').trim();
  return raw || null;
}

/**
 * Free-tier friendly order. Google's free tier gives the Flash-Lite models a
 * much larger daily allowance than the full Flash models, so chat and code ask
 * for Lite first and only fall through to Flash when Lite is busy or missing.
 */
const LITE_FIRST = [
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash-lite-001',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
];

function tier(name: string): number {
  if (/lite/i.test(name)) return 0;
  if (/flash/i.test(name)) return 1;
  return 2;
}

/** Newer versions first, then the fast tiers, then everything else. */
function scoreModel(name: string): number {
  let score = 0;
  const version = /gemini-(\d+(?:\.\d+)?)/i.exec(name);
  if (version) score += parseFloat(version[1]) * 100;
  if (/flash-lite/i.test(name)) score += 40;
  else if (/flash/i.test(name)) score += 30;
  else if (/pro/i.test(name)) score += 10;
  if (/latest$/i.test(name)) score += 4;
  if (/preview|exp\b|experimental/i.test(name)) score -= 6;
  if (/thinking/i.test(name)) score -= 60;
  return score;
}

function usableModelName(name: string): boolean {
  const n = name.toLowerCase();
  if (!n.startsWith('gemini')) return false;
  return !/(embedding|embed|aqa|imagen|veo|image|tts|audio|native-audio|learnlm|gemma|robotics|computer-use|thinking)/.test(
    n,
  );
}

async function listGeminiModels(key: string): Promise<Discovery> {
  const res = await fetch(
    `${GEMINI_BASE}/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`,
    { cache: 'no-store' },
  );
  const body = await res.text();
  if (!res.ok) {
    throw new Error(describeError(res.status, body));
  }
  let data: any = {};
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('مش قادر أقرأ قائمة الموديلات من جوجل.');
  }
  const items: any[] = Array.isArray(data?.models) ? data.models : [];
  const models = items
    .filter((m) => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => String(m?.name || '').replace(/^models\//, ''))
    .filter((name) => name && usableModelName(name))
    .sort((a, b) => scoreModel(b) - scoreModel(a));

  return { at: Date.now(), models, error: null };
}

/** Discovers the models this key can actually use, cached per server instance. */
export async function discoverModels(force = false): Promise<Discovery> {
  const key = geminiKey();
  if (!key) return { at: Date.now(), models: [], error: 'no-key' };
  if (!force && discoveryCache && Date.now() - discoveryCache.at < CACHE_MS) return discoveryCache;
  if (!force && discoveryPromise) return discoveryPromise;
  try {
    discoveryPromise = listGeminiModels(key.value);
    discoveryCache = await discoveryPromise;
    return discoveryCache;
  } catch (err: any) {
    const error = String(err?.message || err).slice(0, 200);
    if (discoveryCache) return { ...discoveryCache, error };
    discoveryCache = { at: Date.now(), models: [], error };
    return discoveryCache;
  } finally {
    discoveryPromise = null;
  }
}

export type Resolution = {
  provider: Provider | null;
  models: string[];
  discovered: string[];
  preferred: string | null;
  preferredUsable: boolean;
  error: string | null;
};

/** Order to try: the preferred model when it really exists, then the discovered fast ones. */
export async function resolveModels(opts?: { speedFirst?: boolean; prefer?: 'lite' | 'best' | null }): Promise<Resolution> {
  // 'lite' is the cheap model class (Rekoen), 'best' the strong one (Reko.vip).
  const prefer: 'lite' | 'best' | null = opts?.prefer || (opts?.speedFirst ? 'lite' : null);
  const preferred = preferredModel();
  const g = geminiKey();
  const a = anthropicKey();

  if (g) {
    const found = await discoverModels();
    const now = Date.now();
    const usable = found.models.filter((m) => (coolDown.get(m) || 0) < now);
    const discovered = found.models;

    if (!discovered.length) {
      // The key may be fine even when listing models fails: try the known
      // Lite-first order and let the retry chain drop whatever does not exist.
      const known =
        prefer === 'lite' ? LITE_FIRST : prefer === 'best' ? [...LITE_FIRST].reverse() : [preferred || LITE_FIRST[0], ...LITE_FIRST];
      return {
        provider: 'gemini',
        models: Array.from(new Set(known.filter(Boolean) as string[])),
        discovered,
        preferred,
        preferredUsable: !!preferred,
        error: found.error || 'مش لاقي أي موديل شغال على المفتاح ده.',
      };
    }

    const preferredUsable = !!preferred && discovered.includes(preferred);
    // A model that answered "busy" a moment ago is left out of the pool until
    // its cooldown ends, so later requests do not pay the retries again.
    const pool = usable.length ? usable : discovered;
    // Rekoen asks for the light models first (on a free key that is the
    // difference between 20 answers a day and hundreds); Reko.vip and coding
    // mode ask for the strongest first, light models last as a safety net.
    // Document work keeps the discovered order when no choice was made.
    const ordered =
      prefer === 'lite'
        ? [...pool].sort((a, b) => tier(a) - tier(b) || scoreModel(b) - scoreModel(a))
        : prefer === 'best'
          ? [...pool].sort((a, b) => tier(b) - tier(a) || scoreModel(b) - scoreModel(a))
          : pool;
    const order: string[] = [];
    if (preferredUsable && !prefer && ordered.includes(preferred!)) order.push(preferred!);
    for (const m of ordered) {
      if (!order.includes(m)) order.push(m);
    }
    if (preferredUsable && !order.includes(preferred!)) order.push(preferred!);

    return {
      provider: 'gemini',
      models: order,
      discovered,
      preferred,
      preferredUsable,
      error: found.error,
    };
  }

  if (a) {
    const order = preferred && /claude/i.test(preferred) ? [preferred, ...ANTHROPIC_FALLBACKS] : ANTHROPIC_FALLBACKS;
    return {
      provider: 'anthropic',
      models: Array.from(new Set(order)),
      discovered: [],
      preferred,
      preferredUsable: !!preferred && /claude/i.test(preferred),
      error: null,
    };
  }

  return { provider: null, models: [], discovered: [], preferred, preferredUsable: false, error: 'no-key' };
}

export function configSummary() {
  const g = geminiKey();
  const a = anthropicKey();
  const f = fallbackConfig();
  const preferred = preferredModel();
  return {
    fallbackArmed: !!f,
    fallbackKeyVar: f ? 'OPENROUTER_API_KEY' : null,
    fallbackKeyLength: f ? f.key.length : 0,
    fallbackBase: f ? f.base : null,
    fallbackModel: f ? f.model : null,
    geminiKeyVar: g ? g.name : null,
    geminiKeyLength: g ? g.value.length : 0,
    anthropicKeyVar: a ? a.name : null,
    anthropicKeyLength: a ? a.value.length : 0,
    aiModelVar: process.env.AI_MODEL ? 'AI_MODEL' : process.env.GEMINI_MODEL ? 'GEMINI_MODEL' : null,
    aiModelValue: preferred,
    node: process.version,
  };
}

/** Turns a provider error into a short Egyptian Arabic sentence naming the cause. */
export function describeError(status: number, body: string): string {
  const text = (body || '').toLowerCase();
  if (status === 401 || status === 403 || text.includes('api key not valid') || text.includes('api_key_invalid')) {
    return 'مفتاح الموديل مرفوض. اتأكد من قيمة GEMINI_API_KEY في إعدادات Vercel.';
  }
  if (status === 429 || text.includes('quota') || text.includes('rate limit') || text.includes('resource_exhausted')) {
    return 'الحصة المجانية للموديل خلصت أو فيه ضغط على المفتاح. استنى شوية أو غيّر المفتاح.';
  }
  if (status === 503 || text.includes('high demand') || text.includes('overloaded') || text.includes('unavailable')) {
    return 'موديلات جوجل مشغولة دلوقتي (ضغط عالي). جرّب تاني بعد شوية.';
  }
  if (status === 404 || text.includes('is not found') || text.includes('not supported for') || text.includes('no longer available')) {
    return 'الموديل ده مش متاح للمفتاح بتاعك. النسخة دي بتختار موديل متاح لوحدها، جرّب تحدّث الصفحة.';
  }
  if (status === 400 && (text.includes('model') || text.includes('thinking'))) {
    return 'الموديل رفض الطلب. جرّب تاني، ولو كررت امسح AI_MODEL من إعدادات Vercel.';
  }
  if (status >= 500) {
    return 'خدمة الموديل واقعة دلوقتي. جرّب تاني بعد دقيقة.';
  }
  return `الموديل رفض الطلب (كود ${status}).`;
}

export function parseDataUrl(value: string): { mime: string; data: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec((value || '').trim());
  if (!match) return null;
  const data = match[2].replace(/\s+/g, '');
  if (!data || data.length > 1_400_000) return null;
  return { mime: match[1].toLowerCase(), data };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function* sseLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx = buf.indexOf('\n');
    while (idx >= 0) {
      const raw = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (raw.startsWith('data:')) {
        const payload = raw.slice(5).trim();
        if (payload && payload !== '[DONE]') yield payload;
      }
      idx = buf.indexOf('\n');
    }
  }
  const rest = buf.trim();
  if (rest.startsWith('data:')) {
    const payload = rest.slice(5).trim();
    if (payload && payload !== '[DONE]') yield payload;
  }
}

async function geminiCall(opts: {
  key: string;
  model: string;
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  stream: boolean;
  signal?: AbortSignal;
}) {
  const contents = opts.messages.map((m) => {
    const parts: any[] = [];
    if (m.content && m.content.trim()) parts.push({ text: m.content });
    for (const img of m.images || []) {
      const parsed = parseDataUrl(img);
      if (parsed) parts.push({ inlineData: { mimeType: parsed.mime, data: parsed.data } });
    }
    if (!parts.length) parts.push({ text: ' ' });
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });

  const generationConfig: Record<string, unknown> = {
    temperature: 0.6,
    topP: 0.95,
    maxOutputTokens: opts.maxTokens,
  };
  const wantsThinking = opts.stream && /flash/i.test(opts.model) && !/lite/i.test(opts.model) && !noThinking.has(opts.model);
  if (wantsThinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig,
  };

  const method = opts.stream ? 'streamGenerateContent' : 'generateContent';
  const query = opts.stream ? '?alt=sse&key=' : '?key=';
  const url = `${GEMINI_BASE}/v1beta/models/${encodeURIComponent(
    opts.model,
  )}:${method}${query}${encodeURIComponent(opts.key)}`;

  const send = () =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    });

  let res = await send();
  if (!res.ok) {
    // Read the reason without consuming the body the caller may still want.
    const reason = await res
      .clone()
      .text()
      .catch(() => '');
    let retry = false;

    // A model with a smaller output ceiling than the app asks for rejects the
    // whole request; step the ceiling down instead of failing the answer.
    const asked = Number(generationConfig.maxOutputTokens) || 0;
    if (asked > 4096 && /maxOutputTokens|max_output_tokens|output token/i.test(reason)) {
      generationConfig.maxOutputTokens = 4096;
      retry = true;
    }

    if (generationConfig.thinkingConfig && (/thinking/i.test(reason) || res.status === 400)) {
      noThinking.add(opts.model);
      delete generationConfig.thinkingConfig;
      retry = true;
    }

    if (retry) res = await send();
  }
  return res;
}

async function* geminiDeltas(opts: {
  key: string;
  models: string[];
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
  deadline?: number;
}): AsyncGenerator<Delta> {
  const deadline = opts.deadline || Date.now() + 44000;
  let lastStatus = 0;
  let lastError = '';
  let sawBusy = false;
  let usageTotal = 0;

  for (const model of opts.models) {
    if (Date.now() > deadline) break;

    // Tell the app which model is being tried, so it can say what is happening.
    yield { model };

    const control = new AbortController();
    const parent = opts.signal;
    const relay = () => control.abort();
    if (parent) {
      if (parent.aborted) control.abort();
      else parent.addEventListener('abort', relay, { once: true });
    }
    let stalled = false;
    const watchdog = setTimeout(() => {
      stalled = true;
      control.abort();
    }, FIRST_TOKEN_MS);

    let res: Response;
    try {
      res = await geminiCall({ ...opts, model, stream: true, signal: control.signal });
    } catch (err: any) {
      clearTimeout(watchdog);
      parent?.removeEventListener('abort', relay);
      if (stalled) {
        lastStatus = 0;
        lastError = 'stalled';
        coolDown.set(model, Date.now() + COOLDOWN_MS);
        continue;
      }
      if (String(err?.name) === 'AbortError' || String(err?.name) === 'TimeoutError') throw err;
      lastStatus = 0;
      lastError = String(err?.message || err);
      // A connection that failed this model may well fail the next one too,
      // but walking on costs nothing and keeps the wait short.
      continue;
    }

    if (res.ok && res.body) {
      let produced = false;
      let finishReason = '';
      let streamError: any = null;
      try {
        for await (const payload of sseLines(res.body)) {
          let data: any;
          try {
            data = JSON.parse(payload);
          } catch {
            continue;
          }
          if (data?.promptFeedback?.blockReason) {
            const refusal: any = new Error('الموديل رفض السؤال ده. جرّب تعيد صياغته.');
            refusal.refusal = true;
            throw refusal;
          }
          const parts = data?.candidates?.[0]?.content?.parts;
          if (Array.isArray(parts)) {
            for (const p of parts) {
              if (typeof p?.text === 'string' && p.text) {
                if (!produced) clearTimeout(watchdog);
                produced = true;
                yield { text: p.text };
              }
            }
          }
          const meta = data?.usageMetadata;
          if (meta && typeof meta.totalTokenCount === 'number' && meta.totalTokenCount > 0) {
            usageTotal = meta.totalTokenCount;
          }
          const reason = data?.candidates?.[0]?.finishReason;
          if (typeof reason === 'string' && reason) finishReason = reason;
        }
      } catch (err: any) {
        streamError = err;
      }
      clearTimeout(watchdog);
      parent?.removeEventListener('abort', relay);
      if (!streamError) {
        if (usageTotal) yield { usage: { total: usageTotal } };
        if (finishReason) yield { finishReason };
        return;
      }
      if (stalled && !produced) {
        lastStatus = 0;
        lastError = 'stalled';
        coolDown.set(model, Date.now() + COOLDOWN_MS);
        continue;
      }
      if (produced) throw streamError;
      lastError = String(streamError?.message || streamError);
      lastStatus = 0;
      continue; // nothing came out of this model, try the next one
    }

    clearTimeout(watchdog);
    parent?.removeEventListener('abort', relay);
    lastStatus = res.status;
    lastError = await res.text().catch(() => '');
    const busy = res.status === 503 || res.status === 429;
    if (busy) {
      // Busy or out of quota: put the model aside and try the next one at
      // once. Waiting on the same model was the slow part.
      sawBusy = true;
      coolDown.set(model, Date.now() + COOLDOWN_MS);
      continue;
    }
    if (res.status === 404 || (res.status === 400 && /model/i.test(lastError))) continue;
    throw taggedError(res.status, lastError);
  }

  if (sawBusy && !lastStatus) lastStatus = 503;
  throw taggedError(lastStatus || 503, lastError);
}

async function* anthropicDeltas(opts: {
  key: string;
  models: string[];
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<Delta> {
  let lastStatus = 0;
  let lastBody = '';

  for (const model of opts.models) {
    let stopReason = '';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': opts.key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens,
        temperature: 0.6,
        system: opts.system,
        stream: true,
        messages: opts.messages.map((m) => {
          if (!m.images || !m.images.length) return { role: m.role, content: m.content || ' ' };
          const content: any[] = [];
          for (const img of m.images) {
            const parsed = parseDataUrl(img);
            if (parsed) {
              content.push({ type: 'image', source: { type: 'base64', media_type: parsed.mime, data: parsed.data } });
            }
          }
          content.push({ type: 'text', text: m.content || 'اشرح الصورة دي.' });
          return { role: m.role, content };
        }),
      }),
      signal: opts.signal,
    });
    if (!res.ok || !res.body) {
      lastStatus = res.status;
      lastBody = await res.text().catch(() => '');
      if (res.status === 404 || res.status === 429 || res.status === 503) continue;
      throw taggedError(res.status, lastBody);
    }
    for await (const payload of sseLines(res.body)) {
      let data: any;
      try {
        data = JSON.parse(payload);
      } catch {
        continue;
      }
      if (data?.type === 'content_block_delta' && typeof data?.delta?.text === 'string') {
        yield { text: data.delta.text };
      }
      if (data?.type === 'message_delta' && typeof data?.delta?.stop_reason === 'string') {
        stopReason = data.delta.stop_reason;
      }
      if (data?.type === 'error') throw new Error(describeError(500, JSON.stringify(data)));
    }
    if (stopReason) yield { finishReason: stopReason };
    return;
  }
  throw taggedError(lastStatus || 503, lastBody);
}

/**
 * One OpenAI-compatible streaming answer. Same Delta shape as Gemini, so the
 * job runner does not care which provider produced the text.
 */
async function* openRouterDeltas(opts: {
  key: string;
  base: string;
  model: string;
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<Delta> {
  const messages = [
    { role: 'system', content: [{ type: 'text', text: opts.system }] },
    ...opts.messages.map((m) => {
      const content: any[] = [];
      if (m.content && m.content.trim()) content.push({ type: 'text', text: m.content });
      for (const img of m.images || []) {
        if (parseDataUrl(img)) content.push({ type: 'image_url', image_url: { url: img } });
      }
      if (!content.length) content.push({ type: 'text', text: ' ' });
      return { role: m.role === 'assistant' ? 'assistant' : 'user', content };
    }),
  ];

  const res = await fetch(`${opts.base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.key}`,
      'HTTP-Referer': 'https://modaai-delta.vercel.app',
      'X-Title': 'RekoAi',
    },
    body: JSON.stringify({
      model: opts.model,
      messages,
      max_tokens: opts.maxTokens,
      temperature: 0.6,
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal: opts.signal,
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw taggedError(res.status, body);
  }

  yield { model: 'fallback' };

  let usageTotal = 0;
  let finish = '';
  for await (const payload of sseLines(res.body)) {
    let data: any;
    try {
      data = JSON.parse(payload);
    } catch {
      continue;
    }
    if (data?.error) {
      throw taggedError(Number(data.error?.code) || 502, JSON.stringify(data.error).slice(0, 200));
    }
    const choice = data?.choices?.[0];
    const delta = choice?.delta;
    const text =
      typeof delta?.content === 'string'
        ? delta.content
        : Array.isArray(delta?.content)
          ? delta.content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
          : '';
    if (text) yield { text };
    if (typeof choice?.finish_reason === 'string' && choice.finish_reason) finish = choice.finish_reason;
    const total = data?.usage?.total_tokens;
    if (typeof total === 'number' && total > 0) usageTotal = total;
  }

  if (usageTotal) yield { usage: { total: usageTotal } };
  if (finish) yield { finishReason: finish };
}

const DEMO_TEXT = [

  'الاشتقاق هو معدل التغير اللحظي، يعني إزاي الكمية بتتغير في لحظة معينة. ',
  '\n\n**الفكرة ببساطة**\n- لو y = x²، فسرعة التغير مش ثابتة.\n- المشتقة بتقولك ميل المماس عند أي نقطة.\n\n',
  '**الخطوات**\n1. اكتب الدالة.\n2. طبّق القاعدة: d/dx (xⁿ) = n·xⁿ⁻¹.\n3. بسّط الناتج.\n\n',
  '**مثال محلول**\nلو f(x) = 3x² + 2x، يبقى f′(x) = 6x + 2.\n\n',
  '**خلاصة سريعة**\nالمشتقة = الميل، ولو الميل موجب الدالة بتزيد. ',
];

async function* demoDeltas(): AsyncGenerator<Delta> {
  const delay = Number(process.env.REKOAI_DEMO_DELAY || 220);
  for (const chunk of DEMO_TEXT) {
    await new Promise((r) => setTimeout(r, delay));
    yield { text: chunk };
  }
  yield { finishReason: 'STOP' };
}

export type Delta = {
  text?: string;
  /** Set once, before the first token, when the free fallback served the answer. */
  via?: 'fallback';
  /** Which model is being tried, so the app can show progress while it waits. */
  model?: string;
  finishReason?: string;
  /** What the model says this request cost, input and output together. */
  usage?: { total: number };
};

/**
 * The single place an answer is produced. Used by the background job runner,
 * which writes each delta to the job store so the answer keeps going even when
 * the browser that asked for it is gone.
 */
/**
 * Starts the answer on Gemini and, if no word has arrived after a few seconds,
 * starts the same request on the free fallback in parallel. Whichever produces
 * text first wins and the other is cancelled, so only one answer is written and
 * only one is charged.
 */
async function* hedgedDeltas(
  makePrimary: (signal: AbortSignal) => AsyncGenerator<Delta>,
  makeFallback: (signal: AbortSignal) => AsyncGenerator<Delta>,
  hedgeMs = 5_000,
): AsyncGenerator<Delta> {
  type Item = { text?: string; model?: string; usage?: number; finish?: string; error?: any; done?: boolean; from: 'p' | 'f' };
  const queue: Item[] = [];
  let wake: (() => void) | null = null;
  const push = (item: Item) => {
    queue.push(item);
    const w = wake;
    wake = null;
    if (w) w();
  };

  const primaryCtrl = new AbortController();
  const fallbackCtrl = new AbortController();
  let winner: 'p' | 'f' | null = null;
  let fallbackStarted = false;
  let announcedFallback = false;

  const pump = async (gen: AsyncGenerator<Delta>, from: 'p' | 'f') => {
    try {
      for await (const d of gen) {
        push({
          text: d.text,
          model: d.model,
          usage: d.usage?.total,
          finish: d.finishReason,
          from,
        });
      }
    } catch (err) {
      push({ error: err, from });
    }
    push({ done: true, from });
  };

  void pump(makePrimary(primaryCtrl.signal), 'p');

  const timer = setTimeout(() => {
    if (winner) return;
    fallbackStarted = true;
    void pump(makeFallback(fallbackCtrl.signal), 'f');
  }, hedgeMs);

  let finished = false;
  while (!finished) {
    if (!queue.length) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      continue;
    }
    const item = queue.shift()!;

    if (item.text) {
      if (!winner) {
        winner = item.from;
        clearTimeout(timer);
        if (winner === 'f') {
          primaryCtrl.abort();
          fallbackStarted = true;
        } else if (fallbackStarted) {
          fallbackCtrl.abort();
        }
      }
      if (item.from !== winner) continue;
      if (winner === 'f' && !announcedFallback) {
        announcedFallback = true;
        yield { via: 'fallback' };
      }
      yield { text: item.text };
      continue;
    }

    if (item.from !== winner && winner) continue;

    if (item.model) {
      if (item.from === 'f' && !announcedFallback) {
        announcedFallback = true;
        yield { via: 'fallback' };
      }
      yield { model: item.from === 'f' ? 'fallback' : item.model };
      continue;
    }
    if (typeof item.usage === 'number') {
      yield { usage: { total: item.usage } };
      continue;
    }
    if (item.finish) {
      yield { finishReason: item.finish };
      continue;
    }
    if (item.error && !winner) {
      clearTimeout(timer);
      throw item.error;
    }
    if (item.done) {
      if (!winner && !fallbackStarted) {
        fallbackStarted = true;
        void pump(makeFallback(fallbackCtrl.signal), 'f');
        continue;
      }
      if (winner === item.from) {
        clearTimeout(timer);
        finished = true;
      }
    }
  }
  clearTimeout(timer);
}

export async function* answerDeltas(opts: {
  system: string;
  messages: ChatMsg[];
  maxTokens?: number;
  signal?: AbortSignal;
  speedFirst?: boolean;
  prefer?: 'lite' | 'best' | null;
  deadline?: number;
  /** Set false to stay on the Gemini path only. */
  allowFallback?: boolean;
}): AsyncGenerator<Delta> {
  const maxTokens = opts.maxTokens || 3600;

  if (process.env.REKOAI_DEMO_STREAM === '1') {
    yield* demoDeltas();
    return;
  }

  const fallback = opts.allowFallback === false ? null : fallbackConfig();
  const resolved = await resolveModels({ speedFirst: opts.speedFirst, prefer: opts.prefer });

  let primary: AsyncGenerator<Delta> | null = null;
  let primaryError: any = null;

  if (!resolved.provider) {
    primaryError = new Error(
      'مفيش مفتاح للموديل على السيرفر. ضيف GEMINI_API_KEY في إعدادات Vercel (Settings ← Environment Variables) واعمل Redeploy.',
    );
  } else if (!resolved.models.length) {
    primaryError = new Error(resolved.error || 'مش لاقي موديل متاح للمفتاح ده دلوقتي.');
  } else {
    primary =
      resolved.provider === 'gemini'
        ? geminiDeltas({
            key: geminiKey()?.value || '',
            models: resolved.models,
            system: opts.system,
            messages: opts.messages,
            maxTokens,
            signal: opts.signal,
            deadline: opts.deadline,
          })
        : anthropicDeltas({
            key: anthropicKey()?.value || '',
            models: resolved.models,
            system: opts.system,
            messages: opts.messages,
            maxTokens,
            signal: opts.signal,
          });
  }

  // With a fallback configured the two providers race from the start: Gemini
  // first, the fallback only if Gemini is still silent a few seconds later.
  if (primary && fallback) {
    const gen = hedgedDeltas(
      (signal) =>
        resolved.provider === 'gemini'
          ? geminiDeltas({
              key: geminiKey()?.value || '',
              models: resolved.models,
              system: opts.system,
              messages: opts.messages,
              maxTokens,
              signal,
              deadline: opts.deadline,
            })
          : anthropicDeltas({
              key: anthropicKey()?.value || '',
              models: resolved.models,
              system: opts.system,
              messages: opts.messages,
              maxTokens,
              signal,
            }),
      (signal) =>
        openRouterDeltas({
          key: fallback.key,
          base: fallback.base,
          model: fallback.model,
          system: opts.system,
          messages: opts.messages,
          maxTokens,
          signal,
        }),
    );
    for await (const delta of gen) yield delta;
    return;
  }

  let produced = false;
  if (primary) {
    try {
      for await (const delta of primary) {
        if (delta.text) produced = true;
        yield delta;
      }
    } catch (err) {
      // Never swap providers in the middle of an answer.
      if (produced) throw err;
      primaryError = err;
    }
  }

  if (produced) return;

  // Gemini could not start the answer: the free fallback takes this one over,
  // and only for the failures that mean "busy or out of quota".
  if (fallback && fallbackWorthy(primaryError)) {
    let fallbackProduced = false;
    try {
      yield { via: 'fallback' };
      for await (const delta of openRouterDeltas({
        key: fallback.key,
        base: fallback.base,
        model: fallback.model,
        system: opts.system,
        messages: opts.messages,
        maxTokens,
        signal: opts.signal,
      })) {
        if (delta.text) fallbackProduced = true;
        yield delta;
      }
    } catch {
      // The fallback failed too: report the original reason, not a second one.
    }
    if (fallbackProduced) return;
  }

  if (primaryError) throw primaryError;
  throw new Error('الموديل رجع رد فاضي. جرّب تسأل تاني أو تقصّر السؤال.');
}

export function readableError(err: any): string {
  const name = String(err?.name || '');
  if (name === 'TimeoutError' || name === 'AbortError') {
    return 'الرد خد وقت أطول من المسموح. جرّب سؤال أقصر أو استنى شوية وجرّب تاني.';
  }
  return String(err?.message || err || 'خطأ غير معروف').slice(0, 300);
}

/** One tiny live call, used by /api/health so a screenshot names the real problem. */
export async function probe(): Promise<Record<string, unknown>> {
  const resolved = await resolveModels();
  if (!resolved.provider) {
    const f = fallbackConfig();
    if (!f) return { ok: false, reason: 'no-key', message: 'مفيش أي مفتاح موديل في متغيرات البيئة.' };
    try {
      const res = await fetch(`${f.base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${f.key}` },
        body: JSON.stringify({ model: f.model, max_tokens: 12, messages: [{ role: 'user', content: 'اكتب: تمام' }] }),
      });
      const body = await res.text();
      if (res.ok) {
        let reply = '';
        try {
          reply = JSON.parse(body)?.choices?.[0]?.message?.content || '';
        } catch {
          /* ignore */
        }
        return { ok: true, provider: 'fallback', model: f.model, reply: String(reply).trim().slice(0, 40) };
      }
      return {
        ok: false,
        reason: 'provider-error',
        provider: 'fallback',
        model: f.model,
        message: describeError(res.status, body),
        raw: body.slice(0, 160),
      };
    } catch (err: any) {
      return {
        ok: false,
        reason: 'provider-error',
        provider: 'fallback',
        message: String(err?.message || err).slice(0, 160),
      };
    }
  }
  if (!resolved.models.length) {
    return { ok: false, reason: 'no-models', message: resolved.error || 'مفيش موديل متاح.' };
  }

  const attempts: Array<Record<string, unknown>> = [];
  for (const model of resolved.models.slice(0, 4)) {
    try {
      if (resolved.provider === 'gemini') {
        const res = await geminiCall({
          key: geminiKey()?.value || '',
          model,
          system: 'رد بكلمة واحدة بس.',
          messages: [{ role: 'user', content: 'اكتب: تمام' }],
          maxTokens: 12,
          stream: false,
        });
        const body = await res.text();
        if (res.ok) {
          let text = '';
          try {
            text = JSON.parse(body)?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          } catch {
            /* ignore */
          }
          return { ok: true, model, reply: text.trim().slice(0, 40), attempts };
        }
        attempts.push({ model, status: res.status, message: describeError(res.status, body), raw: body.slice(0, 160) });
        if (res.status === 401 || res.status === 403 || /api key not valid|api_key_invalid/i.test(body)) break;
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': anthropicKey()?.value || '',
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({ model, max_tokens: 12, messages: [{ role: 'user', content: 'اكتب: تمام' }] }),
        });
        const body = await res.text();
        if (res.ok) {
          let text = '';
          try {
            text = JSON.parse(body)?.content?.[0]?.text || '';
          } catch {
            /* ignore */
          }
          return { ok: true, model, reply: text.trim().slice(0, 40), attempts };
        }
        attempts.push({ model, status: res.status, message: describeError(res.status, body), raw: body.slice(0, 160) });
        if (res.status === 401 || res.status === 403) break;
      }
    } catch (err: any) {
      attempts.push({ model, status: 0, message: `مش قادر أوصل لخدمة الموديل: ${String(err?.message || err).slice(0, 120)}` });
    }
  }

  const first = attempts[0] || {};
  return { ok: false, reason: 'provider-error', message: first.message || 'الموديل مش راضي يرد.', attempts };
}

export function modelReport(resolved: Resolution) {
  return {
    discovered: resolved.discovered.slice(0, 20),
    discoveredCount: resolved.discovered.length,
    chosen: resolved.models[0] || null,
    order: resolved.models.slice(0, 6),
    preferred: resolved.preferred,
    preferredUsable: resolved.preferredUsable,
    coolingDown: Array.from(coolDown.keys()),
  };
}
