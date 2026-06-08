import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { useInboxSnapshot } from '@/hooks/useInboxSnapshot';

let captured: ((frame: unknown) => void) | null = null;
const unsubscribeMock = vi.fn();

vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: (cb: (f: unknown) => void) => {
    captured = cb;
    return { unsubscribe: unsubscribeMock };
  },
}));

vi.mock('@/components/inbox/inbox-toast-queue', () => ({
  dispatchInboxSnapshotForToast: vi.fn(),
}));

vi.mock('@/utils/inbox-toast-seen', () => ({
  loadSeenIds: () => new Set<number>(),
  recordSeenIds: vi.fn(),
}));

beforeEach(() => {
  captured = null;
  unsubscribeMock.mockReset();
});

describe('useInboxSnapshot', () => {
  it('starts with null snapshot, items=[], unreadCount=0', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    expect(result.current.snapshot).toBeNull();
    expect(result.current.items).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
  });

  it('updates state when a snapshot frame arrives', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    act(() => {
      captured?.({
        type: 'inbox.snapshot',
        snapshot: { version: 1, unread_count: 3, items: [{ id: 1 }, { id: 2 }] },
      });
    });
    expect(result.current.unreadCount).toBe(3);
    expect(result.current.items.map((i) => i.id)).toEqual([1, 2]);
  });

  it('updates only the unread_count when an inbox.unread frame arrives', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    act(() => {
      captured?.({
        type: 'inbox.snapshot',
        snapshot: { version: 1, unread_count: 1, items: [{ id: 9 }] },
      });
    });
    act(() => {
      captured?.({ type: 'inbox.unread', unread_count: 7 });
    });
    expect(result.current.unreadCount).toBe(7);
    expect(result.current.items.map((i) => i.id)).toEqual([9]);
  });

  it('calls unsubscribe on unmount', () => {
    const { unmount } = renderHook(() => useInboxSnapshot());
    unmount();
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});
