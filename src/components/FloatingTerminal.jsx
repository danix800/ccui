import React, { useState, useCallback, useRef, useEffect } from 'react';
import StandaloneShell from './StandaloneShell.jsx';
import { X, Minimize2, Maximize2, Terminal } from 'lucide-react';

/**
 * FloatingTerminal - 可拖拽、可调整大小的悬浮终端窗口
 *
 * @param {Object} project - 项目对象
 * @param {Object} session - 会话对象（可选）
 * @param {boolean} isPlainShell - 是否使用纯shell模式
 * @param {function} onClose - 关闭回调
 * @param {boolean} visible - 是否显示
 * @param {string} title - 窗口标题
 */
function FloatingTerminal({
  project,
  session = null,
  isPlainShell = false,
  onClose,
  visible = true,
  title = null
}) {
  // 窗口状态
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  // 拖拽状态
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // 调整大小状态
  const [isResizing, setIsResizing] = useState(false);
  const [resizeDirection, setResizeDirection] = useState('');
  const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0, posX: 0, posY: 0 });

  // 窗口位置和尺寸
  const [position, setPosition] = useState(() => {
    const saved = localStorage.getItem('floatingTerminalPosition');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    // 默认居中偏下
    return {
      x: Math.max(50, (window.innerWidth - 700) / 2),
      y: Math.max(50, window.innerHeight - 450)
    };
  });

  const [size, setSize] = useState(() => {
    const saved = localStorage.getItem('floatingTerminalSize');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return { width: 700, height: 400 };
  });

  // 最大化前的状态保存
  const [beforeMaximize, setBeforeMaximize] = useState(null);

  const terminalRef = useRef(null);

  // 保存位置和尺寸到 localStorage
  useEffect(() => {
    if (!isMaximized && !isDragging && !isResizing) {
      localStorage.setItem('floatingTerminalPosition', JSON.stringify(position));
      localStorage.setItem('floatingTerminalSize', JSON.stringify(size));
    }
  }, [position, size, isMaximized, isDragging, isResizing]);

  // 辅助函数：确保位置在视口边界内
  const ensureWithinViewport = useCallback((pos, sz) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // 确保至少有一半的终端宽度和高度在视口内
    const minVisibleWidth = Math.min(sz.width / 2, 300); // 至少一半宽度或300px可见
    const minVisibleHeight = Math.min(sz.height / 2, 200); // 至少一半高度或200px可见
    const padding = 20; // 边距

    let newX = pos.x;
    let newY = pos.y;

    // 确保左边界：窗口不能完全超出左侧（保留部分宽度可拖回）
    if (newX < -sz.width + minVisibleWidth) {
      newX = -sz.width + minVisibleWidth;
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
    if (newX + sz.width > viewportWidth - padding && newX > padding) {
      newX = Math.max(padding, viewportWidth - sz.width - padding);
    }

    // 下边界优先保证完整可见
    if (newY + sz.height > viewportHeight - padding && newY > padding) {
      newY = Math.max(padding, viewportHeight - sz.height - padding);
    }

    return { x: newX, y: newY };
  }, []);

  // 当窗口可见或视口大小改变时，确保终端在视口内
  useEffect(() => {
    if (!visible || isMaximized) return;

    const handleResize = () => {
      setPosition(prev => ensureWithinViewport(prev, size));
    };

    // 初始检查
    handleResize();

    // 监听窗口 resize
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, ensureWithinViewport]);

  // 鼠标按下开始拖拽
  const handleMouseDown = useCallback((e) => {
    if (e.target.closest('.window-controls') || e.target.closest('.resize-handle')) {
      return;
    }
    if (isMaximized) return;

    e.preventDefault();
    setIsDragging(true);

    const rect = terminalRef.current.getBoundingClientRect();
    setDragOffset({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    });
  }, [isMaximized]);

  // 调整大小手柄鼠标按下
  const handleResizeMouseDown = useCallback((e, direction) => {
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
  }, [isMaximized, size, position]);

  // 鼠标移动处理拖拽和调整大小
  useEffect(() => {
    if (!isDragging && !isResizing) return;

    const handleMouseMove = (e) => {
      if (isDragging) {
        const newX = Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragOffset.x));
        const newY = Math.max(0, Math.min(window.innerHeight - 50, e.clientY - dragOffset.y));
        setPosition({ x: newX, y: newY });
      }

      if (isResizing) {
        const start = resizeStartRef.current;
        const deltaX = e.clientX - start.x;
        const deltaY = e.clientY - start.y;

        let newWidth = start.width;
        let newHeight = start.height;
        let newX = start.posX;
        let newY = start.posY;

        if (resizeDirection.includes('right')) {
          newWidth = Math.max(400, start.width + deltaX);
        }
        if (resizeDirection.includes('left')) {
          const proposedWidth = start.width - deltaX;
          if (proposedWidth >= 400) {
            newWidth = proposedWidth;
            newX = start.posX + deltaX;
          }
        }
        if (resizeDirection.includes('bottom')) {
          newHeight = Math.max(250, start.height + deltaY);
        }
        if (resizeDirection.includes('top')) {
          const proposedHeight = start.height - deltaY;
          if (proposedHeight >= 250) {
            newHeight = proposedHeight;
            newY = start.posY + deltaY;
          }
        }

        setSize({ width: newWidth, height: newHeight });
        setPosition({ x: newX, y: newY });
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      setIsResizing(false);
      setResizeDirection('');
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = isDragging ? 'grabbing' : (isResizing ? 'nwse-resize' : 'auto');
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'auto';
      document.body.style.userSelect = 'auto';
    };
  }, [isDragging, isResizing, dragOffset, resizeDirection]);

  // 最小化切换
  const toggleMinimize = useCallback(() => {
    setIsMinimized(!isMinimized);
  }, [isMinimized]);

  // 最大化切换
  const toggleMaximize = useCallback(() => {
    if (isMaximized) {
      setIsMaximized(false);
      if (beforeMaximize) {
        setPosition(beforeMaximize.position);
        setSize(beforeMaximize.size);
      }
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
    }
  }, [isMaximized, position, size, beforeMaximize]);

  // 双击标题栏切换最大化
  const handleTitleDoubleClick = useCallback(() => {
    toggleMaximize();
  }, [toggleMaximize]);

  if (!visible) {
    return null;
  }

  const displayTitle = title || (isPlainShell ? 'Terminal' : 'Claude CLI');

  const windowStyle = isMaximized ? {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    zIndex: 1000
  } : {
    position: 'fixed',
    left: `${position.x}px`,
    top: `${position.y}px`,
    width: `${size.width}px`,
    height: isMinimized ? 'auto' : `${size.height}px`,
    zIndex: 1000
  };

  return (
    <div
      ref={terminalRef}
      style={windowStyle}
      className={`
        bg-gray-900 border border-gray-600 rounded-lg shadow-2xl
        flex flex-col overflow-hidden
        ${isDragging ? 'opacity-90' : ''}
        ${isMaximized ? 'rounded-none border-0' : ''}
      `}
    >
      {/* 标题栏 */}
      <div
        className={`
          bg-gray-800 border-b border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleTitleDoubleClick}
      >
        <div className="flex items-center space-x-3">
          {/* macOS 风格窗口按钮 */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title="Close"
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? "Expand" : "Minimize"}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? "Restore" : "Maximize"}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* 标题 */}
          <div className="flex items-center space-x-2">
            <Terminal size={14} className="text-gray-400" />
            <span className="text-sm font-medium text-gray-200">
              {displayTitle}
            </span>
            {project && (
              <span className="text-xs text-gray-500 truncate max-w-[200px]">
                - {project.name || project.displayName}
              </span>
            )}
          </div>
        </div>

        {/* 右侧额外控制按钮 */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-700 rounded text-gray-400 hover:text-white transition-colors"
            title={isMinimized ? "Expand" : "Minimize"}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-700 rounded text-gray-400 hover:text-white transition-colors"
            title={isMaximized ? "Restore" : "Maximize"}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-400 hover:text-white transition-colors"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* 终端内容 */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <StandaloneShell
            project={project}
            session={session}
            isPlainShell={isPlainShell}
            showHeader={false}
            minimal={true}
            className="h-full"
          />
        </div>
      )}

      {/* 最小化时的占位内容 */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500">
          Terminal minimized - click to expand
        </div>
      )}

      {/* 调整大小手柄 */}
      {!isMaximized && !isMinimized && (
        <>
          {/* 右边调整 */}
          <div
            className="absolute top-8 right-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'right')}
          />
          {/* 底边调整 */}
          <div
            className="absolute left-0 right-0 bottom-0 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom')}
          />
          {/* 右下角调整 */}
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-right')}
          />
          {/* 左边调整 */}
          <div
            className="absolute top-8 left-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'left')}
          />
          {/* 顶边调整（标题栏下方） */}
          <div
            className="absolute left-0 right-0 top-8 h-1 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onMouseDown={(e) => handleResizeMouseDown(e, 'top')}
          />
          {/* 左上角调整 */}
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-left')}
          />
          {/* 右上角调整 */}
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-right')}
          />
          {/* 左下角调整 */}
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-left')}
          />
        </>
      )}
    </div>
  );
}

export default FloatingTerminal;
