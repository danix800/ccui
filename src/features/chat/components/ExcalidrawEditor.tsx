import { Excalidraw, exportToBlob } from '@excalidraw/excalidraw';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';

import type { CanvasOpenOptions } from '@/hooks/useCanvasState';
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from '@excalidraw/excalidraw/types';

interface SavedCanvasData {
  elements: unknown[];
  files: Record<string, unknown>;
  viewBackgroundColor?: string;
}

interface ExcalidrawEditorProps {
  options: CanvasOpenOptions | null;
  savedData?: SavedCanvasData | null;
  theme: 'light' | 'dark';
  langCode?: string;
  onApiReady: (api: ExcalidrawImperativeAPI) => void;
  onSave?: (
    elements: unknown[],
    files: Record<string, unknown>,
    viewBackgroundColor: string
  ) => void;
}

function ExcalidrawEditorInner({
  options,
  savedData,
  theme,
  langCode,
  onApiReady,
  onSave,
}: ExcalidrawEditorProps) {
  const initialData = useMemo(() => {
    if (!options?.imageDataUrl) return undefined;

    const fileId = 'annotate-bg-image';
    const width = options.imageWidth ?? 800;
    const height = options.imageHeight ?? 600;

    return {
      elements: [
        {
          type: 'image' as const,
          id: fileId,
          fileId,
          x: 0,
          y: 0,
          width,
          height,
          locked: true,
          strokeColor: 'transparent',
          backgroundColor: 'transparent',
          fillStyle: 'solid' as const,
          strokeWidth: 1,
          strokeStyle: 'solid' as const,
          roughness: 0,
          opacity: 100,
          angle: 0,
          seed: Math.floor(Math.random() * 100000),
          version: 1,
          versionNonce: Math.floor(Math.random() * 100000),
          isDeleted: false,
          boundElements: null,
          updated: Date.now(),
          link: null,
          status: 'saved' as const,
          scale: [1, 1] as [number, number],
          groupIds: [],
          frameId: null,
          roundness: null,
        },
      ],
      files: {
        [fileId]: {
          id: fileId,
          mimeType: 'image/png' as const,
          dataURL: options.imageDataUrl,
          created: Date.now(),
          lastRetrieved: Date.now(),
        },
      },
      appState: {
        viewBackgroundColor: '#ffffff',
      },
    } as unknown as ExcalidrawInitialDataState;
  }, [options]);

  // Excalidraw dark mode uses CSS filter: invert() on canvas, so viewBackgroundColor
  // should always be '#ffffff' - the filter handles making it appear dark.
  const defaultBgColor = '#ffffff';

  const baseAppState = useMemo(
    () => ({
      showWelcomeScreen: false,
      viewBackgroundColor: savedData?.viewBackgroundColor ?? defaultBgColor,
    }),
    [savedData?.viewBackgroundColor]
  );

  const mergedInitialData = useMemo(() => {
    if (initialData) {
      return {
        ...initialData,
        appState: {
          ...(initialData as { appState?: Record<string, unknown> }).appState,
          ...baseAppState,
        },
      } as unknown as ExcalidrawInitialDataState;
    }
    if (savedData && savedData.elements.length > 0) {
      return {
        elements: savedData.elements,
        files: savedData.files,
        appState: baseAppState,
      } as unknown as ExcalidrawInitialDataState;
    }
    return {
      appState: baseAppState,
    } as unknown as ExcalidrawInitialDataState;
  }, [initialData, savedData, baseAppState]);

  // Debounced onChange to auto-save canvas state
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cancel pending save on unmount to prevent stale API from clearing storage
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  const handleChange = useCallback(
    (_elements: readonly unknown[]) => {
      if (!onSave || options?.imageDataUrl) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const api = excalidrawApiRef.current;
        if (api) {
          const liveElements = api.getSceneElements();
          const files = api.getFiles();
          const appState = api.getAppState();
          onSave([...liveElements], { ...files }, appState.viewBackgroundColor);
        }
      }, 500);
    },
    [onSave, options?.imageDataUrl]
  );

  const excalidrawApiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const handleExcalidrawMountCombined = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      excalidrawApiRef.current = api;
      onApiReady(api);
    },
    [onApiReady]
  );

  return (
    <div className="w-full h-full">
      <Excalidraw
        excalidrawAPI={handleExcalidrawMountCombined}
        initialData={mergedInitialData}
        theme={theme}
        langCode={langCode}
        onChange={handleChange as Parameters<typeof Excalidraw>[0]['onChange']}
        UIOptions={{
          canvasActions: {
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: false,
          },
        }}
      />
    </div>
  );
}

export const ExcalidrawEditor = React.memo(ExcalidrawEditorInner);

/** Utility to export canvas content as PNG blob */
export async function exportCanvasToPng(api: ExcalidrawImperativeAPI): Promise<Blob> {
  const elements = api.getSceneElements();
  const files = api.getFiles();
  return exportToBlob({
    elements,
    files,
    mimeType: 'image/png',
    appState: { exportWithDarkMode: false },
  });
}

/** Utility to export canvas content as JSON string */
export function exportCanvasToJson(api: ExcalidrawImperativeAPI): string {
  const elements = api.getSceneElements();
  return JSON.stringify(elements, null, 2);
}
