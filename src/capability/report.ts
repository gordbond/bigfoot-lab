import type { Report, TestRecord } from './types';

export const REPORT_APP = 'bigfoot-lab-capability';

export function errorDetail(err: unknown): { name: string; message: string } {
  if (err instanceof Error) return { name: err.name, message: err.message };
  return { name: 'NonError', message: String(err) };
}

export function summarize(results: Record<string, TestRecord>): {
  pass: number;
  fail: number;
  warn: number;
  info: number;
  total: number;
} {
  const counts = { pass: 0, fail: 0, warn: 0, info: 0, total: 0 };
  for (const record of Object.values(results)) {
    counts[record.status] += 1;
    counts.total += 1;
  }
  return counts;
}

export function buildReport(
  env: Record<string, unknown>,
  results: Record<string, TestRecord>,
  version: string,
  now: Date,
): Report {
  return { app: REPORT_APP, version, generatedAt: now.toISOString(), env, results };
}

export function formatReport(report: Report): string {
  return JSON.stringify(report, null, 2);
}
