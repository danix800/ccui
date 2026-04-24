import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { useCanvasState } from '@/hooks/useCanvasState';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useCanvasState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('initializes showCanvas to false when localStorage is empty', () => {
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.showCanvas).toBe(false);
  });

  it('initializes showCanvas to true when localStorage has "true"', () => {
    localStorage.setItem('floatingCanvasVisible', 'true');
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.showCanvas).toBe(true);
  });

  it('initializes canvasOptions to null', () => {
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.canvasOptions).toBeNull();
  });

  it('initializes exportPng to true', () => {
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.exportPng).toBe(true);
  });

  it('initializes exportJson to false', () => {
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.exportJson).toBe(false);
  });

  it('excalidrawRef is a ref object', () => {
    const { result } = renderHook(() => useCanvasState());
    expect(result.current.excalidrawRef).toHaveProperty('current');
    expect(result.current.excalidrawRef.current).toBeNull();
  });

  it('openCanvas sets showCanvas to true', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas();
    });
    expect(result.current.showCanvas).toBe(true);
  });

  it('openCanvas persists to localStorage', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas();
    });
    expect(localStorage.getItem('floatingCanvasVisible')).toBe('true');
  });

  it('openCanvas with options sets canvasOptions', () => {
    const { result } = renderHook(() => useCanvasState());
    const options = {
      imageDataUrl: 'data:image/png;base64,abc',
      imageWidth: 800,
      imageHeight: 600,
    };
    act(() => {
      result.current.openCanvas(options);
    });
    expect(result.current.canvasOptions).toEqual(options);
  });

  it('openCanvas without options sets canvasOptions to null', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas({ imageDataUrl: 'data:...' });
    });
    act(() => {
      result.current.openCanvas();
    });
    expect(result.current.canvasOptions).toBeNull();
  });

  it('closeCanvas sets showCanvas to false', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas();
    });
    act(() => {
      result.current.closeCanvas();
    });
    expect(result.current.showCanvas).toBe(false);
  });

  it('closeCanvas clears canvasOptions', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas({ imageDataUrl: 'data:...' });
    });
    act(() => {
      result.current.closeCanvas();
    });
    expect(result.current.canvasOptions).toBeNull();
  });

  it('closeCanvas persists false to localStorage', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas();
    });
    act(() => {
      result.current.closeCanvas();
    });
    expect(localStorage.getItem('floatingCanvasVisible')).toBe('false');
  });

  it('toggleCanvas flips showCanvas from false to true', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.toggleCanvas();
    });
    expect(result.current.showCanvas).toBe(true);
  });

  it('toggleCanvas flips showCanvas from true to false', () => {
    localStorage.setItem('floatingCanvasVisible', 'true');
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.toggleCanvas();
    });
    expect(result.current.showCanvas).toBe(false);
  });

  it('toggleCanvas clears canvasOptions when closing', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.openCanvas({ imageDataUrl: 'data:...' });
    });
    act(() => {
      result.current.toggleCanvas(); // closes
    });
    expect(result.current.canvasOptions).toBeNull();
  });

  it('toggleCanvas persists new state to localStorage', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.toggleCanvas();
    });
    expect(localStorage.getItem('floatingCanvasVisible')).toBe('true');
  });

  it('setExportPng updates exportPng', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.setExportPng(false);
    });
    expect(result.current.exportPng).toBe(false);
  });

  it('setExportJson updates exportJson', () => {
    const { result } = renderHook(() => useCanvasState());
    act(() => {
      result.current.setExportJson(true);
    });
    expect(result.current.exportJson).toBe(true);
  });
});
