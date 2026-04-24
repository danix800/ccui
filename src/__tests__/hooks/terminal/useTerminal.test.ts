import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useTerminal } from '@/hooks/terminal/useTerminal';

// All vi.mock factories must not reference outer scope variables (they are hoisted)
vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(function MockTerminalImpl() {
    return {
      loadAddon: vi.fn(),
      open: vi.fn(),
      dispose: vi.fn(),
      onData: vi.fn(),
      write: vi.fn(),
      clear: vi.fn(),
      reset: vi.fn(),
      attachCustomKeyEventHandler: vi.fn(),
      hasSelection: vi.fn().mockReturnValue(false),
      cols: 80,
      rows: 24,
    };
  }),
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(function MockFitAddonImpl() {
    return {
      fit: vi.fn(),
      proposeDimensions: vi.fn().mockReturnValue({ cols: 80, rows: 24 }),
    };
  }),
}));

vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: vi.fn().mockImplementation(function MockWebLinksAddonImpl() {
    return {
      activate: vi.fn(),
    };
  }),
}));

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: vi.fn().mockImplementation(function MockWebglAddonImpl() {
    return {
      activate: vi.fn(),
    };
  }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Setup ResizeObserver mock
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
Object.defineProperty(window, 'ResizeObserver', {
  value: MockResizeObserver,
  writable: true,
  configurable: true,
});

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = { 'auth-token': 'test-token' };
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = { 'auth-token': 'test-token' };
    },
  };
})();
Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
  configurable: true,
});

// Minimal WebSocket mock
class MockWS {
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 3;
  send = vi.fn();
  close = vi.fn();
  onopen: ((e: Event) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  constructor(_url: string) {}
}
Object.defineProperty(window, 'WebSocket', {
  value: MockWS,
  writable: true,
  configurable: true,
});

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [],
};

describe('useTerminal', () => {
  let terminalDiv: HTMLDivElement;
  let terminalDivRef: { current: HTMLDivElement | null };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.clear();
    terminalDiv = document.createElement('div');
    document.body.appendChild(terminalDiv);
    terminalDivRef = { current: terminalDiv };
  });

  afterEach(() => {
    if (terminalDiv.parentNode) {
      document.body.removeChild(terminalDiv);
    }
  });

  describe('initial state', () => {
    it('isInitialized is false when no project provided', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.isInitialized).toBe(false);
    });

    it('isConnected is false initially', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.isConnected).toBe(false);
    });

    it('isConnecting is false initially', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.isConnecting).toBe(false);
    });

    it('terminal ref is defined', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.terminal).toBeDefined();
    });

    it('fitAddon ref is defined', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.fitAddon).toBeDefined();
    });

    it('ws ref is defined', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(result.current.ws).toBeDefined();
    });
  });

  describe('action functions', () => {
    const cases: Array<keyof ReturnType<typeof useTerminal>> = [
      'setupHandlers',
      'fit',
      'clear',
      'dispose',
      'connect',
      'disconnect',
      'sendInput',
      'sendResize',
    ];

    cases.forEach((fn) => {
      it(`exposes ${fn} as a function`, () => {
        const { result } = renderHook(() =>
          useTerminal({
            terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
            selectedProject: null,
            selectedSession: null,
            initialCommand: null,
          })
        );
        expect(typeof result.current[fn]).toBe('function');
      });
    });
  });

  describe('safe no-ops when not initialized', () => {
    it('sendInput does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.sendInput('ls\n');
        });
      }).not.toThrow();
    });

    it('sendResize does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.sendResize(80, 24);
        });
      }).not.toThrow();
    });

    it('clear does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.clear();
        });
      }).not.toThrow();
    });

    it('fit does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.fit();
        });
      }).not.toThrow();
    });

    it('dispose does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.dispose();
        });
      }).not.toThrow();
    });

    it('disconnect does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.disconnect();
        });
      }).not.toThrow();
    });

    it('setupHandlers does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.setupHandlers();
        });
      }).not.toThrow();
    });

    it('connect does not throw', () => {
      const { result } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => {
        act(() => {
          result.current.connect();
        });
      }).not.toThrow();
    });
  });

  describe('terminal initialization conditions', () => {
    it('does not create Terminal when project is null', async () => {
      const { Terminal } = await import('@xterm/xterm');
      vi.mocked(Terminal).mockClear();

      renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );

      expect(vi.mocked(Terminal)).not.toHaveBeenCalled();
    });

    it('does not create Terminal when isRestarting is true', async () => {
      const { Terminal } = await import('@xterm/xterm');
      vi.mocked(Terminal).mockClear();

      renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: mockProject,
          selectedSession: null,
          initialCommand: null,
          isRestarting: true,
        })
      );

      expect(vi.mocked(Terminal)).not.toHaveBeenCalled();
    });

    it('does not create Terminal when terminalRef.current is null', async () => {
      const { Terminal } = await import('@xterm/xterm');
      vi.mocked(Terminal).mockClear();
      const nullRef = { current: null };

      renderHook(() =>
        useTerminal({
          terminalRef: nullRef as React.RefObject<HTMLDivElement>,
          selectedProject: mockProject,
          selectedSession: null,
          initialCommand: null,
        })
      );

      expect(vi.mocked(Terminal)).not.toHaveBeenCalled();
    });

    it('creates Terminal when project is provided', async () => {
      const { Terminal } = await import('@xterm/xterm');
      vi.mocked(Terminal).mockClear();

      renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: mockProject,
          selectedSession: null,
          initialCommand: null,
        })
      );

      // Terminal constructor should have been called during the useEffect
      expect(vi.mocked(Terminal)).toHaveBeenCalled();
    });
  });

  describe('cleanup on unmount', () => {
    it('calls dispose on terminal when unmounting', async () => {
      vi.useFakeTimers();
      const { Terminal } = await import('@xterm/xterm');

      const terminalInstance = {
        loadAddon: vi.fn(),
        open: vi.fn(),
        dispose: vi.fn(),
        onData: vi.fn(),
        write: vi.fn(),
        clear: vi.fn(),
        attachCustomKeyEventHandler: vi.fn(),
        hasSelection: vi.fn().mockReturnValue(false),
        cols: 80,
        rows: 24,
      };
      vi.mocked(Terminal).mockImplementationOnce(function () {
        return terminalInstance as unknown as InstanceType<typeof Terminal>;
      });

      const { unmount } = renderHook(() =>
        useTerminal({
          terminalRef: terminalDivRef as React.RefObject<HTMLDivElement>,
          selectedProject: mockProject,
          selectedSession: null,
          initialCommand: null,
        })
      );

      act(() => {
        vi.runAllTimers();
      });

      unmount();
      expect(terminalInstance.dispose).toHaveBeenCalled();
      vi.useRealTimers();
    });

    it('does not throw when unmounting without initialization', () => {
      const nullRef = { current: null };
      const { unmount } = renderHook(() =>
        useTerminal({
          terminalRef: nullRef as React.RefObject<HTMLDivElement>,
          selectedProject: null,
          selectedSession: null,
          initialCommand: null,
        })
      );
      expect(() => unmount()).not.toThrow();
    });
  });
});
