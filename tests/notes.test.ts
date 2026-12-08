import { describe, expect, it } from 'vitest';
import {
  MAX_NOTE_MS,
  MIN_NOTE_MS,
  clockFromIso,
  isPermissionError,
  isQuotaError,
  nameWithSuffix,
  noteTitle,
  recTime,
  shortDuration,
  stepIndex,
  timestampName,
} from '../src/core/notes';
import { levelFromBytes, pushLevel } from '../src/core/waveform';

describe('timestampName', () => {
  it('uses local time, zero padded, with no characters that break file names', () => {
    expect(timestampName(new Date(2026, 11, 8, 7, 5, 9))).toBe('2026-12-08_07-05-09');
    expect(timestampName(new Date(2026, 0, 1, 0, 0, 0))).toBe('2026-01-01_00-00-00');
    expect(timestampName(new Date(2026, 11, 8, 23, 59, 59))).not.toMatch(/[:/\\ ]/);
  });

  it('sorts in time order', () => {
    const names = [
      new Date(2026, 11, 8, 15, 0, 0),
      new Date(2026, 11, 8, 9, 30, 0),
      new Date(2026, 11, 9, 1, 0, 0),
      new Date(2026, 10, 30, 23, 0, 0),
    ].map(timestampName);
    expect([...names].sort()).toEqual([names[3], names[1], names[0], names[2]]);
  });
});

describe('nameWithSuffix', () => {
  it('adds a suffix only after the first try, and keeps order', () => {
    const base = '2026-12-08_07-05-09';
    expect(nameWithSuffix(base, 1)).toBe(base);
    expect(nameWithSuffix(base, 2)).toBe(`${base}-02`);
    expect(nameWithSuffix(base, 12)).toBe(`${base}-12`);
    const names = [1, 2, 3, 10].map((n) => nameWithSuffix(base, n));
    expect([...names].sort()).toEqual(names);
  });
});

describe('time text', () => {
  it('formats the recording clock', () => {
    expect(recTime(0)).toBe('00:00');
    expect(recTime(7400)).toBe('00:07');
    expect(recTime(61000)).toBe('01:01');
    expect(recTime(MAX_NOTE_MS)).toBe('05:00');
    expect(recTime(-5)).toBe('00:00');
    expect(recTime(NaN)).toBe('00:00');
  });

  it('formats the last-note length', () => {
    expect(shortDuration(12000)).toBe('0:12');
    expect(shortDuration(12400)).toBe('0:12');
    expect(shortDuration(12600)).toBe('0:13');
    expect(shortDuration(60000)).toBe('1:00');
    expect(shortDuration(Infinity)).toBe('0:00');
  });

  it('formats the clock and survives a bad date', () => {
    expect(clockFromIso(new Date(2026, 11, 8, 7, 31).toISOString())).toBe('07:31');
    expect(clockFromIso('nonsense')).toBe('--:--');
  });

  it('has sane limits', () => {
    expect(MIN_NOTE_MS).toBeLessThan(MAX_NOTE_MS);
  });
});

describe('error kinds', () => {
  it('recognises a full-storage error', () => {
    expect(isQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaError(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaError(new Error('other'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError('QuotaExceededError')).toBe(false);
  });

  it('recognises a refused microphone', () => {
    expect(isPermissionError({ name: 'NotAllowedError' })).toBe(true);
    expect(isPermissionError(new DOMException('no', 'NotAllowedError'))).toBe(true);
    expect(isPermissionError({ name: 'NotFoundError' })).toBe(false);
    expect(isPermissionError(undefined)).toBe(false);
  });
});

describe('waveform', () => {
  it('measures the peak distance from the silent middle', () => {
    expect(levelFromBytes(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(levelFromBytes(new Uint8Array([128, 192, 128]))).toBe(0.5);
    expect(levelFromBytes(new Uint8Array([0, 128, 255]))).toBe(1);
    expect(levelFromBytes([])).toBe(0);
  });

  it('ignores bad values', () => {
    expect(levelFromBytes([NaN, Infinity, 128])).toBe(0);
  });

  it('keeps the newest bars and clamps each to 0-1', () => {
    let history: number[] = [];
    for (let i = 0; i < 10; i += 1) history = pushLevel(history, i / 10, 4);
    expect(history).toEqual([0.6, 0.7, 0.8, 0.9]);
    expect(pushLevel([], 5, 3)).toEqual([1]);
    expect(pushLevel([], -1, 3)).toEqual([0]);
    expect(pushLevel([], NaN, 3)).toEqual([0]);
  });
});

describe('stepping through notes', () => {
  it('moves by one and stops at both ends', () => {
    expect(stepIndex(2, -1, 5)).toBe(1);
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(0, -1, 5)).toBe(0);
    expect(stepIndex(4, 1, 5)).toBe(4);
  });

  it('copes with no notes and with a stale index', () => {
    expect(stepIndex(0, 1, 0)).toBe(0);
    expect(stepIndex(9, 0, 3)).toBe(2);
  });

  it('titles the newest note "LAST NOTE" and the rest by position', () => {
    expect(noteTitle(4, 5)).toBe('LAST NOTE');
    expect(noteTitle(0, 1)).toBe('LAST NOTE');
    expect(noteTitle(1, 5)).toBe('NOTE 2 OF 5');
    expect(noteTitle(0, 12)).toBe('NOTE 1 OF 12');
  });
});
