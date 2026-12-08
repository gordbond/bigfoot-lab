// Reading, exporting and clearing what is saved, and how much room is left.
import { exportName } from '../core/export';
import { openDb } from './db';

export type DataStore = 'notes' | 'prints';

export interface StoreStats {
  /** Keys, oldest first (they are timestamp names). */
  keys: string[];
  bytes: number;
}

export async function storeStats(store: DataStore): Promise<StoreStats> {
  const db = await openDb();
  try {
    return await new Promise<StoreStats>((resolve, reject) => {
      const keys: string[] = [];
      let bytes = 0;
      const request = db.transaction(store, 'readonly').objectStore(store).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          keys.push(String(cursor.key));
          bytes += (cursor.value as { blob?: Blob }).blob?.size ?? 0;
          cursor.continue();
        } else {
          resolve({ keys, bytes });
        }
      };
      request.onerror = () => reject(request.error ?? new Error('Could not read what is saved'));
    });
  } finally {
    db.close();
  }
}

/** The saved items for these keys as files named by their timestamps. */
export async function loadFiles(store: DataStore, keys: string[]): Promise<File[]> {
  const db = await openDb();
  try {
    const files: File[] = [];
    for (const key of keys) {
      const record = await new Promise<{ blob?: Blob; mime?: string } | undefined>((resolve, reject) => {
        const request = db.transaction(store, 'readonly').objectStore(store).get(key);
        request.onsuccess = () => resolve(request.result as { blob?: Blob; mime?: string } | undefined);
        request.onerror = () => reject(request.error ?? new Error('Could not read a saved item'));
      });
      if (record?.blob) {
        const type = record.mime || record.blob.type;
        files.push(new File([record.blob], exportName(key, type), { type }));
      }
    }
    return files;
  } finally {
    db.close();
  }
}

/** Deletes everything in a store. It cannot be undone. */
export async function clearStore(store: DataStore): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not delete'));
      tx.onabort = () => reject(tx.error ?? new Error('Deleting was cancelled'));
    });
  } finally {
    db.close();
  }
}

export interface Estimate {
  usage?: number;
  quota?: number;
  /** True when the browser has promised not to clear the data. */
  persisted?: boolean;
}

export async function storageEstimate(): Promise<Estimate> {
  const out: Estimate = {};
  if (navigator.storage?.estimate) {
    const estimate = await navigator.storage.estimate();
    out.usage = estimate.usage;
    out.quota = estimate.quota;
  }
  if (navigator.storage?.persisted) out.persisted = await navigator.storage.persisted();
  return out;
}
