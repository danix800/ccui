import { useState, useCallback, useRef } from 'react';

import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';

export interface CanvasOpenOptions {
  /** When annotating an existing image, provide its data URL and dimensions */
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  /** The fileId of the image being edited (to replace it on export) */
  editingImageFileId?: string;
}

interface UseCanvasStateReturn {
  showCanvas: boolean;
  canvasOptions: CanvasOpenOptions | null;
  excalidrawRef: React.MutableRefObject<ExcalidrawImperativeAPI | null>;
  exportPng: boolean;
  exportJson: boolean;
  setExportPng: (v: boolean) => void;
  setExportJson: (v: boolean) => void;
  openCanvas: (options?: CanvasOpenOptions) => void;
  closeCanvas: () => void;
  toggleCanvas: () => void;
}

export function useCanvasState(): UseCanvasStateReturn {
  const [showCanvas, setShowCanvas] = useState(() => {
    try {
      return localStorage.getItem('floatingCanvasVisible') === 'true';
    } catch {
      return false;
    }
  });
  const [canvasOptions, setCanvasOptions] = useState<CanvasOpenOptions | null>(null);
  const [exportPng, setExportPng] = useState(true);
  const [exportJson, setExportJson] = useState(false);
  const excalidrawRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const openCanvas = useCallback((options?: CanvasOpenOptions) => {
    setCanvasOptions(options ?? null);
    setShowCanvas(true);
    try {
      localStorage.setItem('floatingCanvasVisible', 'true');
    } catch {
      // ignore
    }
  }, []);

  const closeCanvas = useCallback(() => {
    setShowCanvas(false);
    setCanvasOptions(null);
    try {
      localStorage.setItem('floatingCanvasVisible', 'false');
    } catch {
      // ignore
    }
  }, []);

  const toggleCanvas = useCallback(() => {
    setShowCanvas((v) => {
      const next = !v;
      if (!next) setCanvasOptions(null);
      try {
        localStorage.setItem('floatingCanvasVisible', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return {
    showCanvas,
    canvasOptions,
    excalidrawRef,
    exportPng,
    exportJson,
    setExportPng,
    setExportJson,
    openCanvas,
    closeCanvas,
    toggleCanvas,
  };
}
