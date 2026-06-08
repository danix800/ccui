import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxEmpty from '@/components/inbox/InboxEmpty';

describe('InboxEmpty i18n', () => {
  it('renders title and subtitle via t()', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('✓ No active triages — conductor is watching')).toBeInTheDocument();
    expect(screen.getByText('New triages will appear here.')).toBeInTheDocument();
  });
});
