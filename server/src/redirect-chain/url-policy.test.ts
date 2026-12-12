import { describe, expect, it } from 'vitest';
import { isPublicAddress } from './ip-policy.ts';
import { checkUrl, ipLiteral } from './url-policy.ts';

const strictPolicy = { isAllowedAddress: isPublicAddress, allowedPorts: new Set([80, 443]) };

describe('checkUrl', () => {
  it('accepts public http and https URLs on default ports', () => {
    expect(checkUrl('https://example.com/page', strictPolicy).ok).toBe(true);
    expect(checkUrl('http://example.com:80/', strictPolicy).ok).toBe(true);
    expect(checkUrl('https://example.com:443/', strictPolicy).ok).toBe(true);
    expect(checkUrl('https://8.8.8.8/', strictPolicy).ok).toBe(true);
  });

  it.each([
    ['not a url', 'invalid-url'],
    ['example.com/page', 'invalid-url'],
    ['ftp://example.com/', 'unsupported-protocol'],
    ['file:///etc/passwd', 'unsupported-protocol'],
    ['javascript:alert(1)', 'unsupported-protocol'],
    ['https://example.com:8443/', 'unsupported-port'],
    ['http://example.com:22/', 'unsupported-port'],
    ['https://user:secret@example.com/', 'credentials-not-allowed'],
    ['https://user@example.com/', 'credentials-not-allowed'],
    ['http://127.0.0.1/', 'blocked-address'],
    ['http://2130706433/', 'blocked-address'],
    ['http://0x7f.1/', 'blocked-address'],
    ['http://017700000001/', 'blocked-address'],
    ['http://[::1]/', 'blocked-address'],
    ['http://[::ffff:127.0.0.1]/', 'blocked-address'],
    ['http://169.254.169.254/latest/meta-data/', 'blocked-address'],
    ['http://10.0.0.5/', 'blocked-address'],
    ['http://0.0.0.0/', 'blocked-address'],
  ])('rejects %s as %s', (raw, reason) => {
    expect(checkUrl(raw, strictPolicy)).toEqual({ ok: false, reason });
  });

  it('allows any port when the policy does not restrict ports', () => {
    expect(checkUrl('http://example.com:8080/', { ...strictPolicy, allowedPorts: null }).ok).toBe(
      true,
    );
  });
});

describe('ipLiteral', () => {
  it('returns the address for IPv4 and bracketed IPv6 hostnames and null for names', () => {
    expect(ipLiteral('127.0.0.1')).toBe('127.0.0.1');
    expect(ipLiteral('[::1]')).toBe('::1');
    expect(ipLiteral('example.com')).toBeNull();
  });
});
