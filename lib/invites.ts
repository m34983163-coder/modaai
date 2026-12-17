/**
 * Invite links.
 *
 * Every person who is inside the app gets three single-use links. The invite
 * belongs to a user id minted at signup and carried in the signed session, so
 * the three are enforced on the server: a slot is claimed with SET NX, the code
 * is claimed with SET NX, and there are only three slots per id.
 *
 * The static codes from before (yaser12, esam13, mote14, hasan15 once each,
 * menna11 unlimited) are untouched: they are looked up first in lib/invite.ts.
 *
 * Without KV configured the same three slots live in this instance's memory, so
 * the feature works on one server but does not survive a restart — the settings
 * card says so, exactly like the existing single-use note.
 */
import { kvConfig, kvPipeline, kvReady } from './kv';

export const INVITES_PER_USER = 3;
/** Unambiguous characters: no o/0, l/1/i. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export type InviteSlot = {
  slot: number;
  code: string | null;
  createdAt: number | null;
  usedAt: number | null;
};

const slotKey = (userId: string, slot: number) => `rekoai:u:${userId}:inv:${slot}`;
const codeKey = (code: string) => `rekoai:code:${code}`;
const usedKey = (code: string) => `rekoai:used:${code}`;

/** A device id: lowercase letters and digits, 8–40 of them. */
export function normalizeUserId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  return /^[a-z0-9]{8,40}$/.test(clean) ? clean : null;
}

export function makeCode(): string {
  let out = 'd';
  for (let i = 0; i < 9; i += 1) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

export function invitesAreStored(): boolean {
  return kvReady();
}

// In-memory mirror for a server without KV: one process, no persistence.
const memSlots = new Map<string, { code: string; createdAt: number }>();
const memCodes = new Map<string, { userId: string; slot: number; createdAt: number }>();
const memUsed = new Map<string, number>();

/** The three slots of one user, newest state first is not implied: order is 1..3. */
export async function listInvites(userId: string): Promise<InviteSlot[]> {
  const slots: InviteSlot[] = [];
  const cfg = kvConfig();

  if (cfg) {
    try {
      const reads = [1, 2, 3].map((slot) => ['GET', slotKey(userId, slot)]);
      const codes = await kvPipeline(cfg, reads);
      const found: { slot: number; code: string }[] = [];
      for (let i = 0; i < 3; i += 1) {
        const code = typeof codes[i] === 'string' ? codes[i] : null;
        if (code) found.push({ slot: i + 1, code });
      }
      const used = found.length
        ? await kvPipeline(
            cfg,
            found.map((item) => ['GET', usedKey(item.code)]),
          )
        : [];
      for (let i = 0; i < 3; i += 1) {
        const hit = found.find((item) => item.slot === i + 1);
        if (!hit) {
          slots.push({ slot: i + 1, code: null, createdAt: null, usedAt: null });
          continue;
        }
        const at = Number(used[found.indexOf(hit)]);
        slots.push({ slot: i + 1, code: hit.code, createdAt: null, usedAt: Number.isFinite(at) && at > 0 ? at : null });
      }
      return slots;
    } catch {
      /* fall through to memory so the card still renders */
    }
  }

  for (let slot = 1; slot <= INVITES_PER_USER; slot += 1) {
    const hit = memSlots.get(`${userId}:${slot}`);
    if (!hit) {
      slots.push({ slot, code: null, createdAt: null, usedAt: null });
      continue;
    }
    const usedAt = memUsed.get(hit.code) ?? null;
    slots.push({ slot, code: hit.code, createdAt: hit.createdAt, usedAt });
  }
  return slots;
}

export type CreateResult =
  | { ok: true; invite: InviteSlot; remaining: number; reason?: undefined }
  | { ok: false; reason: 'limit' | 'unavailable' };

/** Claims one of the three slots. A fourth call has no free slot left. */
export async function createInvite(userId: string): Promise<CreateResult> {
  const cfg = kvConfig();

  if (cfg) {
    try {
      for (let slot = 1; slot <= INVITES_PER_USER; slot += 1) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const code = makeCode();
          const [taken] = await kvPipeline(cfg, [['SET', slotKey(userId, slot), code, 'NX']]);
          if (taken !== 'OK') break; // this slot is already used: next slot
          const [registered] = await kvPipeline(cfg, [
            ['SET', codeKey(code), `${userId}|${slot}|${Date.now()}`, 'NX'],
          ]);
          if (registered === 'OK') {
            const invites = await listInvites(userId);
            // What is left to hand out: untouched slots plus codes nobody used yet.
            const remaining = INVITES_PER_USER - invites.filter((item) => item.usedAt).length;
            return { ok: true, invite: { slot, code, createdAt: Date.now(), usedAt: null }, remaining };
          }
          // The code collided with an existing one: release the slot and retry.
          await kvPipeline(cfg, [['DEL', slotKey(userId, slot)]]).catch(() => {});
        }
      }
      return { ok: false, reason: 'limit' };
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
  }

  for (let slot = 1; slot <= INVITES_PER_USER; slot += 1) {
    if (memSlots.has(`${userId}:${slot}`)) continue;
    const code = makeCode();
    const createdAt = Date.now();
    memSlots.set(`${userId}:${slot}`, { code, createdAt });
    memCodes.set(code, { userId, slot, createdAt });
    const invites = await listInvites(userId);
    const remaining = INVITES_PER_USER - invites.filter((item) => item.usedAt).length;
    return { ok: true, invite: { slot, code, createdAt, usedAt: null }, remaining };
  }
  return { ok: false, reason: 'limit' };
}

/** First use wins; a second person with the same link is told it was used. */
export async function claimDynamicInvite(code: string): Promise<'ok' | 'used' | 'unknown'> {
  const clean = (code || '').trim().toLowerCase();
  if (!clean) return 'unknown';
  const cfg = kvConfig();

  if (cfg) {
    try {
      const [owner] = await kvPipeline(cfg, [['GET', codeKey(clean)]]);
      if (typeof owner !== 'string' || !owner) return 'unknown';
      const [claimed] = await kvPipeline(cfg, [['SET', usedKey(clean), String(Date.now()), 'NX']]);
      return claimed === 'OK' ? 'ok' : 'used';
    } catch {
      return 'unknown';
    }
  }

  if (!memCodes.has(clean)) return 'unknown';
  if (memUsed.has(clean)) return 'used';
  memUsed.set(clean, Date.now());
  return 'ok';
}

/** Which user and slot a code belongs to, when it is a dynamic invite. */
export async function inviteOwner(code: string): Promise<{ userId: string; slot: number } | null> {
  const clean = (code || '').trim().toLowerCase();
  if (!clean) return null;
  const cfg = kvConfig();
  if (cfg) {
    try {
      const [owner] = await kvPipeline(cfg, [['GET', codeKey(clean)]]);
      if (typeof owner !== 'string' || !owner) return null;
      const [userId, slot] = owner.split('|');
      return userId && slot ? { userId, slot: Number(slot) } : null;
    } catch {
      return null;
    }
  }
  const hit = memCodes.get(clean);
  return hit ? { userId: hit.userId, slot: hit.slot } : null;
}
