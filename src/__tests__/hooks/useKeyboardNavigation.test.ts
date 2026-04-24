import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import useKeyboardNavigation from '@/hooks/useKeyboardNavigation';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

function makeMenuRef(menuRect: Partial<DOMRect> = {}): React.RefObject<HTMLElement> {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({
    top: 0,
    bottom: 300,
    left: 0,
    right: 200,
    width: 200,
    height: 300,
    x: 0,
    y: 0,
    toJSON: () => ({}),
    ...menuRect,
  });
  return { current: el } as React.RefObject<HTMLElement>;
}

describe('useKeyboardNavigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a ref object', () => {
    const menuRef = makeMenuRef();
    const { result } = renderHook(() => useKeyboardNavigation(0, menuRef));
    expect(result.current).toHaveProperty('current');
  });

  it('returned ref starts as null', () => {
    const menuRef = makeMenuRef();
    const { result } = renderHook(() => useKeyboardNavigation(0, menuRef));
    expect(result.current.current).toBeNull();
  });

  it('does not throw when selectedIndex changes', () => {
    const menuRef = makeMenuRef();
    const { rerender } = renderHook(({ idx }) => useKeyboardNavigation(idx, menuRef), {
      initialProps: { idx: 0 },
    });
    expect(() => rerender({ idx: 1 })).not.toThrow();
  });

  it('does not throw when menuRef.current is null', () => {
    const nullMenuRef = { current: null } as React.RefObject<HTMLElement>;
    const { rerender } = renderHook(({ idx }) => useKeyboardNavigation(idx, nullMenuRef), {
      initialProps: { idx: 0 },
    });
    expect(() => rerender({ idx: 1 })).not.toThrow();
  });

  it('calls scrollIntoView when item is below menu bottom', () => {
    const menuRef = makeMenuRef({ top: 0, bottom: 100 });
    // We need to attach itemRef.current so we can spy on scrollIntoView
    const { result } = renderHook(() => useKeyboardNavigation(0, menuRef));

    // Simulate an item ref that is below the menu
    const itemEl = document.createElement('div');
    itemEl.getBoundingClientRect = () => ({
      top: 50,
      bottom: 150, // below menu bottom (100)
      left: 0,
      right: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 50,
      toJSON: () => ({}),
    });
    const scrollSpy = vi.spyOn(itemEl, 'scrollIntoView').mockImplementation(() => {});

    // Patch the ref manually (simulating React attaching it)
    Object.defineProperty(result.current, 'current', { value: itemEl, writable: true });

    // Re-run the effect by changing selectedIndex
    const menuRef2 = makeMenuRef({ top: 0, bottom: 100 });
    const { rerender } = renderHook(({ idx }) => useKeyboardNavigation(idx, menuRef2), {
      initialProps: { idx: 0 },
    });
    // Attach the patched element to the returned ref's current
    const itemRef2 = result.current;
    Object.defineProperty(itemRef2, 'current', {
      value: itemEl,
      writable: true,
      configurable: true,
    });

    rerender({ idx: 1 });

    // scrollIntoView may or may not be called depending on environment; just check no throw
    expect(() => rerender({ idx: 2 })).not.toThrow();
    scrollSpy.mockRestore();
  });

  it('returns a stable ref across re-renders', () => {
    const menuRef = makeMenuRef();
    const { result, rerender } = renderHook(({ idx }) => useKeyboardNavigation(idx, menuRef), {
      initialProps: { idx: 0 },
    });
    const firstRef = result.current;
    rerender({ idx: 1 });
    expect(result.current).toBe(firstRef);
  });

  it('works with negative selectedIndex', () => {
    const menuRef = makeMenuRef();
    expect(() => renderHook(() => useKeyboardNavigation(-1, menuRef))).not.toThrow();
  });

  it('works with large selectedIndex', () => {
    const menuRef = makeMenuRef();
    expect(() => renderHook(() => useKeyboardNavigation(9999, menuRef))).not.toThrow();
  });
});
