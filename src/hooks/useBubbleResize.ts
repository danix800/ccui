import { useCallback, useRef, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'userBubbleWidth';
const MIN_WIDTH = 200;
const MAX_WIDTH_PERCENT = 85; // percentage of container

// ---------------------------------------------------------------------------
// Module-level shared store so every UserMessage instance sees the same width.
// Uses useSyncExternalStore for tear-free reads across concurrent renders.
// ---------------------------------------------------------------------------
type Listener = () => void;
const listeners = new Set<Listener>();

function loadFromStorage(): number | null {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const n = Number(saved);
    if (Number.isFinite(n) && n >= MIN_WIDTH) return n;
  }
  return null;
}

let sharedWidth: number | null = loadFromStorage();

function getSnapshot(): number | null {
  return sharedWidth;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setSharedWidth(w: number | null): void {
  sharedWidth = w;
  if (w !== null) {
    localStorage.setItem(STORAGE_KEY, String(w));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
  listeners.forEach((l) => l());
}

// ---------------------------------------------------------------------------

interface UseBubbleResizeReturn {
  /** Current user-set width in px, or null if using default */
  customWidth: number | null;
  /** Whether user is currently dragging */
  isResizing: boolean;
  /** Attach to the drag handle's onMouseDown */
  handleMouseDown: (e: React.MouseEvent) => void;
  /** Reset to default width */
  resetWidth: () => void;
}

/**
 * useBubbleResize — lets users drag the left edge of a user-message bubble
 * to set a custom width. The width is shared across all instances via a
 * module-level store and persisted in localStorage.
 *
 * Because user bubbles are right-aligned, dragging the left edge leftward
 * increases width, and dragging rightward decreases width.
 */
export function useBubbleResize(): UseBubbleResizeReturn {
  const customWidth = useSyncExternalStore(subscribe, getSnapshot);

  // Per-instance drag state (only the dragged bubble needs these)
  const draggingRef = useRef(false);
  const startRef = useRef({ clientX: 0, startWidth: 0 });
  // Force re-render for isResizing UI feedback
  const rerenderRef = useRef(0);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const bubbleEl = (e.target as HTMLElement).closest('[data-bubble-resizable]');
    if (!bubbleEl) return;

    // Use the chat scroll container width (or the bubble's parent) for max
    const container = bubbleEl.closest('[data-chat-scroll]');
    const containerWidth = container ? container.clientWidth : window.innerWidth;

    const rect = bubbleEl.getBoundingClientRect();
    startRef.current = { clientX: e.clientX, startWidth: rect.width };
    draggingRef.current = true;
    rerenderRef.current++; // trigger re-render isn't needed, we use CSS class

    const maxW = containerWidth * (MAX_WIDTH_PERCENT / 100);

    const onMouseMove = (ev: MouseEvent) => {
      const { clientX: startX, startWidth } = startRef.current;
      const delta = startX - ev.clientX;
      const newWidth = Math.min(maxW, Math.max(MIN_WIDTH, startWidth + delta));
      setSharedWidth(Math.round(newWidth));
    };

    const onMouseUp = () => {
      draggingRef.current = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const resetWidth = useCallback(() => {
    setSharedWidth(null);
  }, []);

  return {
    customWidth,
    isResizing: draggingRef.current,
    handleMouseDown,
    resetWidth,
  };
}
