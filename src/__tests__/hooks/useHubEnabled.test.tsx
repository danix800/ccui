import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { resetHubSidebarConfigCache } from '@/components/hub/hubSidebarConfigCache';
import { useHubEnabled } from '@/hooks/useHubEnabled';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

beforeEach(() => {
  fetchMock.mockReset();
  resetHubSidebarConfigCache();
});

describe('useHubEnabled', () => {
  it('returns null before the config arrives', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useHubEnabled());
    expect(result.current).toBeNull();
  });

  it('returns true when conductor_hub.enabled = 1', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('returns false when conductor_hub.enabled = 0', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 0 }] }),
    });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('returns false on fetch failure', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('does not double-fetch across two consumers (cache hit)', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    const a = renderHook(() => useHubEnabled());
    const b = renderHook(() => useHubEnabled());
    await waitFor(() => expect(a.result.current).toBe(true));
    await waitFor(() => expect(b.result.current).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
