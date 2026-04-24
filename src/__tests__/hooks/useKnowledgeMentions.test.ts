import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useKnowledgeMentions } from '@/hooks/useKnowledgeMentions';
import { authenticatedFetch } from '@/utils/api';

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

describe('useKnowledgeMentions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('initial state', () => {
    it('has correct defaults', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      expect(result.current.showKnowledgeDropdown).toBe(false);
      expect(result.current.filteredEntries).toEqual([]);
      expect(result.current.selectedIndex).toBe(-1);
      expect(result.current.hashPosition).toBe(-1);
      expect(result.current.knowledgeMentions).toEqual([]);
      expect(result.current.knowledgeMentionRegex).toBeNull();
      expect(result.current.knowledgeMentionSet.size).toBe(0);
    });
  });

  describe('# detection', () => {
    it('does not trigger with empty input', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      expect(result.current.hashPosition).toBe(-1);
    });

    it('requires at least 1 char after #', () => {
      const { result } = renderHook(() => useKnowledgeMentions('#', 1));
      // # with no chars after doesn't trigger
      expect(result.current.hashPosition).toBe(-1);
    });

    it('detects # with text and triggers debounced search', async () => {
      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ entries: [] }),
      } as unknown as Response);

      const { result } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '#query', pos: 6 },
      });

      expect(result.current.hashPosition).toBe(0);

      // Advance timers to trigger debounced API call
      await act(async () => {
        vi.advanceTimersByTime(300);
      });

      expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('q=query'));
    });

    it('hides dropdown when # is followed by a space', async () => {
      const { result } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '# something', pos: 11 },
      });

      expect(result.current.showKnowledgeDropdown).toBe(false);
      expect(result.current.hashPosition).toBe(-1);
    });

    it('sets showKnowledgeDropdown true when API returns entries', async () => {
      const entries = [
        { id: 'abc123', title: 'Test Entry', content: 'Test content', category: 'fact' },
      ];
      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ entries }),
      } as unknown as Response);

      const { result } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '#test', pos: 5 },
      });

      await act(async () => {
        await vi.runAllTimersAsync();
      });

      expect(result.current.showKnowledgeDropdown).toBe(true);
      expect(result.current.filteredEntries).toEqual(entries);
    });

    it('resets selectedIndex to -1 on new API result', async () => {
      const entries = [{ id: 'abc123', title: 'Entry 1', content: 'Content 1', category: 'fact' }];
      mockAuthFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ entries }),
      } as unknown as Response);

      const { result } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '#test', pos: 5 },
      });

      act(() => {
        result.current.setSelectedIndex(2);
      });

      await act(async () => {
        await vi.runAllTimersAsync();
      });

      expect(result.current.selectedIndex).toBe(-1);
    });

    it('hides dropdown on API failure', async () => {
      mockAuthFetch.mockRejectedValueOnce(new Error('Network error'));

      const { result } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '#test', pos: 5 },
      });

      await act(async () => {
        await vi.runAllTimersAsync();
      });

      expect(result.current.showKnowledgeDropdown).toBe(false);
      void result;
    });

    it('debounces multiple rapid changes', async () => {
      mockAuthFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ entries: [] }),
      } as unknown as Response);

      const { result, rerender } = renderHook(
        ({ input, pos }) => useKnowledgeMentions(input, pos),
        { initialProps: { input: '#a', pos: 2 } }
      );

      // Rapid changes before debounce fires
      rerender({ input: '#ab', pos: 3 });
      rerender({ input: '#abc', pos: 4 });

      // Advance only 200ms - should NOT have called fetch yet
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(mockAuthFetch).not.toHaveBeenCalled();

      // Advance remaining 100ms to complete debounce
      await act(async () => {
        vi.advanceTimersByTime(100);
        await Promise.resolve();
        await Promise.resolve();
      });

      // Only one call should have been made (debounced)
      expect(mockAuthFetch).toHaveBeenCalledTimes(1);
      void result;
    });
  });

  describe('knowledgeMentions extraction', () => {
    it('extracts mentions from input with #[label](id) format', () => {
      const { result } = renderHook(() =>
        useKnowledgeMentions('Check #[Entry One](abc-123-def) for more', 0)
      );
      expect(result.current.knowledgeMentions).toEqual([
        { label: 'Entry One', entryId: 'abc-123-def' },
      ]);
    });

    it('extracts multiple mentions', () => {
      const { result } = renderHook(() =>
        useKnowledgeMentions('#[First](aaa111) and #[Second](bbb222)', 0)
      );
      expect(result.current.knowledgeMentions).toHaveLength(2);
      expect(result.current.knowledgeMentions[0].label).toBe('First');
      expect(result.current.knowledgeMentions[1].label).toBe('Second');
    });

    it('returns empty array when no mentions', () => {
      const { result } = renderHook(() => useKnowledgeMentions('No mentions here', 0));
      expect(result.current.knowledgeMentions).toEqual([]);
    });
  });

  describe('knowledgeMentionRegex', () => {
    it('returns null when no mentions', () => {
      const { result } = renderHook(() => useKnowledgeMentions('No mentions', 0));
      expect(result.current.knowledgeMentionRegex).toBeNull();
    });

    it('returns regex when mentions exist', () => {
      const { result } = renderHook(() => useKnowledgeMentions('#[Label](abc123)', 0));
      expect(result.current.knowledgeMentionRegex).not.toBeNull();
      expect(result.current.knowledgeMentionRegex?.test('#[Label](abc123)')).toBe(true);
    });
  });

  describe('knowledgeMentionSet', () => {
    it('returns Set of formatted mentions', () => {
      const { result } = renderHook(() => useKnowledgeMentions('#[Entry One](abc123)', 0));
      expect(result.current.knowledgeMentionSet.has('#[Entry One](abc123)')).toBe(true);
    });

    it('returns empty Set when no mentions', () => {
      const { result } = renderHook(() => useKnowledgeMentions('No mentions', 0));
      expect(result.current.knowledgeMentionSet.size).toBe(0);
    });
  });

  describe('addMention', () => {
    it('creates markdown mention string', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      const mention = result.current.addMention({ id: 'abc-123', content: 'Short content' });
      expect(mention).toBe('#[Short content](abc-123)');
    });

    it('truncates long content to 20 chars with ellipsis', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      const content = 'This is a very long content string that exceeds 20 chars';
      const mention = result.current.addMention({ id: 'xyz-456', content });
      // slice(0, 20) = 'This is a very long ' (includes trailing space)
      expect(mention).toBe('#[This is a very long ...](xyz-456)');
    });

    it('does not add ellipsis for exactly 20 char content', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      const content = '12345678901234567890'; // exactly 20 chars
      const mention = result.current.addMention({ id: 'test-id', content });
      expect(mention).toBe(`#[${content}](test-id)`);
    });
  });

  describe('setters', () => {
    it('setShowKnowledgeDropdown works', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      act(() => {
        result.current.setShowKnowledgeDropdown(true);
      });
      expect(result.current.showKnowledgeDropdown).toBe(true);
    });

    it('setSelectedIndex works', () => {
      const { result } = renderHook(() => useKnowledgeMentions('', 0));
      act(() => {
        result.current.setSelectedIndex(3);
      });
      expect(result.current.selectedIndex).toBe(3);
    });
  });

  describe('cleanup', () => {
    it('clears debounce timer on unmount', async () => {
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

      const { result, unmount } = renderHook(({ input, pos }) => useKnowledgeMentions(input, pos), {
        initialProps: { input: '#test', pos: 5 },
      });

      unmount();

      // clearTimeout should have been called during cleanup
      expect(clearTimeoutSpy).toHaveBeenCalled();
      clearTimeoutSpy.mockRestore();
      void result; // suppress unused variable
    });
  });
});
