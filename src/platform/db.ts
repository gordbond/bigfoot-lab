import { nameWithSuffix } from '../core/notes';

// One IndexedDB database for everything the app keeps. Each module that needs
// a new store bumps VERSION and adds it to STORES; existing data is untouched.
const DB_NAME = 'bigfoot-lab';
const VERSION = 5;
export const STORES = ['settings', 'notes', 'prints'] as const;
export type StoreName = (typeof STORES)[number];

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
      // Stores that are no longer used are removed so their data does not take up space
      // (version 3 briefly had a "clips" store for saved listening sounds).
      for (const name of Array.from(db.objectStoreNames)) {
        if (!(STORES as readonly string[]).includes(name)) db.deleteObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open storage'));
    request.onblocked = () => reject(new Error('Storage is blocked by another tab'));
  });
}

const MAX_NAME_TRIES = 50;

/** Adds a record under its timestamp name, or -02, -03... if two share a second. Returns the key used. */
export async function addUnique(db: IDBDatabase, store: StoreName, record: object, base: string): Promise<string> {
  for (let attempt = 1; attempt <= MAX_NAME_TRIES; attempt += 1) {
    const id = nameWithSuffix(base, attempt);
    const added = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).add({ ...record, id }, id);
      req.onerror = (event) => {
        if (req.error?.name === 'ConstraintError') {
          event.preventDefault(); // name taken: not a failure, try the next one
          resolve(false);
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error ?? new Error('Saving was cancelled'));
    });
    if (added) return id;
  }
  throw new Error('Could not find a free name');
}
