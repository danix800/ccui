import { useState, useCallback, useRef, useEffect } from 'react';

/**
 * useResizable - 处理元素调整大小逻辑
 *
 * @param {Object} initialSize - 初始尺寸 {width, height}
 * @param {boolean} isMaximized - 是否最大化状态
 * @param {string} localStorageKey - localStorage 存储键名
 * @param {Object} constraints - 尺寸约束 {minWidth, minHeight}
 * @returns {Object} 调整大小相关状态和处理函数
 */
export function useResizable(
  initialSize,
  isMaximized,
  localStorageKey,
  constraints = { minWidth: 400, minHeight: 250 }
) {
  // 调整大小状态
  const [isResizing, setIsResizing] = useState(false);
  const [resizeDirection, setResizeDirection] = useState('');
  const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0, posX: 0, posY: 0 });

  const [size, setSize] = useState(() => {
    if (localStorageKey) {
      const saved = localStorage.getItem(localStorageKey);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          // ignore
        }
      }
    }
    return initialSize;
  });

  // 保存尺寸到 localStorage
  useEffect(() => {
    if (!isMaximized && !isResizing && localStorageKey) {
      localStorage.setItem(localStorageKey, JSON.stringify(size));
    }
  }, [size, isMaximized, isResizing, localStorageKey]);

  // 调整大小手柄鼠标按下
  const handleResizeMouseDown = useCallback((e, direction, position) => {
    if (isMaximized) return;
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    setResizeDirection(direction);
    resizeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      width: size.width,
      height: size.height,
      posX: position.x,
      posY: position.y
    };
  }, [isMaximized, size]);

  // 处理调整大小移动
  const handleResizeMove = useCallback((e, onPositionChange) => {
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
  }, [isResizing, resizeDirection, constraints]);

  // 停止调整大小
  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    setResizeDirection('');
  }, []);

  // 监听全局鼠标事件进行调整大小
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e) => {
      // 这里需要父组件提供 onPositionChange 回调
      handleResizeMove(e);
    };

    const handleMouseUp = () => {
      handleResizeEnd();
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'nwse-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'auto';
      document.body.style.userSelect = 'auto';
    };
  }, [isResizing, handleResizeMove, handleResizeEnd]);

  return {
    isResizing,
    size,
    setSize,
    resizeDirection,
    handleResizeMouseDown,
    // 为了兼容，也导出处理移动的函数，让父组件可以传递位置更新回调
    handleResizeMove: useCallback((e, onPositionChange) =>
      handleResizeMove(e, onPositionChange), [handleResizeMove])
  };
}