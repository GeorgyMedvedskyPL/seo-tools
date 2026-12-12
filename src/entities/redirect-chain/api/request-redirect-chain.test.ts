import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHECK_ENDPOINT, requestRedirectChain } from './request-redirect-chain';
import type { ChainResult } from '../model/types';

const result: ChainResult = {
  outcome: 'completed',
  hops: [
    { url: 'https://example.com/', status: 200, location: null, address: '1.1.1.1', durationMs: 4 },
  ],
  finalUrl: 'https://example.com/',
  failedUrl: null,
  detail: null,
};

function stubFetch(implementation: () => Promise<Response>) {
  const fetchMock = vi.fn(implementation);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('requestRedirectChain', () => {
  it('posts the URL as JSON to the check endpoint and returns the result', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(Response.json(result)));

    const response = await requestRedirectChain('https://example.com/');

    expect(response).toEqual({ ok: true, result });
    expect(CHECK_ENDPOINT).toBe('/api/check');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/check',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/' }),
      }),
    );
  });

  it.each([
    [503, 'busy'],
    [429, 'rate-limited'],
    [400, 'invalid-request'],
    [500, 'request-failed'],
    [401, 'request-failed'],
  ])('maps HTTP %i to %s', async (status, error) => {
    stubFetch(() => Promise.resolve(new Response('{}', { status })));

    expect(await requestRedirectChain('https://example.com/')).toEqual({ ok: false, error });
  });

  it('reports a network failure as request-failed', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));

    expect(await requestRedirectChain('https://example.com/')).toEqual({
      ok: false,
      error: 'request-failed',
    });
  });

  it('reports a non-JSON success body as request-failed', async () => {
    stubFetch(() => Promise.resolve(new Response('<html>', { status: 200 })));

    expect(await requestRedirectChain('https://example.com/')).toEqual({
      ok: false,
      error: 'request-failed',
    });
  });

  it('rethrows when the request was aborted by the caller', async () => {
    const controller = new AbortController();
    controller.abort();
    stubFetch(() => Promise.reject(new DOMException('Aborted', 'AbortError')));

    await expect(requestRedirectChain('https://example.com/', controller.signal)).rejects.toThrow(
      'Aborted',
    );
  });
});
