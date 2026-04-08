import { useState, useCallback, useRef, useEffect } from 'react';

import type { RefObject, Dispatch, SetStateAction } from 'react';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface UseDraggableReturn {
  isDragging: boolean;
  position: Position;
  setPosition: Dispatch<SetStateAction<Position>>;
  handlePointerDown: (e: React.PointerEvent, elementRef: RefObject<HTMLElement>) => void;
  adjustPositionForViewport: (size: Size) => void;
  ensureWithinViewport: (pos: Position, size: Size) => Position;
}

interface UseResizableReturn {
  isResizing: boolean;
  size: Size;
  setSize: Dispatch<SetStateAction<Size>>;
  resizeDirection: string;
  handleResizePointerDown: (e: React.PointerEvent, direction: string, position: Position) => void;
  handleResizeMove: (
    e: PointerEvent,
    onPositionChange?: Dispatch<SetStateAction<Position>>
  ) => void;
}

/**
 * useDraggable - Handle element drag logic
 * Consolidated from useDraggable and useResizable
 *
 * @param {Object} initialPosition - Initial position {x, y}
 * @param {boolean} isMaximized - Whether maximized state
 * @param {string} localStorageKey - localStorage storage key name
 * @returns {Object} Drag related state and handlers
 */
export function useDraggable(
  initialPosition: Position,
  isMaximized: boolean,
  localStorageKey: string
): UseDraggableReturn {
  // Drag state
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragOffset, setDragOffset] = useState<Position>({ x: 0, y: 0 });
  const [position, setPosition] = useState<Position>(() => {
    if (localStorageKey) {
      const saved = localStorage.getItem(localStorageKey);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (_e) {
          // ignore
        }
      }
    }
    return initialPosition;
  });

  // Save position to localStorage
  useEffect(() => {
    if (!isMaximized && !isDragging && localStorageKey) {
      localStorage.setItem(localStorageKey, JSON.stringify(position));
    }
  }, [position, isMaximized, isDragging, localStorageKey]);

  // Helper function: ensure position within viewport bounds
  const ensureWithinViewport = useCallback((pos: Position, size: Size): Position => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Ensure at least half of terminal width and height is visible in viewport
    const minVisibleWidth = Math.min(size.width / 2, 300); // At least half width or 300px visible
    const minVisibleHeight = Math.min(size.height / 2, 200); // At least half height or 200px visible
    const padding = 20; // Margin

    let newX = pos.x;
    let newY = pos.y;

    // Ensure left boundary: window cannot completely exceed left side (keep some width draggable)
    if (newX < -size.width + minVisibleWidth) {
      newX = -size.width + minVisibleWidth;
    }

    // Ensure right boundary: at least minVisibleWidth pixels visible
    if (newX > viewportWidth - minVisibleWidth) {
      newX = viewportWidth - minVisibleWidth;
    }

    // Ensure top boundary: window cannot exceed top
    if (newY < 0) {
      newY = 0;
    }

    // Ensure bottom boundary: at least minVisibleHeight pixels visible
    if (newY > viewportHeight - minVisibleHeight) {
      newY = viewportHeight - minVisibleHeight;
    }

    // If window size allows, try to fully show within viewport
    // Right boundary priority to ensure full visibility
    if (newX + size.width > viewportWidth - padding && newX > padding) {
      newX = Math.max(padding, viewportWidth - size.width - padding);
    }

    // Bottom boundary priority to ensure full visibility
    if (newY + size.height > viewportHeight - padding && newY > padding) {
      newY = Math.max(padding, viewportHeight - size.height - padding);
    }

    return { x: newX, y: newY };
  }, []);

  // Ensure position within viewport (call when size changes)
  const adjustPositionForViewport = useCallback(
    (size: Size) => {
      setPosition((prev: Position) => ensureWithinViewport(prev, size));
    },
    [ensureWithinViewport]
  );

  // Pointer down starts drag
  const handlePointerDown = useCallback(
    (e: React.PointerEvent, elementRef: RefObject<HTMLElement>) => {
      if (
        (e.target as HTMLElement).closest('.window-controls') ||
        (e.target as HTMLElement).closest('.resize-handle')
      ) {
        return;
      }
      if (isMaximized) return;

      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);

      if (!elementRef.current) return;

      const rect = elementRef.current.getBoundingClientRect();
      setDragOffset({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    },
    [isMaximized]
  );

  // Handle drag move
  const handleDragMove = useCallback(
    (e: PointerEvent) => {
      if (!isDragging) return;

      const newX = Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragOffset.x));
      const newY = Math.max(0, Math.min(window.innerHeight - 50, e.clientY - dragOffset.y));
      setPosition({ x: newX, y: newY });
    },
    [isDragging, dragOffset]
  );

  // Stop dragging
  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Listen for global pointer events for dragging
  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      handleDragMove(e);
    };

    const handlePointerUp = () => {
      handleDragEnd();
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.body.style.cursor = 'auto';
      document.body.style.userSelect = 'auto';
    };
  }, [isDragging, handleDragMove, handleDragEnd]);

  return {
    isDragging,
    position,
    setPosition,
    handlePointerDown,
    adjustPositionForViewport,
    ensureWithinViewport,
  };
}

/**
 * useResizable - Handle element resize logic
 *
 * @param {Object} initialSize - Initial size {width, height}
 * @param {boolean} isMaximized - Whether maximized state
 * @param {string} localStorageKey - localStorage storage key name
 * @param {Object} constraints - Size constraints {minWidth, minHeight}
 * @returns {Object} Resize related state and handlers
 */
export function useResizable(
  initialSize: Size,
  isMaximized: boolean,
  localStorageKey: string,
  constraints: { minWidth: number; minHeight: number } = { minWidth: 400, minHeight: 250 }
): UseResizableReturn {
  // Resize state
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [resizeDirection, setResizeDirection] = useState<string>('');
  const resizeStartRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
    posX: number;
    posY: number;
  }>({ x: 0, y: 0, width: 0, height: 0, posX: 0, posY: 0 });

  const [size, setSize] = useState<Size>(() => {
    if (localStorageKey) {
      const saved = localStorage.getItem(localStorageKey);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (_e) {
          // ignore
        }
      }
    }
    return initialSize;
  });

  // Save size to localStorage
  useEffect(() => {
    if (!isMaximized && !isResizing && localStorageKey) {
      localStorage.setItem(localStorageKey, JSON.stringify(size));
    }
  }, [size, isMaximized, isResizing, localStorageKey]);

  // Resize handle pointer down
  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent, direction: string, position: Position) => {
      if (isMaximized) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsResizing(true);
      setResizeDirection(direction);
      resizeStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        width: size.width,
        height: size.height,
        posX: position.x,
        posY: position.y,
      };
    },
    [isMaximized, size]
  );

  // Handle resize move
  const handleResizeMove = useCallback(
    (e: PointerEvent, onPositionChange?: Dispatch<SetStateAction<Position>>) => {
      if (!isResizing) return;

      const start = resizeStartRef.current;
      const deltaX = e.clientX - start.x;
      const deltaY = e.clientY - start.y;

      let newWidth = start.width;
      let newHeight = start.height;
      let newX = start.posX;
      let newY = start.posY;

      if (resizeDirection.includes('right')) {
        newWidth = Math.max(constraints.minWidth, start.width + deltaX);
      }
      if (resizeDirection.includes('left')) {
        const proposedWidth = start.width - deltaX;
        if (proposedWidth >= constraints.minWidth) {
          newWidth = proposedWidth;
          newX = start.posX + deltaX;
        }
      }
      if (resizeDirection.includes('bottom')) {
        newHeight = Math.max(constraints.minHeight, start.height + deltaY);
      }
      if (resizeDirection.includes('top')) {
        const proposedHeight = start.height - deltaY;
        if (proposedHeight >= constraints.minHeight) {
          newHeight = proposedHeight;
          newY = start.posY + deltaY;
        }
      }

      setSize({ width: newWidth, height: newHeight });
      if (onPositionChange && (newX !== start.posX || newY !== start.posY)) {
        onPositionChange({ x: newX, y: newY });
      }
    },
    [isResizing, resizeDirection, constraints]
  );

  // Stop resizing
  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    setResizeDirection('');
  }, []);

  // Listen for global pointer events for resizing
  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (e: PointerEvent) => {
      // Parent component needs to provide onPositionChange callback
      handleResizeMove(e);
    };

    const handlePointerUp = () => {
      handleResizeEnd();
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.body.style.cursor = 'nwse-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.body.style.cursor = 'auto';
      document.body.style.userSelect = 'auto';
    };
  }, [isResizing, handleResizeMove, handleResizeEnd]);

  return {
    isResizing,
    size,
    setSize,
    resizeDirection,
    handleResizePointerDown,
    // For compatibility, also export move handler so parent can pass position update callback
    handleResizeMove: useCallback(
      (e: PointerEvent, onPositionChange?: Dispatch<SetStateAction<Position>>) =>
        handleResizeMove(e, onPositionChange),
      [handleResizeMove]
    ),
  };
}

/**
 * useDragHandle - Manage draggable handle functionality
 * Handles position tracking, drag events, and localStorage persistence
 *
 * @param {boolean} isMobile - Whether in mobile mode
 * @returns {Object} Drag handle state and handlers
 */
export const useDragHandle = (isMobile: boolean) => {
  // Handle position state (percentage from top/bottom)
  const [handlePosition, setHandlePosition] = useState<number>(() => {
    const saved = localStorage.getItem('quickSettingsHandlePosition');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return parsed.y ?? 50;
      } catch {
        // Remove corrupted data
        localStorage.removeItem('quickSettingsHandlePosition');
        return 50;
      }
    }
    return 50; // Default to 50% (middle of screen)
  });

  // Drag state
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStartY, setDragStartY] = useState<number>(0);
  const [dragStartPosition, setDragStartPosition] = useState<number>(0);
  const [hasMoved, setHasMoved] = useState<boolean>(false); // Track if user has moved during drag

  const handleRef = useRef<HTMLDivElement>(null);
  const constraintsRef = useRef<{ min: number; max: number }>({ min: 10, max: 90 }); // Percentage constraints
  const dragThreshold = 5; // Pixels to move before it's considered a drag

  // Save handle position to localStorage when it changes
  useEffect(() => {
    localStorage.setItem('quickSettingsHandlePosition', JSON.stringify({ y: handlePosition }));
  }, [handlePosition]);

  // Calculate position from percentage
  const getPositionStyle = useCallback(() => {
    if (isMobile) {
      // On mobile, convert percentage to pixels from bottom
      const bottomPixels = (window.innerHeight * handlePosition) / 100;
      return { bottom: `${bottomPixels}px` };
    } else {
      // On desktop, use top with percentage
      return { top: `${handlePosition}%`, transform: 'translateY(-50%)' };
    }
  }, [handlePosition, isMobile]);

  // Handle mouse/touch start
  const handleDragStart = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      // Don't prevent default yet - we want to allow click if no drag happens
      e.stopPropagation();

      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
      setDragStartY(clientY);
      setDragStartPosition(handlePosition);
      setHasMoved(false);
      setIsDragging(false); // Don't set dragging until threshold is passed
    },
    [handlePosition]
  );

  // Handle mouse/touch move
  const handleDragMove = useCallback(
    (e: MouseEvent | TouchEvent) => {
      if (dragStartY === 0) return; // Not in a potential drag

      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
      const deltaY = Math.abs(clientY - dragStartY);

      // Check if we've moved past threshold
      if (!isDragging && deltaY > dragThreshold) {
        setIsDragging(true);
        setHasMoved(true);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';

        // Prevent body scroll on mobile during drag
        if ('touches' in e) {
          document.body.style.overflow = 'hidden';
          document.body.style.position = 'fixed';
          document.body.style.width = '100%';
        }
      }

      if (!isDragging) return;

      // Prevent scrolling on touch move
      if ('touches' in e) {
        e.preventDefault();
      }

      const actualDeltaY = clientY - dragStartY;

      // For top-based positioning (desktop), moving down increases top percentage
      // For bottom-based positioning (mobile), we need to invert
      let percentageDelta;
      if (isMobile) {
        // On mobile, moving down should decrease bottom position (increase percentage from top)
        percentageDelta = -(actualDeltaY / window.innerHeight) * 100;
      } else {
        // On desktop, moving down should increase top position
        percentageDelta = (actualDeltaY / window.innerHeight) * 100;
      }

      let newPosition = dragStartPosition + percentageDelta;

      // Apply constraints
      newPosition = Math.max(
        constraintsRef.current.min,
        Math.min(constraintsRef.current.max, newPosition)
      );

      setHandlePosition(newPosition);
    },
    [isDragging, dragStartY, dragStartPosition, isMobile, dragThreshold]
  );

  // Handle mouse/touch end
  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
    setDragStartY(0);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // Restore body scroll on mobile
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.width = '';
  }, []);

  // Cleanup body styles on unmount in case component unmounts while dragging
  useEffect(() => {
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
    };
  }, []);

  // Set up global event listeners for drag
  useEffect(() => {
    if (dragStartY !== 0) {
      // Mouse events
      const handleMouseMove = (e: MouseEvent) => handleDragMove(e);
      const handleMouseUp = () => handleDragEnd();

      // Touch events
      const handleTouchMove = (e: TouchEvent) => handleDragMove(e);
      const handleTouchEnd = () => handleDragEnd();

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.addEventListener('touchmove', handleTouchMove, { passive: false });
      document.addEventListener('touchend', handleTouchEnd);

      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        document.removeEventListener('touchmove', handleTouchMove);
        document.removeEventListener('touchend', handleTouchEnd);
      };
    }
  }, [dragStartY, handleDragMove, handleDragEnd]);

  return {
    handleRef,
    handlePosition,
    isDragging,
    hasMoved,
    setHasMoved,
    getPositionStyle,
    handleDragStart,
    handleDragEnd,
  };
};
