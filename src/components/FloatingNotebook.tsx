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
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useNotebooks } from '@/hooks/useNotebooks';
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

type ViewMode = 'edit' | 'preview' | 'split';

interface FloatingNotebookProps {
  onClose?: () => void;
  visible?: boolean;
}

const FloatingNotebook: React.FC<FloatingNotebookProps> = ({ onClose, visible = true }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('edit');
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  const windowRef = useRef<HTMLDivElement>(null);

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

  const { isDragging, position, setPosition, handleMouseDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingNotebookPosition');

  const { isResizing, size, setSize, handleResizeMouseDown, handleResizeMove } = useResizable(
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
    const handleMouseMove = (e: MouseEvent): void => {
      handleResizeMove(e, setPosition);
    };
    document.addEventListener('mousemove', handleMouseMove);
    return () => document.removeEventListener('mousemove', handleMouseMove);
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
    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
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
        onMouseDown={(e) => handleMouseDown(e, windowRef)}
        onDoubleClick={handleTitleDoubleClick}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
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

          {/* Title */}
          <div className="flex items-center space-x-2">
            <BookOpen size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Notebook</span>
            {isSaving && (
              <span className="text-xs text-gray-400 dark:text-gray-500">Saving...</span>
            )}
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? 'Restore' : 'Maximize'}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title="Close"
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
            <div className="w-52 flex-shrink-0 border-r border-gray-200 dark:border-gray-700 flex flex-col bg-gray-50 dark:bg-gray-800/50">
              {/* Sidebar Header */}
              <div className="p-2 flex items-center justify-between border-b border-gray-200 dark:border-gray-700">
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Notes
                </span>
                <div className="flex items-center space-x-1">
                  <button
                    onClick={createNotebook}
                    className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
                    title="New note"
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    onClick={() => setSidebarCollapsed(true)}
                    className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
                    title="Collapse sidebar"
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
                    <p>No notes yet</p>
                    <button
                      onClick={createNotebook}
                      className="mt-2 text-blue-500 hover:text-blue-600 font-medium"
                    >
                      Create your first note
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
                        {nb.title || 'Untitled'}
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
                          Delete
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteConfirmId(null);
                          }}
                          className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmId(nb.id);
                        }}
                        className="p-1 opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500 transition-all window-controls"
                        title="Delete"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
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
              title="Expand sidebar"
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
                    placeholder="Untitled"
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
                      title="Edit"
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
                      title="Split view"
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
                      title="Preview"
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
                      value={selectedNotebook.content}
                      onChange={(e) => updateNotebook({ content: e.target.value })}
                      className={`${viewMode === 'split' ? 'w-1/2 border-r border-gray-200 dark:border-gray-700' : 'w-full'} h-full resize-none bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 p-3 outline-none font-mono leading-relaxed`}
                      placeholder="Write your notes in Markdown..."
                      spellCheck={false}
                    />
                  )}
                  {/* Preview */}
                  {(viewMode === 'preview' || viewMode === 'split') && (
                    <div
                      className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} h-full overflow-y-auto p-3 bg-white dark:bg-gray-900`}
                    >
                      {selectedNotebook.content ? (
                        <div className="prose prose-sm dark:prose-invert max-w-none">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {selectedNotebook.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <p className="text-sm text-gray-400 dark:text-gray-500 italic">
                          Nothing to preview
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
                      ? 'Loading...'
                      : notebooks.length === 0
                        ? 'Create a note to get started'
                        : 'Select a note to view or edit'}
                  </p>
                  {notebooks.length === 0 && !isLoading && (
                    <button
                      onClick={createNotebook}
                      className="mt-3 px-4 py-1.5 bg-blue-500 hover:bg-blue-600 text-white text-sm rounded-md transition-colors"
                    >
                      New Note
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
          Notebook minimized - click to expand
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-1 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onMouseDown={(e) => handleResizeMouseDown(e, 'top', position)}
          />
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-left', position)}
          />
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-right', position)}
          />
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-left', position)}
          />
        </>
      )}
    </div>
  );
};

export default FloatingNotebook;
