/**
 * useTerminalState.ts - Custom hook for floating terminal state management
 */

import { useState, useEffect } from 'react';

import type { Dispatch, SetStateAction } from 'react';

type TerminalMode = 'shell' | 'cli';

interface UseTerminalStateReturn {
  showFloatingTerminal: boolean;
  setShowFloatingTerminal: Dispatch<SetStateAction<boolean>>;
  floatingTerminalMode: TerminalMode;
  setFloatingTerminalMode: Dispatch<SetStateAction<TerminalMode>>;
}

export function useTerminalState(): UseTerminalStateReturn {
  // Floating Terminal state
  const [showFloatingTerminal, setShowFloatingTerminal] = useState<boolean>(() => {
    const saved = localStorage.getItem('floatingTerminalVisible');
    return saved === 'true';
  });

  const [floatingTerminalMode, setFloatingTerminalMode] = useState<TerminalMode>(() => {
    const saved = localStorage.getItem('floatingTerminalMode');
    return (saved as TerminalMode) || 'shell'; // 'shell' or 'cli'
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
    setFloatingTerminalMode,
  };
}
