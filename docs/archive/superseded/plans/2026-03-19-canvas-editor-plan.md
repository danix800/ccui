---
kind: plan
status: done
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/plans/2026-03-19-canvas-editor-plan.md
---

# Canvas Editor Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add an Excalidraw-based floating canvas for drawing diagrams and annotating images, with output attaching to the chat input.

**Architecture:** A `FloatingCanvas` floating window (matching Terminal/Notebook pattern) wraps the `@excalidraw/excalidraw` React component. Two entry points: a new button in `InputControls` (blank canvas) and an edit button on image thumbnails in `AttachedImagesBar` (image annotation). Export produces PNG (and optionally JSON) that feeds into the existing `useImageAttachments` pipeline.

**Tech Stack:** React 18, @excalidraw/excalidraw, TailwindCSS, existing useDraggable/useResizable hooks

---

## Task 1: Install Excalidraw dependency

**Files:**

- Modify: `package.json`

**Step 1: Install the package**

Run:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/canvas-editor
npm install @excalidraw/excalidraw
```

**Step 2: Verify installation**

Run: `npm ls @excalidraw/excalidraw`
Expected: Shows installed version

**Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add @excalidraw/excalidraw dependency"
```

---

## Task 2: Create useCanvasState hook

**Files:**

- Create: `src/hooks/useCanvasState.ts`

**Step 1: Create the hook**

```typescript
import { useState, useCallback, useRef } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types/types';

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
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: No new errors from this file (existing errors OK)

**Step 3: Commit**

```bash
git add src/hooks/useCanvasState.ts
git commit -m "feat: add useCanvasState hook for canvas state management"
```

---

## Task 3: Create ExcalidrawEditor component

**Files:**

- Create: `src/features/chat/components/ExcalidrawEditor.tsx`

**Step 1: Create the component**

This component wraps `@excalidraw/excalidraw` and handles:

- Blank canvas mode (no initial data)
- Image annotation mode (image as locked background element)
- Export to PNG blob and optional JSON

```tsx
import React, { useCallback, useMemo } from 'react';
import { Excalidraw, exportToBlob } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types/types';
import type { CanvasOpenOptions } from '@/hooks/useCanvasState';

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
    };
  }, [options]);

  const handleExcalidrawMount = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      onApiReady(api);
    },
    [onApiReady]
  );

  return (
    <div className="w-full h-full">
      <Excalidraw
        excalidrawAPI={handleExcalidrawMount}
        initialData={initialData}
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
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: No new errors from this file. Note: Excalidraw types may have some quirks — if type errors occur, adjust type assertions as needed.

**Step 3: Commit**

```bash
git add src/features/chat/components/ExcalidrawEditor.tsx
git commit -m "feat: add ExcalidrawEditor wrapper component"
```

---

## Task 4: Create FloatingCanvas component

**Files:**

- Create: `src/components/FloatingCanvas.tsx`
- Reference: `src/components/FloatingNotebook.tsx` (pattern to follow)

**Step 1: Create the floating canvas window**

Follow the FloatingNotebook pattern exactly: title bar with macOS-style buttons, useDraggable, useResizable, 8-direction resize handles, bringToFront z-index management.

```tsx
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { X, Minimize2, Maximize2, Pencil, Check } from 'lucide-react';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { bringToFront } from '@/utils/windowZIndex';
import {
  ExcalidrawEditor,
  exportCanvasToPng,
  exportCanvasToJson,
} from '@/features/chat/components/ExcalidrawEditor';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types/types';
import type { CanvasOpenOptions } from '@/hooks/useCanvasState';
import { useTranslation } from 'react-i18next';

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
const MIN_SIZE = { width: 500, height: 400 };
const STORAGE_KEY_POS = 'floatingCanvasPosition';
const STORAGE_KEY_SIZE = 'floatingCanvasSize';

function FloatingCanvasInner({
  visible = true,
  options,
  exportPng,
  exportJson,
  onExportPngChange,
  onExportJsonChange,
  onClose,
  onAttach,
}: FloatingCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const excalidrawApiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [isExporting, setIsExporting] = useState(false);

  const defaultPos = {
    x: Math.max(0, (window.innerWidth - DEFAULT_SIZE.width) / 2),
    y: Math.max(0, (window.innerHeight - DEFAULT_SIZE.height) / 2),
  };

  const { isDragging, position, setPosition, handleMouseDown } = useDraggable(
    defaultPos,
    isMaximized,
    STORAGE_KEY_POS
  );

  const { isResizing, size, setSize, handleResizeMouseDown, handleResizeMove } = useResizable(
    DEFAULT_SIZE,
    isMaximized,
    STORAGE_KEY_SIZE,
    MIN_SIZE
  );

  // Global resize move handler
  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: MouseEvent) => handleResizeMove(e, setPosition);
    const onUp = () => {
      /* handled by useResizable */
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isResizing, handleResizeMove, setPosition]);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const handleToggleMaximize = useCallback(() => {
    setIsMaximized((v) => !v);
    setIsMinimized(false);
  }, []);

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

  if (!visible) return null;

  const isDarkMode = document.documentElement.classList.contains('dark');

  const windowStyle: React.CSSProperties = isMaximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: position.x,
        top: position.y,
        width: size.width,
        height: size.height,
        zIndex,
      };

  return (
    <div
      ref={containerRef}
      style={windowStyle}
      className={`flex flex-col bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-2xl overflow-hidden ${
        isDragging || isResizing ? 'select-none' : ''
      }`}
      onMouseDown={handleFocus}
    >
      {/* Title Bar */}
      <div
        className="flex items-center justify-between px-3 py-2 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => handleMouseDown(e, containerRef as React.RefObject<HTMLElement>)}
        onDoubleClick={handleToggleMaximize}
      >
        {/* Left: Window controls */}
        <div className="flex items-center gap-1.5 window-controls">
          <button
            onClick={onClose}
            className="w-3 h-3 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center group"
            title={t('common.close', 'Close')}
          >
            <X className="w-2 h-2 text-red-800 opacity-0 group-hover:opacity-100" />
          </button>
          <button
            onClick={() => setIsMinimized((v) => !v)}
            className="w-3 h-3 rounded-full bg-yellow-500 hover:bg-yellow-600 flex items-center justify-center group"
            title={t('common.minimize', 'Minimize')}
          >
            <Minimize2 className="w-2 h-2 text-yellow-800 opacity-0 group-hover:opacity-100" />
          </button>
          <button
            onClick={handleToggleMaximize}
            className="w-3 h-3 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center group"
            title={t('common.maximize', 'Maximize')}
          >
            <Maximize2 className="w-2 h-2 text-green-800 opacity-0 group-hover:opacity-100" />
          </button>
        </div>

        {/* Center: Title */}
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
          <Pencil className="w-4 h-4" />
          <span>
            {options?.editingImageFileId
              ? t('canvas.annotateImage', 'Annotate Image')
              : t('canvas.draw', 'Canvas')}
          </span>
        </div>

        {/* Right: spacer */}
        <div className="w-[52px]" />
      </div>

      {/* Canvas Area */}
      {!isMinimized && (
        <>
          <div className="flex-1 min-h-0 relative">
            <ExcalidrawEditor
              options={options}
              theme={isDarkMode ? 'dark' : 'light'}
              onApiReady={handleApiReady}
            />
          </div>

          {/* Bottom Toolbar */}
          <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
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
                {t('common.cancel', 'Cancel')}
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

      {/* Resize handles (8 directions) — only when not maximized */}
      {!isMaximized && !isMinimized && (
        <>
          {/* Right edge */}
          <div
            className="absolute top-0 right-0 w-1 h-full cursor-e-resize hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'right', position)}
          />
          {/* Left edge */}
          <div
            className="absolute top-0 left-0 w-1 h-full cursor-w-resize hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'left', position)}
          />
          {/* Bottom edge */}
          <div
            className="absolute bottom-0 left-0 h-1 w-full cursor-s-resize hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom', position)}
          />
          {/* Top edge */}
          <div
            className="absolute top-0 left-0 h-1 w-full cursor-n-resize hover:bg-blue-500/30"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top', position)}
          />
          {/* Bottom-right corner */}
          <div
            className="absolute bottom-0 right-0 w-3 h-3 cursor-se-resize"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-right', position)}
          />
          {/* Bottom-left corner */}
          <div
            className="absolute bottom-0 left-0 w-3 h-3 cursor-sw-resize"
            onMouseDown={(e) => handleResizeMouseDown(e, 'bottom-left', position)}
          />
          {/* Top-right corner */}
          <div
            className="absolute top-0 right-0 w-3 h-3 cursor-ne-resize"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-right', position)}
          />
          {/* Top-left corner */}
          <div
            className="absolute top-0 left-0 w-3 h-3 cursor-nw-resize"
            onMouseDown={(e) => handleResizeMouseDown(e, 'top-left', position)}
          />
        </>
      )}
    </div>
  );
}

export const FloatingCanvas = React.memo(FloatingCanvasInner);
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: No new errors from this file

**Step 3: Commit**

```bash
git add src/components/FloatingCanvas.tsx
git commit -m "feat: add FloatingCanvas floating window component"
```

---

## Task 5: Add canvas button to InputControls

**Files:**

- Modify: `src/features/chat/components/InputControls.tsx` (lines 6-13 props, lines 32-51 buttons area)

**Step 1: Add onOpenCanvas prop and canvas button**

Add the `onOpenCanvas` callback to the props interface (around line 6-13), then add a new button between the image upload button and the mic button (after line 51, before line 54).

The new button should use the `Pencil` icon from `lucide-react`, styled identically to the existing image upload button. The button triggers `onOpenCanvas()` when clicked.

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: Type errors in parent components that don't pass `onOpenCanvas` yet — this is expected and will be fixed in Task 7.

**Step 3: Commit**

```bash
git add src/features/chat/components/InputControls.tsx
git commit -m "feat: add canvas button to InputControls"
```

---

## Task 6: Add edit button to AttachedImagesBar

**Files:**

- Modify: `src/features/chat/components/AttachedImagesBar.tsx` (lines 12-17 props, lines 41-52 thumbnail rendering)

**Step 1: Add onEditImage prop and edit overlay**

Add an `onEditImage(fileId: string)` callback to the props interface (around line 12-17).

In the image thumbnail rendering loop (lines 41-52), add a small edit icon button overlay on each `ImageAttachment` thumbnail. The button should appear on hover, positioned in the bottom-right corner of the thumbnail (opposite to the existing remove button in the top-right). Use the `Pencil` icon from `lucide-react`.

When clicked, call `onEditImage(image.fileId)` to open the canvas with that image for annotation.

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: Type errors in parent components — will be fixed in Task 7.

**Step 3: Commit**

```bash
git add src/features/chat/components/AttachedImagesBar.tsx
git commit -m "feat: add edit button overlay on image thumbnails"
```

---

## Task 7: Integrate FloatingCanvas into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`
  - Add imports for `FloatingCanvas` and `useCanvasState`
  - Add `useCanvasState()` hook call near other state hooks
  - Add canvas button to FAB sub-menu (after notebook button, ~line 1385)
  - Pass `onOpenCanvas` to `InputControls`
  - Pass `onEditImage` to `AttachedImagesBar`
  - Render `<FloatingCanvas>` alongside `<FloatingNotebook>` (~line 1428)
  - Wire `onAttach` callback to `handleImageFiles` from `useImageAttachments`

**Step 1: Add imports**

At the top of ChatInterface.tsx, add:

```typescript
import { FloatingCanvas } from '@/components/FloatingCanvas';
import { useCanvasState } from '@/hooks/useCanvasState';
```

**Step 2: Add useCanvasState hook**

Near other state hooks in the component body, add:

```typescript
const {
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
} = useCanvasState();
```

**Step 3: Create onAttach handler**

Create a handler that receives the exported PNG file and optional JSON text, adds the PNG to image attachments, and optionally appends JSON to the input text:

````typescript
const handleCanvasAttach = useCallback(
  (pngFile: File | null, jsonText: string | null) => {
    if (pngFile) {
      handleImageFiles([pngFile]);
    }
    if (jsonText) {
      // Append JSON scene data as code block to input
      setInputValue((prev) => {
        const separator = prev.trim() ? '\n\n' : '';
        return prev + separator + '```json\n' + jsonText + '\n```';
      });
    }
    closeCanvas();
  },
  [handleImageFiles, closeCanvas]
);
````

**Step 4: Create onEditImage handler**

Create a handler that reads the attached image's data URL and opens the canvas in annotation mode:

```typescript
const handleEditImage = useCallback(
  (fileId: string) => {
    const image = attachedImages.find((img) => img.fileId === fileId);
    if (!image?.file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        openCanvas({
          imageDataUrl: reader.result as string,
          imageWidth: img.width,
          imageHeight: img.height,
          editingImageFileId: fileId,
        });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(image.file);
  },
  [attachedImages, openCanvas]
);
```

**Step 5: Add FAB button for canvas**

In the FAB sub-menu section (~line 1385, after notebook button), add a canvas toggle button following the same pattern as the notebook button. Use `Pencil` icon, label "Canvas".

**Step 6: Pass props to InputControls**

Find where `<InputControls>` is rendered and add `onOpenCanvas={() => openCanvas()}`.

**Step 7: Pass props to AttachedImagesBar**

Find where `<AttachedImagesBar>` is rendered and add `onEditImage={handleEditImage}`.

**Step 8: Render FloatingCanvas**

After the `<FloatingNotebook>` render (~line 1428), add:

```tsx
{
  showCanvas && (
    <FloatingCanvas
      visible={showCanvas}
      options={canvasOptions}
      exportPng={exportPng}
      exportJson={exportJson}
      onExportPngChange={setExportPng}
      onExportJsonChange={setExportJson}
      onClose={closeCanvas}
      onAttach={handleCanvasAttach}
    />
  );
}
```

**Step 9: Verify typecheck and lint**

Run: `npm run check`
Expected: No new errors

**Step 10: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat: integrate FloatingCanvas into ChatInterface with FAB and input controls"
```

---

## Task 8: Verify end-to-end and final quality check

**Step 1: Run full quality check**

Run:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/canvas-editor
npm run check
```

Expected: No new errors

**Step 2: Start dev server and test manually**

Run: `npm run dev`

Test scenarios:

1. Click canvas button in input bar → blank canvas opens as floating window
2. Draw shapes, arrows, text on canvas
3. Click "Attach to Input" with PNG checked → PNG appears in image attachments
4. Click "Attach to Input" with PNG + JSON checked → PNG in attachments + JSON in input text
5. Upload an image → hover over thumbnail → click edit icon → canvas opens with image as background
6. Annotate the image → Attach → annotated version replaces original
7. Drag, resize, minimize, maximize the canvas window
8. Click canvas in FAB menu → toggles window

**Step 3: Stop dev server**

Run: `npm run dev:stop`

**Step 4: Final commit if any fixes were needed**

```bash
git add -A
git commit -m "fix: address issues found during manual testing"
```
