import { useState, useCallback, useEffect } from 'react';

import useLocalStorage from '@/hooks/useLocalStorage';
import { createLogger } from '@/utils/logger';

import type { ClaudeSettings, CursorSettings, CodexSettings } from '@shared/models/core/settings';
import type { Dispatch, SetStateAction } from 'react';

const log = createLogger('useSettings');

// Extend Window interface for global openSettings function
declare global {
  interface Window {
    openSettings?: (tab?: string) => void;
  }
}

interface AllSettings {
  claude: ClaudeSettings;
  cursor: CursorSettings;
  codex: CodexSettings;
}

interface UseSettingsReturn {
  // Settings UI state
  showSettings: boolean;
  setShowSettings: (show: boolean) => void;
  settingsInitialTab: string;
  setSettingsInitialTab: (tab: string) => void;
  showQuickSettings: boolean;
  setShowQuickSettings: (show: boolean) => void;
  openSettings: (tab?: string) => void;

  // Application settings
  autoExpandTools: boolean;
  setAutoExpandTools: (expand: boolean) => void;
  expandKnowledge: boolean;
  setExpandKnowledge: (expand: boolean) => void;
  showRawParameters: boolean;
  setShowRawParameters: (show: boolean) => void;
  showBashOutput: boolean;
  setShowBashOutput: (show: boolean) => void;
  showThinking: boolean;
  setShowThinking: (show: boolean) => void;
  autoScrollToBottom: boolean;
  setAutoScrollToBottom: (scroll: boolean) => void;
  sendByCtrlEnter: boolean;
  setSendByCtrlEnter: (send: boolean) => void;
  inputAutoHide: boolean;
  setInputAutoHide: (hide: boolean) => void;
  sidebarVisible: boolean;
  setSidebarVisible: (visible: boolean) => void;
  sidebarWidth: number;
  setSidebarWidth: (width: number) => void;
  enableNotifications: boolean;
  setEnableNotifications: (enable: boolean) => void;
  isSplitEnabled: boolean;
  setIsSplitEnabled: (enabled: boolean) => void;

  // UI state
  showGlobalSearch: boolean;
  setShowGlobalSearch: Dispatch<SetStateAction<boolean>>;
  isResizing: boolean;
  setIsResizing: (resizing: boolean) => void;

  // Sidebar resize
  handleResizeStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleResizeEnd: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleResizeDoubleClick: () => void;
  SIDEBAR_MIN_WIDTH: number;
  SIDEBAR_MAX_WIDTH: number;
  SIDEBAR_DEFAULT_WIDTH: number;
}

/**
 * Custom hook for managing application settings
 * Handles all localStorage-backed settings and settings UI state
 */
export const useSettings = (): UseSettingsReturn => {
  // Settings UI state
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<string>('agents');
  const [showQuickSettings, setShowQuickSettings] = useState<boolean>(false);

  // Application settings with localStorage persistence
  const [autoExpandTools, setAutoExpandTools] = useLocalStorage<boolean>('autoExpandTools', false);
  const [expandKnowledge, setExpandKnowledge] = useLocalStorage<boolean>('expandKnowledge', false);
  const [showRawParameters, setShowRawParameters] = useLocalStorage<boolean>(
    'showRawParameters',
    false
  );
  const [showBashOutput, setShowBashOutput] = useLocalStorage<boolean>('showBashOutput', false);
  const [showThinking, setShowThinking] = useLocalStorage<boolean>('showThinking', true);
  const [autoScrollToBottom, setAutoScrollToBottom] = useLocalStorage<boolean>(
    'autoScrollToBottom',
    true
  );
  const [sendByCtrlEnter, setSendByCtrlEnter] = useLocalStorage<boolean>('sendByCtrlEnter', false);
  const [inputAutoHide, setInputAutoHide] = useLocalStorage<boolean>('ccui-input-autohide', false);
  const [sidebarVisible, setSidebarVisible] = useLocalStorage<boolean>('sidebarVisible', true);
  const [sidebarWidth, setSidebarWidth] = useLocalStorage<number>('sidebarWidth', 320);
  const [enableNotifications, setEnableNotifications] = useLocalStorage<boolean>(
    'enableNotifications',
    true
  );
  const [isSplitEnabled, setIsSplitEnabled] = useLocalStorage<boolean>('splitViewEnabled', false);

  // UI state (not persisted)
  const [showGlobalSearch, setShowGlobalSearch] = useState<boolean>(false);
  const [isResizing, setIsResizing] = useState<boolean>(false);

  // Expose openSettings function globally for component access
  const openSettings = useCallback((tab: string = 'tools') => {
    setSettingsInitialTab(tab);
    setShowSettings(true);
  }, []);

  // Expose globally
  useEffect(() => {
    window.openSettings = openSettings;
  }, [openSettings]);

  // Sidebar resize handlers
  const SIDEBAR_MIN_WIDTH = 200;
  const SIDEBAR_MAX_WIDTH = 600;
  const SIDEBAR_DEFAULT_WIDTH = 320;

  const handleResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const handleResizeMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizing) return;
      const newWidth = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, e.clientX));
      setSidebarWidth(newWidth);
    },
    [isResizing, setSidebarWidth]
  );

  const handleResizeEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizing) return;
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      setIsResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    },
    [isResizing]
  );

  const handleResizeDoubleClick = useCallback(() => {
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
  }, [setSidebarWidth]);

  return {
    // Settings UI state
    showSettings,
    setShowSettings,
    settingsInitialTab,
    setSettingsInitialTab,
    showQuickSettings,
    setShowQuickSettings,
    openSettings,

    // Application settings
    autoExpandTools,
    setAutoExpandTools,
    expandKnowledge,
    setExpandKnowledge,
    showRawParameters,
    setShowRawParameters,
    showBashOutput,
    setShowBashOutput,
    showThinking,
    setShowThinking,
    autoScrollToBottom,
    setAutoScrollToBottom,
    sendByCtrlEnter,
    setSendByCtrlEnter,
    inputAutoHide,
    setInputAutoHide,
    sidebarVisible,
    setSidebarVisible,
    sidebarWidth,
    setSidebarWidth,
    enableNotifications,
    setEnableNotifications,
    isSplitEnabled,
    setIsSplitEnabled,

    // UI state
    showGlobalSearch,
    setShowGlobalSearch,
    isResizing,
    setIsResizing,

    // Sidebar resize
    handleResizeStart,
    handleResizeMove,
    handleResizeEnd,
    handleResizeDoubleClick,
    SIDEBAR_MIN_WIDTH,
    SIDEBAR_MAX_WIDTH,
    SIDEBAR_DEFAULT_WIDTH,
  };
};

interface UseSettingsPersistenceReturn {
  loadSettings: () => Promise<AllSettings>;
  saveSettings: (
    claudeData: ClaudeSettings,
    cursorData: CursorSettings,
    codexData: CodexSettings
  ) => boolean;
  isSaving: boolean;
  saveStatus: 'success' | 'error' | null;
  clearSaveStatus: () => void;
}

/**
 * Custom hook for managing settings persistence to localStorage
 * Handles Claude, Cursor, and Codex permission settings
 */
export function useSettingsPersistence(): UseSettingsPersistenceReturn {
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<'success' | 'error' | null>(null);

  // Load settings from localStorage
  const loadSettings = useCallback(async (): Promise<AllSettings> => {
    try {
      // Load Claude settings
      const savedClaudeSettings = localStorage.getItem('claude-settings');
      const claudeSettings: ClaudeSettings = savedClaudeSettings
        ? JSON.parse(savedClaudeSettings)
        : {
            allowedTools: [],
            disallowedTools: [],
            skipPermissions: false,
            projectSortOrder: 'name',
          };

      // Load Cursor settings
      const savedCursorSettings = localStorage.getItem('cursor-tools-settings');
      const cursorSettings: CursorSettings = savedCursorSettings
        ? JSON.parse(savedCursorSettings)
        : {
            allowedCommands: [],
            disallowedCommands: [],
            skipPermissions: false,
          };

      // Load Codex settings
      const savedCodexSettings = localStorage.getItem('codex-settings');
      const codexSettings: CodexSettings = savedCodexSettings
        ? JSON.parse(savedCodexSettings)
        : {
            permissionMode: 'default',
          };

      return {
        claude: claudeSettings,
        cursor: cursorSettings,
        codex: codexSettings,
      };
    } catch (error) {
      log.error('failed to load settings', { err: error });
      // Return default settings on error
      return {
        claude: {
          allowedTools: [],
          disallowedTools: [],
          skipPermissions: false,
        },
        cursor: {
          allowedCommands: [],
          disallowedCommands: [],
          skipPermissions: false,
        },
        codex: {
          permissionMode: 'normal',
        },
      };
    }
  }, []);

  // Save settings to localStorage
  const saveSettings = useCallback(
    (claudeData: ClaudeSettings, cursorData: CursorSettings, codexData: CodexSettings): boolean => {
      setIsSaving(true);
      setSaveStatus(null);

      try {
        // Prepare Claude settings
        const claudeSettings: ClaudeSettings = {
          ...claudeData,
          lastUpdated: new Date().toISOString(),
        };

        // Prepare Cursor settings
        const cursorSettings: CursorSettings = {
          ...cursorData,
          lastUpdated: new Date().toISOString(),
        };

        // Prepare Codex settings
        const codexSettings: CodexSettings = {
          ...codexData,
          lastUpdated: new Date().toISOString(),
        };

        // Save to localStorage
        localStorage.setItem('claude-settings', JSON.stringify(claudeSettings));
        localStorage.setItem('cursor-tools-settings', JSON.stringify(cursorSettings));
        localStorage.setItem('codex-settings', JSON.stringify(codexSettings));

        setSaveStatus('success');
        return true;
      } catch (error) {
        log.error('failed to save settings', { err: error });
        setSaveStatus('error');
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    []
  );

  // Clear save status
  const clearSaveStatus = useCallback(() => {
    setSaveStatus(null);
  }, []);

  return {
    loadSettings,
    saveSettings,
    isSaving,
    saveStatus,
    clearSaveStatus,
  };
}
