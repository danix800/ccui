/**
 * useTerminalState.js - Custom hook for floating terminal state management
 */

import { useState, useEffect } from 'react';

export function useTerminalState() {
  // Floating Terminal state
  const [showFloatingTerminal, setShowFloatingTerminal] = useState(() => {
    const saved = localStorage.getItem('floatingTerminalVisible');
    return saved === 'true';
  });

  const [floatingTerminalMode, setFloatingTerminalMode] = useState(() => {
    const saved = localStorage.getItem('floatingTerminalMode');
    return saved || 'shell'; // 'shell' or 'cli'
  });

  // Save floating terminal visibility to localStorage
  useEffect(() => {
    localStorage.setItem('floatingTerminalVisible', showFloatingTerminal.toString());
  }, [showFloatingTerminal]);

  useEffect(() => {
    localStorage.setItem('floatingTerminalMode', floatingTerminalMode);
  }, [floatingTerminalMode]);

  return {
    showFloatingTerminal,
    setShowFloatingTerminal,
    floatingTerminalMode,
    setFloatingTerminalMode
  };
}