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
  | 'invalid-url'
  | 'unsupported-protocol'
  | 'unsupported-port'
  | 'credentials-not-allowed'
  | 'blocked-address';

export type ChainResult = {
  outcome: ChainOutcome;
  hops: Hop[];
  finalUrl: string | null;
  failedUrl: string | null;
  detail: string | null;
};

export type CheckRequestError = 'busy' | 'rate-limited' | 'invalid-request' | 'request-failed';

export type CheckResponse =
  { ok: true; result: ChainResult } | { ok: false; error: CheckRequestError };
