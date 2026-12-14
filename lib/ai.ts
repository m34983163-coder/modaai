import type { ChatMsg } from './prompts';

const enc = new TextEncoder();

export type Provider = 'gemini' | 'anthropic';

export function resolveProvider(): { provider: Provider; model: string } | null {
  const raw = (process.env.AI_MODEL || '').trim();
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const looksClaude = /claude/i.test(raw);
  const looksGemini = /gemini/i.test(raw);

  if (looksClaude && anthropicKey) return { provider: 'anthropic', model: raw };
  if (looksGemini && geminiKey) return { provider: 'gemini', model: raw };
  // A model name that does not match the provider we have a key for would fail
  // every request, so fall back to that provider's fast default instead.
  if (geminiKey) return { provider: 'gemini', model: 'gemini-2.5-flash' };
  if (anthropicKey) return { provider: 'anthropic', model: 'claude-3-5-haiku-latest' };
  return null;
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

async function* geminiDeltas(opts: {
  key: string;
  model: string;
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const contents = opts.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const generationConfig: Record<string, unknown> = {
    temperature: 0.6,
    topP: 0.95,
    maxOutputTokens: opts.maxTokens,
  };
  const fast = /flash/i.test(opts.model);
  if (fast) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig,
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    opts.model,
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.key)}`;

  const send = () =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    });

  let res = await send();
  if (!res.ok) {
    const first = await res.text().catch(() => '');
    if (generationConfig.thinkingConfig) {
      delete generationConfig.thinkingConfig;
      res = await send();
      if (!res.ok) {
        const second = await res.text().catch(() => '');
        throw new Error(`gemini ${res.status}: ${(second || first).slice(0, 300)}`);
      }
    } else {
      throw new Error(`gemini ${res.status}: ${first.slice(0, 300)}`);
    }
  }
  if (!res.body) throw new Error('gemini: empty body');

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
    const blockReason = data?.promptFeedback?.blockReason;
    if (blockReason) throw new Error(`gemini blocked: ${blockReason}`);
  }
}

async function* anthropicDeltas(opts: {
  key: string;
  model: string;
  system: string;
  messages: ChatMsg[];
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': opts.key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: opts.maxTokens,
      temperature: 0.6,
      system: opts.system,
      stream: true,
      messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
    }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`anthropic ${res.status}: ${text.slice(0, 300)}`);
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
    if (data?.type === 'error') throw new Error(data?.error?.message || 'anthropic error');
  }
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

        const resolved = resolveProvider();
        if (!resolved) {
          send({ e: 'مفيش مفتاح موديل متظبط على السيرفر. ضيف GEMINI_API_KEY في إعدادات Vercel.' });
          send({ d: 1 });
          controller.close();
          return;
        }

        const generator =
          resolved.provider === 'gemini'
            ? geminiDeltas({
                key:
                  process.env.GEMINI_API_KEY ||
                  process.env.GOOGLE_API_KEY ||
                  process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
                  '',
                model: resolved.model,
                system: opts.system,
                messages: opts.messages,
                maxTokens,
                signal: opts.signal,
              })
            : anthropicDeltas({
                key: process.env.ANTHROPIC_API_KEY || '',
                model: resolved.model,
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
        if (!produced) send({ e: 'الرد رجع فاضي. جرّب تسأل تاني أو قصّر السؤال.' });
        send({ d: 1 });
      } catch (err: any) {
        const message = String(err?.message || err || 'unknown error');
        send({ e: `حصلت مشكلة في الرد: ${message.slice(0, 240)}` });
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
