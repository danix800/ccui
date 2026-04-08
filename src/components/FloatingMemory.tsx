import {
  Brain,
  ChevronLeft,
  ChevronRight,
  FileText,
  Maximize2,
  Minimize2,
  RefreshCw,
  X,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useMemory } from '@/hooks/useMemory';
import { bringToFront } from '@/utils/windowZIndex';

import type { CSSProperties } from 'react';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface FloatingMemoryProps {
  projectName?: string;
  onClose?: () => void;
  visible?: boolean;
}

const FloatingMemory: React.FC<FloatingMemoryProps> = ({
  projectName,
  onClose,
  visible = true,
}) => {
  const { t } = useTranslation('chat');
  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingMemoryMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingMemoryMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    localStorage.setItem('floatingMemoryMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingMemoryMaximized', String(isMaximized));
  }, [isMaximized]);

  const windowRef = useRef<HTMLDivElement>(null);

  const { files, selectedFile, isLoading, selectFile, refresh } = useMemory(projectName);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 700) / 2),
    y: Math.max(50, (window.innerHeight - 450) / 2),
  };
  const defaultSize: Size = { width: 700, height: 450 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingMemoryPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingMemorySize'
  );

  useEffect(() => {
    if (!visible || isMaximized) return;
    const handleResize = (): void => {
      adjustPositionForViewport(size);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  useEffect(() => {
    if (!isResizing) return;
    const handlePointerMove = (e: PointerEvent): void => {
      handleResizeMove(e, setPosition);
    };
    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((v) => !v);
  }, []);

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

  const handleTitleDoubleClick = useCallback(() => {
    toggleMaximize();
  }, [toggleMaximize]);

  if (!visible) return null;

  const windowStyle: CSSProperties = isMaximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
        zIndex,
      };

  return (
    <div
      ref={windowRef}
      style={windowStyle}
      onMouseDown={handleFocus}
      className={`
        bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg shadow-2xl
        flex flex-col overflow-hidden
        ${isDragging ? 'opacity-90' : ''}
        ${isMaximized ? 'rounded-none border-0' : ''}
      `}
    >
      {/* Title Bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onPointerDown={(e) => handlePointerDown(e, windowRef)}
        style={{ touchAction: 'none' }}
        onDoubleClick={handleTitleDoubleClick}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('memory.window.close')}
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? t('memory.window.expand') : t('memory.window.minimize')}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? t('memory.window.restore') : t('memory.window.maximize')}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <Brain size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('memory.title')}
            </span>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={refresh}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={t('memory.refresh')}
          >
            <RefreshCw size={14} />
          </button>
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? t('memory.window.expand') : t('memory.window.minimize')}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? t('memory.window.restore') : t('memory.window.maximize')}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title={t('memory.window.close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Sidebar */}
          {!sidebarCollapsed && (
            <div className="w-48 flex-shrink-0 border-r border-gray-200 dark:border-gray-700 flex flex-col bg-gray-50 dark:bg-gray-800/50">
              {/* Sidebar Header */}
              <div className="p-2 flex items-center justify-between border-b border-gray-200 dark:border-gray-700">
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('memory.sidebar.files')}
                </span>
                <button
                  onClick={() => setSidebarCollapsed(true)}
                  className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
                  title={t('memory.sidebar.collapse')}
                >
                  <ChevronLeft size={14} />
                </button>
              </div>

              {/* Files List */}
              <div className="flex-1 overflow-y-auto">
                {files.length === 0 && !isLoading && (
                  <div className="p-4 text-center text-xs text-gray-400 dark:text-gray-500">
                    <FileText size={24} className="mx-auto mb-2 opacity-50" />
                    <p>{t('memory.sidebar.noFiles')}</p>
                  </div>
                )}
                {files.map((file) => (
                  <div
                    key={file.name}
                    onClick={() => selectFile(file.name)}
                    className={`px-3 py-2 cursor-pointer border-b border-gray-100 dark:border-gray-800 ${
                      selectedFile?.name === file.name
                        ? 'bg-blue-50 dark:bg-blue-900/20 border-l-2 border-l-blue-500'
                        : 'hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    <div className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">
                      {file.name}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Collapsed sidebar toggle */}
          {sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(false)}
              className="flex-shrink-0 w-8 flex items-center justify-center border-r border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title={t('memory.sidebar.expand')}
            >
              <ChevronRight size={14} className="text-gray-400" />
            </button>
          )}

          {/* Preview Area */}
          <div className="flex-1 min-w-0 flex flex-col">
            {selectedFile ? (
              <>
                {/* File name bar */}
                <div className="flex items-center px-3 py-1.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                    {selectedFile.name}
                  </span>
                </div>

                {/* Markdown Preview */}
                <div className="flex-1 min-h-0 overflow-y-auto p-3 bg-white dark:bg-gray-900">
                  {selectedFile.content ? (
                    <div className="prose prose-sm dark:prose-invert max-w-none">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {selectedFile.content}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 dark:text-gray-500 italic">
                      {t('memory.empty.noContent')}
                    </p>
                  )}
                </div>
              </>
            ) : (
              /* Empty state */
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center">
                  <Brain size={48} className="mx-auto mb-3 text-gray-300 dark:text-gray-600" />
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {isLoading
                      ? t('memory.empty.loading')
                      : files.length === 0
                        ? t('memory.empty.noMemory')
                        : t('memory.empty.selectFile')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('memory.minimized')}
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-1 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onPointerDown={(e) => handleResizePointerDown(e, 'top', position)}
          />
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-left', position)}
          />
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-right', position)}
          />
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-left', position)}
          />
        </>
      )}
    </div>
  );
};

export default FloatingMemory;
