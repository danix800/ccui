import { exportToBlob } from '@excalidraw/excalidraw';

import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';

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
