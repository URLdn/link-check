import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printConsoleReport, printVerboseLine } from '../src/formatter.js';
import { resolveConfig } from '../src/config.js';
import type { ScanReport, ScannedLinkResult } from '../src/scanner.js';

let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  logSpy.mockRestore();
});

/** Joins every logged line with ANSI colour codes removed. */
function output(): string {
  return logSpy.mock.calls
    .map((call) => String(call[0] ?? ''))
    .join('\n')
    .replace(/\u001b\[[0-9;]*m/g, '');
}

function makeResult(overrides: Partial<ScannedLinkResult> = {}): ScannedLinkResult {
  return {
    url: 'https://example.com/ok',
    status: 'ok',
    statusCode: 200,
    redirectChain: [],
    isHttp: false,
    durationMs: 12,
    occurrences: [{ url: 'https://example.com/ok', file: 'docs/a.md', line: 1, column: 1 }],
    isDuplicate: false,
    isTooLong: false,
    ...overrides,
  };
}

function buildReport(results: ScannedLinkResult[], overrides: Partial<ScanReport['summary']> = {}): ScanReport {
  return {
    config: resolveConfig({ path: 'docs' }),
    files: ['docs/a.md'],
    results,
    summary: {
      filesScanned: 1,
      totalLinks: results.reduce((total, r) => total + r.occurrences.length, 0),
      uniqueLinks: results.length,
      ok: results.filter((r) => r.status === 'ok').length,
      redirects: results.filter((r) => r.status === 'redirect').length,
      broken: results.filter((r) => r.status === 'broken').length,
      timeouts: results.filter((r) => r.status === 'timeout').length,
      malformed: results.filter((r) => r.status === 'malformed').length,
      insecureHttp: results.filter((r) => r.isHttp).length,
      tooLong: results.filter((r) => r.isTooLong).length,
      durationMs: 1500,
      ...overrides,
    },
  };
}

describe('printVerboseLine', () => {
  it('prints the url and its duration', () => {
    printVerboseLine(makeResult({ durationMs: 312 }));
    expect(output()).toContain('https://example.com/ok');
    expect(output()).toContain('312ms');
  });

  it.each([
    ['ok', '✓'],
    ['redirect', '⚠'],
    ['broken', '✖'],
    ['timeout', '⏱'],
    ['malformed', '✖'],
    ['insecure-http', '•'],
  ] as const)('uses the %s icon', (status, icon) => {
    printVerboseLine(makeResult({ status }));
    expect(output()).toContain(icon);
  });

  it('truncates very long urls', () => {
    const url = `https://example.com/${'a'.repeat(200)}`;
    printVerboseLine(makeResult({ url }));
    const printed = output();
    expect(printed).toContain('...');
    expect(printed).not.toContain(url);
  });
});

describe('printConsoleReport', () => {
  it('lists each category with its count', () => {
    const report = buildReport([
      makeResult(),
      makeResult({ url: 'https://example.com/old', status: 'redirect', statusCode: 301 }),
      makeResult({
        url: 'https://example.com/missing',
        status: 'broken',
        statusCode: 404,
        error: 'Received HTTP 404',
        occurrences: [{ url: 'https://example.com/missing', file: 'docs/b.md', line: 42, column: 3 }],
      }),
      makeResult({ url: 'http://example.com/legacy', isHttp: true }),
      makeResult({ url: 'https://example.com/long', isTooLong: true }),
    ]);

    printConsoleReport(report);
    const printed = output();

    expect(printed).toContain('✓ Valid links (1)');
    expect(printed).toContain('⚠ Redirects (1)');
    expect(printed).toContain('✖ Broken (1)');
    expect(printed).toContain('🔓 Insecure HTTP (1)');
    expect(printed).toContain('⚡ Long URLs (1)');
  });

  it('counts timeouts and malformed urls as broken', () => {
    const report = buildReport([
      makeResult({ url: 'https://example.com/slow', status: 'timeout' }),
      makeResult({ url: 'nope', status: 'malformed' }),
    ]);

    printConsoleReport(report);
    expect(output()).toContain('✖ Broken (2)');
  });

  it('shows the file location and error for broken links', () => {
    const report = buildReport([
      makeResult({
        url: 'https://example.com/missing',
        status: 'broken',
        error: 'Received HTTP 404',
        occurrences: [{ url: 'https://example.com/missing', file: 'docs/b.md', line: 42, column: 3 }],
      }),
    ]);

    printConsoleReport(report);
    const printed = output();
    expect(printed).toContain('docs/b.md:42');
    expect(printed).toContain('Received HTTP 404');
  });

  it('omits the location when a broken link has no occurrences', () => {
    const report = buildReport([
      makeResult({ url: 'https://example.com/missing', status: 'broken', occurrences: [] }),
    ]);

    printConsoleReport(report);
    expect(output()).not.toContain('docs/a.md');
  });

  it('prints the redirect chain only when there is more than one hop', () => {
    const single = buildReport([
      makeResult({
        url: 'https://example.com/one',
        status: 'redirect',
        redirectChain: ['https://example.com/one'],
        finalUrl: 'https://example.com/final',
      }),
    ]);
    printConsoleReport(single);
    expect(output()).not.toContain('chain:');

    logSpy.mockClear();

    const multi = buildReport([
      makeResult({
        url: 'https://example.com/one',
        status: 'redirect',
        redirectChain: ['https://example.com/one', 'https://example.com/two'],
        finalUrl: 'https://example.com/final',
      }),
    ]);
    printConsoleReport(multi);
    expect(output()).toContain('chain: https://example.com/one → https://example.com/two → https://example.com/final');
  });

  it('truncates the valid links list at 20 entries', () => {
    const results = Array.from({ length: 25 }, (_, index) =>
      makeResult({ url: `https://example.com/page-${index}` }),
    );

    printConsoleReport(buildReport(results));
    const printed = output();

    expect(printed).toContain('✓ Valid links (25)');
    expect(printed).toContain('... and 5 more');
    expect(printed).toContain('https://example.com/page-19');
    expect(printed).not.toContain('https://example.com/page-20');
  });

  it('suggests the URLDN shortener for long urls', () => {
    printConsoleReport(buildReport([makeResult({ isTooLong: true })]));
    expect(output()).toContain('https://www.urldn.com');
  });

  it('prints only the summary when there are no results', () => {
    printConsoleReport(buildReport([]));
    const printed = output();

    expect(printed).toContain('Summary');
    expect(printed).toContain('Files: 1   Links: 0 (0 unique)   Time: 1.5s');
    expect(printed).not.toContain('Valid links');
    expect(printed).not.toContain('Broken');
    expect(printed).not.toContain('Insecure HTTP');
    expect(printed).not.toContain('Long URLs');
  });

  it('renders every counter in the summary footer', () => {
    const report = buildReport([], {
      ok: 18,
      redirects: 2,
      broken: 1,
      timeouts: 3,
      malformed: 4,
      insecureHttp: 5,
      tooLong: 6,
    });

    printConsoleReport(report);
    expect(output()).toContain('18 ok  2 redirect  1 broken  3 timeout  4 malformed  5 http  6 long');
  });
});
