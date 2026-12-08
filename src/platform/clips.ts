// Listening clips: sounds the Listening Device judged worth keeping, saved as
// 16 kHz mono WAV files under their timestamp name.
import { timestampName } from '../core/notes';
import { addUnique, openDb } from './db';

const STORE = 'clips';

/** Until clips can be managed (P9), stop saving at this many. */
export const MAX_CLIPS = 200;

export interface StoredClip {
  id: string;
  createdAt: string;
  mime: string;
  percent: number;
  label: string;
  durationMs: number;
  blob: Blob;
}

export async function clipCount(): Promise<number> {
  const db = await openDb();
  try {
    return await new Promise<number>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not count clips'));
    });
  } finally {
    db.close();
  }
}

/** Saves a clip, or returns null if the clip box is full. */
export async function saveClip(
  blob: Blob,
  percent: number,
  label: string,
  durationMs: number,
  now = new Date(),
): Promise<string | null> {
  if ((await clipCount()) >= MAX_CLIPS) return null;
  const db = await openDb();
  try {
    return await addUnique(
      db,
      STORE,
      { createdAt: now.toISOString(), mime: 'audio/wav', percent, label, durationMs, blob },
      timestampName(now),
    );
  } finally {
    db.close();
  }
}
