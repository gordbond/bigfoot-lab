// Settings are kept in IndexedDB (the same place photos and notes will go).
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../core/settings';

const DB_NAME = 'bigfoot-lab';
const STORE = 'settings';
const KEY = 'settings';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open storage'));
    request.onblocked = () => reject(new Error('Storage is blocked by another tab'));
  });
}

/** Resolves to null when nothing has been saved yet (first run). */
export async function loadSettings(): Promise<Settings | null> {
  const db = await openDb();
  try {
    const stored = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not read settings'));
    });
    return stored === undefined ? null : normalizeSettings(stored);
  } finally {
    db.close();
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(normalizeSettings(settings), KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save settings'));
      tx.onabort = () => reject(tx.error ?? new Error('Saving settings was cancelled'));
    });
  } finally {
    db.close();
  }
}

export { DEFAULT_SETTINGS };
