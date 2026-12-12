import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import type { AppOptions } from './app.ts';
import type { ChainResult } from './redirect-chain/index.ts';

const completed: ChainResult = {
  outcome: 'completed',
  hops: [
    { url: 'https://example.com/', status: 200, location: null, address: '8.8.8.8', durationMs: 5 },
  ],
  finalUrl: 'https://example.com/',
  failedUrl: null,
  detail: null,
};

let app: FastifyInstance | undefined;

async function createApp(overrides: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  app = await buildApp({
    checkChain: () => Promise.resolve(completed),
    maxConcurrentChecks: 4,
    checksPerMinute: 60,
    logger: false,
    ...overrides,
  });
  return app;
}

function postCheck(target: FastifyInstance, payload: unknown) {
  return target.inject({ method: 'POST', url: '/api/check', payload: payload as object });
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('server app', () => {
  it('answers the health check', async () => {
    const target = await createApp();

    const response = await target.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('passes the trimmed URL to the checker and returns its result', async () => {
    const checkChain = vi.fn(() => Promise.resolve(completed));
    const target = await createApp({ checkChain });

    const response = await postCheck(target, { url: '  https://example.com/  ' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(completed);
    expect(checkChain).toHaveBeenCalledWith('https://example.com/');
  });

  it.each([
    ['a missing url', {}],
    ['an empty url', { url: '' }],
    ['a non-string url', { url: 42 }],
    ['an overly long url', { url: `https://example.com/${'a'.repeat(2100)}` }],
  ])('rejects %s with 400', async (_name, payload) => {
    const checkChain = vi.fn(() => Promise.resolve(completed));
    const target = await createApp({ checkChain });

    const response = await postCheck(target, payload);

    expect(response.statusCode).toBe(400);
    expect(checkChain).not.toHaveBeenCalled();
  });

  it('answers 503 while the concurrency limit is reached', async () => {
    let release: () => void = () => {};
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const firstCheck = new Promise<ChainResult>((resolve) => {
      release = () => resolve(completed);
    });
    const checkChain = vi
      .fn<() => Promise<ChainResult>>()
      .mockImplementationOnce(() => {
        markStarted();
        return firstCheck;
      })
      .mockImplementation(() => Promise.resolve(completed));
    const target = await createApp({ checkChain, maxConcurrentChecks: 1 });

    const first = postCheck(target, { url: 'https://example.com/' });
    await started;
    const second = await postCheck(target, { url: 'https://example.com/' });
    release();

    expect(second.statusCode).toBe(503);
    expect((await first).statusCode).toBe(200);
    const third = await postCheck(target, { url: 'https://example.com/' });
    expect(third.statusCode).toBe(200);
  });

  it('answers 429 once the per-minute limit is used up', async () => {
    const target = await createApp({ checksPerMinute: 2 });

    const codes = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      codes.push((await postCheck(target, { url: 'https://example.com/' })).statusCode);
    }

    expect(codes).toEqual([200, 200, 429]);
  });
});
