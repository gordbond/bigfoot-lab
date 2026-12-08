// Voice notes in IndexedDB, keyed by their timestamp name.
import { nameWithSuffix, timestampName } from '../core/notes';
import { openDb } from './db';

const STORE = 'notes';
const MAX_NAME_TRIES = 50;

export interface StoredNote {
  /** The timestamp name, also the key. */
  id: string;
  createdAt: string;
  mime: string;
  durationMs: number;
  blob: Blob;
}

export interface NoteSummary {
  count: number;
  last: StoredNote | null;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Storage request failed'));
  });
}

/** Tries the timestamp name, then -02, -03... if two notes share a second. */
async function addNote(db: IDBDatabase, note: Omit<StoredNote, 'id'>, base: string): Promise<string> {
  for (let attempt = 1; attempt <= MAX_NAME_TRIES; attempt += 1) {
    const id = nameWithSuffix(base, attempt);
    const added = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const req = tx.objectStore(STORE).add({ ...note, id }, id);
      req.onerror = (event) => {
        if (req.error?.name === 'ConstraintError') {
          event.preventDefault(); // name taken: not a failure, try the next one
          resolve(false);
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error ?? new Error('Saving the note was cancelled'));
    });
    if (added) return id;
  }
  throw new Error('Could not find a free name for the note');
}

export async function saveNote(blob: Blob, mime: string, durationMs: number, now = new Date()): Promise<string> {
  // Ask the browser to keep this data (a best effort; it is already kept for an installed app).
  if (navigator.storage?.persist) await navigator.storage.persist();
  const db = await openDb();
  try {
    return await addNote(db, { createdAt: now.toISOString(), mime, durationMs, blob }, timestampName(now));
  } finally {
    db.close();
  }
}

export async function noteSummary(): Promise<NoteSummary> {
  const db = await openDb();
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const count = await request(store.count());
    // Keys are timestamp names, so the last key is the newest note.
    const cursor = await request(store.openCursor(null, 'prev'));
    return { count, last: cursor ? (cursor.value as StoredNote) : null };
  } finally {
    db.close();
  }
}
