import { useCallback, useEffect, useRef, useState } from 'react';
import { requestRedirectChain } from 'entities/redirect-chain';
import type { ChainResult, CheckRequestError } from 'entities/redirect-chain';

export type CheckStatus = 'idle' | 'loading' | 'done' | 'failed';

type CheckState = {
  status: CheckStatus;
  result: ChainResult | null;
  requestError: CheckRequestError | null;
};

const IDLE_STATE: CheckState = { status: 'idle', result: null, requestError: null };

export function useCheckRedirectChain() {
  const [url, setUrl] = useState('');
  const [state, setState] = useState<CheckState>(IDLE_STATE);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const check = useCallback(async () => {
    const target = url.trim();
    if (target === '') {
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ status: 'loading', result: null, requestError: null });

    try {
      const response = await requestRedirectChain(target, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      setState(
        response.ok
          ? { status: 'done', result: response.result, requestError: null }
          : { status: 'failed', result: null, requestError: response.error },
      );
    } catch {
      if (!controller.signal.aborted) {
        setState({ status: 'failed', result: null, requestError: 'request-failed' });
      }
    }
  }, [url]);

  return { url, setUrl, ...state, check };
}

export type RedirectChainCheckerController = ReturnType<typeof useCheckRedirectChain>;
