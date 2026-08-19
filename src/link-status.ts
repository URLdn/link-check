import type { LinkStatus } from './checker.js';

/** Colour names shared by the console formatter; mapped to chalk in `formatter.ts`. */
export type StatusColor = 'green' | 'yellow' | 'red' | 'cyan' | 'gray';

/** Symbols used for a link status in the console report and the Markdown report. */
export interface StatusDisplay {
  /** Emoji used in Markdown output. */
  emoji: string;
  /** Single-width symbol used in console output. */
  symbol: string;
  color: StatusColor;
}

export const STATUS_DISPLAY: Record<LinkStatus, StatusDisplay> = {
  ok: { emoji: '✅', symbol: '✓', color: 'green' },
  redirect: { emoji: '↪️', symbol: '⚠', color: 'yellow' },
  broken: { emoji: '❌', symbol: '✖', color: 'red' },
  timeout: { emoji: '⏱️', symbol: '⏱', color: 'red' },
  malformed: { emoji: '🚫', symbol: '✖', color: 'red' },
  'insecure-http': { emoji: 'ℹ️', symbol: '•', color: 'gray' },
};

/** The per-status and per-flag counters shared by `ScanSummary` and the reporters. */
export interface StatusCounts {
  ok: number;
  redirects: number;
  broken: number;
  timeouts: number;
  malformed: number;
  insecureHttp: number;
  tooLong: number;
}

/**
 * Maps a link status onto the summary counter it increments. `insecure-http`
 * is tracked through the `isHttp` flag instead, so it has no counter here.
 */
export const STATUS_SUMMARY_KEY: Record<LinkStatus, keyof StatusCounts | null> = {
  ok: 'ok',
  redirect: 'redirects',
  broken: 'broken',
  timeout: 'timeouts',
  malformed: 'malformed',
  'insecure-http': null,
};

/** A single row of the summary table, in the order both reporters render it. */
export interface SummaryRow {
  key: keyof StatusCounts;
  emoji: string;
  /** Label used in the Markdown table. */
  label: string;
  /** Compact label used in the console summary line. */
  shortLabel: string;
  color: StatusColor;
}

export const SUMMARY_ROWS: readonly SummaryRow[] = [
  { key: 'ok', emoji: '✅', label: 'OK', shortLabel: 'ok', color: 'green' },
  { key: 'redirects', emoji: '↪️', label: 'Redirect', shortLabel: 'redirect', color: 'yellow' },
  { key: 'broken', emoji: '❌', label: 'Broken', shortLabel: 'broken', color: 'red' },
  { key: 'timeouts', emoji: '⏱️', label: 'Timeout', shortLabel: 'timeout', color: 'red' },
  { key: 'malformed', emoji: '🚫', label: 'Malformed', shortLabel: 'malformed', color: 'red' },
  { key: 'insecureHttp', emoji: '🔓', label: 'Insecure HTTP', shortLabel: 'http', color: 'yellow' },
  { key: 'tooLong', emoji: '📏', label: 'Too long', shortLabel: 'long', color: 'cyan' },
];

/** The minimal shape of a checked link the shared predicates need. */
export interface LinkFacets {
  status: LinkStatus;
  isHttp: boolean;
  isTooLong?: boolean;
  isDuplicate?: boolean;
}

/** Statuses that represent a link that could not be reached successfully. */
export function isFailureStatus(status: LinkStatus): boolean {
  return status === 'broken' || status === 'malformed' || status === 'timeout';
}

/** True when the link reached its target with no warnings attached. */
export function isHealthy(link: LinkFacets): boolean {
  return link.status === 'ok' && !link.isHttp && !link.isTooLong;
}

/** True when the link is worth reporting: a bad status or any warning flag. */
export function hasIssue(link: LinkFacets): boolean {
  return link.status !== 'ok' || link.isHttp || Boolean(link.isTooLong) || Boolean(link.isDuplicate);
}

/** The failure thresholds shared by the CLI and the GitHub Action. */
export interface FailureThresholds {
  failOnBroken: boolean;
  failOnRedirect: boolean;
  failOnHttp: boolean;
}

/** Decides whether a scan should exit non-zero, given the configured thresholds. */
export function shouldFailScan(
  counts: Pick<StatusCounts, 'broken' | 'redirects' | 'insecureHttp'>,
  thresholds: FailureThresholds,
): boolean {
  return (
    (thresholds.failOnBroken && counts.broken > 0) ||
    (thresholds.failOnRedirect && counts.redirects > 0) ||
    (thresholds.failOnHttp && counts.insecureHttp > 0)
  );
}
