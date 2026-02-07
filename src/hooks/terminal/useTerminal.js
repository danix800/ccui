import { useRef, useState, useEffect, useCallback } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { WebLinksAddon } from '@xterm/addon-web-links';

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
  onProcessComplete
}) {
  // Terminal state
  const terminal = useRef(null);
  const fitAddon = useRef(null);
  const [isInitialized, setIsInitialized] = useState(false);

  // Connection state
  const ws = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  // Use refs to avoid stale closures in WebSocket handlers
  const selectedProjectRef = useRef(selectedProject);
  const selectedSessionRef = useRef(selectedSession);
  const initialCommandRef = useRef(initialCommand);
  const isPlainShellRef = useRef(isPlainShell);
  const onProcessCompleteRef = useRef(onProcessComplete);

  // Update refs when props change
  useEffect(() => {
    selectedProjectRef.current = selectedProject;
    selectedSessionRef.current = selectedSession;
    initialCommandRef.current = initialCommand;
    isPlainShellRef.current = isPlainShell;
    onProcessCompleteRef.current = onProcessComplete;
  });

  // Terminal theme configuration
  const terminalTheme = {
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
      '#000000', '#800000', '#008000', '#808000',
      '#000080', '#800080', '#008080', '#c0c0c0',
      '#808080', '#ff0000', '#00ff00', '#ffff00',
      '#0000ff', '#ff00ff', '#00ffff', '#ffffff'
    ]
  };

  // Terminal configuration
  const terminalConfig = {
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
    theme: terminalTheme
  };

  // Initialize terminal and addons
  useEffect(() => {
    if (!terminalRef.current || !selectedProject || isRestarting || terminal.current) {
      return;
    }

    // Create terminal instance
    terminal.current = new Terminal(terminalConfig);

    // Create and load addons
    fitAddon.current = new FitAddon();
    const webglAddon = new WebglAddon();
    const webLinksAddon = new WebLinksAddon();

    terminal.current.loadAddon(fitAddon.current);
    terminal.current.loadAddon(webLinksAddon);

    // Try to load WebGL addon (fallback to canvas if unavailable)
    try {
      terminal.current.loadAddon(webglAddon);
    } catch (error) {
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
          fitAddon.current.fit();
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
  }, [selectedProject?.path || selectedProject?.fullPath, isRestarting]);

  // === Connection Management ===
  const sendMessage = useCallback((message) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(message));
    }
  }, []);

  const sendInput = useCallback((data) => {
    sendMessage({
      type: 'input',
      data: data
    });
  }, [sendMessage]);

  const sendResize = useCallback((cols, rows) => {
    sendMessage({
      type: 'resize',
      cols,
      rows
    });
  }, [sendMessage]);

  const connectWebSocket = useCallback(async () => {
    if (isConnecting || isConnected) return;

    try {
      const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
      let wsUrl;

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
          if (fitAddon.current && terminal.current) {
            fitAddon.current.fit();

            ws.current.send(JSON.stringify({
              type: 'init',
              projectPath: selectedProjectRef.current.fullPath || selectedProjectRef.current.path,
              sessionId: isPlainShellRef.current ? null : selectedSessionRef.current?.id,
              hasSession: isPlainShellRef.current ? false : !!selectedSessionRef.current,
              provider: isPlainShellRef.current ? 'plain-shell' : (selectedSessionRef.current?.__provider || 'claude'),
              cols: terminal.current.cols,
              rows: terminal.current.rows,
              initialCommand: initialCommandRef.current,
              isPlainShell: isPlainShellRef.current
            }));
          }
        }, 100);
      };

      ws.current.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          if (data.type === 'output') {
            let output = data.data;

            if (isPlainShellRef.current && onProcessCompleteRef.current) {
              const cleanOutput = output.replace(/\x1b\[[0-9;]*m/g, '');
              if (cleanOutput.includes('Process exited with code 0')) {
                onProcessCompleteRef.current(0);
              } else if (cleanOutput.match(/Process exited with code (\d+)/)) {
                const exitCode = parseInt(cleanOutput.match(/Process exited with code (\d+)/)[1]);
                if (exitCode !== 0) {
                  onProcessCompleteRef.current(exitCode);
                }
              }
            }

            if (terminal.current) {
              terminal.current.write(output);
            }
          } else if (data.type === 'url_open') {
            window.open(data.url, '_blank');
          }
        } catch (error) {
          console.error('[Shell] Error handling WebSocket message:', error, event.data);
        }
      };

      ws.current.onclose = (event) => {
        setIsConnected(false);
        setIsConnecting(false);

        if (terminal.current) {
          terminal.current.clear();
          terminal.current.write('\x1b[2J\x1b[H');
        }
      };

      ws.current.onerror = (error) => {
        setIsConnected(false);
        setIsConnecting(false);
      };
    } catch (error) {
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
  const setupHandlers = useCallback(() => {
    if (!terminal.current) return;

    // Attach custom key event handlers for clipboard operations
    terminal.current.attachCustomKeyEventHandler((event) => {
      // Handle copy (Ctrl/Cmd + C when text is selected)
      if ((event.ctrlKey || event.metaKey) && event.key === 'c' && terminal.current.hasSelection()) {
        document.execCommand('copy');
        return false;
      }

      // Handle paste (Ctrl/Cmd + V)
      if ((event.ctrlKey || event.metaKey) && event.key === 'v') {
        navigator.clipboard.readText().then(text => {
          sendInput(text);
        }).catch(() => {});
        return false;
      }

      return true;
    });

    // Handle terminal data input
    terminal.current.onData((data) => {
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
    sendResize
  };
}

// Backward compatibility exports
export function useTerminalSetup(props) {
  const result = useTerminal(props);
  return {
    terminal: result.terminal,
    fitAddon: result.fitAddon,
    isInitialized: result.isInitialized,
    setupHandlers: result.setupHandlers,
    fit: result.fit,
    clear: result.clear,
    dispose: result.dispose
  };
}

export function useTerminalConnection(props) {
  const result = useTerminal(props);
  return {
    ws: result.ws,
    isConnected: result.isConnected,
    isConnecting: result.isConnecting,
    connect: result.connect,
    disconnect: result.disconnect,
    sendInput: result.sendInput,
    sendResize: result.sendResize
  };
}
