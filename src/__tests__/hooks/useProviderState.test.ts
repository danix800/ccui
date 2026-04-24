import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useProviderState } from '@/hooks/useProviderState';
import { authenticatedFetch } from '@/utils/api';
import {
  CLAUDE_MODELS,
  CURSOR_MODELS,
  CODEX_MODELS,
  OPENCODE_MODELS,
} from '@shared/modelConstants';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

const mockAuthFetch = vi.mocked(authenticatedFetch);

// Default cursor config response (no model to avoid side effects)
const defaultCursorConfig = { success: false };

function makeSetPendingRequests() {
  return vi.fn();
}

type Session = { provider?: string } | null;

function renderProviderState(session: Session = null) {
  const setPendingPermissionRequests = makeSetPendingRequests();
  const renderResult = renderHook(
    ({ s }: { s: Session }) =>
      useProviderState(s as Parameters<typeof useProviderState>[0], setPendingPermissionRequests),
    { initialProps: { s: session } }
  );
  return {
    result: renderResult.result,
    rerender: (s: Session) => renderResult.rerender({ s }),
    unmount: renderResult.unmount,
    setPendingPermissionRequests,
  };
}

describe('useProviderState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // Default: cursor config returns no model (won't update cursorModel)
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: async () => defaultCursorConfig,
    } as unknown as Response);
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('initial state from localStorage', () => {
    it('defaults to claude provider when nothing stored', () => {
      const { result } = renderProviderState();
      expect(result.current.provider).toBe('claude');
    });

    it('reads provider from localStorage', () => {
      localStorage.setItem('selected-provider', 'codex');
      const { result } = renderProviderState();
      expect(result.current.provider).toBe('codex');
    });

    it('falls back to claude for invalid stored provider', () => {
      localStorage.setItem('selected-provider', 'not-a-provider');
      const { result } = renderProviderState();
      expect(result.current.provider).toBe('claude');
    });

    it('reads valid claude model from localStorage', () => {
      const validModel = CLAUDE_MODELS.OPTIONS[0].value;
      localStorage.setItem('claude-model', validModel);
      const { result } = renderProviderState();
      expect(result.current.claudeModel).toBe(validModel);
    });

    it('uses default claude model when stored model is invalid', () => {
      localStorage.setItem('claude-model', 'not-a-valid-model');
      const { result } = renderProviderState();
      expect(result.current.claudeModel).toBe(CLAUDE_MODELS.DEFAULT);
    });

    it('reads valid cursor model from localStorage', () => {
      const validModel = CURSOR_MODELS.OPTIONS[0].value;
      localStorage.setItem('cursor-model', validModel);
      const { result } = renderProviderState();
      expect(result.current.cursorModel).toBe(validModel);
    });

    it('uses default cursor model when nothing stored', () => {
      const { result } = renderProviderState();
      expect(result.current.cursorModel).toBe(CURSOR_MODELS.DEFAULT);
    });

    it('reads valid codex model from localStorage', () => {
      const validModel = CODEX_MODELS.OPTIONS[0].value;
      localStorage.setItem('codex-model', validModel);
      const { result } = renderProviderState();
      expect(result.current.codexModel).toBe(validModel);
    });

    it('reads valid opencode model from localStorage', () => {
      const validModel = OPENCODE_MODELS.OPTIONS[0].value;
      localStorage.setItem('opencode-model', validModel);
      const { result } = renderProviderState();
      expect(result.current.opencodeModel).toBe(validModel);
    });
  });

  describe('setProvider', () => {
    it('updates provider and persists to localStorage', async () => {
      const { result } = renderProviderState();

      await act(async () => {
        result.current.setProvider('codex');
      });

      expect(result.current.provider).toBe('codex');
      expect(localStorage.getItem('selected-provider')).toBe('codex');
    });

    it('ignores invalid provider values', async () => {
      const { result } = renderProviderState();

      await act(async () => {
        result.current.setProvider('invalid');
      });

      expect(result.current.provider).toBe('claude');
    });

    it('clears pending permission requests when provider changes', async () => {
      const { result, setPendingPermissionRequests } = renderProviderState();

      await act(async () => {
        result.current.setProvider('cursor');
      });

      expect(setPendingPermissionRequests).toHaveBeenCalledWith([]);
    });

    it('does not clear pending requests when same provider is set again', async () => {
      const { result, setPendingPermissionRequests } = renderProviderState();

      await act(async () => {
        result.current.setProvider('claude'); // same as initial
      });

      // lastProviderRef is same, so no clear
      expect(setPendingPermissionRequests).not.toHaveBeenCalled();
    });
  });

  describe('setClaudeModel', () => {
    it('updates claude model and persists to localStorage', async () => {
      const { result } = renderProviderState();
      const newModel = CLAUDE_MODELS.OPTIONS[1].value;

      await act(async () => {
        result.current.setClaudeModel(newModel);
      });

      expect(result.current.claudeModel).toBe(newModel);
      expect(localStorage.getItem('claude-model')).toBe(newModel);
    });
  });

  describe('setCursorModel', () => {
    it('updates cursor model and persists to localStorage', async () => {
      const { result } = renderProviderState();
      const newModel = CURSOR_MODELS.OPTIONS[2].value;

      await act(async () => {
        result.current.setCursorModel(newModel);
      });

      expect(result.current.cursorModel).toBe(newModel);
      expect(localStorage.getItem('cursor-model')).toBe(newModel);
    });
  });

  describe('setCodexModel', () => {
    it('updates codex model and persists to localStorage', async () => {
      const { result } = renderProviderState();
      const newModel = CODEX_MODELS.OPTIONS[1].value;

      await act(async () => {
        result.current.setCodexModel(newModel);
      });

      expect(result.current.codexModel).toBe(newModel);
      expect(localStorage.getItem('codex-model')).toBe(newModel);
    });
  });

  describe('setOpencodeModel', () => {
    it('updates opencode model and persists to localStorage', async () => {
      const { result } = renderProviderState();
      const newModel = OPENCODE_MODELS.OPTIONS[1].value;

      await act(async () => {
        result.current.setOpencodeModel(newModel);
      });

      expect(result.current.opencodeModel).toBe(newModel);
      expect(localStorage.getItem('opencode-model')).toBe(newModel);
    });
  });

  describe('auto-switch provider from selectedSession', () => {
    it('switches provider when session has a different provider', async () => {
      const { result, rerender } = renderProviderState(null);
      expect(result.current.provider).toBe('claude');

      await act(async () => {
        rerender({ provider: 'codex' });
      });

      await waitFor(() => {
        expect(result.current.provider).toBe('codex');
      });
      expect(localStorage.getItem('selected-provider')).toBe('codex');
    });

    it('does not switch when session provider matches current', async () => {
      const { result, rerender } = renderProviderState(null);

      await act(async () => {
        result.current.setProvider('cursor');
      });

      await act(async () => {
        rerender({ provider: 'cursor' });
      });

      expect(result.current.provider).toBe('cursor');
    });

    it('does not switch for invalid session provider', async () => {
      const { result, rerender } = renderProviderState(null);
      expect(result.current.provider).toBe('claude');

      await act(async () => {
        rerender({ provider: 'unknown-provider' } as unknown as { provider: 'claude' });
      });

      expect(result.current.provider).toBe('claude');
    });

    it('clears pending permission requests on provider switch via session', async () => {
      const { result, rerender, setPendingPermissionRequests } = renderProviderState(null);

      await act(async () => {
        rerender({ provider: 'opencode' });
      });

      await waitFor(() => {
        expect(result.current.provider).toBe('opencode');
      });
      expect(setPendingPermissionRequests).toHaveBeenCalledWith([]);
    });
  });

  describe('Cursor config loading', () => {
    it('fetches cursor config when provider is cursor', async () => {
      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          config: { model: { modelId: 'gpt-5.2-high' } },
        }),
      } as unknown as Response);

      localStorage.setItem('selected-provider', 'cursor');

      const { result } = renderProviderState();

      await waitFor(() => {
        expect(mockAuthFetch).toHaveBeenCalledWith('/api/cursor/config');
      });

      void result;
    });

    it('does not override cursor model if already stored in localStorage', async () => {
      const storedModel = CURSOR_MODELS.OPTIONS[1].value;
      localStorage.setItem('cursor-model', storedModel);
      localStorage.setItem('selected-provider', 'cursor');

      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          config: { model: { modelId: 'gpt-5.2-high' } },
        }),
      } as unknown as Response);

      const { result } = renderProviderState();

      await waitFor(() => {
        expect(mockAuthFetch).toHaveBeenCalled();
      });

      // Should keep stored model, not the config model
      expect(result.current.cursorModel).toBe(storedModel);
    });

    it('applies model from config when no cursor model stored', async () => {
      localStorage.setItem('selected-provider', 'cursor');
      // Don't store cursor-model

      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          config: { model: { modelId: 'gpt-5.2' } },
        }),
      } as unknown as Response);

      const { result } = renderProviderState();

      await waitFor(() => {
        expect(result.current.cursorModel).toBe('gpt-5.2');
      });
    });

    it('handles malformed cursor config gracefully', async () => {
      localStorage.setItem('selected-provider', 'cursor');

      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: false }),
      } as unknown as Response);

      const { result } = renderProviderState();

      await waitFor(() => {
        expect(mockAuthFetch).toHaveBeenCalled();
      });

      expect(result.current.cursorModel).toBe(CURSOR_MODELS.DEFAULT);
    });

    it('handles cursor config fetch error gracefully', async () => {
      localStorage.setItem('selected-provider', 'cursor');

      mockAuthFetch.mockRejectedValueOnce(new Error('Network error'));

      const { result } = renderProviderState();

      await waitFor(() => {
        expect(mockAuthFetch).toHaveBeenCalled();
      });

      expect(result.current.cursorModel).toBe(CURSOR_MODELS.DEFAULT);
    });

    it('does not fetch cursor config when provider is not cursor', async () => {
      // provider defaults to claude
      const { result } = renderProviderState();
      expect(result.current.provider).toBe('claude');

      // Wait a tick to ensure any effects have run
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(mockAuthFetch).not.toHaveBeenCalled();
      void result;
    });
  });

  describe('invalid model stored in localStorage', () => {
    it('resets stored cursor model to default', () => {
      localStorage.setItem('cursor-model', 'completely-invalid-model');
      const { result } = renderProviderState();
      expect(result.current.cursorModel).toBe(CURSOR_MODELS.DEFAULT);
      expect(localStorage.getItem('cursor-model')).toBe(CURSOR_MODELS.DEFAULT);
    });

    it('resets stored codex model to default', () => {
      localStorage.setItem('codex-model', 'not-valid');
      const { result } = renderProviderState();
      expect(result.current.codexModel).toBe(CODEX_MODELS.DEFAULT);
    });

    it('resets stored claude model to default', () => {
      localStorage.setItem('claude-model', 'not-a-claude-model');
      const { result } = renderProviderState();
      expect(result.current.claudeModel).toBe(CLAUDE_MODELS.DEFAULT);
    });
  });
});
