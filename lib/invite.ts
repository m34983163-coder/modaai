export type CodeSpec = { code: string; unlimited: boolean; aliases?: string[] };

const SPECS: CodeSpec[] = [
  { code: 'ahmedmote', unlimited: false, aliases: ['ahmedmote'] },
  { code: 'esam', unlimited: false },
  { code: 'hasan', unlimited: false },
  { code: 'yaser', unlimited: true, aliases: ['yasser'] },
];

function norm(value: string): string {
  return (value || '').trim().toLowerCase().replace(/[\s_\-.'"]+/g, '');
}

export function findSpec(input: string): CodeSpec | null {
  const n = norm(input);
  if (!n) return null;
  for (const spec of SPECS) {
    if (n === norm(spec.code)) return spec;
    if (spec.aliases && spec.aliases.some((a) => norm(a) === n)) return spec;
  }
  return null;
}

function kv(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function singleUseIsStored(): boolean {
  return !!kv();
}

const memory = new Map<string, number>();

export type ClaimResult = 'ok' | 'used';

export async function claimCode(spec: CodeSpec): Promise<ClaimResult> {
  if (spec.unlimited) return 'ok';
  const key = `rekoai:invite:${spec.code}`;
  const store = kv();
  if (store) {
    try {
      const res = await fetch(`${store.url}/set/${encodeURIComponent(key)}/1?nx=true`, {
        headers: { Authorization: `Bearer ${store.token}` },
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && (data?.result === 'OK' || data?.result === 1)) return 'ok';
      if (res.ok) return 'used';
    } catch {
      // fall through to the in-memory guard
    }
  }
  if (memory.has(key)) return 'used';
  memory.set(key, Date.now());
  return 'ok';
}
