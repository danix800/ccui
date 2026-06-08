import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

const snapshotState: {
  unreadCount: number;
  items: Array<{
    id: number;
    summary: string;
    recommended_action: string;
    target_session_exists: boolean;
    target_session_id: string;
  }>;
} = {
  unreadCount: 0,
  items: [],
};
vi.mock('@/hooks/useInboxSnapshot', () => ({
  useInboxSnapshot: () => ({
    snapshot: null,
    items: snapshotState.items,
    unreadCount: snapshotState.unreadCount,
  }),
}));

beforeEach(() => {
  fetchMock.mockReset();
  snapshotState.unreadCount = 0;
  snapshotState.items = [];
});

function renderWith(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <InboxHeaderEntry />
    </MemoryRouter>
  );
}

describe('InboxHeaderEntry', () => {
  it('does NOT render the badge when unreadCount is 0', () => {
    renderWith();
    expect(screen.queryByTestId('inbox-header-badge')).toBeNull();
  });

  it('renders the badge with the unread count when > 0', () => {
    snapshotState.unreadCount = 5;
    renderWith();
    expect(screen.getByTestId('inbox-header-badge')).toHaveTextContent('5');
  });

  it('caps the badge at "99+"', () => {
    snapshotState.unreadCount = 250;
    renderWith();
    expect(screen.getByTestId('inbox-header-badge')).toHaveTextContent('99+');
  });

  it('POSTs mark-seen when the button is clicked', async () => {
    fetchMock.mockResolvedValue({ ok: true });
    renderWith();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/inbox/mark-seen', { method: 'POST' });
    });
  });

  it('opens the popover when the button is clicked and closes on second click', () => {
    snapshotState.items = [
      {
        id: 1,
        summary: 'item 1',
        recommended_action: 'handle',
        target_session_exists: true,
        target_session_id: 's1',
      },
    ];
    renderWith();
    expect(screen.queryByText('item 1')).toBeNull();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    expect(screen.getByText('item 1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    expect(screen.queryByText('item 1')).toBeNull();
  });
});
