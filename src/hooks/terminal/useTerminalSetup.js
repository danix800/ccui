import { useRef, useState, useEffect } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { WebLinksAddon } from '@xterm/addon-web-links';

/**
 * Custom hook for managing xterm Terminal initialization, addons, and lifecycle
 * Extracted from Shell.jsx to reduce component complexity
 */
export function useTerminalSetup({
  terminalRef,
  selectedProject,
  isRestarting
}) {
  const terminal = useRef(null);
  const fitAddon = useRef(null);
  const [isInitialized, setIsInitialized] = useState(false);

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

  const setupHandlers = (sendInput, sendResize) => {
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
          if (sendInput) {
            sendInput(text);
          }
        }).catch(() => {});
        return false;
      }

      return true;
    });

    // Handle terminal data input
    terminal.current.onData((data) => {
      if (sendInput) {
        sendInput(data);
      }
    });
  };

  const fit = (sendResize) => {
    if (fitAddon.current) {
      fitAddon.current.fit();
      if (terminal.current && sendResize) {
        sendResize(terminal.current.cols, terminal.current.rows);
      }
    }
  };

  const clear = () => {
    if (terminal.current) {
      terminal.current.clear();
      terminal.current.write('\x1b[2J\x1b[H');
    }
  };

  const dispose = () => {
    if (terminal.current) {
      terminal.current.dispose();
      terminal.current = null;
    }
    fitAddon.current = null;
    setIsInitialized(false);
  };

  return {
    terminal,
    fitAddon,
    isInitialized,
    setupHandlers,
    fit,
    clear,
    dispose
  };
}