import type { ChatMessage, DocPayload } from "./types";

const KEY = "mudhakir.state.v2";
const MAX_BYTES = 3_500_000;

export type SavedState = {
  doc: { doc: DocPayload; label: string; name: string; size: number } | null;
  messages: ChatMessage[];
  level: string;
  track: string;
};

export function saveState(state: SavedState) {
  try {
    const raw = JSON.stringify(state);
    if (raw.length > MAX_BYTES) return;
    window.localStorage.setItem(KEY, raw);
  } catch {
    /* التخزين ممكن يكون مقفول أو مليان، مش مشكلة */
  }
}

export function loadState(): SavedState | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedState;
    if (!Array.isArray(parsed?.messages)) return null;
    const messages = parsed.messages.map((m) => ({ ...m, pending: false, streaming: false }));
    return {
      doc: parsed.doc?.doc ? parsed.doc : null,
      messages,
      level: typeof parsed.level === "string" ? parsed.level : "",
      track: typeof parsed.track === "string" ? parsed.track : "",
    };
  } catch {
    return null;
  }
}

export function clearState() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
