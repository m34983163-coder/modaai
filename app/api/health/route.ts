import { configSummary, modelReport, probe, resolveModels } from '@/lib/ai';
import { singleUseIsStored } from '@/lib/invite';
import { JOB_BUDGET_MS } from '@/lib/jobs';
import { APP_VERSION } from '@/lib/version';
import { JOB_TTL_SECONDS, jobsArePersistent } from '@/lib/store';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

/**
 * Open /api/health on the deployed site to see how the model is chosen:
 * which key variable exists, which models the key can actually use, which one
 * was picked, and the result of one tiny live call. Names only, never secrets.
 */
export async function GET() {
  const started = Date.now();
  const config = configSummary();
  let models: Record<string, unknown> = {};
  let live: Record<string, unknown>;

  // This page is used to check a deploy, so it must answer fast: the live model
  // call is capped at three seconds and skipped entirely after that.
  const check = async () => {
    const resolved = await resolveModels();
    const report = {
      ...modelReport(resolved),
      preferredIgnored: !!resolved.preferred && !resolved.preferredUsable,
      discoveryError: resolved.error,
    };
    return { models: report, live: await probe() };
  };

  try {
    const result = (await Promise.race([
      check(),
      new Promise((resolve) =>
        setTimeout(
          () =>
            resolve({
              models: { skipped: true },
              live: {
                ok: false,
                reason: 'slow',
                message: 'الفحص الحي للموديل خد أكتر من ٣ ثواني فاتخطى، عشان الصفحة تفتح بسرعة.',
              },
            }),
          3_000,
        ),
      ),
    ])) as { models: Record<string, unknown>; live: Record<string, unknown> };
    models = result.models;
    live = result.live;
  } catch (err: any) {
    live = { ok: false, reason: 'crash', message: String(err?.message || err).slice(0, 200) };
  }
  return Response.json(
    {
      app: 'RekoAi',
      version: APP_VERSION,
      ok: (live as any)?.ok === true,
      invites: {
        singleUseStored: singleUseIsStored(),
        note: singleUseIsStored()
          ? 'الرموز مرة واحدة بتتسجل في Upstash/Vercel KV.'
          : 'الرموز مرة واحدة مضمونة على السيرفر الشغال بس. ضيف KV_REST_API_URL و KV_REST_API_TOKEN عشان تبقى مضمونة دايمًا.',
      },
      jobs: {
        persistent: jobsArePersistent(),
        budgetSeconds: Math.round(JOB_BUDGET_MS / 1000),
        ttlHours: Math.round(JOB_TTL_SECONDS / 3600),
        note: jobsArePersistent()
          ? 'الرد بيكمل في الخلفية وبيتحفظ في Upstash، فلو قفلت الموقع ورجعت هتلاقيه كمّل.'
          : 'الرد بيكمل في الخلفية على السيرفر الشغال بس. ضيف KV_REST_API_URL و KV_REST_API_TOKEN عشان يكمل بعد أي إعادة تشغيل.',
      },
      config,
      models,
      live,
      ms: Date.now() - started,
      time: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
