import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChainResult } from 'entities/redirect-chain';
import { useCheckRedirectChain } from '../model/use-check-redirect-chain';
import { RedirectChainChecker } from './redirect-chain-checker';

function Harness() {
  const checker = useCheckRedirectChain();
  return <RedirectChainChecker checker={checker} />;
}

function stubFetch(implementation: (init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => implementation(init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const respondWith = (result: ChainResult) => () => Promise.resolve(Response.json(result));

const twoRedirects: ChainResult = {
  outcome: 'completed',
  hops: [
    {
      url: 'http://example.com/a',
      status: 301,
      location: 'https://example.com/a',
      address: '1.1.1.1',
      durationMs: 10,
    },
    {
      url: 'https://example.com/a',
      status: 302,
      location: '/b',
      address: '1.1.1.1',
      durationMs: 12,
    },
    {
      url: 'https://example.com/b',
      status: 200,
      location: null,
      address: '1.1.1.1',
      durationMs: 9,
    },
  ],
  finalUrl: 'https://example.com/b',
  failedUrl: null,
  detail: null,
};

async function checkUrl(url: string) {
  const user = userEvent.setup();
  render(<Harness />);
  await user.type(screen.getByLabelText('URL to check:'), `${url}{Enter}`);
  return user;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RedirectChainChecker', () => {
  it('keeps the check button disabled until a URL is entered', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const button = screen.getByRole('button', { name: 'Check' });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('URL to check:'), '   ');
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('URL to check:'), 'https://example.com');
    expect(button).toBeEnabled();
  });

  it('submits the trimmed URL and shows every hop with a chain summary', async () => {
    const fetchMock = stubFetch(respondWith(twoRedirects));

    await checkUrl('  http://example.com/a  ');

    expect(
      await screen.findByText('2 redirects, final address answers 200: https://example.com/b'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This is a redirect chain: it is better to redirect straight to the final address.',
      ),
    ).toBeInTheDocument();
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => within(item).getAllByText(/^\d{3}$/)[0].textContent)).toEqual([
      '301',
      '302',
      '200',
    ]);
    expect(fetchMock.mock.calls[0][1]?.body).toBe(JSON.stringify({ url: 'http://example.com/a' }));
  });

  it('reports a URL without redirects and shows no chain hint', async () => {
    stubFetch(
      respondWith({
        outcome: 'completed',
        hops: [
          {
            url: 'https://example.com/',
            status: 200,
            location: null,
            address: '1.1.1.1',
            durationMs: 5,
          },
        ],
        finalUrl: 'https://example.com/',
        failedUrl: null,
        detail: null,
      }),
    );

    await checkUrl('https://example.com/');

    expect(await screen.findByText('No redirects: the URL answers with 200.')).toBeInTheDocument();
    expect(screen.queryByText(/redirect chain/)).not.toBeInTheDocument();
  });

  it('uses the singular form for a single redirect', async () => {
    stubFetch(
      respondWith({
        ...twoRedirects,
        hops: [twoRedirects.hops[0], { ...twoRedirects.hops[2], url: 'https://example.com/a' }],
        finalUrl: 'https://example.com/a',
      }),
    );

    await checkUrl('http://example.com/a');

    expect(
      await screen.findByText('1 redirect, final address answers 200: https://example.com/a'),
    ).toBeInTheDocument();
  });

  it('explains a failed outcome and still lists the hops made before it', async () => {
    stubFetch(
      respondWith({
        outcome: 'blocked-address',
        hops: [twoRedirects.hops[0]],
        finalUrl: null,
        failedUrl: 'http://internal.example/',
        detail: 'internal.example resolves to a non-public address 10.0.0.1',
      }),
    );

    await checkUrl('http://example.com/a');

    expect(
      await screen.findByText(
        'http://internal.example/ points to an internal address: only public sites can be checked',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows the server-side error detail for a network error', async () => {
    stubFetch(
      respondWith({
        outcome: 'network-error',
        hops: [],
        finalUrl: null,
        failedUrl: 'https://down.example/',
        detail: 'ECONNREFUSED',
      }),
    );

    await checkUrl('https://down.example/');

    expect(
      await screen.findByText('Could not connect to https://down.example/ (ECONNREFUSED)'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows a request error when the checker is busy', async () => {
    stubFetch(() => Promise.resolve(new Response('{}', { status: 503 })));

    await checkUrl('https://example.com/');

    expect(
      await screen.findByText('The checker is busy, try again in a few seconds'),
    ).toBeInTheDocument();
  });

  it('disables the button and shows progress while the check is running', async () => {
    let finish: (response: Response) => void = () => {};
    stubFetch(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );

    await checkUrl('https://example.com/');

    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    finish(Response.json(twoRedirects));
    expect(await screen.findByRole('button', { name: 'Check' })).toBeEnabled();
  });

  it('aborts a running check when the component unmounts', async () => {
    let signal: AbortSignal | null | undefined;
    stubFetch((init) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    });
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    await user.type(screen.getByLabelText('URL to check:'), 'https://example.com/{Enter}');

    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
