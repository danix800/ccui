import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useNotebooks } from '@/hooks/useNotebooks';
import { markdownComponents } from '@/utils/markdownComponents';
import { bringToFront } from '@/utils/windowZIndex';

import type { CSSProperties } from 'react';
import type { Components } from 'react-markdown';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

type ViewMode = 'edit' | 'preview' | 'split';

interface FloatingNotebookProps {
  onClose?: () => void;
  visible?: boolean;
}

const FloatingNotebook: React.FC<FloatingNotebookProps> = ({ onClose, visible = true }) => {
  const { t } = useTranslation('chat');
  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingNotebookMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingNotebookMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = localStorage.getItem('floatingNotebookSidebarWidth');
    return stored ? Number(stored) : 208;
  });
  const [viewMode, setViewMode] = useState<ViewMode>('edit');

  useEffect(() => {
    localStorage.setItem('floatingNotebookMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingNotebookMaximized', String(isMaximized));
  }, [isMaximized]);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  const windowRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const isScrollSyncing = useRef(false);
  const isDraggingSidebar = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const handleScrollSync = useCallback(
    (source: 'textarea' | 'preview') => {
      if (viewMode !== 'split') return;
      if (isScrollSyncing.current) {
        isScrollSyncing.current = false;
        return;
      }
      const sourceEl = source === 'textarea' ? textareaRef.current : previewRef.current;
      const targetEl = source === 'textarea' ? previewRef.current : textareaRef.current;
      if (!sourceEl || !targetEl) return;

      const maxScroll = sourceEl.scrollHeight - sourceEl.clientHeight;
      if (maxScroll <= 0) return;
      const pct = sourceEl.scrollTop / maxScroll;

      const targetMax = targetEl.scrollHeight - targetEl.clientHeight;
      if (targetMax <= 0) return;

      isScrollSyncing.current = true;
      targetEl.scrollTop = pct * targetMax;
    },
    [viewMode]
  );

  const handleSidebarDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingSidebar.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingSidebar.current || !contentRef.current) return;
      const rect = contentRef.current.getBoundingClientRect();
      const newWidth = Math.min(Math.max(e.clientX - rect.left, 120), 600);
      setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => {
      if (isDraggingSidebar.current) {
        isDraggingSidebar.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        localStorage.setItem('floatingNotebookSidebarWidth', String(sidebarWidth));
      }
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [sidebarWidth]);

  const {
    notebooks,
    selectedNotebook,
    isLoading,
    isSaving,
    selectNotebook,
    createNotebook,
    updateNotebook,
    deleteNotebook,
  } = useNotebooks();

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 800) / 2),
    y: Math.max(50, (window.innerHeight - 500) / 2),
  };
  const defaultSize: Size = { width: 800, height: 500 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingNotebookPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingNotebookSize'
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

  const handleDelete = useCallback(
    async (id: number) => {
      await deleteNotebook(id);
      setDeleteConfirmId(null);
    },
    [deleteNotebook]
  );

  const formatDate = (dateStr: string): string => {
    // SQLite CURRENT_TIMESTAMP is UTC; append 'Z' so Date parses it as UTC
    const d = new Date(dateStr.endsWith('Z') ? dateStr : dateStr + 'Z');
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return t('notebook.time.justNow');
    if (diffMin < 60) return t('notebook.time.minutesAgo', { count: diffMin });
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return t('notebook.time.hoursAgo', { count: diffHr });
    return d.toLocaleDateString();
  };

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
              title={t('notebook.window.close')}
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? t('notebook.window.expand') : t('notebook.window.minimize')}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? t('notebook.window.restore') : t('notebook.window.maximize')}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <BookOpen size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('notebook.title')}
            </span>
            {isSaving && (
              <span className="text-xs text-gray-400 dark:text-gray-500">
                {t('notebook.saving')}
              </span>
            )}
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? t('notebook.window.expand') : t('notebook.window.minimize')}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? t('notebook.window.restore') : t('notebook.window.maximize')}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title={t('notebook.window.close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      {!isMinimized && (
        <div ref={contentRef} className="flex-1 min-h-0 flex overflow-hidden">
          {/* Sidebar */}
          {!sidebarCollapsed && (
            <div
              className="flex-shrink-0 border-r border-gray-200 dark:border-gray-700 flex flex-col bg-gray-50 dark:bg-gray-800/50"
              style={{ width: sidebarWidth + 'px' }}
            >
              {/* Sidebar Header */}
              <div className="p-2 flex items-center justify-between border-b border-gray-200 dark:border-gray-700">
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t('notebook.sidebar.notes')}
                </span>
                <div className="flex items-center space-x-1">
                  <button
                    onClick={createNotebook}
                    className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
                    title={t('notebook.sidebar.newNote')}
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    onClick={() => setSidebarCollapsed(true)}
                    className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
                    title={t('notebook.sidebar.collapse')}
                  >
                    <ChevronLeft size={14} />
                  </button>
                </div>
              </div>

              {/* Notes List */}
              <div className="flex-1 overflow-y-auto">
                {notebooks.length === 0 && (
                  <div className="p-4 text-center text-xs text-gray-400 dark:text-gray-500">
                    <FileText size={24} className="mx-auto mb-2 opacity-50" />
                    <p>{t('notebook.sidebar.noNotes')}</p>
                    <button
                      onClick={createNotebook}
                      className="mt-2 text-blue-500 hover:text-blue-600 font-medium"
                    >
                      {t('notebook.sidebar.createFirst')}
                    </button>
                  </div>
                )}
                {notebooks.map((nb) => (
                  <div
                    key={nb.id}
                    onClick={() => selectNotebook(nb.id)}
                    className={`px-3 py-2 cursor-pointer border-b border-gray-100 dark:border-gray-800 group flex items-center justify-between ${
                      selectedNotebook?.id === nb.id
                        ? 'bg-blue-50 dark:bg-blue-900/20 border-l-2 border-l-blue-500'
                        : 'hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">
                        <span className="text-gray-400 dark:text-gray-500 mr-1">#{nb.id}</span>
                        {nb.title || t('notebook.untitled')}
                      </div>
                      <div className="text-xs text-gray-400 dark:text-gray-500">
                        {formatDate(nb.updated_at)}
                      </div>
                    </div>
                    {deleteConfirmId === nb.id ? (
                      <div className="flex items-center space-x-1 window-controls">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(nb.id);
                          }}
                          className="p-1 text-red-500 hover:text-red-600 text-xs font-medium"
                        >
                          {t('notebook.sidebar.delete')}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteConfirmId(null);
                          }}
                          className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xs"
                        >
                          {t('notebook.sidebar.cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmId(nb.id);
                        }}
                        className="p-1 opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500 transition-all window-controls"
                        title={t('notebook.sidebar.delete')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sidebar drag handle */}
          {!sidebarCollapsed && (
            <div
              className="w-1 cursor-col-resize flex-shrink-0 group hover:bg-blue-500/50"
              onMouseDown={handleSidebarDragStart}
            >
              <div className="h-full w-full group-hover:bg-blue-500/30" />
            </div>
          )}

          {/* Collapsed sidebar toggle */}
          {sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(false)}
              className="flex-shrink-0 w-8 flex items-center justify-center border-r border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title={t('notebook.sidebar.expand')}
            >
              <ChevronRight size={14} className="text-gray-400" />
            </button>
          )}

          {/* Editor Area */}
          <div className="flex-1 min-w-0 flex flex-col">
            {selectedNotebook ? (
              <>
                {/* Editor Toolbar */}
                <div className="flex items-center px-3 py-1.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 space-x-2">
                  {/* Title input */}
                  <input
                    type="text"
                    value={selectedNotebook.title}
                    onChange={(e) => updateNotebook({ title: e.target.value })}
                    className="flex-1 text-sm font-medium bg-transparent border-none outline-none text-gray-700 dark:text-gray-200 placeholder-gray-400"
                    placeholder={t('notebook.untitled')}
                  />
                  {/* View mode toggle */}
                  <div className="flex items-center space-x-0.5 bg-gray-200 dark:bg-gray-700 rounded p-0.5">
                    <button
                      onClick={() => setViewMode('edit')}
                      className={`p-1 rounded transition-colors ${
                        viewMode === 'edit'
                          ? 'bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-200 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      }`}
                      title={t('notebook.viewMode.edit')}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      onClick={() => setViewMode('split')}
                      className={`p-1 rounded transition-colors ${
                        viewMode === 'split'
                          ? 'bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-200 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      }`}
                      title={t('notebook.viewMode.split')}
                    >
                      <Split size={12} />
                    </button>
                    <button
                      onClick={() => setViewMode('preview')}
                      className={`p-1 rounded transition-colors ${
                        viewMode === 'preview'
                          ? 'bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-200 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      }`}
                      title={t('notebook.viewMode.preview')}
                    >
                      <Eye size={12} />
                    </button>
                  </div>
                </div>

                {/* Editor / Preview */}
                <div className="flex-1 min-h-0 flex overflow-hidden">
                  {/* Textarea */}
                  {(viewMode === 'edit' || viewMode === 'split') && (
                    <textarea
                      ref={textareaRef}
                      value={selectedNotebook.content}
                      onChange={(e) => updateNotebook({ content: e.target.value })}
                      onScroll={() => handleScrollSync('textarea')}
                      className={`${viewMode === 'split' ? 'w-1/2 border-r border-gray-200 dark:border-gray-700' : 'w-full'} h-full resize-none bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 p-3 outline-none font-mono leading-relaxed`}
                      placeholder={t('notebook.editor.placeholder')}
                      spellCheck={false}
                    />
                  )}
                  {/* Preview */}
                  {(viewMode === 'preview' || viewMode === 'split') && (
                    <div
                      ref={previewRef}
                      onScroll={() => handleScrollSync('preview')}
                      className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} h-full overflow-y-auto p-3 bg-white dark:bg-gray-900`}
                    >
                      {selectedNotebook.content ? (
                        <div className="prose prose-sm dark:prose-invert max-w-none">
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={markdownComponents as Components}
                          >
                            {selectedNotebook.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <p className="text-sm text-gray-400 dark:text-gray-500 italic">
                          {t('notebook.editor.nothingToPreview')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Empty state */
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center">
                  <BookOpen size={48} className="mx-auto mb-3 text-gray-300 dark:text-gray-600" />
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {isLoading
                      ? t('notebook.empty.loading')
                      : notebooks.length === 0
                        ? t('notebook.empty.createToStart')
                        : t('notebook.empty.selectNote')}
                  </p>
                  {notebooks.length === 0 && !isLoading && (
                    <button
                      onClick={createNotebook}
                      className="mt-3 px-4 py-1.5 bg-blue-500 hover:bg-blue-600 text-white text-sm rounded-md transition-colors"
                    >
                      {t('notebook.empty.newNote')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('notebook.minimized')}
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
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

export default FloatingNotebook;
