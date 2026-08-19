import axios from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { checkUrl, performRequest } from '../src/checker.js';

vi.mock('axios', () => ({
  default: {
    create: vi.fn(),
    isAxiosError: (error: unknown) =>
      typeof error === 'object' && error !== null && 'isAxiosError' in error,
  },
}));

describe('checkUrl', () => {
  it('classifies a 200 response as ok', async () => {
    const result = await checkUrl('https://example.com/ok', {
      timeout: 5000,
      requestFn: async () => ({ statusCode: 200, redirectChain: [], finalUrl: 'https://example.com/ok' }),
    });
    expect(result.status).toBe('ok');
    expect(result.statusCode).toBe(200);
  });

  it('classifies a 404 response as broken', async () => {
    const result = await checkUrl('https://example.com/missing', {
      timeout: 5000,
      requestFn: async () => ({ statusCode: 404, redirectChain: [], finalUrl: 'https://example.com/missing' }),
    });
    expect(result.status).toBe('broken');
    expect(result.statusCode).toBe(404);
  });

  it('classifies a 500 response as broken', async () => {
    const result = await checkUrl('https://example.com/error', {
      timeout: 5000,
      requestFn: async () => ({ statusCode: 500, redirectChain: [], finalUrl: 'https://example.com/error' }),
    });
    expect(result.status).toBe('broken');
  });

  it('classifies a 3xx response with a redirect chain as redirect', async () => {
    const result = await checkUrl('https://example.com/old', {
      timeout: 5000,
      requestFn: async () => ({
        statusCode: 301,
        redirectChain: ['https://example.com/old'],
        finalUrl: 'https://example.com/new',
      }),
    });
    expect(result.status).toBe('redirect');
    expect(result.redirectChain).toEqual(['https://example.com/old']);
    expect(result.finalUrl).toBe('https://example.com/new');
  });

  it('flags malformed URLs without making a request', async () => {
    let called = false;
    const result = await checkUrl('not a url', {
      timeout: 5000,
      requestFn: async () => {
        called = true;
        return { statusCode: 200, redirectChain: [], finalUrl: 'not a url' };
      },
    });
    expect(result.status).toBe('malformed');
    expect(called).toBe(false);
  });

  it('flags ftp:// and other non-http(s) protocols as malformed', async () => {
    const result = await checkUrl('ftp://example.com/file', { timeout: 5000 });
    expect(result.status).toBe('malformed');
  });

  it('marks http:// URLs as insecure regardless of status', async () => {
    const result = await checkUrl('http://example.com/insecure', {
      timeout: 5000,
      requestFn: async () => ({ statusCode: 200, redirectChain: [], finalUrl: 'http://example.com/insecure' }),
    });
    expect(result.isHttp).toBe(true);
    expect(result.status).toBe('ok');
  });

  it('classifies a timeout error as timeout', async () => {
    const result = await checkUrl('https://example.com/slow', {
      timeout: 50,
      requestFn: async () => {
        const error = new Error('timeout of 50ms exceeded');
        (error as { code?: string }).code = 'ECONNABORTED';
        throw error;
      },
    });
    expect(result.status).toBe('timeout');
  });

  it('classifies a generic network error as broken', async () => {
    const result = await checkUrl('https://example.com/dns-fail', {
      timeout: 5000,
      requestFn: async () => {
        throw new Error('getaddrinfo ENOTFOUND example.com');
      },
    });
    expect(result.status).toBe('broken');
    expect(result.error).toContain('ENOTFOUND');
  });

  it('includes a wrapped cause chain in network errors', async () => {
    const headError = new Error('HEAD failed');
    const getError = new Error('GET failed', { cause: headError });
    const result = await checkUrl('https://example.com/failure', {
      timeout: 5000,
      requestFn: async () => {
        throw getError;
      },
    });

    expect(result.error).toContain('GET failed');
    expect(result.error).toContain('HEAD failed');
  });

  it('reports the actual value for non-Error throws', async () => {
    const result = await checkUrl('https://example.com/failure', {
      timeout: 5000,
      requestFn: async () => {
        throw 'connection refused';
      },
    });

    expect(result.error).toContain('connection refused');
  });
});

describe('performRequest', () => {
  it('does not retry a timed-out HEAD request with GET', async () => {
    const head = vi.fn().mockRejectedValue(Object.assign(new Error('request timeout'), { code: 'ETIMEDOUT' }));
    const get = vi.fn();
    vi.mocked(axios.create).mockReturnValue({ head, get } as never);

    await expect(performRequest('https://example.com/slow', 100)).rejects.toMatchObject({
      code: 'ETIMEDOUT',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('preserves the HEAD error as the cause when GET also fails', async () => {
    const headError = new Error('HEAD rejected');
    const head = vi.fn().mockRejectedValue(headError);
    const get = vi.fn().mockRejectedValue(new Error('GET rejected'));
    vi.mocked(axios.create).mockReturnValue({ head, get } as never);

    await expect(performRequest('https://example.com/failure', 100)).rejects.toMatchObject({
      cause: headError,
    });
  });
});
