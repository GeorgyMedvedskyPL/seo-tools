import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { HopList } from './hop-list';

describe('HopList', () => {
  it('renders every hop with its status, URL, Location, IP and timing', () => {
    render(
      <HopList
        hops={[
          {
            url: 'http://example.com/',
            status: 301,
            location: 'https://example.com/',
            address: '93.184.215.14',
            durationMs: 42,
          },
          {
            url: 'https://example.com/',
            status: 200,
            location: null,
            address: null,
            durationMs: 7,
          },
        ]}
      />,
    );

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText('301')).toBeInTheDocument();
    expect(within(items[0]).getByText('http://example.com/')).toBeInTheDocument();
    expect(within(items[0]).getByText('Location:')).toBeInTheDocument();
    expect(within(items[0]).getByText('IP 93.184.215.14')).toBeInTheDocument();
    expect(within(items[0]).getByText('42 ms')).toBeInTheDocument();
    expect(within(items[1]).getByText('200')).toBeInTheDocument();
    expect(within(items[1]).queryByText('Location:')).not.toBeInTheDocument();
    expect(within(items[1]).queryByText(/^IP /)).not.toBeInTheDocument();
  });
});
