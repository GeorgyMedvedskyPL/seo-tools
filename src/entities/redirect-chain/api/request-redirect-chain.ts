import type { ChainResult, CheckRequestError, CheckResponse } from '../model/types';

const ERROR_BY_STATUS: Readonly<Record<number, CheckRequestError>> = {
  400: 'invalid-request',
  429: 'rate-limited',
  503: 'busy',
};

export const CHECK_ENDPOINT = `${import.meta.env.BASE_URL}api/check`;

export async function requestRedirectChain(
  url: string,
  signal?: AbortSignal,
): Promise<CheckResponse> {
  let response: Response;
  try {
    response = await fetch(CHECK_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    return { ok: false, error: 'request-failed' };
  }

  if (!response.ok) {
    return { ok: false, error: ERROR_BY_STATUS[response.status] ?? 'request-failed' };
  }
  try {
    return { ok: true, result: (await response.json()) as ChainResult };
  } catch {
    return { ok: false, error: 'request-failed' };
  }
}
