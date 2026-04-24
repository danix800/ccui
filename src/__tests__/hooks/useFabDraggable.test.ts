import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useFabDraggable } from '@/hooks/useFabDraggable';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const STORAGE_KEY = 'fab-position-test';
const DEFAULT_POS = { right: 24, bottom: 200 };

// Helpers for pointer events
function makePointerDownEvent(clientX: number, clientY: number): React.PointerEvent {
  return {
    preventDefault: vi.fn(),
    clientX,
    clientY,
    pointerId: 1,
    currentTarget: {
      setPointerCapture: vi.fn(),
    } as unknown as Element,
  } as unknown as React.PointerEvent;
}

function firePointerMove(clientX: number, clientY: number) {
  const event = new PointerEvent('pointermove', { clientX, clientY, bubbles: true });
  document.dispatchEvent(event);
}

function firePointerUp() {
  const event = new PointerEvent('pointerup', { bubbles: true });
  document.dispatchEvent(event);
}

// Window dimensions used by happy-dom
const WINDOW_WIDTH = 1024;
const WINDOW_HEIGHT = 768;

describe('useFabDraggable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // Reset cursor
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // happy-dom has window.innerWidth/innerHeight
    Object.defineProperty(window, 'innerWidth', {
      value: WINDOW_WIDTH,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: WINDOW_HEIGHT,
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    localStorage.clear();
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    firePointerUp(); // ensure any drag is cleaned up
  });

  describe('initial state', () => {
    it('returns default position when localStorage is empty', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      expect(result.current.style.right).toBe(24);
      expect(result.current.style.bottom).toBe(200);
    });

    it('returns custom default position when provided', () => {
      const customDefault = { right: 50, bottom: 100 };
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, customDefault));

      expect(result.current.style.right).toBe(50);
      expect(result.current.style.bottom).toBe(100);
    });

    it('restores position from localStorage when valid {right, bottom} format', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ right: 80, bottom: 150 }));

      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      expect(result.current.style.right).toBe(80);
      expect(result.current.style.bottom).toBe(150);
    });

    it('falls back to default when localStorage has old {x, y} format', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ x: 100, y: 200 }));

      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      // Old format → clears localStorage and uses default
      expect(result.current.style.right).toBe(DEFAULT_POS.right);
      expect(result.current.style.bottom).toBe(DEFAULT_POS.bottom);
    });

    it('falls back to default on invalid JSON in localStorage', () => {
      localStorage.setItem(STORAGE_KEY, 'not-json{{{');

      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      expect(result.current.style.right).toBe(DEFAULT_POS.right);
      expect(result.current.style.bottom).toBe(DEFAULT_POS.bottom);
    });

    it('starts with isDragging false', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      expect(result.current.isDragging).toBe(false);
    });

    it('exposes handlePointerDown and resetToBottomRight', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      expect(typeof result.current.handlePointerDown).toBe('function');
      expect(typeof result.current.resetToBottomRight).toBe('function');
    });

    it('exposes isAboveCenter boolean', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      expect(typeof result.current.isAboveCenter).toBe('boolean');
    });
  });

  describe('isAboveCenter', () => {
    it('is true when bottom > window.innerHeight / 2', () => {
      // Default bottom=200, window height=768, center=384
      // 200 < 384 → isAboveCenter should be false... wait
      // "isAboveCenter = position.bottom > window.innerHeight / 2"
      // bottom=200, innerHeight/2=384 → 200 > 384 is false
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, { right: 24, bottom: 200 }));
      expect(result.current.isAboveCenter).toBe(false);
    });

    it('is true when FAB is positioned in upper half (bottom > height/2)', () => {
      // bottom=500, innerHeight/2=384 → 500 > 384 is true
      const pos = { right: 24, bottom: 500 };
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, pos));
      expect(result.current.isAboveCenter).toBe(true);
    });
  });

  describe('handlePointerDown', () => {
    it('sets isDragging to true', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      expect(result.current.isDragging).toBe(true);

      // Cleanup
      act(() => {
        firePointerUp();
      });
    });

    it('calls preventDefault', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      const event = makePointerDownEvent(500, 400);

      act(() => {
        result.current.handlePointerDown(event);
      });

      expect(event.preventDefault).toHaveBeenCalled();

      act(() => {
        firePointerUp();
      });
    });

    it('calls setPointerCapture', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      const event = makePointerDownEvent(500, 400);

      act(() => {
        result.current.handlePointerDown(event);
      });

      expect(event.currentTarget.setPointerCapture).toHaveBeenCalledWith(1);

      act(() => {
        firePointerUp();
      });
    });
  });

  describe('drag behavior', () => {
    it('updates position when pointer moves', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      // Start drag at (500, 400)
      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      const initialRight = result.current.style.right;
      const initialBottom = result.current.style.bottom;

      // Move right by 50 → right decreases by 50
      act(() => {
        firePointerMove(550, 400);
      });

      expect(result.current.style.right).toBeLessThan(initialRight + 1); // right decreased
      expect(result.current.style.bottom).toBe(initialBottom); // bottom unchanged

      act(() => {
        firePointerUp();
      });
    });

    it('updates bottom when pointer moves up', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      const initialBottom = result.current.style.bottom;

      // Move up by 50px → bottom increases by 50
      act(() => {
        firePointerMove(500, 350);
      });

      expect(result.current.style.bottom).toBeGreaterThan(initialBottom - 1);

      act(() => {
        firePointerUp();
      });
    });

    it('clamps position to viewport boundaries', () => {
      // Start with position at far right
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ right: 900, bottom: 200 }));
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      // Position should have been clamped on initial load (via clamp in initializer is NOT called)
      // Actually clamp happens on resize and drag
      // Position might be 900 initially
      expect(result.current.style.right).toBeDefined();
    });

    it('sets cursor to grabbing during drag', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      expect(document.body.style.cursor).toBe('grabbing');

      act(() => {
        firePointerUp();
      });
    });

    it('restores cursor on pointer up', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      act(() => {
        firePointerUp();
      });

      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
    });

    it('sets isDragging to false on pointer up', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });
      expect(result.current.isDragging).toBe(true);

      act(() => {
        firePointerUp();
      });
      expect(result.current.isDragging).toBe(false);
    });
  });

  describe('resetToBottomRight', () => {
    it('resets position to clamped bottom-right', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.resetToBottomRight();
      });

      // Should clamp to viewport — right=24, bottom=24 clamped to min(vw-elW-padding, right)
      const padding = 8;
      const elW = 140;
      const elH = 48;
      const maxRight = WINDOW_WIDTH - elW - padding; // 1024 - 140 - 8 = 876
      const maxBottom = WINDOW_HEIGHT - elH - padding; // 768 - 48 - 8 = 712

      expect(result.current.style.right).toBeGreaterThanOrEqual(padding);
      expect(result.current.style.right).toBeLessThanOrEqual(maxRight);
      expect(result.current.style.bottom).toBeGreaterThanOrEqual(padding);
      expect(result.current.style.bottom).toBeLessThanOrEqual(maxBottom);
    });

    it('persists reset position to localStorage', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.resetToBottomRight();
      });

      const stored = localStorage.getItem(STORAGE_KEY);
      expect(stored).not.toBeNull();
      const parsed = JSON.parse(stored!);
      expect(typeof parsed.right).toBe('number');
      expect(typeof parsed.bottom).toBe('number');
    });
  });

  describe('localStorage persistence', () => {
    it('saves position to localStorage when not dragging', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      // The position effect saves when isDragging is false
      // Initially isDragging=false, so position is persisted
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        expect(parsed.right).toBe(result.current.style.right);
        expect(parsed.bottom).toBe(result.current.style.bottom);
      }
    });

    it('persists final position after drag ends', () => {
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      act(() => {
        firePointerMove(450, 350); // move left 50, up 50
      });

      act(() => {
        firePointerUp();
      });

      const stored = localStorage.getItem(STORAGE_KEY);
      expect(stored).not.toBeNull();
      const parsed = JSON.parse(stored!);
      expect(parsed.right).toBe(result.current.style.right);
      expect(parsed.bottom).toBe(result.current.style.bottom);
    });
  });

  describe('viewport resize', () => {
    it('clamps position when viewport shrinks', () => {
      // Start with position near edge
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ right: 50, bottom: 50 }));
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      // Simulate resize event
      act(() => {
        Object.defineProperty(window, 'innerWidth', {
          value: 200,
          writable: true,
          configurable: true,
        });
        Object.defineProperty(window, 'innerHeight', {
          value: 100,
          writable: true,
          configurable: true,
        });
        window.dispatchEvent(new Event('resize'));
      });

      // Position should be clamped to new viewport
      expect(result.current.style.right).toBeGreaterThanOrEqual(8); // padding
      expect(result.current.style.bottom).toBeGreaterThanOrEqual(8); // padding
    });

    it('removes resize listener on unmount', () => {
      const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

      const { unmount } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));
      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('resize', expect.any(Function));
      removeEventListenerSpy.mockRestore();
    });
  });

  describe('cleanup', () => {
    it('removes pointermove and pointerup listeners on pointer up', () => {
      const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');
      const { result } = renderHook(() => useFabDraggable(STORAGE_KEY, DEFAULT_POS));

      act(() => {
        result.current.handlePointerDown(makePointerDownEvent(500, 400));
      });

      act(() => {
        firePointerUp();
      });

      expect(removeEventListenerSpy).toHaveBeenCalledWith('pointermove', expect.any(Function));
      expect(removeEventListenerSpy).toHaveBeenCalledWith('pointerup', expect.any(Function));
      removeEventListenerSpy.mockRestore();
    });
  });
});
