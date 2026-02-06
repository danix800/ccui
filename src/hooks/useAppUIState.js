import { useState, useCallback } from 'react';

/**
 * Hook for managing App component's local UI state
 * Handles tab state, sidebar state, input focus, and external selection state
 */
export function useAppUIState() {
  // Local state
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' or 'files'
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);

  // External Message Update Trigger: Incremented when external CLI modifies current session's JSONL
  // Triggers ChatInterface to reload messages without switching sessions
  const [externalMessageUpdate, setExternalMessageUpdate] = useState(0);

  // External selection state for split view: routes sidebar clicks to focused panel
  const [externalProjectSelect, setExternalProjectSelect] = useState(null);
  const [externalSessionSelect, setExternalSessionSelect] = useState(null);

  // Clear external selection after it's been handled by SplitSessionView
  const clearExternalSelection = useCallback(() => {
    setExternalProjectSelect(null);
    setExternalSessionSelect(null);
  }, []);

  return {
    // Tab and UI state
    activeTab,
    setActiveTab,
    sidebarOpen,
    setSidebarOpen,
    isInputFocused,
    setIsInputFocused,

    // External message updates
    externalMessageUpdate,
    setExternalMessageUpdate,

    // External selection state
    externalProjectSelect,
    setExternalProjectSelect,
    externalSessionSelect,
    setExternalSessionSelect,
    clearExternalSelection
  };
}