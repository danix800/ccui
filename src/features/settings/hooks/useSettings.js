import { useState, useCallback, useEffect } from 'react';
import useLocalStorage from '../../../hooks/useLocalStorage';

/**
 * Custom hook for managing application settings
 * Handles all localStorage-backed settings and settings UI state
 */
export const useSettings = () => {
  // Settings UI state
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('agents');
  const [showQuickSettings, setShowQuickSettings] = useState(false);

  // Application settings with localStorage persistence
  const [autoExpandTools, setAutoExpandTools] = useLocalStorage('autoExpandTools', false);
  const [showRawParameters, setShowRawParameters] = useLocalStorage('showRawParameters', false);
  const [showThinking, setShowThinking] = useLocalStorage('showThinking', true);
  const [autoScrollToBottom, setAutoScrollToBottom] = useLocalStorage('autoScrollToBottom', true);
  const [sendByCtrlEnter, setSendByCtrlEnter] = useLocalStorage('sendByCtrlEnter', false);
  const [sidebarVisible, setSidebarVisible] = useLocalStorage('sidebarVisible', true);
  const [sidebarWidth, setSidebarWidth] = useLocalStorage('sidebarWidth', 320);
  const [enableNotifications, setEnableNotifications] = useLocalStorage('enableNotifications', true);
  const [isSplitEnabled, setIsSplitEnabled] = useLocalStorage('splitViewEnabled', false);

  // UI state (not persisted)
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  // Expose openSettings function globally for component access
  const openSettings = useCallback((tab = 'tools') => {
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

  const handleResizeStart = useCallback((e) => {
    e.preventDefault();
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const handleResizeMove = useCallback((e) => {
    if (!isResizing) return;
    const newWidth = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, e.clientX));
    setSidebarWidth(newWidth);
  }, [isResizing, setSidebarWidth]);

  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  const handleResizeDoubleClick = useCallback(() => {
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
  }, [setSidebarWidth]);

  // Add/remove mouse event listeners for resize
  useEffect(() => {
    if (isResizing) {
      window.addEventListener('mousemove', handleResizeMove);
      window.addEventListener('mouseup', handleResizeEnd);
      return () => {
        window.removeEventListener('mousemove', handleResizeMove);
        window.removeEventListener('mouseup', handleResizeEnd);
      };
    }
  }, [isResizing, handleResizeMove, handleResizeEnd]);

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
    showRawParameters,
    setShowRawParameters,
    showThinking,
    setShowThinking,
    autoScrollToBottom,
    setAutoScrollToBottom,
    sendByCtrlEnter,
    setSendByCtrlEnter,
    sidebarVisible,
    setSidebarVisible,
    sidebarWidth,
    setSidebarWidth,
    enableNotifications,
    setEnableNotifications,
    isSplitEnabled,
    setIsSplitEnabled,

    // UI state
    showVersionModal,
    setShowVersionModal,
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
    SIDEBAR_DEFAULT_WIDTH
  };
};

/**
 * Custom hook for managing settings persistence to localStorage
 * Handles Claude, Cursor, and Codex permission settings
 */
export function useSettingsPersistence() {
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);

  // Load settings from localStorage
  const loadSettings = useCallback(async () => {
    try {
      // Load Claude settings
      const savedClaudeSettings = localStorage.getItem('claude-settings');
      const claudeSettings = savedClaudeSettings ? JSON.parse(savedClaudeSettings) : {
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: false,
        projectSortOrder: 'name'
      };

      // Load Cursor settings
      const savedCursorSettings = localStorage.getItem('cursor-tools-settings');
      const cursorSettings = savedCursorSettings ? JSON.parse(savedCursorSettings) : {
        allowedCommands: [],
        disallowedCommands: [],
        skipPermissions: false
      };

      // Load Codex settings
      const savedCodexSettings = localStorage.getItem('codex-settings');
      const codexSettings = savedCodexSettings ? JSON.parse(savedCodexSettings) : {
        permissionMode: 'default'
      };

      return {
        claude: claudeSettings,
        cursor: cursorSettings,
        codex: codexSettings
      };
    } catch (error) {
      console.error('Error loading settings:', error);
      // Return default settings on error
      return {
        claude: {
          allowedTools: [],
          disallowedTools: [],
          skipPermissions: false,
          projectSortOrder: 'name'
        },
        cursor: {
          allowedCommands: [],
          disallowedCommands: [],
          skipPermissions: false
        },
        codex: {
          permissionMode: 'default'
        }
      };
    }
  }, []);

  // Save settings to localStorage
  const saveSettings = useCallback((claudeData, cursorData, codexData) => {
    setIsSaving(true);
    setSaveStatus(null);

    try {
      // Prepare Claude settings
      const claudeSettings = {
        ...claudeData,
        lastUpdated: new Date().toISOString()
      };

      // Prepare Cursor settings
      const cursorSettings = {
        ...cursorData,
        lastUpdated: new Date().toISOString()
      };

      // Prepare Codex settings
      const codexSettings = {
        ...codexData,
        lastUpdated: new Date().toISOString()
      };

      // Save to localStorage
      localStorage.setItem('claude-settings', JSON.stringify(claudeSettings));
      localStorage.setItem('cursor-tools-settings', JSON.stringify(cursorSettings));
      localStorage.setItem('codex-settings', JSON.stringify(codexSettings));

      setSaveStatus('success');
      return true;
    } catch (error) {
      console.error('Error saving settings:', error);
      setSaveStatus('error');
      return false;
    } finally {
      setIsSaving(false);
    }
  }, []);

  // Clear save status
  const clearSaveStatus = useCallback(() => {
    setSaveStatus(null);
  }, []);

  return {
    loadSettings,
    saveSettings,
    isSaving,
    saveStatus,
    clearSaveStatus
  };
}