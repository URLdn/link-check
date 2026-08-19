import chalk, { type ChalkInstance } from 'chalk';
import type { ScanReport, ScannedLinkResult } from './scanner.js';
import { formatDuration, truncateUrl } from './utils.js';
import { URLDN_SHORTENER_URL } from './constants.js';
import { isFailureStatus, isHealthy, STATUS_DISPLAY, SUMMARY_ROWS, type StatusColor } from './link-status.js';

const COLORS: Record<StatusColor, ChalkInstance> = {
  green: chalk.green,
  yellow: chalk.yellow,
  red: chalk.red,
  cyan: chalk.cyan,
  gray: chalk.gray,
};

/** Prints a single line for a checked link while a scan is in progress (verbose mode). */
export function printVerboseLine(result: ScannedLinkResult): void {
  const { symbol, color } = STATUS_DISPLAY[result.status];
  const url = truncateUrl(result.url, 90);
  console.log(`${COLORS[color](symbol)} ${url} ${chalk.dim(`(${formatDuration(result.durationMs)})`)}`);
}

interface Section {
  heading: string;
  icon: string;
  color: StatusColor;
  results: ScannedLinkResult[];
  /** Maximum number of entries to print before collapsing the rest. */
  limit?: number;
  /** Extra text appended to the URL line. */
  suffix?: (result: ScannedLinkResult) => string;
  /** Additional dimmed lines printed underneath the URL line. */
  details?: (result: ScannedLinkResult) => string[];
  /** Dimmed line printed once, after all entries. */
  footer?: string;
}

/** Prints one titled group of results, sharing layout across all report sections. */
function printSection(section: Section): void {
  const { results, limit, color, icon } = section;
  if (results.length === 0) return;

  const paint = COLORS[color];
  console.log(paint(`\n${section.heading} (${results.length})`));

  const shown = limit === undefined ? results : results.slice(0, limit);
  for (const result of shown) {
    const suffix = section.suffix?.(result) ?? '';
    console.log(`  ${paint(icon)} ${truncateUrl(result.url)}${suffix}`);
    for (const detail of section.details?.(result) ?? []) {
      console.log(chalk.dim(`      ${detail}`));
    }
  }

  if (limit !== undefined && results.length > limit) {
    console.log(chalk.dim(`  ... and ${results.length - limit} more`));
  }
  if (section.footer) console.log(chalk.dim(`      ${section.footer}`));
}

function redirectChainLine(result: ScannedLinkResult): string[] {
  if (result.redirectChain.length <= 1) return [];
  return [`chain: ${[...result.redirectChain, result.finalUrl].join(' → ')}`];
}

/** Prints the full human-readable console report after a scan completes. */
export function printConsoleReport(report: ScanReport): void {
  const { summary, results } = report;

  console.log('');
  console.log(chalk.bold('urldn-link-check report'));
  console.log(chalk.dim('─'.repeat(48)));

  printSection({
    heading: '✓ Valid links',
    icon: '✓',
    color: 'green',
    results: results.filter(isHealthy),
    limit: 20,
  });

  printSection({
    heading: '⚠ Redirects',
    icon: '⚠',
    color: 'yellow',
    results: results.filter((r) => r.status === 'redirect'),
    suffix: (result) => ` ${chalk.dim(`[${result.statusCode}]`)}`,
    details: redirectChainLine,
  });

  printSection({
    heading: '✖ Broken',
    icon: '✖',
    color: 'red',
    results: results.filter((r) => isFailureStatus(r.status)),
    suffix: (result) => {
      const location = result.occurrences[0];
      return location ? ` ${chalk.dim(`(${location.file}:${location.line})`)}` : '';
    },
    details: (result) => (result.error ? [result.error] : []),
  });

  printSection({
    heading: '🔓 Insecure HTTP',
    icon: '🔓',
    color: 'yellow',
    results: results.filter((r) => r.isHttp),
  });

  printSection({
    heading: '⚡ Long URLs',
    icon: '⚡',
    color: 'cyan',
    results: results.filter((r) => r.isTooLong),
    suffix: (result) => ` ${chalk.dim(`(${result.url.length} chars)`)}`,
    footer: `Suggestion: shorten long URLs with URLDN — ${URLDN_SHORTENER_URL}`,
  });

  console.log('');
  console.log(chalk.dim('─'.repeat(48)));
  console.log(chalk.bold('Summary'));
  console.log(
    `  Files: ${summary.filesScanned}   Links: ${summary.totalLinks} (${summary.uniqueLinks} unique)   ` +
      `Time: ${formatDuration(summary.durationMs)}`,
  );
  console.log(
    `  ${SUMMARY_ROWS.map((row) => COLORS[row.color](`${summary[row.key]} ${row.shortLabel}`)).join('  ')}`,
  );
  console.log('');
}
