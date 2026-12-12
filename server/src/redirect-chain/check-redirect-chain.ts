import { Agent, request } from 'undici';
import { BlockedAddressError, createGuardedLookup, systemResolver } from './guarded-lookup.ts';
import type { Resolver } from './guarded-lookup.ts';
import { isPublicAddress } from './ip-policy.ts';
import { checkUrl, ipLiteral } from './url-policy.ts';
import type { UrlPolicy, UrlRejection } from './url-policy.ts';

export type Hop = {
  url: string;
  status: number;
  location: string | null;
  address: string | null;
  durationMs: number;
};

export type ChainOutcome =
  | 'completed'
  | 'redirect-loop'
  | 'too-many-redirects'
  | 'invalid-location'
  | 'timeout'
  | 'network-error'
  | UrlRejection;

export type ChainResult = {
  outcome: ChainOutcome;
  hops: Hop[];
  finalUrl: string | null;
  failedUrl: string | null;
  detail: string | null;
};

export type CheckOptions = UrlPolicy & {
  resolve: Resolver;
  maxRedirects: number;
  connectTimeoutMs: number;
  headersTimeoutMs: number;
  totalTimeoutMs: number;
  userAgent: string;
};

export const defaultCheckOptions: CheckOptions = {
  isAllowedAddress: isPublicAddress,
  allowedPorts: new Set([80, 443]),
  resolve: systemResolver,
  maxRedirects: 10,
  connectTimeoutMs: 5_000,
  headersTimeoutMs: 10_000,
  totalTimeoutMs: 30_000,
  userAgent: 'SEO-Tools-Redirect-Checker/1.0',
};

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const TIMEOUT_CODES: ReadonlySet<string> = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ETIMEDOUT',
]);

function failure(
  outcome: ChainOutcome,
  hops: Hop[],
  failedUrl: string,
  detail: string | null,
): ChainResult {
  return { outcome, hops, finalUrl: null, failedUrl, detail };
}

function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const pending: unknown[] = [error];
  while (pending.length > 0 && chain.length < 20) {
    const current = pending.shift();
    if (!(current instanceof Error)) {
      continue;
    }
    chain.push(current);
    if (current instanceof AggregateError) {
      pending.push(...(current.errors as unknown[]));
    }
    if (current.cause !== undefined) {
      pending.push(current.cause);
    }
  }
  return chain;
}

function errorCode(error: unknown): string | null {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return null;
}

function classifyError(error: unknown): { outcome: ChainOutcome; detail: string } {
  const chain = errorChain(error);
  const blocked = chain.find((entry) => entry instanceof BlockedAddressError);
  if (blocked) {
    return { outcome: 'blocked-address', detail: blocked.message };
  }
  const timedOut = chain.some(
    (entry) =>
      (entry instanceof Error && entry.name === 'TimeoutError') ||
      TIMEOUT_CODES.has(errorCode(entry) ?? ''),
  );
  if (timedOut) {
    return { outcome: 'timeout', detail: 'The server did not respond in time' };
  }
  const coded = chain.map(errorCode).find((code) => code !== null);
  const message = error instanceof Error ? error.message : String(error);
  return { outcome: 'network-error', detail: coded ?? message };
}

function headerValue(value: string | string[] | undefined): string | null {
  const single = Array.isArray(value) ? value[0] : value;
  return single === undefined || single === '' ? null : single;
}

export async function checkRedirectChain(
  rawUrl: string,
  options: CheckOptions,
): Promise<ChainResult> {
  const resolvedAddresses = new Map<string, string>();
  const agent = new Agent({
    connect: {
      lookup: createGuardedLookup(options.resolve, options.isAllowedAddress, (hostname, address) =>
        resolvedAddresses.set(hostname, address),
      ),
      timeout: options.connectTimeoutMs,
    },
    headersTimeout: options.headersTimeoutMs,
    bodyTimeout: options.headersTimeoutMs,
  });
  const signal = AbortSignal.timeout(options.totalTimeoutMs);
  const hops: Hop[] = [];
  const visited = new Set<string>();
  let current = rawUrl;

  try {
    for (;;) {
      const verdict = checkUrl(current, options);
      if (!verdict.ok) {
        return failure(verdict.reason, hops, current, null);
      }
      const { url } = verdict;
      if (visited.has(url.href)) {
        return failure('redirect-loop', hops, url.href, null);
      }
      if (hops.length > options.maxRedirects) {
        return failure('too-many-redirects', hops, url.href, null);
      }
      visited.add(url.href);

      const startedAt = performance.now();
      let response: Awaited<ReturnType<typeof request>>;
      try {
        response = await request(url, {
          dispatcher: agent,
          method: 'GET',
          headers: { 'user-agent': options.userAgent, accept: '*/*' },
          signal,
        });
      } catch (error) {
        const { outcome, detail } = classifyError(error);
        return failure(outcome, hops, url.href, detail);
      }
      response.body.destroy();

      const location = headerValue(response.headers.location);
      hops.push({
        url: url.href,
        status: response.statusCode,
        location,
        address: resolvedAddresses.get(url.hostname) ?? ipLiteral(url.hostname),
        durationMs: Math.round(performance.now() - startedAt),
      });

      if (!REDIRECT_STATUSES.has(response.statusCode) || location === null) {
        return { outcome: 'completed', hops, finalUrl: url.href, failedUrl: null, detail: null };
      }
      if (!URL.canParse(location, url.href)) {
        return failure('invalid-location', hops, url.href, location);
      }
      current = new URL(location, url).href;
    }
  } finally {
    await agent.destroy();
  }
}
