import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkRedirectChain, defaultCheckOptions } from './check-redirect-chain.ts';
import type { CheckOptions } from './check-redirect-chain.ts';
import type { Resolver } from './guarded-lookup.ts';

type Route = (request: IncomingMessage, response: ServerResponse) => void;

function redirect(status: number, location: string): Route {
  return (_request, response) => {
    response.writeHead(status, { location });
    response.end();
  };
}

const ok: Route = (_request, response) => {
  response.writeHead(200, { 'content-type': 'text/plain' });
  response.end('a'.repeat(1_000_000));
};

let server: Server;
let port = 0;
let unusedPort = 0;

const routes: Record<string, Route> = {
  '/ok': ok,
  '/chain/start': redirect(301, '/chain/middle'),
  '/chain/middle': redirect(302, 'final'),
  '/chain/final': ok,
  '/loop/a': redirect(301, '/loop/b'),
  '/loop/b': redirect(301, '/loop/a'),
  '/no-location': (_request, response) => {
    response.writeHead(301);
    response.end();
  },
  '/not-modified-style': redirect(300, '/ok'),
  '/invalid-location': redirect(302, 'http://'),
  '/to-internal-host': (_request, response) => {
    response.writeHead(301, { location: `http://internal.test:${port}/ok` });
    response.end();
  },
  '/to-internal-ip': (_request, response) => {
    response.writeHead(301, { location: `http://127.0.0.2:${port}/ok` });
    response.end();
  },
  '/hang': () => {},
};

function handle(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url ?? '/';
  const endless = /^\/endless\/(\d+)$/.exec(path);
  if (endless) {
    redirect(301, `/endless/${Number(endless[1]) + 1}`)(request, response);
    return;
  }
  const route = routes[path];
  if (route) {
    route(request, response);
    return;
  }
  response.writeHead(404);
  response.end();
}

function listen(target: Server): Promise<number> {
  return new Promise((resolve) => {
    target.listen(0, '127.0.0.1', () => resolve((target.address() as AddressInfo).port));
  });
}

const hosts: Record<string, string> = {
  'site.test': '127.0.0.1',
  'internal.test': '127.0.0.2',
};

const fakeResolver: Resolver = (hostname) => {
  const address = hosts[hostname];
  if (address === undefined) {
    return Promise.reject(
      Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }),
    );
  }
  return Promise.resolve([{ address, family: 4 }]);
};

const testOptions: CheckOptions = {
  ...defaultCheckOptions,
  allowedPorts: null,
  isAllowedAddress: (address) => address === '127.0.0.1',
  resolve: fakeResolver,
  maxRedirects: 3,
  connectTimeoutMs: 1_000,
  headersTimeoutMs: 300,
  totalTimeoutMs: 5_000,
};

const site = (path: string) => `http://site.test:${port}${path}`;

beforeAll(async () => {
  server = createServer(handle);
  port = await listen(server);
  const probe = createServer();
  unusedPort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe('checkRedirectChain', () => {
  it('reports a single hop for a page without redirects', async () => {
    const result = await checkRedirectChain(site('/ok'), testOptions);

    expect(result).toMatchObject({ outcome: 'completed', finalUrl: site('/ok'), detail: null });
    expect(result.hops).toHaveLength(1);
    expect(result.hops[0]).toMatchObject({
      url: site('/ok'),
      status: 200,
      location: null,
      address: '127.0.0.1',
    });
  });

  it('follows absolute and relative redirects and records every hop', async () => {
    const result = await checkRedirectChain(site('/chain/start'), testOptions);

    expect(result.outcome).toBe('completed');
    expect(result.finalUrl).toBe(site('/chain/final'));
    expect(result.hops.map((hop) => [hop.url, hop.status, hop.location])).toEqual([
      [site('/chain/start'), 301, '/chain/middle'],
      [site('/chain/middle'), 302, 'final'],
      [site('/chain/final'), 200, null],
    ]);
  });

  it('detects a redirect loop', async () => {
    const result = await checkRedirectChain(site('/loop/a'), testOptions);

    expect(result.outcome).toBe('redirect-loop');
    expect(result.failedUrl).toBe(site('/loop/a'));
    expect(result.hops.map((hop) => hop.status)).toEqual([301, 301]);
  });

  it('stops after the configured number of redirects', async () => {
    const result = await checkRedirectChain(site('/endless/0'), testOptions);

    expect(result.outcome).toBe('too-many-redirects');
    expect(result.hops).toHaveLength(testOptions.maxRedirects + 1);
    expect(result.failedUrl).toBe(site('/endless/4'));
  });

  it('treats a redirect status without Location as the final hop', async () => {
    const result = await checkRedirectChain(site('/no-location'), testOptions);

    expect(result.outcome).toBe('completed');
    expect(result.hops[0]).toMatchObject({ status: 301, location: null });
  });

  it('does not follow 3xx statuses that are not redirects', async () => {
    const result = await checkRedirectChain(site('/not-modified-style'), testOptions);

    expect(result.outcome).toBe('completed');
    expect(result.hops).toHaveLength(1);
    expect(result.hops[0]).toMatchObject({ status: 300, location: '/ok' });
  });

  it('reports an unparseable Location header', async () => {
    const result = await checkRedirectChain(site('/invalid-location'), testOptions);

    expect(result).toMatchObject({ outcome: 'invalid-location', detail: 'http://' });
    expect(result.hops).toHaveLength(1);
  });

  it('blocks the start URL when its host resolves to a non-public address', async () => {
    const result = await checkRedirectChain(`http://internal.test:${port}/ok`, testOptions);

    expect(result.outcome).toBe('blocked-address');
    expect(result.hops).toHaveLength(0);
    expect(result.detail).toContain('127.0.0.2');
  });

  it('blocks a redirect hop whose host resolves to a non-public address', async () => {
    const result = await checkRedirectChain(site('/to-internal-host'), testOptions);

    expect(result.outcome).toBe('blocked-address');
    expect(result.hops).toHaveLength(1);
    expect(result.failedUrl).toBe(`http://internal.test:${port}/ok`);
  });

  it('blocks a redirect hop that points to a non-public IP literal', async () => {
    const result = await checkRedirectChain(site('/to-internal-ip'), testOptions);

    expect(result.outcome).toBe('blocked-address');
    expect(result.hops).toHaveLength(1);
  });

  it('reports a timeout when the server does not answer', async () => {
    const result = await checkRedirectChain(site('/hang'), testOptions);

    expect(result.outcome).toBe('timeout');
    expect(result.hops).toHaveLength(0);
  });

  it('reports a refused connection as a network error', async () => {
    const result = await checkRedirectChain(`http://site.test:${unusedPort}/`, testOptions);

    expect(result).toMatchObject({ outcome: 'network-error', detail: 'ECONNREFUSED' });
  });

  it('reports an unknown host as a network error', async () => {
    const result = await checkRedirectChain('http://missing.test/', testOptions);

    expect(result).toMatchObject({ outcome: 'network-error', detail: 'ENOTFOUND' });
  });

  it('rejects unsupported URLs before making any request', async () => {
    const result = await checkRedirectChain('ftp://site.test/', testOptions);

    expect(result).toMatchObject({ outcome: 'unsupported-protocol', hops: [] });
  });

  it('blocks localhost with the default policy and the real system resolver', async () => {
    const result = await checkRedirectChain('http://localhost/', defaultCheckOptions);

    expect(result.outcome).toBe('blocked-address');
    expect(result.hops).toHaveLength(0);
  });
});
