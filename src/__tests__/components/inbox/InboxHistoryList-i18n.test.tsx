import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import '@/i18n/config';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ items: [], next_cursor: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

import InboxHistoryList from '@/components/inbox/InboxHistoryList';

describe('InboxHistoryList i18n', () => {
  it('renders empty state via t() once load completes', async () => {
    render(<InboxHistoryList onGotoSession={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('No history yet.')).toBeInTheDocument();
    });
  });
});
