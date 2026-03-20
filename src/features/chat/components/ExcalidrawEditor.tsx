import { Excalidraw, exportToBlob } from '@excalidraw/excalidraw';
import React, { useCallback, useMemo } from 'react';

import type { CanvasOpenOptions } from '@/hooks/useCanvasState';
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from '@excalidraw/excalidraw/types';

interface ExcalidrawEditorProps {
  options: CanvasOpenOptions | null;
  theme: 'light' | 'dark';
  langCode?: string;
  onApiReady: (api: ExcalidrawImperativeAPI) => void;
}

function ExcalidrawEditorInner({ options, theme, langCode, onApiReady }: ExcalidrawEditorProps) {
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

  const handleExcalidrawMount = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      onApiReady(api);
    },
    [onApiReady]
  );

  const baseAppState = useMemo(
    () => ({
      showWelcomeScreen: false,
      viewBackgroundColor: theme === 'dark' ? '#1a1a2e' : '#ffffff',
    }),
    [theme]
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
    return {
      appState: baseAppState,
    } as unknown as ExcalidrawInitialDataState;
  }, [initialData, baseAppState]);

  return (
    <div className="w-full h-full">
      <Excalidraw
        excalidrawAPI={handleExcalidrawMount}
        initialData={mergedInitialData}
        theme={theme}
        langCode={langCode}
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
