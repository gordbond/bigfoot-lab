// Waveform bars for the live recording view.

/** Loudness 0 to 1 from time-domain bytes (128 is silence), as the peak distance from the middle. */
export function levelFromBytes(bytes: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const value = bytes[i];
    if (value === undefined || !Number.isFinite(value)) continue;
    peak = Math.max(peak, Math.abs(value - 128));
  }
  return Math.min(1, peak / 128);
}

/** Adds a bar and keeps only the newest `max`, so the wave scrolls. */
export function pushLevel(history: number[], level: number, max: number): number[] {
  const next = history.concat(Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0)));
  return next.length > max ? next.slice(next.length - max) : next;
}
