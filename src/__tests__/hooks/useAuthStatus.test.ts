import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useAuthStatus } from '@/hooks/useAuthStatus';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockAuthenticatedFetch = vi.fn();

vi.mock('@/utils/api', () => ({
  authenticatedFetch: (...args: unknown[]) => mockAuthenticatedFetch(...args),
}));

const makeResponse = (data: unknown, ok = true) => ({
  ok,
  json: vi.fn().mockResolvedValue(data),
});

describe('useAuthStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('returns loading=true for all providers initially', () => {
      const { result } = renderHook(() => useAuthStatus());

      expect(result.current.claudeAuthStatus).toEqual({
        authenticated: false,
        email: null,
        loading: true,
        error: null,
      });
      expect(result.current.cursorAuthStatus).toEqual({
        authenticated: false,
        email: null,
        loading: true,
        error: null,
      });
      expect(result.current.codexAuthStatus).toEqual({
        authenticated: false,
        email: null,
        loading: true,
        error: null,
      });
    });

    it('returns initial modal state as closed', () => {
      const { result } = renderHook(() => useAuthStatus());

      expect(result.current.showLoginModal).toBe(false);
      expect(result.current.loginProvider).toBe('');
      expect(result.current.selectedProject).toBeNull();
    });
  });

  describe('checkClaudeAuthStatus', () => {
    it('sets authenticated=true when API returns success', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'user@example.com', error: null })
      );

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(result.current.claudeAuthStatus).toEqual({
        authenticated: true,
        email: 'user@example.com',
        loading: false,
        error: null,
      });
    });

    it('calls the correct endpoint', async () => {
      mockAuthenticatedFetch.mockResolvedValue(makeResponse({ authenticated: false, email: null }));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/claude/status');
    });

    it('sets error when response is not ok', async () => {
      mockAuthenticatedFetch.mockResolvedValue(makeResponse({}, false));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(result.current.claudeAuthStatus).toEqual({
        authenticated: false,
        email: null,
        loading: false,
        error: 'Failed to check authentication status',
      });
    });

    it('handles network error', async () => {
      mockAuthenticatedFetch.mockRejectedValue(new Error('Network failure'));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(result.current.claudeAuthStatus).toEqual({
        authenticated: false,
        email: null,
        loading: false,
        error: 'Network failure',
      });
    });

    it('handles non-Error thrown value', async () => {
      mockAuthenticatedFetch.mockRejectedValue('string error');

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(result.current.claudeAuthStatus.error).toBe('Unknown error');
    });

    it('preserves error field from successful API response', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: false, email: null, error: 'Auth expired' })
      );

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkClaudeAuthStatus();
      });

      expect(result.current.claudeAuthStatus.error).toBe('Auth expired');
    });
  });

  describe('checkCursorAuthStatus', () => {
    it('calls correct endpoint and updates cursor status', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'cursor@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkCursorAuthStatus();
      });

      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/cursor/status');
      expect(result.current.cursorAuthStatus.authenticated).toBe(true);
      expect(result.current.cursorAuthStatus.email).toBe('cursor@example.com');
    });

    it('handles error for cursor', async () => {
      mockAuthenticatedFetch.mockResolvedValue(makeResponse({}, false));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkCursorAuthStatus();
      });

      expect(result.current.cursorAuthStatus.error).toBe('Failed to check authentication status');
    });
  });

  describe('checkCodexAuthStatus', () => {
    it('calls correct endpoint and updates codex status', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'codex@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkCodexAuthStatus();
      });

      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/codex/status');
      expect(result.current.codexAuthStatus.authenticated).toBe(true);
    });

    it('handles thrown error for codex', async () => {
      mockAuthenticatedFetch.mockRejectedValue(new Error('Codex error'));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkCodexAuthStatus();
      });

      expect(result.current.codexAuthStatus.error).toBe('Codex error');
    });
  });

  describe('checkAllAuthStatus', () => {
    it('calls all three check functions concurrently', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'user@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkAllAuthStatus();
      });

      expect(mockAuthenticatedFetch).toHaveBeenCalledTimes(3);
      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/claude/status');
      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/cursor/status');
      expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/codex/status');
    });

    it('updates all providers status', async () => {
      mockAuthenticatedFetch.mockResolvedValue(makeResponse({ authenticated: false, email: null }));

      const { result } = renderHook(() => useAuthStatus());

      await act(async () => {
        await result.current.checkAllAuthStatus();
      });

      expect(result.current.claudeAuthStatus.loading).toBe(false);
      expect(result.current.cursorAuthStatus.loading).toBe(false);
      expect(result.current.codexAuthStatus.loading).toBe(false);
    });
  });

  describe('handleClaudeLogin', () => {
    it('opens login modal with claude provider and no projects uses default', () => {
      const { result } = renderHook(() => useAuthStatus([]));

      act(() => {
        result.current.handleClaudeLogin();
      });

      expect(result.current.showLoginModal).toBe(true);
      expect(result.current.loginProvider).toBe('claude');
      expect(result.current.selectedProject).toEqual({
        name: 'default',
        path: process.cwd(),
      });
    });

    it('uses first project when projects provided', () => {
      const projects = [{ name: 'my-project', path: '/home/user/project' }];
      const { result } = renderHook(() => useAuthStatus(projects));

      act(() => {
        result.current.handleClaudeLogin();
      });

      expect(result.current.selectedProject).toEqual(projects[0]);
    });
  });

  describe('handleCursorLogin', () => {
    it('opens login modal with cursor provider', () => {
      const { result } = renderHook(() => useAuthStatus());

      act(() => {
        result.current.handleCursorLogin();
      });

      expect(result.current.showLoginModal).toBe(true);
      expect(result.current.loginProvider).toBe('cursor');
    });
  });

  describe('handleCodexLogin', () => {
    it('opens login modal with codex provider', () => {
      const { result } = renderHook(() => useAuthStatus());

      act(() => {
        result.current.handleCodexLogin();
      });

      expect(result.current.showLoginModal).toBe(true);
      expect(result.current.loginProvider).toBe('codex');
    });
  });

  describe('handleLoginComplete', () => {
    it('calls setSaveStatus with success and re-checks claude auth on exit code 0', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'user@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());
      const setSaveStatus = vi.fn();

      // Set login provider to claude
      act(() => {
        result.current.handleClaudeLogin();
      });

      await act(async () => {
        result.current.handleLoginComplete(0, setSaveStatus);
      });

      expect(setSaveStatus).toHaveBeenCalledWith('success');
      await waitFor(() => {
        expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/claude/status');
      });
    });

    it('does not call setSaveStatus on non-zero exit code', () => {
      const { result } = renderHook(() => useAuthStatus());
      const setSaveStatus = vi.fn();

      act(() => {
        result.current.handleLoginComplete(1, setSaveStatus);
      });

      expect(setSaveStatus).not.toHaveBeenCalled();
    });

    it('re-checks cursor auth when loginProvider is cursor', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'cursor@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());
      const setSaveStatus = vi.fn();

      act(() => {
        result.current.handleCursorLogin();
      });

      await act(async () => {
        result.current.handleLoginComplete(0, setSaveStatus);
      });

      await waitFor(() => {
        expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/cursor/status');
      });
    });

    it('re-checks codex auth when loginProvider is codex', async () => {
      mockAuthenticatedFetch.mockResolvedValue(
        makeResponse({ authenticated: true, email: 'codex@example.com' })
      );

      const { result } = renderHook(() => useAuthStatus());
      const setSaveStatus = vi.fn();

      act(() => {
        result.current.handleCodexLogin();
      });

      await act(async () => {
        result.current.handleLoginComplete(0, setSaveStatus);
      });

      await waitFor(() => {
        expect(mockAuthenticatedFetch).toHaveBeenCalledWith('/api/cli/codex/status');
      });
    });
  });

  describe('closeLoginModal', () => {
    it('hides the login modal', () => {
      const { result } = renderHook(() => useAuthStatus());

      act(() => {
        result.current.handleClaudeLogin();
      });

      expect(result.current.showLoginModal).toBe(true);

      act(() => {
        result.current.closeLoginModal();
      });

      expect(result.current.showLoginModal).toBe(false);
    });
  });

  describe('with projects', () => {
    it('uses first project for all login handlers', () => {
      const projects = [
        { name: 'project-a', path: '/path/a' },
        { name: 'project-b', path: '/path/b' },
      ];
      const { result } = renderHook(() => useAuthStatus(projects));

      act(() => {
        result.current.handleClaudeLogin();
      });
      expect(result.current.selectedProject).toEqual(projects[0]);

      act(() => {
        result.current.handleCursorLogin();
      });
      expect(result.current.selectedProject).toEqual(projects[0]);

      act(() => {
        result.current.handleCodexLogin();
      });
      expect(result.current.selectedProject).toEqual(projects[0]);
    });
  });
});
