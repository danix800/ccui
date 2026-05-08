import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useCacheTtl } from '@/hooks/useCacheTtl';

describe('useCacheTtl', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null remainingMs when no messages', () => {
    const { result } = renderHook(() => useCacheTtl([]));
    expect(result.current.remainingMs).toBeNull();
    expect(result.current.expired).toBe(false);
    expect(result.current.lastActivityAt).toBeNull();
  });

  it('returns null when no assistant messages exist', () => {
    const messages = [
      { type: 'user', timestamp: new Date().toISOString() },
      { type: 'system', timestamp: new Date().toISOString() },
    ];
    const { result } = renderHook(() => useCacheTtl(messages));
    expect(result.current.remainingMs).toBeNull();
    expect(result.current.lastActivityAt).toBeNull();
  });

  it('computes remaining TTL from last assistant message', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    // Assistant message 2 minutes ago
    const twoMinAgo = new Date(now - 2 * 60 * 1000).toISOString();
    const messages = [
      { type: 'user', timestamp: new Date(now - 3 * 60 * 1000).toISOString() },
      { type: 'assistant', timestamp: twoMinAgo },
    ];

    const { result } = renderHook(() => useCacheTtl(messages));

    // 5min - 2min = 3min remaining
    expect(result.current.remainingMs).toBeGreaterThan(2 * 60 * 1000 - 1000);
    expect(result.current.remainingMs).toBeLessThanOrEqual(3 * 60 * 1000);
    expect(result.current.expired).toBe(false);
  });

  it('marks as expired when > 5 minutes have passed', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const sixMinAgo = new Date(now - 6 * 60 * 1000).toISOString();
    const messages = [{ type: 'assistant', timestamp: sixMinAgo }];

    const { result } = renderHook(() => useCacheTtl(messages));

    expect(result.current.remainingMs).toBe(0);
    expect(result.current.expired).toBe(true);
  });

  it('uses msg.type over msg.role to find assistant messages', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const oneMinAgo = new Date(now - 60 * 1000).toISOString();
    const messages = [{ type: 'assistant', timestamp: oneMinAgo }];

    const { result } = renderHook(() => useCacheTtl(messages));

    expect(result.current.lastActivityAt).not.toBeNull();
    expect(result.current.remainingMs).toBeGreaterThan(0);
  });

  it('falls back to msg.role when type is not set', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const oneMinAgo = new Date(now - 60 * 1000).toISOString();
    const messages = [{ role: 'assistant', timestamp: oneMinAgo }];

    const { result } = renderHook(() => useCacheTtl(messages));

    expect(result.current.lastActivityAt).not.toBeNull();
    expect(result.current.remainingMs).toBeGreaterThan(0);
  });

  it('picks the last assistant message, not the first', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const fourMinAgo = new Date(now - 4 * 60 * 1000).toISOString();
    const oneMinAgo = new Date(now - 60 * 1000).toISOString();
    const messages = [
      { type: 'assistant', timestamp: fourMinAgo },
      { type: 'user', timestamp: new Date(now - 2 * 60 * 1000).toISOString() },
      { type: 'assistant', timestamp: oneMinAgo },
    ];

    const { result } = renderHook(() => useCacheTtl(messages));

    // Should use the last assistant (1min ago), so ~4min remaining
    expect(result.current.remainingMs).toBeGreaterThan(3 * 60 * 1000);
  });

  it('ticks down over time', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const oneMinAgo = new Date(now - 60 * 1000).toISOString();
    const messages = [{ type: 'assistant', timestamp: oneMinAgo }];

    const { result } = renderHook(() => useCacheTtl(messages));
    const initial = result.current.remainingMs!;

    // Advance 10 seconds
    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(result.current.remainingMs!).toBeLessThan(initial);
    expect(initial - result.current.remainingMs!).toBeGreaterThanOrEqual(9000);
  });
});
