import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useSessionManagement } from '@/features/chat/hooks/useSessionManagement';
import { api } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    updateSessionTitle: vi.fn(),
    acknowledgeSession: vi.fn(),
    deleteSession: vi.fn(),
  },
}));

vi.mock('@shared/models', () => ({
  SessionListResultDtoSchema: { safeParse: vi.fn() },
}));

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    sessionDeleteConfirmation: null,
    setSessionDeleteConfirmation: vi.fn(),
    editingSession: null,
    setEditingSession: vi.fn(),
    editingSessionName: '',
    setEditingSessionName: vi.fn(),
    loadingSessions: {},
    setLoadingSessions: vi.fn(),
    additionalSessions: {},
    setAdditionalSessions: vi.fn(),
    activeSessions: {} as Record<string, { status: string }>,
    setActiveSessions: vi.fn(),
    t: (key: string) => key,
    ...overrides,
  };
}

describe('useSessionManagement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Clean up window extensions
    const w = window as Window & { updateSessionInPlace?: unknown };
    delete w.updateSessionInPlace;
  });

  describe('updateSessionTitle', () => {
    it('calls api.updateSessionTitle and window.updateSessionInPlace on success', async () => {
      const mockResponse = { ok: true };
      vi.mocked(api.updateSessionTitle).mockResolvedValue(mockResponse as Response);

      const updateSessionInPlace = vi.fn();
      (window as Window & { updateSessionInPlace?: unknown }).updateSessionInPlace =
        updateSessionInPlace;

      const props = makeProps();
      const { result } = renderHook(() => useSessionManagement(props as never));

      await act(async () => {
        await result.current.updateSessionTitle('proj', 'sess-1', 'my-tag');
      });

      expect(api.updateSessionTitle).toHaveBeenCalledWith('proj', 'sess-1', 'my-tag');
      expect(updateSessionInPlace).toHaveBeenCalledWith('sess-1', { title: 'my-tag' });
      expect(props.setEditingSession).toHaveBeenCalledWith(null);
      expect(props.setEditingSessionName).toHaveBeenCalledWith('');
    });

    it('passes null as title value when empty string is given', async () => {
      const mockResponse = { ok: true };
      vi.mocked(api.updateSessionTitle).mockResolvedValue(mockResponse as Response);

      const updateSessionInPlace = vi.fn();
      (window as Window & { updateSessionInPlace?: unknown }).updateSessionInPlace =
        updateSessionInPlace;

      const props = makeProps();
      const { result } = renderHook(() => useSessionManagement(props as never));

      await act(async () => {
        await result.current.updateSessionTitle('proj', 'sess-1', '');
      });

      expect(updateSessionInPlace).toHaveBeenCalledWith('sess-1', { title: null });
    });

    it('logs error when response is not ok', async () => {
      const mockResponse = { ok: false };
      vi.mocked(api.updateSessionTitle).mockResolvedValue(mockResponse as Response);

      const props = makeProps();
      const { result } = renderHook(() => useSessionManagement(props as never));

      await act(async () => {
        await result.current.updateSessionTitle('proj', 'sess-1', 'tag');
      });

      // Should still clear editing state even on failure
      expect(props.setEditingSession).toHaveBeenCalledWith(null);
      expect(props.setEditingSessionName).toHaveBeenCalledWith('');
    });

    it('handles api error gracefully', async () => {
      vi.mocked(api.updateSessionTitle).mockRejectedValue(new Error('Network error'));

      const props = makeProps();
      const { result } = renderHook(() => useSessionManagement(props as never));

      await act(async () => {
        await result.current.updateSessionTitle('proj', 'sess-1', 'tag');
      });

      // Should still clear editing state even on error
      expect(props.setEditingSession).toHaveBeenCalledWith(null);
      expect(props.setEditingSessionName).toHaveBeenCalledWith('');
    });
  });
});
