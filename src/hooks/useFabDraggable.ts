import { useState, useCallback, useRef, useEffect } from 'react';

/**
 * Position stored as offsets from the bottom-right corner of the viewport.
 * This ensures the FAB stays visible when the window is resized smaller
 * (shrinking from the left or top edge).
 */
interface RBPosition {
  right: number;
  bottom: number;
}

interface UseFabDraggableReturn {
  isDragging: boolean;
  /** CSS style object with `right` and `bottom` values — apply directly to a `position: fixed` element */
  style: { right: number; bottom: number };
  /** Whether the FAB is above the vertical center of the viewport (for sub-menu direction) */
  isAboveCenter: boolean;
  handlePointerDown: (e: React.PointerEvent) => void;
  /** Reset FAB to the bottom-right corner (default position) */
  resetToBottomRight: () => void;
}

/**
 * useFabDraggable — Lightweight drag hook that stores position as right/bottom offsets.
 *
 * Unlike the general-purpose `useDraggable` (which uses left/top), this hook
 * anchors from the bottom-right corner so the FAB naturally stays visible when
 * the browser window is resized smaller from the left or top edge.
 */
export function useFabDraggable(
  localStorageKey: string,
  defaultPosition: RBPosition = { right: 24, bottom: 200 }
): UseFabDraggableReturn {
  const [position, setPosition] = useState<RBPosition>(() => {
    const saved = localStorage.getItem(localStorageKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Support migration from old {x, y} format
        if ('right' in parsed && 'bottom' in parsed) {
          return parsed as RBPosition;
        }
        // Old format stored {x, y} as left/top — convert to right/bottom
        if ('x' in parsed && 'y' in parsed) {
          localStorage.removeItem(localStorageKey);
          return defaultPosition;
        }
      } catch {
        // ignore
      }
    }
    return defaultPosition;
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startRight: number;
    startBottom: number;
  } | null>(null);

  // Persist to localStorage when not dragging
  useEffect(() => {
    if (!isDragging) {
      localStorage.setItem(localStorageKey, JSON.stringify(position));
    }
  }, [position, isDragging, localStorageKey]);

  // Clamp position within viewport bounds
  const clamp = useCallback((pos: RBPosition): RBPosition => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const padding = 8;
    // Keep at least padding px from each edge; element width ~130px, height ~40px
    const elW = 140;
    const elH = 48;
    return {
      right: Math.max(padding, Math.min(vw - elW - padding, pos.right)),
      bottom: Math.max(padding, Math.min(vh - elH - padding, pos.bottom)),
    };
  }, []);

  // Re-clamp on viewport resize
  useEffect(() => {
    const onResize = () => setPosition((prev) => clamp(prev));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clamp]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startRight: position.right,
        startBottom: position.bottom,
      };
    },
    [position]
  );

  // Global move/up listeners while dragging
  useEffect(() => {
    if (!isDragging || !dragRef.current) return;

    const start = dragRef.current;

    const onMove = (e: PointerEvent) => {
      // Moving right increases clientX → decrease `right`
      // Moving down increases clientY → decrease `bottom`
      const deltaX = e.clientX - start.startX;
      const deltaY = e.clientY - start.startY;
      setPosition(
        clamp({
          right: start.startRight - deltaX,
          bottom: start.startBottom - deltaY,
        })
      );
    };

    const onUp = () => setIsDragging(false);

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isDragging, clamp]);

  const resetToBottomRight = useCallback(() => {
    const reset = clamp({ right: 24, bottom: 24 });
    setPosition(reset);
    localStorage.setItem(localStorageKey, JSON.stringify(reset));
  }, [clamp, localStorageKey]);

  const isAboveCenter = position.bottom > window.innerHeight / 2;

  return {
    isDragging,
    style: { right: position.right, bottom: position.bottom },
    isAboveCenter,
    handlePointerDown,
    resetToBottomRight,
  };
}
