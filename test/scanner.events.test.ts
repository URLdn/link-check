import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveConfig } from '../src/config.js';
import { findFiles, runScan } from '../src/scanner.js';
import type { CheckResult } from '../src/checker.js';
import type { ScannedLinkResult } from '../src/scanner.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'urldn-link-check-events-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function fakeCheck(statuses: Record<string, Partial<CheckResult>> = {}) {
  return async (url: string): Promise<CheckResult> => ({
    url,
    status: 'ok',
    redirectChain: [],
    isHttp: url.startsWith('http://'),
    durationMs: 1,
    ...(statuses[url] ?? {}),
  });
}

describe('findFiles', () => {
  it('accepts a single markdown file as the path', async () => {
    const file = join(dir, 'a.md');
    await writeFile(file, '# A');

    const files = await findFiles(resolveConfig({ path: file }));

    expect(files).toEqual([file]);
  });

  it('ignores a non-markdown file passed directly as the path', async () => {
    const file = join(dir, 'notes.txt');
    await writeFile(file, 'hello');

    const files = await findFiles(resolveConfig({ path: file }));

    expect(files).toEqual([]);
  });

  it('handles a trailing slash on a directory path', async () => {
    await writeFile(join(dir, 'a.md'), '# A');

    const files = await findFiles(resolveConfig({ path: `${dir}/` }));

    expect(files.some((f) => f.endsWith('a.md'))).toBe(true);
  });

  it('finds nested files and skips default-ignored directories', async () => {
    await mkdir(join(dir, 'guides'), { recursive: true });
    await mkdir(join(dir, 'node_modules'), { recursive: true });
    await writeFile(join(dir, 'guides', 'nested.markdown'), '# Nested');
    await writeFile(join(dir, 'node_modules', 'dep.md'), '# Dep');

    const files = await findFiles(resolveConfig({ path: dir }));

    expect(files.some((f) => f.endsWith('nested.markdown'))).toBe(true);
    expect(files.some((f) => f.includes('node_modules'))).toBe(false);
  });

  it('honours user-supplied ignore patterns and de-duplicates results', async () => {
    await writeFile(join(dir, 'a.md'), '# A');
    await writeFile(join(dir, 'skip.md'), '# Skip');

    const files = await findFiles(resolveConfig({ path: dir, ignore: ['**/skip.md'] }));

    expect(files).toHaveLength(1);
    expect(files[0]?.endsWith('a.md')).toBe(true);
  });
});

describe('runScan events', () => {
  it('reports discovered files and every checked link', async () => {
    await writeFile(
      join(dir, 'a.md'),
      '[one](https://example.com/one)\n[two](https://example.com/two)',
    );

    const foundFiles: string[][] = [];
    const checked: Array<{ url: string; index: number; total: number }> = [];

    await runScan(resolveConfig({ path: dir, concurrency: 1 }), {
      checkUrlFn: fakeCheck(),
      onFileFound: (files) => foundFiles.push(files),
      onLinkChecked: (result: ScannedLinkResult, index: number, total: number) => {
        checked.push({ url: result.url, index, total });
      },
    });

    expect(foundFiles).toHaveLength(1);
    expect(foundFiles[0]?.[0]?.endsWith('a.md')).toBe(true);
    expect(checked).toEqual([
      { url: 'https://example.com/one', index: 1, total: 2 },
      { url: 'https://example.com/two', index: 2, total: 2 },
    ]);
  });

  it('passes the configured timeout to the check function', async () => {
    await writeFile(join(dir, 'a.md'), '[one](https://example.com/one)');
    const timeouts: number[] = [];

    await runScan(resolveConfig({ path: dir, timeout: 1234 }), {
      checkUrlFn: async (url, timeout) => {
        timeouts.push(timeout);
        return { url, status: 'ok', redirectChain: [], isHttp: false, durationMs: 1 };
      },
    });

    expect(timeouts).toEqual([1234]);
  });

  it('counts timeouts, malformed urls, redirects, and insecure http links', async () => {
    await writeFile(
      join(dir, 'a.md'),
      [
        '[slow](https://example.com/slow)',
        '[bad](https://example.com/bad)',
        '[old](https://example.com/old)',
        '[legacy](http://example.com/legacy)',
        '[nope](https://example.com/nope)',
      ].join('\n'),
    );

    const report = await runScan(resolveConfig({ path: dir }), {
      checkUrlFn: fakeCheck({
        'https://example.com/slow': { status: 'timeout' },
        'https://example.com/bad': { status: 'broken' },
        'https://example.com/old': { status: 'redirect' },
        'https://example.com/nope': { status: 'malformed' },
      }),
    });

    expect(report.summary).toMatchObject({
      ok: 1,
      redirects: 1,
      broken: 1,
      timeouts: 1,
      malformed: 1,
      insecureHttp: 1,
    });
  });

  it('returns an empty report when no files match', async () => {
    const report = await runScan(resolveConfig({ path: dir }), { checkUrlFn: fakeCheck() });

    expect(report.files).toEqual([]);
    expect(report.results).toEqual([]);
    expect(report.summary.filesScanned).toBe(0);
    expect(report.summary.totalLinks).toBe(0);
    expect(report.summary.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('includes the resolved config in the report', async () => {
    await writeFile(join(dir, 'a.md'), '[one](https://example.com/one)');

    const config = resolveConfig({ path: dir, maxUrlLength: 10 });
    const report = await runScan(config, { checkUrlFn: fakeCheck() });

    expect(report.config).toEqual(config);
    expect(report.results[0]?.isTooLong).toBe(true);
  });
});
