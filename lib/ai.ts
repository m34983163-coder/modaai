import type { ChatMsg } from './prompts';

const enc = new TextEncoder();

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

export function preferredModel(): string | null {
  const raw = (process.env.AI_MODEL || process.env.GEMINI_MODEL || process.env.MODEL_NAME || '').trim();
  return raw || null;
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
export async function resolveModels(opts?: { speedFirst?: boolean }): Promise<Resolution> {
  const speedFirst = !!opts?.speedFirst;
  const preferred = preferredModel();
  const g = geminiKey();
  const a = anthropicKey();

  if (g) {
    const found = await discoverModels();
    const now = Date.now();
    const usable = found.models.filter((m) => (coolDown.get(m) || 0) < now);
    const discovered = found.models;

    if (!discovered.length) {
      return {
        provider: 'gemini',
        models: preferred ? [preferred] : [],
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
    // Ordinary chat goes to the lightest model first; long-form work keeps the
    // configured preference at the front.
    const ordered = speedFirst
      ? [...pool.filter((m) => /lite/i.test(m)), ...pool.filter((m) => !/lite/i.test(m))]
      : pool;
    const order: string[] = [];
    if (preferredUsable && !speedFirst && ordered.includes(preferred!)) order.push(preferred!);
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
  const preferred = preferredModel();
  return {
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

function line(obj: Record<string, unknown>): Uint8Array {
  return enc.encode(`${JSON.stringify(obj)}\n`);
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
  if (!res.ok && generationConfig.thinkingConfig) {
    const first = await res.text().catch(() => '');
    if (/thinking/i.test(first) || res.status === 400) {
      noThinking.add(opts.model);
      delete generationConfig.thinkingConfig;
      res = await send();
    }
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
}): AsyncGenerator<string> {
  const deadline = Date.now() + 44000;
  let lastStatus = 0;
  let lastError = '';
  let sawBusy = false;

  for (const model of opts.models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() > deadline) break;
      let res: Response;
      try {
        res = await geminiCall({ ...opts, model, stream: true });
      } catch (err: any) {
        if (String(err?.name) === 'AbortError' || String(err?.name) === 'TimeoutError') throw err;
        lastStatus = 0;
        lastError = String(err?.message || err);
        await sleep(400);
        continue;
      }

      if (res.ok && res.body) {
        let produced = false;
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
              throw new Error('الموديل رفض السؤال ده. جرّب تعيد صياغته.');
            }
            const parts = data?.candidates?.[0]?.content?.parts;
            if (Array.isArray(parts)) {
              for (const p of parts) {
                if (typeof p?.text === 'string' && p.text) {
                  produced = true;
                  yield p.text;
                }
              }
            }
          }
        } catch (err: any) {
          streamError = err;
        }
        if (!streamError) return;
        if (produced) throw streamError;
        lastError = String(streamError?.message || streamError);
        lastStatus = 0;
        break; // nothing came out, try the next model
      }

      lastStatus = res.status;
      lastError = await res.text().catch(() => '');
      const busy = res.status === 503 || res.status === 429;
      if (busy) {
        sawBusy = true;
        coolDown.set(model, Date.now() + COOLDOWN_MS);
        if (attempt < 2) {
          await sleep(attempt === 0 ? 600 : 1500);
          continue;
        }
        coolDown.set(model, Date.now() + COOLDOWN_MS);
        break;
      }
      if (res.status === 404 || (res.status === 400 && /model/i.test(lastError))) break;
      throw new Error(describeError(res.status, lastError));
    }
  }

  if (sawBusy && !lastStatus) lastStatus = 503;
  throw new Error(describeError(lastStatus || 503, lastError));
}

async function* anthropicDeltas(opts: {
  key: string;
  models: string[];
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  let lastStatus = 0;
  let lastBody = '';

  for (const model of opts.models) {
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
      throw new Error(describeError(res.status, lastBody));
    }
    for await (const payload of sseLines(res.body)) {
      let data: any;
      try {
        data = JSON.parse(payload);
      } catch {
        continue;
      }
      if (data?.type === 'content_block_delta' && typeof data?.delta?.text === 'string') {
        yield data.delta.text;
      }
      if (data?.type === 'error') throw new Error(describeError(500, JSON.stringify(data)));
    }
    return;
  }
  throw new Error(describeError(lastStatus || 503, lastBody));
}

const DEMO_TEXT = [
  'الاشتقاق هو معدل التغير اللحظي، يعني إزاي الكمية بتتغير في لحظة معينة. ',
  '\n\n**الفكرة ببساطة**\n- لو y = x²، فسرعة التغير مش ثابتة.\n- المشتقة بتقولك ميل المماس عند أي نقطة.\n\n',
  '**الخطوات**\n1. اكتب الدالة.\n2. طبّق القاعدة: d/dx (xⁿ) = n·xⁿ⁻¹.\n3. بسّط الناتج.\n\n',
  '**مثال محلول**\nلو f(x) = 3x² + 2x، يبقى f′(x) = 6x + 2.\n\n',
  '**خلاصة سريعة**\nالمشتقة = الميل، ولو الميل موجب الدالة بتزيد. ',
];

async function* demoDeltas(): AsyncGenerator<string> {
  const delay = Number(process.env.REKOAI_DEMO_DELAY || 220);
  for (const chunk of DEMO_TEXT) {
    await new Promise((r) => setTimeout(r, delay));
    yield chunk;
  }
}

export function streamAnswer(opts: {
  system: string;
  messages: ChatMsg[];
  maxTokens?: number;
  signal?: AbortSignal;
  speedFirst?: boolean;
}): ReadableStream<Uint8Array> {
  const maxTokens = opts.maxTokens || 2600;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        try {
          controller.enqueue(line(obj));
        } catch {
          /* stream already closed */
        }
      };

      try {
        if (process.env.REKOAI_DEMO_STREAM === '1') {
          for await (const delta of demoDeltas()) send({ t: delta });
          send({ d: 1 });
          controller.close();
          return;
        }

        const resolved = await resolveModels({ speedFirst: opts.speedFirst });
        if (!resolved.provider) {
          send({ e: 'مفيش مفتاح للموديل على السيرفر. ضيف GEMINI_API_KEY في إعدادات Vercel (Settings ← Environment Variables) واعمل Redeploy.' });
          send({ d: 1 });
          controller.close();
          return;
        }
        if (!resolved.models.length) {
          send({ e: resolved.error || 'مش لاقي موديل متاح للمفتاح ده دلوقتي.' });
          send({ d: 1 });
          controller.close();
          return;
        }

        const generator =
          resolved.provider === 'gemini'
            ? geminiDeltas({
                key: geminiKey()?.value || '',
                models: resolved.models,
                system: opts.system,
                messages: opts.messages,
                maxTokens,
                signal: opts.signal,
              })
            : anthropicDeltas({
                key: anthropicKey()?.value || '',
                models: resolved.models,
                system: opts.system,
                messages: opts.messages,
                maxTokens,
                signal: opts.signal,
              });

        let produced = false;
        for await (const delta of generator) {
          produced = true;
          send({ t: delta });
        }
        if (!produced) send({ e: 'الموديل رجع رد فاضي. جرّب تسأل تاني أو تقصّر السؤال.' });
        send({ d: 1 });
      } catch (err: any) {
        const name = String(err?.name || '');
        const message =
          name === 'TimeoutError' || name === 'AbortError'
            ? 'الرد خد وقت أطول من المسموح. جرّب سؤال أقصر أو استنى شوية وجرّب تاني.'
            : String(err?.message || err || 'خطأ غير معروف');
        send({ e: message.slice(0, 300) });
        send({ d: 1 });
      } finally {
        try {
          controller.close();
        } catch {
          /* noop */
        }
      }
    },
  });
}

/** One tiny live call, used by /api/health so a screenshot names the real problem. */
export async function probe(): Promise<Record<string, unknown>> {
  const resolved = await resolveModels();
  if (!resolved.provider) {
    return { ok: false, reason: 'no-key', message: 'مفيش أي مفتاح موديل في متغيرات البيئة.' };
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
