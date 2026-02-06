import { useState, useCallback, useEffect } from 'react';

/**
 * useDraggable - 处理元素拖拽逻辑
 *
 * @param {Object} initialPosition - 初始位置 {x, y}
 * @param {boolean} isMaximized - 是否最大化状态
 * @param {string} localStorageKey - localStorage 存储键名
 * @returns {Object} 拖拽相关状态和处理函数
 */
export function useDraggable(initialPosition, isMaximized, localStorageKey) {
  // 拖拽状态
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [position, setPosition] = useState(() => {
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
    return initialPosition;
  });

  // 保存位置到 localStorage
  useEffect(() => {
    if (!isMaximized && !isDragging && localStorageKey) {
      localStorage.setItem(localStorageKey, JSON.stringify(position));
    }
  }, [position, isMaximized, isDragging, localStorageKey]);

  // 辅助函数：确保位置在视口边界内
  const ensureWithinViewport = useCallback((pos, size) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // 确保至少有一半的终端宽度和高度在视口内
    const minVisibleWidth = Math.min(size.width / 2, 300); // 至少一半宽度或300px可见
    const minVisibleHeight = Math.min(size.height / 2, 200); // 至少一半高度或200px可见
    const padding = 20; // 边距

    let newX = pos.x;
    let newY = pos.y;

    // 确保左边界：窗口不能完全超出左侧（保留部分宽度可拖回）
    if (newX < -size.width + minVisibleWidth) {
      newX = -size.width + minVisibleWidth;
    }

    // 确保右边界：至少有 minVisibleWidth 像素可见
    if (newX > viewportWidth - minVisibleWidth) {
      newX = viewportWidth - minVisibleWidth;
    }

    // 确保上边界：窗口不能超出顶部
    if (newY < 0) {
      newY = 0;
    }

    // 确保下边界：至少有 minVisibleHeight 像素可见
    if (newY > viewportHeight - minVisibleHeight) {
      newY = viewportHeight - minVisibleHeight;
    }

    // 如果窗口尺寸允许，尽量完整显示在视口内
    // 右边界优先保证完整可见
    if (newX + size.width > viewportWidth - padding && newX > padding) {
      newX = Math.max(padding, viewportWidth - size.width - padding);
    }

    // 下边界优先保证完整可见
    if (newY + size.height > viewportHeight - padding && newY > padding) {
      newY = Math.max(padding, viewportHeight - size.height - padding);
    }

    return { x: newX, y: newY };
  }, []);

  // 确保位置在视口内（当尺寸改变时调用）
  const adjustPositionForViewport = useCallback((size) => {
    setPosition(prev => ensureWithinViewport(prev, size));
  }, [ensureWithinViewport]);

  // 鼠标按下开始拖拽
  const handleMouseDown = useCallback((e, elementRef) => {
    if (e.target.closest('.window-controls') || e.target.closest('.resize-handle')) {
      return;
    }
    if (isMaximized) return;

    e.preventDefault();
    setIsDragging(true);

    const rect = elementRef.current.getBoundingClientRect();
    setDragOffset({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    });
  }, [isMaximized]);

  // 处理拖拽移动
  const handleDragMove = useCallback((e) => {
    if (!isDragging) return;

    const newX = Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragOffset.x));
    const newY = Math.max(0, Math.min(window.innerHeight - 50, e.clientY - dragOffset.y));
    setPosition({ x: newX, y: newY });
  }, [isDragging, dragOffset]);

  // 停止拖拽
  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // 监听全局鼠标事件进行拖拽
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e) => {
      handleDragMove(e);
    };

    const handleMouseUp = () => {
      handleDragEnd();
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'auto';
      document.body.style.userSelect = 'auto';
    };
  }, [isDragging, handleDragMove, handleDragEnd]);

  return {
    isDragging,
    position,
    setPosition,
    handleMouseDown,
    adjustPositionForViewport,
    ensureWithinViewport
  };
}