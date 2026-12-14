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

const GEMINI_DEFAULT_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
const ANTHROPIC_DEFAULT_MODELS = ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'];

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

/** Ordered list of models to try: the configured one first, then safe defaults. */
export function modelCandidates(): { provider: Provider; models: string[] } | null {
  const raw = (process.env.AI_MODEL || process.env.GEMINI_MODEL || process.env.MODEL_NAME || '').trim();
  const g = geminiKey();
  const a = anthropicKey();
  const looksClaude = /claude/i.test(raw);
  const looksGemini = /gemini/i.test(raw);

  if (looksClaude && a) {
    return { provider: 'anthropic', models: [raw, ...ANTHROPIC_DEFAULT_MODELS.filter((m) => m !== raw)] };
  }
  if (looksGemini && g) {
    return { provider: 'gemini', models: [raw, ...GEMINI_DEFAULT_MODELS.filter((m) => m !== raw)] };
  }
  // A model name that matches no key we hold would fail every request, so fall
  // back to the provider we do have a key for.
  if (g) return { provider: 'gemini', models: GEMINI_DEFAULT_MODELS };
  if (a) return { provider: 'anthropic', models: ANTHROPIC_DEFAULT_MODELS };
  return null;
}

export function configSummary() {
  const g = geminiKey();
  const a = anthropicKey();
  return {
    geminiKeyVar: g ? g.name : null,
    geminiKeyLength: g ? g.value.length : 0,
    anthropicKeyVar: a ? a.name : null,
    anthropicKeyLength: a ? a.value.length : 0,
    aiModelVar: process.env.AI_MODEL ? 'AI_MODEL' : process.env.GEMINI_MODEL ? 'GEMINI_MODEL' : null,
    aiModelValue: (process.env.AI_MODEL || process.env.GEMINI_MODEL || '').trim() || null,
    provider: modelCandidates()?.provider ?? null,
    models: modelCandidates()?.models ?? [],
    node: process.version,
  };
}

/** Turns a provider error into a short Egyptian Arabic sentence naming the cause. */
export function describeError(status: number, body: string): string {
  const text = (body || '').toLowerCase();
  if (status === 401 || status === 403 || text.includes('api key not valid') || text.includes('api_key_invalid')) {
    return 'مفتاح الموديل مرفوض. اتأكد من قيمة GEMINI_API_KEY في إعدادات Vercel.';
  }
  if (status === 429 || text.includes('quota') || text.includes('rate limit')) {
    return 'الحصة المجانية للموديل خلصت أو فيه ضغط على المفتاح. استنى شوية أو غيّر المفتاح.';
  }
  if (status === 404 || text.includes('is not found') || text.includes('not supported for')) {
    return 'اسم الموديل مش موجود في الحساب ده. امسح AI_MODEL من إعدادات Vercel أو خليه gemini-2.5-flash.';
  }
  if (status === 400 && (text.includes('model') || text.includes('thinking'))) {
    return 'الموديل رفض الطلب. جرّب تحط AI_MODEL = gemini-2.5-flash.';
  }
  if (status === 503 || status === 500) {
    return 'خدمة الموديل واقعة دلوقتي. جرّب تاني بعد دقيقة.';
  }
  return `الموديل رفض الطلب (كود ${status}).`;
}

function line(obj: Record<string, unknown>): Uint8Array {
  return enc.encode(`${JSON.stringify(obj)}\n`);
}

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
  const contents = opts.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const generationConfig: Record<string, unknown> = {
    temperature: 0.6,
    topP: 0.95,
    maxOutputTokens: opts.maxTokens,
  };
  if (opts.stream && /flash/i.test(opts.model)) {
    // Thinking makes flash models slower with little gain for study answers.
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig,
  };

  const method = opts.stream ? 'streamGenerateContent' : 'generateContent';
  const query = opts.stream ? '?alt=sse&key=' : '?key=';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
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
    await res.text().catch(() => '');
    delete generationConfig.thinkingConfig;
    res = await send();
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
  let lastError = '';
  let lastStatus = 0;

  for (const model of opts.models) {
    const res = await geminiCall({ ...opts, model, stream: true });
    if (!res.ok) {
      lastStatus = res.status;
      lastError = await res.text().catch(() => '');
      // A rejected model name is worth retrying with the next candidate.
      const retriable = res.status === 404 || (res.status === 400 && /model/i.test(lastError));
      if (retriable) continue;
      throw new Error(describeError(res.status, lastError));
    }
    if (!res.body) throw new Error('مفيش رد من الموديل.');

    for await (const payload of sseLines(res.body)) {
      let data: any;
      try {
        data = JSON.parse(payload);
      } catch {
        continue;
      }
      const parts = data?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        for (const p of parts) {
          if (typeof p?.text === 'string' && p.text) yield p.text;
        }
      }
      const blocked = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;
      if (data?.promptFeedback?.blockReason) {
        throw new Error('الموديل رفض السؤال ده. جرّب تعيد صياغته.');
      }
      void blocked;
    }
    return;
  }

  throw new Error(describeError(lastStatus || 404, lastError));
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
        messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
      }),
      signal: opts.signal,
    });
    if (!res.ok || !res.body) {
      lastStatus = res.status;
      lastBody = await res.text().catch(() => '');
      if (res.status === 404 || (res.status === 400 && /model/i.test(lastBody))) continue;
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
  throw new Error(describeError(lastStatus || 404, lastBody));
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

        const resolved = modelCandidates();
        if (!resolved) {
          send({ e: 'مفيش مفتاح للموديل على السيرفر. ضيف GEMINI_API_KEY في إعدادات Vercel (Settings ← Environment Variables) واعمل Redeploy.' });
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
  const resolved = modelCandidates();
  if (!resolved) {
    return { ok: false, reason: 'no-key', message: 'مفيش أي مفتاح موديل في متغيرات البيئة.' };
  }
  const attempts: Array<Record<string, unknown>> = [];

  for (const model of resolved.models) {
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
        attempts.push({ model, status: res.status, message: describeError(res.status, body), raw: body.slice(0, 180) });
        if (res.status === 401 || res.status === 403 || /api key not valid|api_key_invalid/i.test(body)) break;
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': anthropicKey()?.value || '',
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 12,
            messages: [{ role: 'user', content: 'اكتب: تمام' }],
          }),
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
        attempts.push({ model, status: res.status, message: describeError(res.status, body), raw: body.slice(0, 180) });
        if (res.status === 401 || res.status === 403 || /api key not valid|api_key_invalid/i.test(body)) break;
      }
    } catch (err: any) {
      attempts.push({ model, status: 0, message: `مش قادر أوصل لخدمة الموديل: ${String(err?.message || err).slice(0, 120)}` });
    }
  }

  const first = attempts[0] || {};
  return { ok: false, reason: 'provider-error', message: first.message || 'الموديل مش راضي يرد.', attempts };
}
