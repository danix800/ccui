import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxTabs from '@/components/inbox/InboxTabs';

describe('InboxTabs i18n', () => {
  it('renders Active and History via t()', () => {
    render(<InboxTabs value="active" onChange={() => {}} activeCount={0} />);
    expect(screen.getByRole('tab', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'History' })).toBeInTheDocument();
  });

  it('appends count when active > 0', () => {
    render(<InboxTabs value="active" onChange={() => {}} activeCount={3} />);
    expect(screen.getByRole('tab', { name: 'Active (3)' })).toBeInTheDocument();
  });
});
