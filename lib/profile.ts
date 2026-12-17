/**
 * What the signup screen collects: name, age and school year.
 *
 * They live on this device only, next to the conversations: localStorage, the
 * same place the app already keeps per-phone state. They are deliberately NOT
 * part of the session cookie and never travel to /api/invite, so nothing here
 * can let a browser past the invite check; the signed session set by the server
 * is still the only way in. The school year is the level the app already uses
 * for the curriculum, so it is written where the level normally lives.
 */
import { LEVELS, TRACKS } from './curriculum';

export type Profile = {
  name: string;
  age: number | null;
  levelId: string | null;
  trackId: string | null;
  at: number;
};

export const PROFILE_KEY = 'rekoai.profile.v1';
/** Must match the prefs key the app itself reads (components/App.tsx). */
export const PREFS_KEY = 'rekoai.prefs.v1';

const isLevel = (id: unknown) => typeof id === 'string' && LEVELS.some((level) => level.id === id);
const isTrack = (id: unknown) => typeof id === 'string' && TRACKS.some((track) => track.id === id);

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
    if (!name && !age && !levelId) return null;
    return { name, age, levelId, trackId, at: Number(parsed?.at) || Date.now() };
  } catch {
    return null;
  }
}

export function writeProfile(next: {
  name: string;
  age: number | null;
  levelId: string | null;
  trackId: string | null;
}): Profile {
  const value: Profile = {
    name: (next.name || '').trim().slice(0, 40),
    age: Number.isFinite(Number(next.age)) && Number(next.age) > 0 ? Math.round(Number(next.age)) : null,
    levelId: isLevel(next.levelId) ? next.levelId : null,
    trackId: isTrack(next.trackId) ? next.trackId : null,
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
