import { kvConfig, kvPipeline, kvReady } from './kv';

export type CodeSpec = { code: string; unlimited: boolean; aliases?: string[] };

const SPECS: CodeSpec[] = [
  { code: 'yaser12', unlimited: false },
  { code: 'esam13', unlimited: false },
  { code: 'mote14', unlimited: false },
  { code: 'hasan15', unlimited: false },
  { code: 'menna11', unlimited: true },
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

export function singleUseIsStored(): boolean {
  return kvReady();
}

const memory = new Map<string, number>();

export type ClaimResult = 'ok' | 'used';

export async function claimCode(spec: CodeSpec): Promise<ClaimResult> {
  if (spec.unlimited) return 'ok';
  const key = `rekoai:invite:${spec.code}`;
  const store = kvConfig();
  if (store) {
    try {
      // SET ... NX is atomic: the first claim wins, every later one sees "used".
      const [result] = await kvPipeline(store, [['SET', key, '1', 'NX']]);
      if (result === 'OK') return 'ok';
      if (result == null) return 'used';
    } catch {
      // fall through to the in-memory guard
    }
  }
  if (memory.has(key)) return 'used';
  memory.set(key, Date.now());
  return 'ok';
}
