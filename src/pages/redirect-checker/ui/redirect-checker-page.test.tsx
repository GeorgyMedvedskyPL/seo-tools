import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { RedirectCheckerPage } from './redirect-checker-page';

describe('RedirectCheckerPage', () => {
  it('renders the header and the checker form', () => {
    render(
      <MemoryRouter>
        <RedirectCheckerPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'SEO Tools' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Redirect Checker' })).toBeInTheDocument();
    expect(screen.getByLabelText('URL to check:')).toBeInTheDocument();
  });
});
