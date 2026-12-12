import { ADDRCONFIG } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { LookupFunction } from 'node:net';

export type ResolvedAddress = { address: string; family: number };

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemResolver: Resolver = (hostname) =>
  lookup(hostname, { all: true, order: 'verbatim', hints: ADDRCONFIG });

export class BlockedAddressError extends Error {
  readonly hostname: string;
  readonly address: string;

  constructor(hostname: string, address: string) {
    super(`${hostname} resolves to a non-public address ${address}`);
    this.name = 'BlockedAddressError';
    this.hostname = hostname;
    this.address = address;
  }
}

function notFoundError(hostname: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${hostname} has no addresses`), { code: 'ENOTFOUND' });
}

export function createGuardedLookup(
  resolve: Resolver,
  isAllowedAddress: (address: string) => boolean,
  onResolved: (hostname: string, address: string) => void,
): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (addresses) => {
        const blocked = addresses.find((entry) => !isAllowedAddress(entry.address));
        if (blocked) {
          callback(new BlockedAddressError(hostname, blocked.address), '', 0);
          return;
        }
        const [first] = addresses;
        if (!first) {
          callback(notFoundError(hostname), '', 0);
          return;
        }
        onResolved(hostname, first.address);
        if (options.all) {
          callback(null, [first]);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (error: NodeJS.ErrnoException) => callback(error, '', 0),
    );
  };
}
