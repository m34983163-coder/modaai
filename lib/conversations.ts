import type { ChatMessage, DocPayload } from "./types";

export type LoadedDoc = { doc: DocPayload; label: string; name: string; size: number };

export type ChatConversation = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  level: string;
  track: string;
  doc: LoadedDoc | null;
  messages: ChatMessage[];
};

export type ConvMeta = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  hasDoc: boolean;
  docName: string;
  count: number;
};

const INDEX_KEY = "mudhakir.v3.index";
const CONV_PREFIX = "mudhakir.v3.conv.";
const LEGACY_KEY = "mudhakir.state.v2";
const MAX_ITEMS = 60;
const MAX_BYTES = 3_200_000;

export function newId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function titleFrom(messages: ChatMessage[], doc: LoadedDoc | null): string {
  const first = messages.find((m) => m.role === "user" && m.text.trim());
  const base = first?.text || doc?.name || "";
  const clean = base.replace(/\s+/g, " ").trim();
  if (!clean) return "محادثة جديدة";
  return clean.length > 52 ? `${clean.slice(0, 52)}…` : clean;
}

function readIndex(): ConvMeta[] {
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ConvMeta[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.id === "string");
  } catch {
    return [];
  }
}

function writeIndex(list: ConvMeta[]) {
  try {
    const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_ITEMS);
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(sorted));
  } catch {
    /* لو المساحة مليانة، القايمة نفسها هتفضل شغالة في الذاكرة */
  }
}

export function listConversations(): ConvMeta[] {
  return readIndex().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadConversation(id: string): ChatConversation | null {
  try {
    const raw = window.localStorage.getItem(CONV_PREFIX + id);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChatConversation;
    if (!parsed || !Array.isArray(parsed.messages)) return null;
    return {
      id: parsed.id || id,
      title: typeof parsed.title === "string" ? parsed.title : "محادثة",
      createdAt: Number(parsed.createdAt) || Date.now(),
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      level: typeof parsed.level === "string" ? parsed.level : "",
      track: typeof parsed.track === "string" ? parsed.track : "",
      doc: parsed.doc?.doc ? parsed.doc : null,
      messages: parsed.messages.map((m) => ({ ...m, pending: false, streaming: false })),
    };
  } catch {
    return null;
  }
}

export type SaveResult = { ok: boolean; docDropped?: boolean; trimmed?: boolean; error?: string };

function write(id: string, value: ChatConversation): boolean {
  try {
    window.localStorage.setItem(CONV_PREFIX + id, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function saveConversation(conv: ChatConversation): SaveResult {
  const clean: ChatConversation = {
    ...conv,
    messages: conv.messages
      .filter((m) => !m.pending)
      .map((m) => ({ ...m, pending: false, streaming: false })),
  };

  let stored = clean;
  let docDropped = false;
  let trimmed = false;

  if (JSON.stringify(clean).length > MAX_BYTES) {
    stored = { ...clean, doc: null };
    docDropped = Boolean(clean.doc);
  }

  if (!write(conv.id, stored)) {
    // مساحة التخزين مليانة: نجرب من غير المستند الأول، وبعدين بآخر ٢٠ رسالة
    const noDoc = { ...clean, doc: null };
    docDropped = Boolean(clean.doc);
    if (write(conv.id, noDoc)) {
      stored = noDoc;
    } else {
      const small = { ...noDoc, messages: noDoc.messages.slice(-20) };
      trimmed = true;
      if (!write(conv.id, small)) {
        return { ok: false, error: "مساحة التخزين على الجهاز مليانة. امسح محادثة قديمة وجرب تاني." };
      }
      stored = small;
    }
  }

  const entry: ConvMeta = {
    id: stored.id,
    title: stored.title || "محادثة",
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    hasDoc: Boolean(stored.doc),
    docName: stored.doc?.name || "",
    count: stored.messages.length,
  };
  const list = readIndex().filter((item) => item.id !== entry.id);
  writeIndex([entry, ...list]);

  return { ok: true, docDropped, trimmed };
}

export function renameConversation(id: string, title: string): void {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 80) || "محادثة";
  const conv = loadConversation(id);
  if (conv) {
    conv.title = clean;
    write(id, conv);
  }
  const list = readIndex().map((item) => (item.id === id ? { ...item, title: clean } : item));
  writeIndex(list);
}

export function deleteConversation(id: string): void {
  try {
    window.localStorage.removeItem(CONV_PREFIX + id);
  } catch {
    /* ignore */
  }
  writeIndex(readIndex().filter((item) => item.id !== id));
}

export function storageUsage(): { conversations: number; bytes: number } {
  let bytes = 0;
  let conversations = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(CONV_PREFIX)) continue;
      conversations += 1;
      bytes += (window.localStorage.getItem(key) || "").length;
    }
  } catch {
    /* ignore */
  }
  return { conversations, bytes };
}

/** نسخة v2 كانت بتحفظ شات واحد بس — بننقله لمحادثة محفوظة بدل ما يضيع */
export function migrateLegacy(): ConvMeta | null {
  try {
    if (readIndex().length > 0) return null;
    const raw = window.localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      doc?: LoadedDoc | null;
      messages?: ChatMessage[];
      level?: string;
      track?: string;
    };
    if (!Array.isArray(parsed?.messages) || parsed.messages.length === 0) {
      window.localStorage.removeItem(LEGACY_KEY);
      return null;
    }
    const doc = parsed.doc?.doc ? parsed.doc : null;
    const conv: ChatConversation = {
      id: newId(),
      title: titleFrom(parsed.messages, doc),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      level: typeof parsed.level === "string" ? parsed.level : "",
      track: typeof parsed.track === "string" ? parsed.track : "",
      doc,
      messages: parsed.messages,
    };
    const res = saveConversation(conv);
    window.localStorage.removeItem(LEGACY_KEY);
    return res.ok ? listConversations()[0] ?? null : null;
  } catch {
    return null;
  }
}
