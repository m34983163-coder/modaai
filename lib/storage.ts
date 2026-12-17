/**
 * Where conversations and their photos are kept: IndexedDB, on this device.
 *
 * v11 kept everything in localStorage, whose ~5MB cap a few photos of book
 * pages fill at once ("مساحة التخزين على الجهاز اتملت"). IndexedDB has a much
 * larger quota and stores real structured data, so the conversations moved
 * here and the photos live in their own store.
 *
 * The rules this file keeps:
 *   - nothing leaves the device: no fetch, no cookie, no server;
 *   - a save is one transaction over both stores, so a chat is never half
 *     written;
 *   - the old localStorage copy is removed only after the new copy is written,
 *     so a failed move never loses a conversation.
 */
import type { Conversation } from './types';

const DB_NAME = 'rekoai';
const DB_VERSION = 1;
const CONVOS = 'conversations';
const IMAGES = 'images';
/** The v11 key, kept only to read it once and then delete it. */
export const LEGACY_CONVOS_KEY = 'rekoai.convos.v1';

type ImageRow = { id: string; data: string; convId: string; at: number };

let dbPromise: Promise<IDBDatabase> | null = null;
/** Image rows already written, so a chat being streamed does not rewrite them. */
let knownImages = new Set<string>();

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('no-indexeddb'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CONVOS)) {
        db.createObjectStore(CONVOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IMAGES)) {
        const store = db.createObjectStore(IMAGES, { keyPath: 'id' });
        store.createIndex('convId', 'convId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb-open'));
    request.onblocked = () => reject(new Error('indexeddb-blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb-request'));
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('indexeddb-write'));
    tx.onabort = () => reject(tx.error || new Error('indexeddb-abort'));
  });
}

/** A conversation row carries image ids; the pixels sit in the images store. */
function toRow(conv: Conversation): { row: any; images: ImageRow[] } {
  const images: ImageRow[] = [];
  const messages = conv.messages.map((msg) => {
    if (!msg.images || !msg.images.length) return { ...msg, images: undefined };
    const ids = msg.images.map((data, index) => {
      const id = `${conv.id}|${msg.id}|${index}`;
      images.push({ id, data, convId: conv.id, at: Date.now() });
      return id;
    });
    return { ...msg, images: ids };
  });
  return { row: { ...conv, messages }, images };
}

function fromRow(row: any, images: Map<string, string>): Conversation {
  const messages = Array.isArray(row?.messages)
    ? row.messages.map((msg: any) => {
        if (!msg || !Array.isArray(msg.images) || !msg.images.length) return msg;
        const data = msg.images
          .map((value: any) => (typeof value === 'string' ? images.get(value) : value))
          .filter((value: any) => typeof value === 'string' && value);
        return { ...msg, images: data.length ? data : undefined };
      })
    : [];
  return { ...row, messages } as Conversation;
}

export function isConversation(value: any): boolean {
  return !!value && typeof value.id === 'string' && Array.isArray(value.messages);
}

/** Every stored conversation, with its photos put back. */
export async function loadConversations(): Promise<Conversation[]> {
  const db = await openDb();
  const tx = db.transaction([CONVOS, IMAGES], 'readonly');
  const [rows, imageRows] = await Promise.all([
    wrap(tx.objectStore(CONVOS).getAll() as IDBRequest<any[]>),
    wrap(tx.objectStore(IMAGES).getAll() as IDBRequest<ImageRow[]>),
  ]);
  const byId = new Map<string, string>();
  knownImages = new Set<string>();
  for (const image of imageRows || []) {
    if (!image || typeof image.id !== 'string') continue;
    byId.set(image.id, image.data);
    knownImages.add(image.id);
  }
  return (rows || [])
    .filter(isConversation)
    .map((row) => fromRow(row, byId))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * Writes the conversations that changed and drops the ones that are gone, in a
 * single transaction. Throws the browser's own error when the quota is full so
 * the caller can explain it in Arabic.
 */
/** The ids already in the store, used when merging an old copy in. */
export async function listConversationIds(): Promise<string[]> {
  const db = await openDb();
  const keys = await wrap(db.transaction(CONVOS, 'readonly').objectStore(CONVOS).getAllKeys());
  return keys.map(String);
}

export async function persistConversations(changed: Conversation[], allIds: string[]): Promise<void> {
  const db = await openDb();

  // Read the key list in its own transaction; a readwrite transaction must not
  // be held open across awaits.
  const existing = (await wrap(db.transaction(CONVOS, 'readonly').objectStore(CONVOS).getAllKeys())).map(String);
  const keep = new Set(allIds);
  const removed = existing.filter((id) => !keep.has(id));

  const tx = db.transaction([CONVOS, IMAGES], 'readwrite');
  const convStore = tx.objectStore(CONVOS);
  const imageStore = tx.objectStore(IMAGES);

  for (const id of removed) {
    convStore.delete(id);
    const cursorRequest = imageStore.index('convId').openKeyCursor(IDBKeyRange.only(id));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      imageStore.delete(cursor.primaryKey);
      knownImages.delete(String(cursor.primaryKey));
      cursor.continue();
    };
    for (const key of Array.from(knownImages)) {
      if (key.startsWith(`${id}|`)) knownImages.delete(key);
    }
  }

  for (const conv of changed) {
    const { row, images } = toRow(conv);
    convStore.put(row);
    for (const image of images) {
      if (knownImages.has(image.id)) continue;
      knownImages.add(image.id);
      imageStore.put(image);
    }
  }

  await finished(tx);
}

/**
 * v11 → v12. Reads the localStorage copy, writes it here, and deletes the old
 * key only after the write succeeded. On failure the old copy stays exactly
 * where it is and the conversations are returned so the app still shows them.
 */
export async function migrateLegacyConversations(): Promise<{
  conversations: Conversation[] | null;
  migrated: boolean;
}> {
  if (typeof localStorage === 'undefined') return { conversations: null, migrated: false };
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LEGACY_CONVOS_KEY);
  } catch {
    return { conversations: null, migrated: false };
  }
  if (!raw) return { conversations: null, migrated: false };

  let parsed: any = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { conversations: null, migrated: false };
  }
  const list: Conversation[] = Array.isArray(parsed) ? parsed.filter(isConversation) : [];
  if (!list.length) return { conversations: null, migrated: false };

  try {
    // Merge instead of replace: a phone that already opened v12 once has its
    // own empty chat in the store, and the old conversations must still land.
    const existing = await listConversationIds().catch(() => [] as string[]);
    const allIds = Array.from(new Set([...existing, ...list.map((conv) => conv.id)]));
    await persistConversations(list, allIds);
  } catch {
    return { conversations: list, migrated: false };
  }

  try {
    localStorage.removeItem(LEGACY_CONVOS_KEY);
  } catch {
    /* the copy is harmless once the new one is written */
  }
  return { conversations: list, migrated: true };
}

/** How much this site uses on the device, when the browser will say. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}

export function isQuotaError(error: any): boolean {
  if (!error) return false;
  const name = String(error.name || '');
  const message = String(error.message || error);
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22 || /quota/i.test(message);
}
