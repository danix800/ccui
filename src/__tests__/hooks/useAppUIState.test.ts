import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { useAppUIState } from '@/hooks/useAppUIState';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useAppUIState', () => {
  it('initializes activeTab to "chat"', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.activeTab).toBe('chat');
  });

  it('initializes sidebarOpen to false', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.sidebarOpen).toBe(false);
  });

  it('initializes isInputFocused to false', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.isInputFocused).toBe(false);
  });

  it('initializes externalMessageUpdate to 0', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.externalMessageUpdate).toBe(0);
  });

  it('initializes externalProjectSelect to null', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.externalProjectSelect).toBeNull();
  });

  it('initializes externalSessionSelect to null', () => {
    const { result } = renderHook(() => useAppUIState());
    expect(result.current.externalSessionSelect).toBeNull();
  });

  it('setActiveTab updates activeTab', () => {
    const { result } = renderHook(() => useAppUIState());
    act(() => {
      result.current.setActiveTab('files');
    });
    expect(result.current.activeTab).toBe('files');
  });

  it('setSidebarOpen sets to true', () => {
    const { result } = renderHook(() => useAppUIState());
    act(() => {
      result.current.setSidebarOpen(true);
    });
    expect(result.current.sidebarOpen).toBe(true);
  });

  it('setSidebarOpen accepts a function updater', () => {
    const { result } = renderHook(() => useAppUIState());
    act(() => {
      result.current.setSidebarOpen((prev) => !prev);
    });
    expect(result.current.sidebarOpen).toBe(true);
  });

  it('setIsInputFocused updates isInputFocused', () => {
    const { result } = renderHook(() => useAppUIState());
    act(() => {
      result.current.setIsInputFocused(true);
    });
    expect(result.current.isInputFocused).toBe(true);
  });

  it('setExternalMessageUpdate increments counter', () => {
    const { result } = renderHook(() => useAppUIState());
    act(() => {
      result.current.setExternalMessageUpdate((n) => n + 1);
    });
    expect(result.current.externalMessageUpdate).toBe(1);
  });

  it('setExternalProjectSelect stores a project', () => {
    const { result } = renderHook(() => useAppUIState());
    const project = { id: 'proj-1', name: 'Test', path: '/test' } as unknown as Parameters<
      typeof result.current.setExternalProjectSelect
    >[0];
    act(() => {
      result.current.setExternalProjectSelect(project);
    });
    expect(result.current.externalProjectSelect).toBe(project);
  });

  it('setExternalSessionSelect stores a session', () => {
    const { result } = renderHook(() => useAppUIState());
    const session = { id: 'sess-1' } as unknown as Parameters<
      typeof result.current.setExternalSessionSelect
    >[0];
    act(() => {
      result.current.setExternalSessionSelect(session);
    });
    expect(result.current.externalSessionSelect).toBe(session);
  });

  it('clearExternalSelection resets project and session selects', () => {
    const { result } = renderHook(() => useAppUIState());
    const project = { id: 'proj-1' } as unknown as Parameters<
      typeof result.current.setExternalProjectSelect
    >[0];
    const session = { id: 'sess-1' } as unknown as Parameters<
      typeof result.current.setExternalSessionSelect
    >[0];
    act(() => {
      result.current.setExternalProjectSelect(project);
      result.current.setExternalSessionSelect(session);
    });
    act(() => {
      result.current.clearExternalSelection();
    });
    expect(result.current.externalProjectSelect).toBeNull();
    expect(result.current.externalSessionSelect).toBeNull();
  });

  it('clearExternalSelection is stable across re-renders', () => {
    const { result, rerender } = renderHook(() => useAppUIState());
    const first = result.current.clearExternalSelection;
    rerender();
    expect(result.current.clearExternalSelection).toBe(first);
  });
});
