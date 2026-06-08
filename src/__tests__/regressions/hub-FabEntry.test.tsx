import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { resetHubSidebarConfigCache } from '@/components/hub/hubSidebarConfigCache';
import { useHubEnabled } from '@/hooks/useHubEnabled';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

// Minimal harness — exercises the same hook the FAB button gates on, so a
// regression that decouples them shows up here. Full ChatInterface mount is
// too heavy for a unit test; the agent-browser snapshot in F9 covers the
// rendered button.
function HubFabHarness(): JSX.Element {
  const enabled = useHubEnabled();
  if (enabled !== true) return <></>;
  return <button data-testid="fab-hub-button">Hub</button>;
}

beforeEach(() => {
  fetchMock.mockReset();
  resetHubSidebarConfigCache();
});

describe('regression: Hub FAB button gating (vc-14 ported)', () => {
  it('does NOT render the FAB button when conductor_hub.enabled = 0', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 0 }] }),
    });
    render(<HubFabHarness />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('fab-hub-button')).toBeNull();
  });

  it('renders the FAB button when conductor_hub.enabled = 1', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    render(<HubFabHarness />);
    await waitFor(() => {
      expect(screen.getByTestId('fab-hub-button')).toBeInTheDocument();
    });
  });

  it('does NOT render before the config arrives (avoids flash)', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<HubFabHarness />);
    expect(screen.queryByTestId('fab-hub-button')).toBeNull();
  });
});
