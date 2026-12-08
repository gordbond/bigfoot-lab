// Photos of prints he chose to keep, in IndexedDB under their timestamp name.
import { timestampName } from '../core/notes';
import { addUnique, openDb } from './db';

const STORE = 'prints';

/** Until prints can be managed (P9), stop saving at this many. */
export const MAX_PRINTS = 200;

export interface StoredPrint {
  id: string;
  createdAt: string;
  surface: string;
  percent: number;
  lengthCm: number | null;
  mime: string;
  blob: Blob;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Storage request failed'));
  });
}

/** Every saved print's key, oldest first. */
export async function printKeys(): Promise<string[]> {
  const db = await openDb();
  try {
    return (await request(db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys())).map(String);
  } finally {
    db.close();
  }
}

export async function getPrint(key: string): Promise<StoredPrint | null> {
  const db = await openDb();
  try {
    const found = await request(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
    return found === undefined ? null : (found as StoredPrint);
  } finally {
    db.close();
  }
}

/** Saves a photo, or returns null if the box is full. */
export async function savePrint(
  blob: Blob,
  info: { surface: string; percent: number; lengthCm: number | null },
  now = new Date(),
): Promise<string | null> {
  if ((await printKeys()).length >= MAX_PRINTS) return null;
  if (navigator.storage?.persist) await navigator.storage.persist();
  const db = await openDb();
  try {
    return await addUnique(db, STORE, { createdAt: now.toISOString(), mime: blob.type || 'image/jpeg', blob, ...info }, timestampName(now));
  } finally {
    db.close();
  }
}
