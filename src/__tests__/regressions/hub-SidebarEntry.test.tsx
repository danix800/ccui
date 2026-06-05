// src/__tests__/regressions/hub-SidebarEntry.test.tsx
//
// S5b acceptance vc-14 — Sidebar entry MUST be hidden when
// conductor_hub.enabled is false (or the config is not yet loaded).

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { resetHubSidebarConfigCache } from '@/components/hub/hubSidebarConfigCache';
import HubSidebarEntry from '@/components/hub/HubSidebarEntry';

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to} data-testid="hub-link">
      {children}
    </a>
  ),
}));

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

beforeEach(() => {
  fetchMock.mockReset();
  resetHubSidebarConfigCache();
});

function respondWithConfigs(items: Array<{ key: string; intValue: number }>): void {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ configs: items }),
  });
}

describe('regression: HubSidebarEntry gating (vc-14)', () => {
  it('does NOT render the entry when conductor_hub.enabled = 0', async () => {
    respondWithConfigs([{ key: 'conductor_hub.enabled', intValue: 0 }]);
    render(<HubSidebarEntry />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('hub-link')).toBeNull();
  });

  it('renders the entry when conductor_hub.enabled = 1', async () => {
    respondWithConfigs([{ key: 'conductor_hub.enabled', intValue: 1 }]);
    render(<HubSidebarEntry />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-link')).toBeInTheDocument();
    });
    expect(screen.getByTestId('hub-link')).toHaveAttribute('href', '/hub');
  });

  it('does NOT render before the config arrives (avoids flash)', () => {
    fetchMock.mockReturnValue(new Promise(() => {})); // never resolves
    render(<HubSidebarEntry />);
    expect(screen.queryByTestId('hub-link')).toBeNull();
  });

  it('does NOT render when the fetch fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    render(<HubSidebarEntry />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('hub-link')).toBeNull();
  });

  it('HK-3: caches the config fetch — second mount does NOT re-hit the API', async () => {
    respondWithConfigs([{ key: 'conductor_hub.enabled', intValue: 1 }]);
    const first = render(<HubSidebarEntry />);
    await waitFor(() => expect(first.getByTestId('hub-link')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    first.unmount();
    const second = render(<HubSidebarEntry />);
    await waitFor(() => expect(second.getByTestId('hub-link')).toBeInTheDocument());
    // Cache hit — still exactly one fetch.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
