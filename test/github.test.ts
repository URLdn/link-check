import * as core from '@actions/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBooleanInput, getNumberInput, runAction } from '../src/github.js';

vi.mock('@actions/github', () => ({
  context: {
    payload: { pull_request: { number: 42 } },
    repo: { owner: 'owner', repo: 'repo' },
  },
  getOctokit: vi.fn(() => ({
    rest: {
      issues: {
        listComments: vi.fn().mockRejectedValue(new Error('comment service unavailable')),
      },
    },
  })),
}));

vi.mock('../src/scanner.js', () => ({
  runScan: vi.fn(async () => ({
    config: {},
    files: [],
    results: [],
    fileErrors: [],
    summary: {
      filesScanned: 0,
      filesFailed: 0,
      totalLinks: 0,
      uniqueLinks: 0,
      ok: 0,
      redirects: 0,
      broken: 0,
      timeouts: 0,
      malformed: 0,
      insecureHttp: 0,
      tooLong: 0,
      durationMs: 0,
    },
  })),
}));

vi.mock('../src/report.js', () => ({
  toMarkdownReport: vi.fn(() => '# report'),
  writeJsonReport: vi.fn(),
}));

describe('GitHub Action input validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unrecognized boolean values', () => {
    vi.spyOn(core, 'getInput').mockReturnValue('sometimes');
    expect(() => getBooleanInput('fail-on-broken', true)).toThrow('fail-on-broken');
    expect(() => getBooleanInput('fail-on-broken', true)).toThrow('sometimes');
  });

  it('rejects invalid numeric values instead of using the fallback', () => {
    vi.spyOn(core, 'getInput').mockReturnValue('not-a-number');
    expect(() => getNumberInput('max-url-length', 80)).toThrow('max-url-length');
    expect(() => getNumberInput('max-url-length', 80)).toThrow('not-a-number');
  });

  it('downgrades PR comment failures to warnings', async () => {
    vi.spyOn(core, 'getInput').mockImplementation((name) => (name === 'github-token' ? 'token' : ''));
    vi.spyOn(core.summary, 'addRaw').mockReturnValue({
      write: vi.fn().mockResolvedValue(undefined),
    } as never);
    const warning = vi.spyOn(core, 'warning').mockImplementation(() => undefined);
    const setFailed = vi.spyOn(core, 'setFailed').mockImplementation(() => undefined);

    await runAction();

    expect(warning).toHaveBeenCalledWith(expect.stringContaining('comment service unavailable'));
    expect(setFailed).not.toHaveBeenCalled();
  });
});
