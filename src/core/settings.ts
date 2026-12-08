// Typed settings (device name, creature name, foot length). Everything typed
// by a person goes through this file before it is stored or shown.

export const NAME_MAX = 20;
export const FOOT_MIN = 10;
export const FOOT_MAX = 40;

export interface Settings {
  deviceName: string;
  creatureName: string;
  footLengthCm: number;
}

export const DEFAULT_SETTINGS: Settings = {
  deviceName: 'BIGFOOT LAB',
  creatureName: 'BIGFOOT',
  footLengthCm: 22,
};

/**
 * Keeps letters, digits, spaces, hyphens and apostrophes, trims, and caps the
 * length. Anything else (markup, emoji, symbols) is dropped. An empty result
 * falls back to the default.
 */
export function sanitizeName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const kept = raw
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N} '-]/gu, '')
    .replace(/ +/g, ' ')
    .trim();
  const capped = Array.from(kept).slice(0, NAME_MAX).join('').trim();
  return capped === '' ? fallback : capped;
}

export type FootResult = { ok: true; value: number } | { ok: false; error: string };

/** Accepts "22", "22.5" or "22,5" and returns a value from 10 to 40 cm, one decimal place. */
export function parseFootLength(raw: unknown): FootResult {
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim().replace(',', '.') : '';
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return { ok: false, error: 'Type a number like 22' };
  const value = Math.round(Number(text) * 10) / 10;
  if (value < FOOT_MIN || value > FOOT_MAX) return { ok: false, error: `Use a number from ${FOOT_MIN} to ${FOOT_MAX}` };
  return { ok: true, value };
}

export interface SettingsForm {
  deviceName: string;
  creatureName: string;
  footLength: string;
}

export type FormResult = { ok: true; settings: Settings } | { ok: false; footError: string };

/** Used when the form is saved. A bad foot length is rejected so it can be corrected. */
export function settingsFromForm(form: SettingsForm): FormResult {
  const foot = parseFootLength(form.footLength);
  if (!foot.ok) return { ok: false, footError: foot.error };
  return {
    ok: true,
    settings: {
      deviceName: sanitizeName(form.deviceName, DEFAULT_SETTINGS.deviceName),
      creatureName: sanitizeName(form.creatureName, DEFAULT_SETTINGS.creatureName),
      footLengthCm: foot.value,
    },
  };
}

/** Used for stored data, which is not trusted: anything unusable becomes the default. */
export function normalizeSettings(stored: unknown): Settings {
  const obj = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const foot = parseFootLength(obj.footLengthCm);
  return {
    deviceName: sanitizeName(obj.deviceName, DEFAULT_SETTINGS.deviceName),
    creatureName: sanitizeName(obj.creatureName, DEFAULT_SETTINGS.creatureName),
    footLengthCm: foot.ok ? foot.value : DEFAULT_SETTINGS.footLengthCm,
  };
}
