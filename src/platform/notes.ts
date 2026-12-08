// Voice notes in IndexedDB, keyed by their timestamp name.
import { timestampName } from '../core/notes';
import { addUnique, openDb } from './db';

const STORE = 'notes';

export interface StoredNote {
  /** The timestamp name, also the key. */
  id: string;
  createdAt: string;
  mime: string;
  durationMs: number;
  blob: Blob;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Storage request failed'));
  });
}

export async function saveNote(blob: Blob, mime: string, durationMs: number, now = new Date()): Promise<string> {
  // Ask the browser to keep this data (a best effort; it is already kept for an installed app).
  if (navigator.storage?.persist) await navigator.storage.persist();
  const db = await openDb();
  try {
    return await addUnique(db, STORE, { createdAt: now.toISOString(), mime, durationMs, blob }, timestampName(now));
  } finally {
    db.close();
  }
}

/** Every note's key, oldest first (keys are timestamp names, so they sort in time order). */
export async function noteKeys(): Promise<string[]> {
  const db = await openDb();
  try {
    const keys = await request(db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys());
    return keys.map(String);
  } finally {
    db.close();
  }
}

export async function getNote(key: string): Promise<StoredNote | null> {
  const db = await openDb();
  try {
    const note = await request(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
    return note === undefined ? null : (note as StoredNote);
  } finally {
    db.close();
  }
}
