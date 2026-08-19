import { beforeEach, describe, expect, it, vi } from 'vitest';

const { headMock, getMock, createMock } = vi.hoisted(() => {
  const headMock = vi.fn();
  const getMock = vi.fn();
  return { headMock, getMock, createMock: vi.fn(() => ({ head: headMock, get: getMock })) };
});

vi.mock('axios', () => ({ default: { create: createMock } }));

const { checkUrl, performRequest } = await import('../src/checker.js');

function response(status: number, location?: string) {
  return { status, headers: location ? { location } : {} };
}

beforeEach(() => {
  headMock.mockReset();
  getMock.mockReset();
  createMock.mockClear();
});

describe('performRequest', () => {
  it('returns the status of a direct response without following redirects', async () => {
    headMock.mockResolvedValue(response(200));

    const result = await performRequest('https://example.com/ok', 5000);

    expect(result).toEqual({
      statusCode: 200,
      redirectChain: [],
      finalUrl: 'https://example.com/ok',
    });
    expect(getMock).not.toHaveBeenCalled();
  });

  it('creates a client with the requested timeout and manual redirect handling', async () => {
    headMock.mockResolvedValue(response(200));

    await performRequest('https://example.com/ok', 1234);

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 1234, maxRedirects: 0 }),
    );
  });

  it.each([405, 501])('retries with GET when HEAD returns %i', async (status) => {
    headMock.mockResolvedValue(response(status));
    getMock.mockResolvedValue(response(200));

    const result = await performRequest('https://example.com/head-rejected', 5000);

    expect(getMock).toHaveBeenCalledWith('https://example.com/head-rejected');
    expect(result.statusCode).toBe(200);
  });

  it('retries with GET when HEAD throws', async () => {
    headMock.mockRejectedValue(new Error('socket hang up'));
    getMock.mockResolvedValue(response(204));

    const result = await performRequest('https://example.com/no-head', 5000);

    expect(result.statusCode).toBe(204);
  });

  it('follows a redirect chain and reports the final url', async () => {
    headMock
      .mockResolvedValueOnce(response(301, 'https://example.com/step-2'))
      .mockResolvedValueOnce(response(302, 'https://example.com/final'))
      .mockResolvedValueOnce(response(200));

    const result = await performRequest('https://example.com/step-1', 5000);

    expect(result).toEqual({
      statusCode: 200,
      redirectChain: ['https://example.com/step-1', 'https://example.com/step-2'],
      finalUrl: 'https://example.com/final',
    });
  });

  it('resolves relative Location headers against the current url', async () => {
    headMock.mockResolvedValueOnce(response(302, '/moved')).mockResolvedValueOnce(response(200));

    const result = await performRequest('https://example.com/docs/page', 5000);

    expect(result.finalUrl).toBe('https://example.com/moved');
  });

  it('treats a 3xx response without a Location header as the final response', async () => {
    headMock.mockResolvedValue(response(304));

    const result = await performRequest('https://example.com/cached', 5000);

    expect(result.statusCode).toBe(304);
    expect(result.redirectChain).toEqual([]);
  });

  it('throws once the redirect limit is exceeded', async () => {
    let hop = 0;
    headMock.mockImplementation(async () => {
      hop += 1;
      return response(301, `https://example.com/hop-${hop}`);
    });

    await expect(performRequest('https://example.com/loop', 5000)).rejects.toThrow(
      'Too many redirects (> 10)',
    );
  });
});

describe('checkUrl with the real request path', () => {
  it('uses performRequest when no requestFn override is given', async () => {
    headMock.mockResolvedValue(response(200));

    const result = await checkUrl('https://example.com/ok', { timeout: 5000 });

    expect(headMock).toHaveBeenCalledWith('https://example.com/ok');
    expect(result.status).toBe('ok');
  });

  it('reports a redirect limit failure as broken', async () => {
    headMock.mockImplementation(async () => response(301, 'https://example.com/next'));

    const result = await checkUrl('https://example.com/loop', { timeout: 5000 });

    expect(result.status).toBe('broken');
    expect(result.error).toContain('Too many redirects');
  });
});
