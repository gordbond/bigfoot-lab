// One IndexedDB database for everything the app keeps. Each module that needs
// a new store bumps VERSION and adds it to STORES; existing data is untouched.
const DB_NAME = 'bigfoot-lab';
const VERSION = 2;
export const STORES = ['settings', 'notes'] as const;
export type StoreName = (typeof STORES)[number];

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open storage'));
    request.onblocked = () => reject(new Error('Storage is blocked by another tab'));
  });
}
