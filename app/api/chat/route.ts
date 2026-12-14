import { cookies } from 'next/headers';
import { COOKIE_NAME, verifySession } from '@/lib/auth';
import { buildSystemPrompt, sliceDoc, trimHistory, type ChatMsg, type Mode } from '@/lib/prompts';
import { streamAnswer } from '@/lib/ai';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MODES: Mode[] = ['chat', 'summary', 'quiz', 'plan'];

export async function POST(req: Request) {
  const jar = await cookies();
  if (!verifySession(jar.get(COOKIE_NAME)?.value)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'bad request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rawMessages: ChatMsg[] = Array.isArray(payload?.messages)
    ? payload.messages
        .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m: any) => ({ role: m.role, content: m.content }))
    : [];

  const messages = trimHistory(rawMessages, 8);
  if (!messages.length) {
    return new Response(JSON.stringify({ error: 'no messages' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const mode: Mode = MODES.includes(payload?.mode) ? payload.mode : 'chat';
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

  const stream = streamAnswer({
    system,
    messages,
    maxTokens: mode === 'chat' ? 2400 : 3200,
    signal: req.signal,
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
