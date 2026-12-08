import { describe, expect, it } from 'vitest';
import { buildReport, errorDetail, formatReport, summarize } from '../src/capability/report';
import type { TestRecord } from '../src/capability/types';

const record = (status: TestRecord['status']): TestRecord => ({
  status,
  detail: {},
  durationMs: 1,
  at: '2026-12-08T00:00:00.000Z',
});

describe('errorDetail', () => {
  it('reads name and message from an Error', () => {
    const detail = errorDetail(new TypeError('nope'));
    expect(detail).toEqual({ name: 'TypeError', message: 'nope' });
  });

  it('handles non-Error values', () => {
    expect(errorDetail('boom')).toEqual({ name: 'NonError', message: 'boom' });
    expect(errorDetail(undefined)).toEqual({ name: 'NonError', message: 'undefined' });
  });
});

describe('summarize', () => {
  it('counts each status and the total', () => {
    const counts = summarize({ a: record('pass'), b: record('fail'), c: record('pass'), d: record('warn') });
    expect(counts).toEqual({ pass: 2, fail: 1, warn: 1, info: 0, total: 4 });
  });

  it('handles an empty result set', () => {
    expect(summarize({})).toEqual({ pass: 0, fail: 0, warn: 0, info: 0, total: 0 });
  });
});

describe('buildReport / formatReport', () => {
  it('produces JSON that round-trips', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    const report = buildReport({ standalone: true }, { env: record('info') }, '0.1.0', now);
    expect(report.generatedAt).toBe('2026-12-08T12:00:00.000Z');
    const parsed = JSON.parse(formatReport(report)) as typeof report;
    expect(parsed).toEqual(report);
    expect(parsed.app).toBe('bigfoot-lab-capability');
  });
});
