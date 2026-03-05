import { useState, useCallback } from 'react';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { SetStateAction, Dispatch } from 'react';

interface AppUIStateReturn {
  // Tab and UI state
  activeTab: string;
  setActiveTab: (tab: string) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  isInputFocused: boolean;
  setIsInputFocused: (focused: boolean) => void;

  // External message updates
  externalMessageUpdate: number;
  setExternalMessageUpdate: Dispatch<SetStateAction<number>>;

  // External selection state
  externalProjectSelect: ProjectViewModel | null;
  setExternalProjectSelect: (project: ProjectViewModel | null) => void;
  externalSessionSelect: SessionListItem | null;
  setExternalSessionSelect: (session: SessionListItem | null) => void;
  clearExternalSelection: () => void;
}

/**
 * Hook for managing App component's local UI state
 * Handles tab state, sidebar state, input focus, and external selection state
 */
export function useAppUIState(): AppUIStateReturn {
  // Local state
  const [activeTab, setActiveTab] = useState<string>('chat'); // 'chat' or 'files'
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);

  // External Message Update Trigger: Incremented when external CLI modifies current session's JSONL
  // Triggers ChatInterface to reload messages without switching sessions
  const [externalMessageUpdate, setExternalMessageUpdate] = useState<number>(0);

  // External selection state for split view: routes sidebar clicks to focused panel
  const [externalProjectSelect, setExternalProjectSelect] = useState<ProjectViewModel | null>(null);
  const [externalSessionSelect, setExternalSessionSelect] = useState<SessionListItem | null>(null);

  // Clear external selection after it's been handled by SplitSessionView
  const clearExternalSelection = useCallback((): void => {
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
    clearExternalSelection,
  };
}
