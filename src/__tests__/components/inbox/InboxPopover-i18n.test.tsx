import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxPopover from '@/components/inbox/InboxPopover';

describe('InboxPopover i18n', () => {
  it('renders empty state and View all link via t()', () => {
    render(
      <MemoryRouter>
        <InboxPopover items={[]} onClose={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByText('No active triages.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all' })).toBeInTheDocument();
  });
});
