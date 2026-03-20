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

  const defaultBgColor = theme === 'dark' ? '#1a1a2e' : '#ffffff';

  const baseAppState = useMemo(
    () => ({
      showWelcomeScreen: false,
      viewBackgroundColor: savedData?.viewBackgroundColor ?? defaultBgColor,
    }),
    [savedData?.viewBackgroundColor, defaultBgColor]
  );

  const mergedInitialData = useMemo(() => {
    if (initialData) {
      const merged = {
        ...initialData,
        appState: {
          ...(initialData as { appState?: Record<string, unknown> }).appState,
          ...baseAppState,
        },
      } as unknown as ExcalidrawInitialDataState;
      console.log('[Excalidraw:init] annotation mode, bg=', baseAppState.viewBackgroundColor);
      return merged;
    }
    // Restore saved canvas data for blank canvas mode
    if (savedData && savedData.elements.length > 0) {
      console.log(
        `[Excalidraw:init] restoring ${savedData.elements.length} elements, bg=${baseAppState.viewBackgroundColor}`
      );
      return {
        elements: savedData.elements,
        files: savedData.files,
        appState: baseAppState,
      } as unknown as ExcalidrawInitialDataState;
    }
    console.log('[Excalidraw:init] empty canvas, bg=', baseAppState.viewBackgroundColor);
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
    (elements: readonly unknown[]) => {
      if (!onSave || options?.imageDataUrl) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const api = excalidrawApiRef.current;
        if (api) {
          const liveElements = api.getSceneElements();
          const files = api.getFiles();
          const appState = api.getAppState();
          console.log(
            `[Excalidraw:onChange] saving ${liveElements.length} live elements (raw=${elements.length}), bg=${appState.viewBackgroundColor}`
          );
          onSave([...liveElements], { ...files }, appState.viewBackgroundColor);
        } else {
          console.warn('[Excalidraw:onChange] API ref is null, skip save');
        }
      }, 500);
    },
    [onSave, options?.imageDataUrl]
  );

  const excalidrawApiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  // Sync background color when theme changes while canvas is open
  useEffect(() => {
    const api = excalidrawApiRef.current;
    if (!api) {
      console.log('[Excalidraw:themeSync] No API ref yet');
      return;
    }
    const appState = api.getAppState();
    const currentBg = appState.viewBackgroundColor;
    const lightDefaults = ['#ffffff', '#f8f9fa'];
    const darkDefaults = ['#1a1a2e', '#121212', '#1e1e1e'];
    const allDefaults = [...lightDefaults, ...darkDefaults];
    console.log(
      `[Excalidraw:themeSync] theme=${theme} currentBg=${currentBg} defaultBg=${defaultBgColor} isDefault=${allDefaults.includes(currentBg)}`
    );
    if (allDefaults.includes(currentBg)) {
      api.updateScene({
        appState: { viewBackgroundColor: defaultBgColor },
      } as Parameters<typeof api.updateScene>[0]);
      console.log(`[Excalidraw:themeSync] Updated bg to ${defaultBgColor}`);
    }
  }, [theme, defaultBgColor]);

  const handleExcalidrawMountCombined = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      console.log('[Excalidraw:mount] API ready');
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
