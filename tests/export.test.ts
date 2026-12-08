import { describe, expect, it } from 'vitest';
import { EXPORT_BATCH, batchLabel, batches, exportExtension, exportName, formatBytes, storageLevel } from '../src/core/export';

describe('exportExtension and exportName', () => {
  it('maps the types the app saves', () => {
    expect(exportExtension('audio/mp4')).toBe('m4a');
    expect(exportExtension('audio/mp4;codecs=mp4a.40.2')).toBe('m4a');
    expect(exportExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(exportExtension('image/jpeg')).toBe('jpg');
    expect(exportExtension('IMAGE/JPEG')).toBe('jpg');
    expect(exportExtension('application/x-unknown')).toBe('bin');
    expect(exportExtension('')).toBe('bin');
  });

  it('names a file by its timestamp and keeps it safe', () => {
    expect(exportName('2026-12-08_15-30-12', 'audio/mp4')).toBe('2026-12-08_15-30-12.m4a');
    expect(exportName('2026-12-08_15-30-12-02', 'image/jpeg')).toBe('2026-12-08_15-30-12-02.jpg');
    expect(exportName('a/b\\c:d e', 'image/png')).toBe('a-b-c-d-e.png');
    expect(exportName('../../etc/passwd', 'image/png')).not.toMatch(/[./\\]{2}|\//);
    expect(exportName('', 'image/png')).toBe('file.png');
    expect(exportName('x'.repeat(200), 'audio/wav').length).toBeLessThanOrEqual(64);
  });
});

describe('batches', () => {
  it('splits into runs of at most 20 and covers everything exactly once', () => {
    expect(batches(0)).toEqual([]);
    expect(batches(1)).toEqual([{ start: 0, end: 1 }]);
    expect(batches(20)).toEqual([{ start: 0, end: 20 }]);
    expect(batches(21)).toEqual([{ start: 0, end: 20 }, { start: 20, end: 21 }]);
    for (const count of [5, 19, 20, 21, 40, 41, 199, 200]) {
      const list = batches(count);
      expect(list.reduce((n, b) => n + (b.end - b.start), 0)).toBe(count);
      list.forEach((b, i) => {
        expect(b.end - b.start).toBeLessThanOrEqual(EXPORT_BATCH);
        if (i > 0) expect(b.start).toBe((list[i - 1] as { end: number }).end);
      });
    }
  });

  it('copes with bad numbers', () => {
    expect(batches(NaN)).toEqual([]);
    expect(batches(-5)).toEqual([]);
    expect(batches(10, 0)).toEqual([]);
    expect(batches(10, 3)).toHaveLength(4);
  });

  it('labels a run for a button', () => {
    expect(batchLabel({ start: 0, end: 20 })).toBe('1-20');
    expect(batchLabel({ start: 20, end: 21 })).toBe('21');
  });
});

describe('formatBytes', () => {
  it('uses short readable sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(45_300_000)).toBe('45.3 MB');
    expect(formatBytes(120_000_000)).toBe('120 MB');
    expect(formatBytes(1_100_000_000)).toBe('1.1 GB');
    expect(formatBytes(NaN)).toBe('0 B');
    expect(formatBytes(-1)).toBe('0 B');
  });
});

describe('storageLevel', () => {
  it('warns at 90% and says unknown without numbers', () => {
    expect(storageLevel(10, 100)).toBe('ok');
    expect(storageLevel(89, 100)).toBe('ok');
    expect(storageLevel(90, 100)).toBe('low');
    expect(storageLevel(100, 100)).toBe('low');
    expect(storageLevel(undefined, 100)).toBe('unknown');
    expect(storageLevel(10, 0)).toBe('unknown');
    expect(storageLevel(NaN, 100)).toBe('unknown');
  });
});
