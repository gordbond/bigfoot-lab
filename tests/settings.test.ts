import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  NAME_MAX,
  normalizeSettings,
  parseFootLength,
  sanitizeName,
  settingsFromForm,
} from '../src/core/settings';

describe('sanitizeName', () => {
  it('keeps plain names, trims and collapses spaces', () => {
    expect(sanitizeName('  Mud   Tracker ', 'X')).toBe('Mud Tracker');
    expect(sanitizeName("Remy's Lab-2", 'X')).toBe("Remy's Lab-2");
  });

  it('turns the iOS smart apostrophe into a plain one', () => {
    expect(sanitizeName('Remy’s', 'X')).toBe("Remy's");
  });

  it('falls back when empty, blank or not text', () => {
    expect(sanitizeName('', 'FALLBACK')).toBe('FALLBACK');
    expect(sanitizeName('   ', 'FALLBACK')).toBe('FALLBACK');
    expect(sanitizeName(undefined, 'FALLBACK')).toBe('FALLBACK');
    expect(sanitizeName(42, 'FALLBACK')).toBe('FALLBACK');
    expect(sanitizeName('!!!???', 'FALLBACK')).toBe('FALLBACK');
  });

  it('caps the length at 20 characters', () => {
    const long = sanitizeName('a'.repeat(100), 'X');
    expect(long).toHaveLength(NAME_MAX);
    expect(sanitizeName(`${'a'.repeat(19)} bbbbb`, 'X')).toBe('a'.repeat(19));
  });

  it('removes markup so nothing can be injected', () => {
    for (const attack of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg onload=1>', 'javascript:alert(1)']) {
      const result = sanitizeName(attack, 'X');
      expect(result, attack).not.toMatch(/[<>"=():]/);
    }
  });

  it('drops emoji and symbols but keeps accented letters', () => {
    expect(sanitizeName('Big \u{1F43E}foot', 'X')).toBe('Big foot');
    expect(sanitizeName('Créature', 'X')).toBe('Créature');
  });

  it('does not split an emoji pair at the length cap', () => {
    const result = sanitizeName('\u{1D538}'.repeat(30), 'X');
    expect(Array.from(result)).toHaveLength(NAME_MAX);
    expect(result).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});

describe('parseFootLength', () => {
  it('accepts numbers from 10 to 40, with a dot or a comma', () => {
    expect(parseFootLength('22')).toEqual({ ok: true, value: 22 });
    expect(parseFootLength(' 22.5 ')).toEqual({ ok: true, value: 22.5 });
    expect(parseFootLength('22,5')).toEqual({ ok: true, value: 22.5 });
    expect(parseFootLength(10)).toEqual({ ok: true, value: 10 });
    expect(parseFootLength('40')).toEqual({ ok: true, value: 40 });
  });

  it('rounds to one decimal place', () => {
    expect(parseFootLength('22.26')).toEqual({ ok: true, value: 22.3 });
  });

  it('rejects out-of-range values', () => {
    for (const bad of ['9.9', '41', '0', '100', '5']) expect(parseFootLength(bad).ok, bad).toBe(false);
  });

  it('rejects non-numeric input', () => {
    for (const bad of ['', 'abc', '22cm', '1e1', '-22', '22.', '.5', '22.555', '1,000', 'NaN', 'Infinity', '0x20', '<b>']) {
      expect(parseFootLength(bad).ok, bad).toBe(false);
    }
    expect(parseFootLength(NaN).ok).toBe(false);
    expect(parseFootLength(Infinity).ok).toBe(false);
    expect(parseFootLength(null).ok).toBe(false);
    expect(parseFootLength(undefined).ok).toBe(false);
  });
});

describe('settingsFromForm', () => {
  it('builds settings from a valid form', () => {
    expect(settingsFromForm({ deviceName: 'Mud', creatureName: 'Sam', footLength: '23' })).toEqual({
      ok: true,
      settings: { deviceName: 'Mud', creatureName: 'Sam', footLengthCm: 23 },
    });
  });

  it('uses default names for empty names', () => {
    const result = settingsFromForm({ deviceName: '', creatureName: '  ', footLength: '22' });
    expect(result).toEqual({ ok: true, settings: DEFAULT_SETTINGS });
  });

  it('rejects a bad foot length so it can be corrected', () => {
    expect(settingsFromForm({ deviceName: 'A', creatureName: 'B', footLength: 'big' }).ok).toBe(false);
  });
});

describe('normalizeSettings (stored data is not trusted)', () => {
  it('returns defaults for missing or corrupt data', () => {
    for (const bad of [undefined, null, 5, 'text', [], {}]) expect(normalizeSettings(bad)).toEqual(DEFAULT_SETTINGS);
  });

  it('cleans bad fields and keeps good ones', () => {
    expect(normalizeSettings({ deviceName: '<b>Hi</b>', creatureName: 7, footLengthCm: 99 })).toEqual({
      deviceName: 'bHib',
      creatureName: DEFAULT_SETTINGS.creatureName,
      footLengthCm: DEFAULT_SETTINGS.footLengthCm,
    });
    expect(normalizeSettings({ deviceName: 'Mud', creatureName: 'Sam', footLengthCm: 24 })).toEqual({
      deviceName: 'Mud',
      creatureName: 'Sam',
      footLengthCm: 24,
    });
  });
});
