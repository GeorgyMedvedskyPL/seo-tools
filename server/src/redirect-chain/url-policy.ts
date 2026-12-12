import { isIP } from 'node:net';

export type UrlPolicy = {
  isAllowedAddress: (address: string) => boolean;
  allowedPorts: ReadonlySet<number> | null;
};

export type UrlRejection =
  | 'invalid-url'
  | 'unsupported-protocol'
  | 'unsupported-port'
  | 'credentials-not-allowed'
  | 'blocked-address';

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: UrlRejection };

const DEFAULT_PORTS: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };

export function ipLiteral(hostname: string): string | null {
  const unbracketed = hostname.replace(/^\[(.*)\]$/, '$1');
  return isIP(unbracketed) === 0 ? null : unbracketed;
}

export function checkUrl(raw: string, policy: UrlPolicy): UrlVerdict {
  if (!URL.canParse(raw)) {
    return { ok: false, reason: 'invalid-url' };
  }
  const url = new URL(raw);
  const defaultPort = DEFAULT_PORTS[url.protocol];
  if (defaultPort === undefined) {
    return { ok: false, reason: 'unsupported-protocol' };
  }
  if (url.username !== '' || url.password !== '') {
    return { ok: false, reason: 'credentials-not-allowed' };
  }
  const port = url.port === '' ? defaultPort : Number(url.port);
  if (policy.allowedPorts !== null && !policy.allowedPorts.has(port)) {
    return { ok: false, reason: 'unsupported-port' };
  }
  const literal = ipLiteral(url.hostname);
  if (literal !== null && !policy.isAllowedAddress(literal)) {
    return { ok: false, reason: 'blocked-address' };
  }
  return { ok: true, url };
}
