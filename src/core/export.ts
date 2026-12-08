// Getting saved notes and prints off the phone: file names, batches and sizes.

/** The iPhone share sheet copes best with a modest number of files at a time. */
export const EXPORT_BATCH = 20;

const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** File extension for a type, ignoring parameters like ";codecs=opus". Unknown types get "bin". */
export function exportExtension(mime: string): string {
  const base = (mime.split(';')[0] ?? '').trim().toLowerCase();
  return EXTENSIONS[base] ?? 'bin';
}

/** The saved item's timestamp name plus the right extension. Anything odd in the name is replaced. */
export function exportName(id: string, mime: string): string {
  const safe = id.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 60) || 'file';
  return `${safe}.${exportExtension(mime)}`;
}

export interface Batch {
  /** Index of the first item (0-based), and one past the last. */
  start: number;
  end: number;
}

/** Splits `count` items into runs of at most `size`. */
export function batches(count: number, size = EXPORT_BATCH): Batch[] {
  const out: Batch[] = [];
  if (!(count > 0) || !(size > 0)) return out;
  for (let start = 0; start < count; start += size) out.push({ start, end: Math.min(count, start + size) });
  return out;
}

/** "1-20" for the labels. */
export function batchLabel(batch: Batch): string {
  return batch.end - batch.start === 1 ? String(batch.start + 1) : `${batch.start + 1}-${batch.end}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const text = value >= 100 || unit === 0 ? Math.round(value).toString() : value.toFixed(1);
  return `${text} ${units[unit]}`;
}

export type StorageLevel = 'unknown' | 'ok' | 'low';

/** "low" once the app's data fills 90% of what the browser will allow. */
export function storageLevel(usage: number | undefined, quota: number | undefined): StorageLevel {
  if (usage === undefined || quota === undefined || !Number.isFinite(usage) || !Number.isFinite(quota) || quota <= 0) return 'unknown';
  return usage / quota >= 0.9 ? 'low' : 'ok';
}
