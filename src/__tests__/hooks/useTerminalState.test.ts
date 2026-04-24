import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { useTerminalState } from '@/hooks/useTerminalState';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useTerminalState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('showFloatingTerminal defaults to false when localStorage is empty', () => {
    const { result } = renderHook(() => useTerminalState());
    expect(result.current.showFloatingTerminal).toBe(false);
  });

  it('showFloatingTerminal reads true from localStorage', () => {
    localStorage.setItem('floatingTerminalVisible', 'true');
    const { result } = renderHook(() => useTerminalState());
    expect(result.current.showFloatingTerminal).toBe(true);
  });

  it('floatingTerminalMode defaults to "shell"', () => {
    const { result } = renderHook(() => useTerminalState());
    expect(result.current.floatingTerminalMode).toBe('shell');
  });

  it('floatingTerminalMode reads from localStorage', () => {
    localStorage.setItem('floatingTerminalMode', 'cli');
    const { result } = renderHook(() => useTerminalState());
    expect(result.current.floatingTerminalMode).toBe('cli');
  });

  it('setShowFloatingTerminal updates state', () => {
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setShowFloatingTerminal(true);
    });
    expect(result.current.showFloatingTerminal).toBe(true);
  });

  it('setShowFloatingTerminal persists to localStorage', () => {
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setShowFloatingTerminal(true);
    });
    expect(localStorage.getItem('floatingTerminalVisible')).toBe('true');
  });

  it('setShowFloatingTerminal false persists to localStorage', () => {
    localStorage.setItem('floatingTerminalVisible', 'true');
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setShowFloatingTerminal(false);
    });
    expect(localStorage.getItem('floatingTerminalVisible')).toBe('false');
  });

  it('setFloatingTerminalMode updates state', () => {
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setFloatingTerminalMode('cli');
    });
    expect(result.current.floatingTerminalMode).toBe('cli');
  });

  it('setFloatingTerminalMode persists to localStorage', () => {
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setFloatingTerminalMode('cli');
    });
    expect(localStorage.getItem('floatingTerminalMode')).toBe('cli');
  });

  it('exposes setShowFloatingTerminal as a function', () => {
    const { result } = renderHook(() => useTerminalState());
    expect(typeof result.current.setShowFloatingTerminal).toBe('function');
  });

  it('exposes setFloatingTerminalMode as a function', () => {
    const { result } = renderHook(() => useTerminalState());
    expect(typeof result.current.setFloatingTerminalMode).toBe('function');
  });

  it('setShowFloatingTerminal supports functional updater', () => {
    const { result } = renderHook(() => useTerminalState());
    act(() => {
      result.current.setShowFloatingTerminal((prev) => !prev);
    });
    expect(result.current.showFloatingTerminal).toBe(true);
  });
});
