/**
 * What the signup screen collects: name, age and school year, plus the device's
 * own id.
 *
 * They live on this device only, next to the conversations: localStorage, the
 * same place the app already keeps per-phone state. They are deliberately NOT
 * part of the session cookie and never travel to /api/invite except for the id,
 * which the server signs into the session so the three invite links can belong
 * to a person. Nothing here can let a browser past the invite check; the signed
 * session set by the server is still the only way in.
 */
import { LEVELS, TRACKS } from './curriculum';

export type Profile = {
  name: string;
  age: number | null;
  levelId: string | null;
  trackId: string | null;
  /** The id the three invite links belong to. Minted on this device. */
  userId: string;
  at: number;
};

export const PROFILE_KEY = 'rekoai.profile.v1';
/** Must match the prefs key the app itself reads (components/App.tsx). */
export const PREFS_KEY = 'rekoai.prefs.v1';

const isLevel = (id: unknown) => typeof id === 'string' && LEVELS.some((level) => level.id === id);
const isTrack = (id: unknown) => typeof id === 'string' && TRACKS.some((track) => track.id === id);
const isId = (id: unknown) => typeof id === 'string' && /^[a-z0-9]{8,40}$/.test(id);

/** A random device id: 16 hex characters, unique enough and easy to store. */
export function makeUserId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    }
  } catch {
    /* fall through */
  }
  let out = '';
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 16; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

export function readProfile(): Profile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed: any = JSON.parse(raw);
    const name = typeof parsed?.name === 'string' ? parsed.name.trim().slice(0, 40) : '';
    const rawAge = Number(parsed?.age);
    const age = Number.isFinite(rawAge) && rawAge > 0 ? Math.round(rawAge) : null;
    const levelId = isLevel(parsed?.levelId) ? parsed.levelId : null;
    const trackId = isTrack(parsed?.trackId) ? parsed.trackId : null;
    const userId = isId(parsed?.userId) ? parsed.userId : '';
    if (!name && !age && !levelId && !userId) return null;
    return { name, age, levelId, trackId, userId, at: Number(parsed?.at) || Date.now() };
  } catch {
    return null;
  }
}

export function writeProfile(next: {
  name: string;
  age: number | null;
  levelId: string | null;
  trackId: string | null;
  userId?: string | null;
}): Profile {
  const previous = readProfile();
  const userId = isId(next.userId) ? String(next.userId) : previous?.userId || makeUserId();
  const value: Profile = {
    name: (next.name || '').trim().slice(0, 40),
    age: Number.isFinite(Number(next.age)) && Number(next.age) > 0 ? Math.round(Number(next.age)) : null,
    levelId: isLevel(next.levelId) ? next.levelId : null,
    trackId: isTrack(next.trackId) ? next.trackId : null,
    userId,
    at: Date.now(),
  };
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(value));
  } catch {
    /* private mode or a full disk: the greeting just stays generic */
  }
  return value;
}

/**
 * Puts the chosen school year where the app keeps the level, so the curriculum
 * and the answers follow it. Everything else already in prefs is kept.
 */
export function applyLevel(levelId: string, trackId: string | null): void {
  if (!isLevel(levelId)) return;
  let current: any = {};
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) current = JSON.parse(raw) || {};
  } catch {
    current = {};
  }
  const next = {
    ...current,
    levelId,
    trackId: isTrack(trackId) ? trackId : null,
    mode: current?.mode === 'coding' ? 'coding' : 'study',
  };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* nothing to save; the app falls back to its default level */
  }
}
