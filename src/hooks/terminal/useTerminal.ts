import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import { useRef, useState, useEffect, useCallback } from 'react';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { MutableRefObject, RefObject } from 'react';

interface TerminalTheme {
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selection: string;
  selectionForeground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
  extendedAnsi: string[];
}

interface UseTerminalProps {
  terminalRef: RefObject<HTMLDivElement>;
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  initialCommand: string | null;
  isPlainShell?: boolean;
  isRestarting?: boolean;
  onProcessComplete?: (exitCode: number) => void;
}

interface UseTerminalReturn {
  // Terminal refs
  terminal: MutableRefObject<Terminal | null>;
  fitAddon: MutableRefObject<FitAddon | null>;

  // Terminal state
  isInitialized: boolean;

  // Terminal actions
  setupHandlers: () => void;
  fit: () => void;
  clear: () => void;
  dispose: () => void;

  // Connection state
  ws: MutableRefObject<WebSocket | null>;
  isConnected: boolean;
  isConnecting: boolean;

  // Connection actions
  connect: () => void;
  disconnect: () => void;
  sendInput: (data: string) => void;
  sendResize: (cols: number, rows: number) => void;
}

interface TerminalWsMessage {
  type: string;
  data?: string;
  projectPath?: string;
  sessionId?: string | null;
  hasSession?: boolean;
  provider?: string;
  cols?: number;
  rows?: number;
  initialCommand: string | null;
  isPlainShell?: boolean;
  url?: string;
}

/**
 * Consolidated terminal hook for setup, connection, and lifecycle management
 * Merged from useTerminalSetup and useTerminalConnection
 */
export function useTerminal({
  terminalRef,
  selectedProject,
  selectedSession,
  initialCommand,
  isPlainShell,
  isRestarting,
  onProcessComplete,
}: UseTerminalProps): UseTerminalReturn {
  const selectedProjectPath = selectedProject?.path ?? null;

  // Terminal state
  const terminal = useRef<Terminal | null>(null);
  const fitAddon = useRef<FitAddon | null>(null);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);

  // Connection state
  const ws = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);

  // Use refs to avoid stale closures in WebSocket handlers
  const selectedProjectRef = useRef<ProjectViewModel | null>(selectedProject);
  const selectedSessionRef = useRef<SessionListItem | null | undefined>(selectedSession);
  const initialCommandRef = useRef<string | null>(initialCommand);
  const isPlainShellRef = useRef<boolean | undefined>(isPlainShell);
  const onProcessCompleteRef = useRef<((exitCode: number) => void) | undefined>(onProcessComplete);

  // Update refs when props change
  useEffect(() => {
    selectedProjectRef.current = selectedProject;
    selectedSessionRef.current = selectedSession;
    initialCommandRef.current = initialCommand;
    isPlainShellRef.current = isPlainShell;
    onProcessCompleteRef.current = onProcessComplete;
  });

  // Terminal configuration
  const terminalTheme: TerminalTheme = {
    background: '#1e1e1e',
    foreground: '#d4d4d4',
    cursor: '#ffffff',
    cursorAccent: '#1e1e1e',
    selection: '#264f78',
    selectionForeground: '#ffffff',
    black: '#000000',
    red: '#cd3131',
    green: '#0dbc79',
    yellow: '#e5e510',
    blue: '#2472c8',
    magenta: '#bc3fbc',
    cyan: '#11a8cd',
    white: '#e5e5e5',
    brightBlack: '#666666',
    brightRed: '#f14c4c',
    brightGreen: '#23d18b',
    brightYellow: '#f5f543',
    brightBlue: '#3b8eea',
    brightMagenta: '#d670d6',
    brightCyan: '#29b8db',
    brightWhite: '#ffffff',
    extendedAnsi: [
      '#000000',
      '#800000',
      '#008000',
      '#808000',
      '#000080',
      '#800080',
      '#008080',
      '#c0c0c0',
      '#808080',
      '#ff0000',
      '#00ff00',
      '#ffff00',
      '#0000ff',
      '#ff00ff',
      '#00ffff',
      '#ffffff',
    ],
  };

  const terminalConfig = useRef({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: 'Menlo, Monaco, "Courier New", monospace',
    allowProposedApi: true,
    allowTransparency: false,
    convertEol: true,
    scrollback: 10000,
    tabStopWidth: 4,
    windowsMode: false,
    macOptionIsMeta: true,
    macOptionClickForcesSelection: true,
    theme: terminalTheme,
  }).current;

  // Initialize terminal and addons
  useEffect(() => {
    if (!terminalRef.current || !selectedProjectPath || isRestarting || terminal.current) {
      return;
    }

    // Create terminal instance
    terminal.current = new Terminal(terminalConfig);

    // Create and load addons
    fitAddon.current = new FitAddon();
    const _webglAddon = new WebglAddon();
    const webLinksAddon = new WebLinksAddon();

    terminal.current.loadAddon(fitAddon.current);
    terminal.current.loadAddon(webLinksAddon);

    // Try to load WebGL addon (fallback to canvas if unavailable)
    try {
      terminal.current.loadAddon(_webglAddon);
    } catch (_error) {
      console.warn('[Shell] WebGL renderer unavailable, using Canvas fallback');
    }

    // Open terminal in DOM
    terminal.current.open(terminalRef.current);

    // Initial fit
    setTimeout(() => {
      if (fitAddon.current) {
        fitAddon.current.fit();
      }
    }, 100);

    setIsInitialized(true);

    // Set up resize observer for responsive terminal
    const resizeObserver = new ResizeObserver(() => {
      if (fitAddon.current && terminal.current) {
        setTimeout(() => {
          if (fitAddon.current) {
            fitAddon.current.fit();
          }
        }, 50);
      }
    });

    if (terminalRef.current) {
      resizeObserver.observe(terminalRef.current);
    }

    // Cleanup function
    return () => {
      resizeObserver.disconnect();

      if (terminal.current) {
        terminal.current.dispose();
        terminal.current = null;
      }

      fitAddon.current = null;
      setIsInitialized(false);
    };
  }, [isRestarting, selectedProjectPath, terminalConfig, terminalRef]);

  // === Connection Management ===
  const sendMessage = useCallback((message: TerminalWsMessage) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(message));
    }
  }, []);

  const sendInput = useCallback(
    (data: string) => {
      sendMessage({
        type: 'input',
        data: data,
        initialCommand: null,
      });
    },
    [sendMessage]
  );

  const sendResize = useCallback(
    (cols: number, rows: number) => {
      sendMessage({
        type: 'resize',
        cols,
        rows,
        initialCommand: null,
      });
    },
    [sendMessage]
  );

  const connectWebSocket = useCallback(async () => {
    if (isConnecting || isConnected) return;

    try {
      const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
      let wsUrl: string;

      if (isPlatform) {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/shell`;
      } else {
        const token = localStorage.getItem('auth-token');
        if (!token) {
          console.error('No authentication token found for Shell WebSocket connection');
          return;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/shell?token=${encodeURIComponent(token)}`;
      }

      ws.current = new WebSocket(wsUrl);

      ws.current.onopen = () => {
        setIsConnected(true);
        setIsConnecting(false);

        setTimeout(() => {
          if (fitAddon.current && terminal.current && ws.current) {
            fitAddon.current.fit();

            const initMessage: TerminalWsMessage = {
              type: 'init',
              projectPath: selectedProjectRef.current?.path,
              sessionId: isPlainShellRef.current ? null : selectedSessionRef.current?.id,
              hasSession: isPlainShellRef.current ? false : !!selectedSessionRef.current,
              provider: isPlainShellRef.current
                ? 'plain-shell'
                : selectedSessionRef.current?.provider || 'claude',
              cols: terminal.current.cols,
              rows: terminal.current.rows,
              initialCommand: initialCommandRef.current,
              isPlainShell: isPlainShellRef.current,
            };

            ws.current.send(JSON.stringify(initMessage));
          }
        }, 100);
      };

      ws.current.onmessage = (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data) as TerminalWsMessage;

          if (data.type === 'output' && data.data) {
            const output = data.data;

            if (isPlainShellRef.current && onProcessCompleteRef.current) {
              // Strip ANSI escape sequences to extract plain text for exit code detection
              // ESC sequence for color codes: ESC [ ... m  where ESC is \x1b
              const ESC = String.fromCharCode(0x1b);
              const cleanOutput = output.replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '');
              if (cleanOutput.includes('Process exited with code 0')) {
                onProcessCompleteRef.current(0);
              } else {
                const match = cleanOutput.match(/Process exited with code (\d+)/);
                if (match) {
                  const exitCode = parseInt(match[1]);
                  if (exitCode !== 0) {
                    onProcessCompleteRef.current(exitCode);
                  }
                }
              }
            }

            if (terminal.current) {
              terminal.current.write(output);
            }
          } else if (data.type === 'url_open' && data.url) {
            window.open(data.url, '_blank');
          }
        } catch (error) {
          console.error('[Shell] Error handling WebSocket message:', error, event.data);
        }
      };

      ws.current.onclose = (_event: CloseEvent) => {
        setIsConnected(false);
        setIsConnecting(false);

        if (terminal.current) {
          terminal.current.clear();
          terminal.current.write('\x1b[2J\x1b[H');
        }
      };

      ws.current.onerror = (_error: Event) => {
        setIsConnected(false);
        setIsConnecting(false);
      };
    } catch (_error) {
      setIsConnected(false);
      setIsConnecting(false);
    }
  }, [isConnecting, isConnected]);

  const connect = useCallback(() => {
    if (isConnected || isConnecting) return;
    setIsConnecting(true);
    connectWebSocket();
  }, [isConnected, isConnecting, connectWebSocket]);

  const disconnect = useCallback(() => {
    if (ws.current) {
      ws.current.close();
      ws.current = null;
    }

    if (terminal.current) {
      terminal.current.clear();
      terminal.current.write('\x1b[2J\x1b[H');
    }

    setIsConnected(false);
    setIsConnecting(false);
  }, []);

  // === Terminal Setup Helpers ===

  // Ensure the WebSocket connection is closed on unmount to prevent leaks
  useEffect(() => {
    return () => {
      if (ws.current) {
        ws.current.close();
        ws.current = null;
      }
    };
  }, []);

  const setupHandlers = useCallback(() => {
    if (!terminal.current) return;

    // Prevent xterm's native paste handling to avoid double-paste on Cmd+V.
    // When the user presses Cmd+V:
    //   Path 1: keydown → attachCustomKeyEventHandler → clipboard.readText() → sendInput()
    //   Path 2: browser paste event → xterm built-in paste listeners → onData() → sendInput()
    // xterm 6.x registers paste handlers on BOTH the textarea AND the element (bubble phase).
    // Using stopImmediatePropagation() in capture phase prevents the event from reaching
    // any of xterm's listeners. preventDefault() alone is NOT sufficient because xterm's
    // handlers manually read clipboardData rather than relying on default browser behavior.
    const terminalElement = terminal.current.element;
    if (terminalElement) {
      terminalElement.addEventListener(
        'paste',
        (event) => {
          event.stopImmediatePropagation();
          event.preventDefault();
        },
        true // capture phase fires before xterm's bubble-phase listeners
      );
    }

    // Attach custom key event handlers for clipboard operations.
    // Note: attachCustomKeyEventHandler fires for BOTH keydown and keyup events,
    // so we filter to keydown only to avoid Path 1 firing twice.
    terminal.current.attachCustomKeyEventHandler((event: KeyboardEvent) => {
      if (event.type !== 'keydown') return true;

      // Handle copy (Ctrl/Cmd + C when text is selected)
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key === 'c' &&
        terminal.current?.hasSelection()
      ) {
        document.execCommand('copy');
        return false;
      }

      // Handle paste (Ctrl/Cmd + V)
      if ((event.ctrlKey || event.metaKey) && event.key === 'v') {
        navigator.clipboard
          .readText()
          .then((text) => {
            sendInput(text);
          })
          .catch(() => {});
        return false;
      }

      return true;
    });

    // Handle terminal data input
    terminal.current.onData((data: string) => {
      sendInput(data);
    });
  }, [sendInput]);

  const fit = useCallback(() => {
    if (fitAddon.current) {
      fitAddon.current.fit();
      if (terminal.current) {
        sendResize(terminal.current.cols, terminal.current.rows);
      }
    }
  }, [sendResize]);

  const clear = useCallback(() => {
    if (terminal.current) {
      terminal.current.clear();
      terminal.current.write('\x1b[2J\x1b[H');
    }
  }, []);

  const dispose = useCallback(() => {
    if (terminal.current) {
      terminal.current.dispose();
      terminal.current = null;
    }
    fitAddon.current = null;
    setIsInitialized(false);
  }, []);

  return {
    // Terminal refs
    terminal,
    fitAddon,

    // Terminal state
    isInitialized,

    // Terminal actions
    setupHandlers,
    fit,
    clear,
    dispose,

    // Connection state
    ws,
    isConnected,
    isConnecting,

    // Connection actions
    connect,
    disconnect,
    sendInput,
    sendResize,
  };
}

// Backward compatibility exports
export function useTerminalSetup(props: UseTerminalProps) {
  const result = useTerminal(props);
  return {
    terminal: result.terminal,
    fitAddon: result.fitAddon,
    isInitialized: result.isInitialized,
    setupHandlers: result.setupHandlers,
    fit: result.fit,
    clear: result.clear,
    dispose: result.dispose,
  };
}

export function useTerminalConnection(props: UseTerminalProps) {
  const result = useTerminal(props);
  return {
    ws: result.ws,
    isConnected: result.isConnected,
    isConnecting: result.isConnecting,
    connect: result.connect,
    disconnect: result.disconnect,
    sendInput: result.sendInput,
    sendResize: result.sendResize,
  };
}
