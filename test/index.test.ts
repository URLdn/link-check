import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';

describe('public API surface', () => {
  it('exports every documented entry point', () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        'ConfigSchema',
        'DEFAULT_FILE_PATTERNS',
        'DEFAULT_IGNORE_PATTERNS',
        'checkUrl',
        'extractLinksFromMarkdown',
        'findFiles',
        'printConsoleReport',
        'printVerboseLine',
        'resolveConfig',
        'runScan',
        'toJsonReport',
        'toMarkdownReport',
        'writeJsonReport',
        'writeMarkdownReport',
      ].sort(),
    );
  });

  it('re-exports working implementations, not placeholders', () => {
    expect(api.resolveConfig({ path: 'docs' }).maxUrlLength).toBe(80);
    expect(api.extractLinksFromMarkdown('[a](https://example.com)')).toHaveLength(1);
    expect(api.DEFAULT_FILE_PATTERNS).toContain('**/*.md');
    expect(api.DEFAULT_IGNORE_PATTERNS).toContain('**/node_modules/**');
  });
});
