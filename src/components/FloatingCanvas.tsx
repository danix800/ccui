import { Check, Maximize2, Minimize2, Pencil, X } from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

const ExcalidrawEditor = React.lazy(() =>
  import('@/features/chat/components/ExcalidrawEditor').then((m) => ({
    default: m.ExcalidrawEditor,
  }))
);
import { exportCanvasToJson, exportCanvasToPng } from '@/features/chat/utils/excalidrawUtils';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { bringToFront } from '@/utils/windowZIndex';

import type { CanvasOpenOptions } from '@/hooks/useCanvasState';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { CSSProperties } from 'react';

const CANVAS_STORAGE_KEY = 'floatingCanvasData';

interface SavedCanvasData {
  elements: unknown[];
  files: Record<string, unknown>;
  viewBackgroundColor?: string;
}

function saveCanvasToStorage(
  elements: unknown[],
  files: Record<string, unknown>,
  viewBackgroundColor: string
): void {
  try {
    if (elements.length === 0) {
      localStorage.removeItem(CANVAS_STORAGE_KEY);
      return;
    }
    const data: SavedCanvasData = { elements, files, viewBackgroundColor };
    localStorage.setItem(CANVAS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

function loadCanvasFromStorage(): SavedCanvasData | null {
  try {
    const raw = localStorage.getItem(CANVAS_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedCanvasData;
  } catch {
    return null;
  }
}

interface FloatingCanvasProps {
  visible?: boolean;
  options: CanvasOpenOptions | null;
  exportPng: boolean;
  exportJson: boolean;
  onExportPngChange: (v: boolean) => void;
  onExportJsonChange: (v: boolean) => void;
  onClose: () => void;
  onAttach: (pngFile: File | null, jsonText: string | null) => void;
}

const DEFAULT_SIZE = { width: 900, height: 600 };
const MIN_SIZE = { minWidth: 500, minHeight: 400 };

const FloatingCanvas: React.FC<FloatingCanvasProps> = ({
  visible = true,
  options,
  exportPng,
  exportJson,
  onExportPngChange,
  onExportJsonChange,
  onClose,
  onAttach,
}) => {
  const { t } = useTranslation('chat');
  const windowRef = useRef<HTMLDivElement>(null);
  const excalidrawApiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(() => {
    try {
      return localStorage.getItem('floatingCanvasMaximized') === 'true';
    } catch {
      return false;
    }
  });
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [isExporting, setIsExporting] = useState(false);
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: { x: number; y: number };
    size: { width: number; height: number };
  } | null>(null);

  const defaultPosition = {
    x: Math.max(0, (window.innerWidth - DEFAULT_SIZE.width) / 2),
    y: Math.max(0, (window.innerHeight - DEFAULT_SIZE.height) / 2),
  };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingCanvasPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    DEFAULT_SIZE,
    isMaximized,
    'floatingCanvasSize',
    MIN_SIZE
  );

  // Viewport resize handler
  useEffect(() => {
    if (!visible || isMaximized) return;
    const handleResize = (): void => {
      adjustPositionForViewport(size);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  // Global resize move handler
  useEffect(() => {
    if (!isResizing) return;
    const handlePointerMove = (e: PointerEvent): void => {
      handleResizeMove(e, setPosition);
    };
    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((v) => !v);
  }, []);

  const toggleMaximize = useCallback(() => {
    if (isMaximized) {
      setIsMaximized(false);
      try {
        localStorage.setItem('floatingCanvasMaximized', 'false');
      } catch {
        /* */
      }
      if (beforeMaximize) {
        setPosition(beforeMaximize.position);
        setSize(beforeMaximize.size);
      }
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
      try {
        localStorage.setItem('floatingCanvasMaximized', 'true');
      } catch {
        /* */
      }
      setIsMinimized(false);
    }
  }, [isMaximized, position, size, beforeMaximize, setPosition, setSize]);

  const handleAttach = useCallback(async () => {
    const api = excalidrawApiRef.current;
    if (!api) return;

    setIsExporting(true);
    try {
      let pngFile: File | null = null;
      let jsonText: string | null = null;

      if (exportPng) {
        const blob = await exportCanvasToPng(api);
        pngFile = new File([blob], `canvas-${Date.now()}.png`, { type: 'image/png' });
      }

      if (exportJson) {
        jsonText = exportCanvasToJson(api);
      }

      onAttach(pngFile, jsonText);
    } finally {
      setIsExporting(false);
    }
  }, [exportPng, exportJson, onAttach]);

  const handleApiReady = useCallback((api: ExcalidrawImperativeAPI) => {
    excalidrawApiRef.current = api;
  }, []);

  // Load saved canvas data for blank canvas mode
  const savedCanvasData = useMemo(() => {
    if (!visible || options?.imageDataUrl) return null;
    return loadCanvasFromStorage();
  }, [visible, options?.imageDataUrl]);

  // Auto-save via Excalidraw onChange (debounced in ExcalidrawEditor)
  const handleCanvasSave = useCallback(
    (elements: unknown[], files: Record<string, unknown>, viewBackgroundColor: string) => {
      saveCanvasToStorage(elements, files, viewBackgroundColor);
    },
    []
  );

  if (!visible) return null;

  const isDarkMode = document.documentElement.classList.contains('dark');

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
        onDoubleClick={toggleMaximize}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('canvas.close', 'Close')}
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('canvas.minimize', 'Minimize')}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('canvas.maximize', 'Maximize')}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <Pencil size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {options?.editingImageFileId
                ? t('canvas.annotateImage', 'Annotate Image')
                : t('canvas.draw', 'Canvas')}
            </span>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? t('canvas.expand', 'Expand') : t('canvas.minimize', 'Minimize')}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? t('canvas.restore', 'Restore') : t('canvas.maximize', 'Maximize')}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title={t('canvas.close', 'Close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Canvas Area */}
      {!isMinimized && (
        <>
          <div className="flex-1 min-h-0 relative">
            <React.Suspense
              fallback={<div className="animate-pulse h-full bg-gray-800/50 rounded" />}
            >
              <ExcalidrawEditor
                options={options}
                savedData={savedCanvasData}
                theme={isDarkMode ? 'dark' : 'light'}
                onApiReady={handleApiReady}
                onSave={handleCanvasSave}
              />
            </React.Suspense>
          </div>

          {/* Bottom Toolbar */}
          <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 flex-shrink-0">
            {/* Export options */}
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportPng}
                  onChange={(e) => onExportPngChange(e.target.checked)}
                  className="rounded"
                />
                PNG
              </label>
              <label className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportJson}
                  onChange={(e) => onExportJsonChange(e.target.checked)}
                  className="rounded"
                />
                JSON
              </label>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-3 py-1.5 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
              >
                {t('canvas.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleAttach}
                disabled={isExporting || (!exportPng && !exportJson)}
                className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                {isExporting
                  ? t('canvas.exporting', 'Exporting...')
                  : t('canvas.attachToInput', 'Attach to Input')}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('canvas.minimized', 'Canvas minimized')}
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

export default FloatingCanvas;
