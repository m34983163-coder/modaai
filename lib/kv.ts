/**
 * One small Upstash / Vercel KV client over the REST API, shared by the invite
 * gate and the background-job store. Works with either pair of variable names
 * the marketplace integration can create.
 */

export type KvConfig = { url: string; token: string };

export function kvConfig(): KvConfig | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function kvReady(): boolean {
  return !!kvConfig();
}

type Command = (string | number)[];

/** Runs commands in one round trip. Throws when the store rejects the call. */
export async function kvPipeline(cfg: KvConfig, commands: Command[]): Promise<any[]> {
  if (!commands.length) return [];
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`kv ${res.status} ${text.slice(0, 120)}`);
  }
  const data: any = await res.json().catch(() => null);
  if (!Array.isArray(data)) throw new Error('kv: unexpected body');
  return data.map((entry: any) => (entry && typeof entry === 'object' ? entry.result : null));
}
