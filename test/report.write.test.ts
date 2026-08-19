import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toMarkdownReport, writeJsonReport, writeMarkdownReport } from '../src/report.js';
import { resolveConfig } from '../src/config.js';
import type { ScanReport, ScannedLinkResult } from '../src/scanner.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'urldn-link-check-report-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function makeResult(overrides: Partial<ScannedLinkResult> = {}): ScannedLinkResult {
  return {
    url: 'https://example.com/ok',
    status: 'ok',
    statusCode: 200,
    redirectChain: [],
    isHttp: false,
    durationMs: 5,
    occurrences: [{ url: 'https://example.com/ok', file: 'docs/a.md', line: 1, column: 1 }],
    isDuplicate: false,
    isTooLong: false,
    ...overrides,
  };
}

function buildReport(results: ScannedLinkResult[]): ScanReport {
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
      durationMs: 42,
    },
  };
}

describe('writeJsonReport', () => {
  it('writes a parsable JSON report to disk', async () => {
    const outputPath = join(dir, 'report.json');
    await writeJsonReport(buildReport([makeResult()]), outputPath);

    const raw = await readFile(outputPath, 'utf-8');
    expect(raw.endsWith('\n')).toBe(true);

    const parsed = JSON.parse(raw) as { summary: { ok: number }; links: Array<{ url: string }> };
    expect(parsed.summary.ok).toBe(1);
    expect(parsed.links[0]?.url).toBe('https://example.com/ok');
  });
});

describe('writeMarkdownReport', () => {
  it('writes the rendered markdown report to disk', async () => {
    const outputPath = join(dir, 'report.md');
    const report = buildReport([makeResult()]);
    await writeMarkdownReport(report, outputPath);

    const raw = await readFile(outputPath, 'utf-8');
    expect(raw).toBe(`${toMarkdownReport(report)}\n`);
    expect(raw).toContain('urldn-link-check report');
  });
});

describe('toMarkdownReport issue details', () => {
  it.each([
    ['redirect', '↪️'],
    ['broken', '❌'],
    ['timeout', '⏱️'],
    ['malformed', '🚫'],
    ['insecure-http', 'ℹ️'],
  ] as const)('uses the %s emoji', (status, emoji) => {
    const markdown = toMarkdownReport(buildReport([makeResult({ status })]));
    expect(markdown).toContain(`${emoji} \`https://example.com/ok\``);
  });

  it('renders the redirect chain, status code, and error', () => {
    const markdown = toMarkdownReport(
      buildReport([
        makeResult({
          status: 'redirect',
          statusCode: 301,
          error: 'Moved',
          redirectChain: ['https://example.com/old'],
          finalUrl: 'https://example.com/new',
        }),
      ]),
    );

    expect(markdown).toContain('- Error: Moved');
    expect(markdown).toContain('- HTTP status: 301');
    expect(markdown).toContain('- Redirect chain: https://example.com/old → https://example.com/new');
  });

  it('flags insecure http links as an issue', () => {
    const markdown = toMarkdownReport(
      buildReport([makeResult({ url: 'http://example.com/legacy', isHttp: true })]),
    );

    expect(markdown).toContain('Uses insecure `http://`');
  });

  it('reports how many times a duplicated link is referenced', () => {
    const markdown = toMarkdownReport(
      buildReport([
        makeResult({
          isDuplicate: true,
          occurrences: [
            { url: 'https://example.com/ok', file: 'docs/a.md', line: 1, column: 1 },
            { url: 'https://example.com/ok', file: 'docs/b.md', line: 7, column: 2 },
          ],
        }),
      ]),
    );

    expect(markdown).toContain('Referenced 2 times');
    expect(markdown).toContain('docs/b.md:7:2');
  });

  it('renders the status counts table', () => {
    const markdown = toMarkdownReport(buildReport([makeResult({ status: 'broken' })]));
    expect(markdown).toContain('| ❌ Broken | 1 |');
    expect(markdown).toContain('| ✅ OK | 0 |');
  });
});
