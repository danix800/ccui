import { X, Minimize2, Maximize2, Terminal } from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';

import StandaloneShell from '@/components/StandaloneShell';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { bringToFront } from '@/utils/windowZIndex';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { CSSProperties } from 'react';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

export interface FloatingTerminalProps {
  isPlainShell?: boolean;
  onClose?: () => void;
  project?: ProjectViewModel;
  session?: SessionListItem | null;
  title?: string | null;
  visible?: boolean;
}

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
const FloatingTerminal: React.FC<FloatingTerminalProps> = ({
  project,
  session = null,
  isPlainShell = false,
  onClose,
  visible = true,
  title = null,
}) => {
  // 窗口状态
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const [beforeMaximize, setBeforeMaximize] = useState<{ position: Position; size: Size } | null>(
    null
  );
  const [zIndex, setZIndex] = useState(() => bringToFront());

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const terminalRef = useRef<HTMLDivElement>(null);

  // 默认位置和尺寸
  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 700) / 2),
    y: Math.max(50, window.innerHeight - 450),
  };
  const defaultSize: Size = { width: 700, height: 400 };

  // 使用拖拽和调整大小钩子
  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingTerminalPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingTerminalSize'
  );

  // 当窗口可见或视口大小改变时，确保终端在视口内
  useEffect(() => {
    if (!visible || isMaximized) return;

    const handleResize = async (): Promise<void> => {
      adjustPositionForViewport(size);
    };

    // 初始检查
    handleResize();

    // 监听窗口 resize
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  // 处理调整大小时的位置更新
  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (e: PointerEvent): void => {
      handleResizeMove(e, setPosition);
    };

    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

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
  }, [isMaximized, position, size, beforeMaximize, setPosition, setSize]);

  // 双击标题栏切换最大化
  const handleTitleDoubleClick = useCallback(() => {
    toggleMaximize();
  }, [toggleMaximize]);

  if (!visible) {
    return null;
  }

  const displayTitle = title || (isPlainShell ? 'Terminal' : 'Claude CLI');

  const windowStyle: CSSProperties = isMaximized
    ? {
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        zIndex: zIndex,
      }
    : {
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
        zIndex: zIndex,
      };

  return (
    <div
      ref={terminalRef}
      style={windowStyle}
      onMouseDown={handleFocus}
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
        onPointerDown={(e) => handlePointerDown(e, terminalRef)}
        style={{ touchAction: 'none' }}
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
              title={isMinimized ? 'Expand' : 'Minimize'}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* 标题 */}
          <div className="flex items-center space-x-2">
            <Terminal size={14} className="text-gray-400" />
            <span className="text-sm font-medium text-gray-200">{displayTitle}</span>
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
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-700 rounded text-gray-400 hover:text-white transition-colors"
            title={isMaximized ? 'Restore' : 'Maximize'}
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
            session={session ?? undefined}
            isPlainShell={isPlainShell}
            showHeader={false}
            minimal={true}
            className="h-full"
          />
        </div>
      )}

      {/* 最小化时的占位内容 */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500">Terminal minimized - click to expand</div>
      )}

      {/* 调整大小手柄 */}
      {!isMaximized && !isMinimized && (
        <>
          {/* 右边调整 */}
          <div
            className="absolute top-8 right-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          {/* 底边调整 */}
          <div
            className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          {/* 右下角调整 */}
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          {/* 左边调整 */}
          <div
            className="absolute top-8 left-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          {/* 顶边调整（标题栏下方） */}
          <div
            className="absolute left-0 right-0 top-8 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onPointerDown={(e) => handleResizePointerDown(e, 'top', position)}
          />
          {/* 左上角调整 */}
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-left', position)}
          />
          {/* 右上角调整 */}
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-right', position)}
          />
          {/* 左下角调整 */}
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-left', position)}
          />
        </>
      )}
    </div>
  );
};

export default FloatingTerminal;
