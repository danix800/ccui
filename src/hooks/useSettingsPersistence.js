import { useState, useCallback } from 'react';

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