import { describe, expect, it } from 'vitest';
import {
  hasIssue,
  isFailureStatus,
  isHealthy,
  shouldFailScan,
  STATUS_DISPLAY,
  STATUS_SUMMARY_KEY,
  SUMMARY_ROWS,
  type LinkFacets,
} from '../src/link-status.js';

const link = (overrides: Partial<LinkFacets> = {}): LinkFacets => ({
  status: 'ok',
  isHttp: false,
  isTooLong: false,
  isDuplicate: false,
  ...overrides,
});

describe('isFailureStatus', () => {
  it('covers broken, malformed and timeout', () => {
    expect(isFailureStatus('broken')).toBe(true);
    expect(isFailureStatus('malformed')).toBe(true);
    expect(isFailureStatus('timeout')).toBe(true);
    expect(isFailureStatus('ok')).toBe(false);
    expect(isFailureStatus('redirect')).toBe(false);
  });
});

describe('isHealthy', () => {
  it('requires an ok status with no warning flags', () => {
    expect(isHealthy(link())).toBe(true);
    expect(isHealthy(link({ isHttp: true }))).toBe(false);
    expect(isHealthy(link({ isTooLong: true }))).toBe(false);
    expect(isHealthy(link({ status: 'redirect' }))).toBe(false);
  });

  it('ignores duplication', () => {
    expect(isHealthy(link({ isDuplicate: true }))).toBe(true);
  });
});

describe('hasIssue', () => {
  it('reports any bad status or warning flag', () => {
    expect(hasIssue(link())).toBe(false);
    expect(hasIssue(link({ status: 'broken' }))).toBe(true);
    expect(hasIssue(link({ isHttp: true }))).toBe(true);
    expect(hasIssue(link({ isTooLong: true }))).toBe(true);
    expect(hasIssue(link({ isDuplicate: true }))).toBe(true);
  });
});

describe('shouldFailScan', () => {
  const counts = { broken: 0, redirects: 0, insecureHttp: 0 };
  const thresholds = { failOnBroken: true, failOnRedirect: false, failOnHttp: false };

  it('passes a clean scan', () => {
    expect(shouldFailScan(counts, thresholds)).toBe(false);
  });

  it('fails on broken links only when configured', () => {
    expect(shouldFailScan({ ...counts, broken: 1 }, thresholds)).toBe(true);
    expect(shouldFailScan({ ...counts, broken: 1 }, { ...thresholds, failOnBroken: false })).toBe(false);
  });

  it('honours the redirect and http thresholds', () => {
    expect(shouldFailScan({ ...counts, redirects: 2 }, thresholds)).toBe(false);
    expect(shouldFailScan({ ...counts, redirects: 2 }, { ...thresholds, failOnRedirect: true })).toBe(true);
    expect(shouldFailScan({ ...counts, insecureHttp: 3 }, { ...thresholds, failOnHttp: true })).toBe(true);
  });
});

describe('status metadata', () => {
  it('describes every status', () => {
    for (const display of Object.values(STATUS_DISPLAY)) {
      expect(display.emoji.length).toBeGreaterThan(0);
      expect(display.symbol.length).toBeGreaterThan(0);
    }
  });

  it('maps statuses onto summary counters, except insecure-http', () => {
    expect(STATUS_SUMMARY_KEY.timeout).toBe('timeouts');
    expect(STATUS_SUMMARY_KEY['insecure-http']).toBeNull();
  });

  it('lists the summary rows in report order', () => {
    expect(SUMMARY_ROWS.map((row) => row.key)).toEqual([
      'ok',
      'redirects',
      'broken',
      'timeouts',
      'malformed',
      'insecureHttp',
      'tooLong',
    ]);
  });
});
