import axios, { type AxiosError } from 'axios';
import { isInsecureHttp, isValidUrl } from './utils.js';

export type LinkStatus = 'ok' | 'redirect' | 'broken' | 'timeout' | 'malformed' | 'insecure-http';

export interface CheckOptions {
  timeout: number;
  /** Optional override, mainly for tests, to substitute the HTTP client. */
  requestFn?: typeof performRequest;
}

export interface CheckResult {
  url: string;
  status: LinkStatus;
  statusCode?: number;
  redirectChain: string[];
  finalUrl?: string;
  error?: string;
  isHttp: boolean;
  durationMs: number;
}

const MAX_REDIRECTS = 10;

/**
 * Checks a single URL and classifies the result. HTTP is always attempted
 * with `HEAD` first, falling back to `GET` for servers that reject HEAD
 * requests (405/501), which is common enough to warrant a retry rather
 * than a false "broken" report.
 */
export async function checkUrl(url: string, options: CheckOptions): Promise<CheckResult> {
  const started = Date.now();
  const isHttp = isInsecureHttp(url);

  const result = (fields: ResultFields): CheckResult => ({
    url,
    isHttp,
    redirectChain: [],
    durationMs: Date.now() - started,
    ...fields,
  });

  if (!isValidUrl(url)) {
    return result({
      status: 'malformed',
      error: 'URL is malformed or uses an unsupported protocol',
    });
  }

  const requestFn = options.requestFn ?? performRequest;

  try {
    const { statusCode, redirectChain, finalUrl } = await requestFn(url, options.timeout);
    const status = classifyStatusCode(statusCode, redirectChain.length > 0);

    return result({
      status,
      statusCode,
      redirectChain,
      finalUrl,
      error: status === 'broken' ? `Received HTTP ${statusCode}` : undefined,
    });
  } catch (error) {
    const axiosError = error as AxiosError;

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return result({
        status: 'timeout',
        error: `Request timed out after ${options.timeout}ms`,
      });
    }

    return result({
      status: 'broken',
      error: axiosError.message ?? 'Unknown network error',
    });
  }
}

type ResultFields = Omit<CheckResult, 'url' | 'isHttp' | 'durationMs' | 'redirectChain'> &
  Partial<Pick<CheckResult, 'redirectChain'>>;

function classifyStatusCode(statusCode: number, redirected: boolean): LinkStatus {
  if (statusCode >= 200 && statusCode < 300) return redirected ? 'redirect' : 'ok';
  if (statusCode >= 300 && statusCode < 400) return 'redirect';
  return 'broken';
}

interface RawRequestResult {
  statusCode: number;
  redirectChain: string[];
  finalUrl: string;
}

/**
 * Performs the actual network request, tracking every hop of a redirect
 * chain. Extracted as a standalone function so tests can inject a fake
 * implementation via `CheckOptions.requestFn`.
 */
export async function performRequest(url: string, timeout: number): Promise<RawRequestResult> {
  const redirectChain: string[] = [];

  const client = axios.create({
    timeout,
    maxRedirects: 0,
    validateStatus: () => true,
    headers: {
      'User-Agent': 'urldn-link-check (+https://github.com/urldn/link-check)',
    },
  });

  let currentUrl = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response;
    try {
      response = await client.head(currentUrl);
      // Some servers (incorrectly) reject HEAD; retry with GET in that case.
      if (response.status === 405 || response.status === 501) {
        response = await client.get(currentUrl);
      }
    } catch {
      response = await client.get(currentUrl);
    }

    if (response.status >= 300 && response.status < 400 && response.headers.location) {
      const nextUrl = new URL(String(response.headers.location), currentUrl).toString();
      redirectChain.push(currentUrl);
      currentUrl = nextUrl;
      continue;
    }

    return { statusCode: response.status, redirectChain, finalUrl: currentUrl };
  }

  throw new Error(`Too many redirects (> ${MAX_REDIRECTS})`);
}
