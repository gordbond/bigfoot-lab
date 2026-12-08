// Voice notes: timestamp names, time text and the length limit.

/** A note longer than this is stopped and saved automatically. */
export const MAX_NOTE_MS = 5 * 60 * 1000;
/** A recording shorter than this is treated as an accidental tap. */
export const MIN_NOTE_MS = 700;

const pad = (n: number): string => String(n).padStart(2, '0');

/** Local time as 2026-12-08_15-30-12: sortable, and safe in a file name (no colons). */
export function timestampName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `${day}_${time}`;
}

/** The name for the nth try: the first is the plain name, then -02, -03, ... (still sorts in order). */
export function nameWithSuffix(base: string, attempt: number): string {
  return attempt <= 1 ? base : `${base}-${pad(attempt)}`;
}

/** 00:07 while recording. */
export function recTime(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** 0:12 for the last-note line. */
export function shortDuration(ms: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

/** 07:31 from a stored ISO time. */
export function clockFromIso(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '--:--' : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isQuotaError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'QuotaExceededError';
}

export function isPermissionError(err: unknown): boolean {
  const name = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : undefined;
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError';
}
