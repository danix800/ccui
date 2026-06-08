import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import HubBoard from '@/components/hub/HubBoard';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: () => ({ close: () => {}, isOpen: () => false }),
}));

beforeEach(() => {
  fetchMock.mockReset();
});

describe('HubBoard', () => {
  it('renders empty state when REST returns no snapshot', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    render(<HubBoard />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-empty')).toBeInTheDocument();
    });
  });

  it('renders all three bucket sections when REST returns a snapshot', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        snapshot: {
          version: 1,
          ranked_at: Date.now(),
          buckets: { hot: [], warm: [], cool: [] },
        },
      }),
    });
    render(<HubBoard />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-section-hot')).toBeInTheDocument();
    });
    expect(screen.getByTestId('hub-section-warm')).toBeInTheDocument();
    expect(screen.getByTestId('hub-section-cool')).toBeInTheDocument();
  });
});
