import { configSummary, probe } from '@/lib/ai';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

/**
 * Open /api/health on the deployed site to see exactly why the chat is failing:
 * which key variables exist, which model was picked, and a live one-word test.
 * No secret values are returned, only variable names and lengths.
 */
export async function GET() {
  const started = Date.now();
  const config = configSummary();
  let live: Record<string, unknown>;
  try {
    live = await probe();
  } catch (err: any) {
    live = { ok: false, reason: 'crash', message: String(err?.message || err).slice(0, 200) };
  }
  return Response.json(
    {
      app: 'RekoAi',
      ok: live?.ok === true,
      config,
      live,
      ms: Date.now() - started,
      time: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
