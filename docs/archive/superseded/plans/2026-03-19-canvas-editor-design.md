---
kind: plan
status: done
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/plans/2026-03-19-canvas-editor-design.md
---

# Canvas Editor - Design Document

**Date**: 2026-03-19
**Feature**: Excalidraw-based canvas for drawing and image annotation
**Branch**: `feature/canvas-editor`

## Overview

Add a canvas drawing and image annotation feature to CCUI, powered by Excalidraw. Two scenarios:

1. **Drawing** - Freehand sketching, shapes, arrows, text to create flowcharts, architecture diagrams, mind maps
2. **Image Annotation** - Import existing images, annotate with arrows/text/shapes, export the result

Both scenarios share a single Excalidraw-based floating window. Output (PNG and optionally JSON) attaches to the chat input for sending to AI.

## Architecture

### Entry Points

1. **Input bar button** - New brush/pen icon in `InputControls.tsx`, next to existing image upload button. Opens blank canvas.
2. **Image thumbnail edit button** - New edit icon on each thumbnail in `AttachedImagesBar.tsx`. Opens canvas with the image imported as background.
3. **FAB button** - Canvas entry in the floating action button group (right-bottom corner), consistent with Terminal/Notebook/Debug.

### Window Model

Floating window, consistent with Terminal/Notebook/Debug:

| Property           | Value                                   |
| ------------------ | --------------------------------------- |
| Default size       | 900 x 600 px                            |
| Min size           | 500 x 400 px                            |
| Draggable          | Yes (useDraggable hook)                 |
| Resizable          | Yes, 8 edges (useResizable hook)        |
| Maximize           | Double-click title bar                  |
| Minimize           | Preserve canvas state, collapse window  |
| Z-index            | bringToFront() utility                  |
| localStorage keys  | `floatingCanvas{Position,Size,Visible}` |
| Close with unsaved | Confirmation dialog                     |

### New Files

```
src/
├── components/
│   └── FloatingCanvas.tsx          # Floating window container
├── features/chat/components/
│   └── ExcalidrawEditor.tsx        # Excalidraw wrapper component
└── hooks/
    └── useCanvasState.ts           # Canvas state management hook
```

### Modified Files

| File                                                 | Change                                            |
| ---------------------------------------------------- | ------------------------------------------------- |
| `src/features/chat/components/InputControls.tsx`     | Add canvas button                                 |
| `src/features/chat/components/AttachedImagesBar.tsx` | Add edit button on thumbnails                     |
| `src/features/chat/components/ChatInterface.tsx`     | Add FloatingCanvas + FAB entry + state management |
| `src/components/ModalsAndOverlays.tsx`               | Render FloatingCanvas                             |

## Interaction Flow

### Scenario 1: Drawing (New Canvas)

1. User clicks brush icon in input bar (or FAB)
2. FloatingCanvas opens with blank Excalidraw
3. User draws using Excalidraw tools (shapes, arrows, text, freehand)
4. User selects export format: PNG (default on) + JSON (optional)
5. User clicks "Attach to input"
6. PNG added to image attachments (reuses existing `handleImageFiles` flow)
7. Optional: JSON appended to input text or attached as hidden data
8. Canvas window closes (or minimizes)

### Scenario 2: Image Annotation

1. User has an image attached in the input bar
2. User clicks edit icon on the image thumbnail
3. FloatingCanvas opens with the image imported as Excalidraw background element
4. User annotates: arrows, text labels, highlight boxes, freehand marks
5. User clicks "Attach to input"
6. Exported PNG replaces the original image in attachments
7. Canvas window closes

### Cropping (via Export Region)

Excalidraw doesn't have a native crop tool, but equivalent functionality:

- User draws a selection around the desired area
- Export with `exportPadding` scoped to selected elements
- Result: only the selected region exported as PNG

## Data Flow

```
Excalidraw Component
    │
    ├── getSceneElements() ─→ JSON scene data
    │
    └── exportToBlob({       ─→ PNG Blob
          elements,
          files,
          mimeType: 'image/png'
        })
            │
            ▼
    new File([blob], 'canvas-drawing.png')
            │
            ▼
    handleImageFiles([file])   ← reuses useImageAttachments hook
            │
            ▼
    AttachedImagesBar shows thumbnail
            │
            ▼
    useMessageSubmit uploads & sends with message
```

## Export Options

Bottom toolbar of FloatingCanvas:

```
[PNG ☑] [JSON ☐]    [Cancel]  [Attach to Input]
```

- **PNG** (default on): Visual image for AI vision understanding
- **JSON** (optional): Excalidraw scene data for structured AI understanding
- When JSON selected: serialized scene appended to input text as code block

## Technical Details

### Dependency

```
@excalidraw/excalidraw  (~600KB gzip)
```

### Excalidraw Integration

```tsx
import { Excalidraw, exportToBlob } from '@excalidraw/excalidraw';

// Blank canvas
<Excalidraw
  ref={excalidrawRef}
  theme={darkMode ? 'dark' : 'light'}
  langCode={i18n.language}
/>

// Image annotation - import image as element
<Excalidraw
  initialData={{
    elements: [{
      type: 'image',
      id: fileId,
      fileId: fileId,
      x: 0, y: 0,
      width: imgWidth, height: imgHeight,
      locked: true,  // prevent accidental move
    }],
    files: {
      [fileId]: {
        id: fileId,
        mimeType: 'image/png',
        dataURL: imageDataUrl,
      }
    }
  }}
/>
```

### State Management

| Data                 | Storage                    | Lifecycle                                |
| -------------------- | -------------------------- | ---------------------------------------- |
| Window position/size | localStorage               | Persistent across sessions               |
| Canvas visibility    | React state + localStorage | Toggle                                   |
| Excalidraw scene     | React state (in-memory)    | Preserved while minimized, lost on close |
| No disk persistence  | —                          | Canvas is a transient tool               |

### Integration with Existing Image Flow

The canvas output connects to the existing image attachment pipeline:

1. `exportToBlob()` → PNG Blob
2. `new File([blob], ...)` → File object
3. `handleImageFiles([file])` → enters existing `useImageAttachments` flow
4. Upload via `/api/projects/:name/upload-images` → base64 data URL
5. Sent with message as `{ url: dataUrl, filename }` in `images` array

No changes needed to the upload endpoint or message format.

## Scope Exclusions

- No collaborative editing (single user only)
- No cloud storage of drawings
- No template library
- No Mermaid/D2 text-to-diagram integration (future consideration)
- No advanced image editing (filters, color adjustment, etc.)
