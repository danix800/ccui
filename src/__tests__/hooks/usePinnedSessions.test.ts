import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { usePinnedSessions } from '@/hooks/usePinnedSessions';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const STORAGE_KEY = 'pinned-sessions';

describe('usePinnedSessions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns empty pinnedMap when localStorage is empty', () => {
    const { result } = renderHook(() => usePinnedSessions());
    expect(result.current.pinnedMap).toEqual({});
  });

  it('loads existing pinned sessions from localStorage', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'session-1': 1000 }));
    const { result } = renderHook(() => usePinnedSessions());
    expect(result.current.pinnedMap).toEqual({ 'session-1': 1000 });
  });

  it('falls back to empty map on invalid localStorage JSON', () => {
    localStorage.setItem(STORAGE_KEY, 'invalid-json{{{');
    const { result } = renderHook(() => usePinnedSessions());
    expect(result.current.pinnedMap).toEqual({});
  });

  it('isPinned returns false for unknown session', () => {
    const { result } = renderHook(() => usePinnedSessions());
    expect(result.current.isPinned('unknown')).toBe(false);
  });

  it('isPinned returns true for pinned session', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'session-1': 1000 }));
    const { result } = renderHook(() => usePinnedSessions());
    expect(result.current.isPinned('session-1')).toBe(true);
  });

  it('togglePin pins an unpinned session', () => {
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('new-session');
    });
    expect(result.current.isPinned('new-session')).toBe(true);
    expect('new-session' in result.current.pinnedMap).toBe(true);
  });

  it('togglePin unpins a pinned session', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'session-1': 1000 }));
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('session-1');
    });
    expect(result.current.isPinned('session-1')).toBe(false);
  });

  it('togglePin persists state to localStorage', () => {
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('my-session');
    });
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect('my-session' in stored).toBe(true);
  });

  it('togglePin removes from localStorage when unpinning', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 'session-1': 1000 }));
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('session-1');
    });
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect('session-1' in stored).toBe(false);
  });

  it('records a timestamp when pinning', () => {
    const before = Date.now();
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('ts-session');
    });
    const after = Date.now();
    const ts = result.current.pinnedMap['ts-session'];
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });

  it('pinnedMap key includes all currently pinned sessions', () => {
    const { result } = renderHook(() => usePinnedSessions());
    act(() => {
      result.current.togglePin('a');
    });
    act(() => {
      result.current.togglePin('b');
    });
    expect(Object.keys(result.current.pinnedMap)).toContain('a');
    expect(Object.keys(result.current.pinnedMap)).toContain('b');
  });
});
