import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

vi.mock('@/hooks/useInboxSnapshot', () => ({
  useInboxSnapshot: () => ({ items: [], unreadCount: 0 }),
}));
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })),
}));

import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';

describe('InboxHeaderEntry i18n', () => {
  it('renders aria-label and title via t()', () => {
    render(<InboxHeaderEntry />);
    const btn = screen.getByTestId('inbox-header-button');
    expect(btn).toHaveAttribute('aria-label', 'Open inbox');
    expect(btn).toHaveAttribute('title', 'Inbox');
  });
});
