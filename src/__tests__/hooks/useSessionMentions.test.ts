import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useSessionMentions } from '@/hooks/useSessionMentions';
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

const okResponse = (sessions: unknown[]) =>
  ({ ok: true, json: async () => ({ sessions }) }) as unknown as Response;

describe('useSessionMentions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('has correct defaults', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    expect(result.current.showSessionDropdown).toBe(false);
    expect(result.current.filteredSessions).toEqual([]);
    expect(result.current.selectedIndex).toBe(-1);
    expect(result.current.starPosition).toBe(-1);
  });

  it('opens dropdown immediately on bare "*" with no query', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([{ id: 'app-1', summary: 's' }]));
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    expect(result.current.starPosition).toBe(0);

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('q='));
    expect(result.current.showSessionDropdown).toBe(true);
  });

  it('treats characters after "*" as the query', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }), {
      initialProps: { input: '*foo', pos: 4 },
    });

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('q=foo'));
  });

  it('closes dropdown when a space follows "*"', async () => {
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '* hello', pos: 7 },
      }
    );

    expect(result.current.showSessionDropdown).toBe(false);
    expect(result.current.starPosition).toBe(-1);
  });

  it('passes currentProjectPath as projectPath query param', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/my/repo' }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('projectPath=%2Fmy%2Frepo'));
  });

  it('passes excludeIds as comma-joined query param', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(
      ({ input, pos }) =>
        useSessionMentions(input, pos, {
          currentProjectPath: '/p',
          excludeIds: ['app-self', 'app-other'],
        }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(
      expect.stringContaining('excludeIds=app-self%2Capp-other')
    );
  });

  it('debounces rapid input changes', async () => {
    mockAuthFetch.mockResolvedValue(okResponse([]));
    const { rerender } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      { initialProps: { input: '*a', pos: 2 } }
    );

    rerender({ input: '*ab', pos: 3 });
    rerender({ input: '*abc', pos: 4 });

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(mockAuthFetch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockAuthFetch).toHaveBeenCalledTimes(1);
  });

  it('hides dropdown on fetch failure', async () => {
    mockAuthFetch.mockRejectedValueOnce(new Error('network'));
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*x', pos: 2 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(result.current.showSessionDropdown).toBe(false);
  });

  it('addMention returns markdown reference string', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    const ref = result.current.addMention({
      id: 'app-1234abcd-ffff-0000-1111-222233334444',
      projectPath: '/repo/a',
      title: 'My session',
    });
    expect(ref).toBe('*[My session](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)');
  });

  it('addMention truncates titles longer than 60 chars to 60 + ellipsis', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    const long = 'a'.repeat(120);
    const ref = result.current.addMention({
      id: 'app-1234abcd-ffff-0000-1111-222233334444',
      projectPath: '/repo/a',
      title: long,
    });
    expect(ref).toBe(`*[${'a'.repeat(60)}...](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)`);
  });

  it('extracts existing sessionMentions from input', () => {
    const input = '*[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444) and more';
    const { result } = renderHook(() => useSessionMentions(input, 0, { currentProjectPath: '/p' }));
    expect(result.current.sessionMentions).toEqual([
      {
        label: 'Hello world',
        projectPath: '/repo/a',
        appSessionId: 'app-1234abcd-ffff-0000-1111-222233334444',
      },
    ]);
    expect(result.current.sessionMentionRegex).not.toBeNull();
    expect(
      result.current.sessionMentionSet.has(
        '*[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)'
      )
    ).toBe(true);
  });

  it('clears debounce timer on unmount', () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { unmount } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*x', pos: 2 },
      }
    );
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });
});
