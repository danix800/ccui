import { useState, useEffect } from 'react';
import PermissionsContent from './PermissionsContent';
import { useSettingsPersistence } from '../hooks/useSettings';
import React from 'react';
import type { Permission } from '../../../types/domain';

interface PermissionSettings {
  claude: {
    allowedTools: string[];
    disallowedTools: string[];
    skipPermissions: boolean;
  };
  cursor: {
    allowedCommands: string[];
    disallowedCommands: string[];
    skipPermissions: boolean;
  };
  codex: {
    permissionMode: string;
  };
}

interface PermissionSettingsManagerProps {
  onSettingsChange?: (settings: PermissionSettings) => void;
  selectedAgent?: string;
  selectedCategory?: string;
}

/**
 * Manages permission settings state for Claude, Cursor, and Codex
 * Abstracts state management and persistence logic from the main Settings component
 */
const PermissionSettingsManager: React.FC<PermissionSettingsManagerProps> = ({
  selectedAgent,
  selectedCategory,
  onSettingsChange,
}) => {
  // Claude permission settings
  const [allowedTools, setAllowedTools] = useState<string[]>([]);
  const [disallowedTools, setDisallowedTools] = useState<string[]>([]);
  const [newAllowedTool, setNewAllowedTool] = useState<string>('');
  const [newDisallowedTool, setNewDisallowedTool] = useState<string>('');
  const [skipPermissions, setSkipPermissions] = useState<boolean>(false);

  // Cursor permission settings
  const [cursorAllowedCommands, setCursorAllowedCommands] = useState<string[]>([]);
  const [cursorDisallowedCommands, setCursorDisallowedCommands] = useState<string[]>([]);
  const [cursorSkipPermissions, setCursorSkipPermissions] = useState<boolean>(false);
  const [newCursorCommand, setNewCursorCommand] = useState<string>('');
  const [newCursorDisallowedCommand, setNewCursorDisallowedCommand] = useState<string>('');

  // Codex permission settings
  const [codexPermissionMode, setCodexPermissionMode] = useState<string>('default');

  const { loadSettings } = useSettingsPersistence();

  // Load settings on mount
  useEffect(() => {
    const initializeSettings = async () => {
      const settings = await loadSettings();

      // Set Claude settings
      setAllowedTools(settings.claude.allowedTools);
      setDisallowedTools(settings.claude.disallowedTools);
      setSkipPermissions(settings.claude.skipPermissions);

      // Set Cursor settings
      setCursorAllowedCommands(settings.cursor.allowedCommands);
      setCursorDisallowedCommands(settings.cursor.disallowedCommands);
      setCursorSkipPermissions(settings.cursor.skipPermissions);

      // Set Codex settings
      setCodexPermissionMode(settings.codex.permissionMode);
    };

    initializeSettings();
  }, [loadSettings]);

  // Notify parent when settings change (for saving)
  useEffect(() => {
    if (onSettingsChange) {
      onSettingsChange({
        claude: {
          allowedTools,
          disallowedTools,
          skipPermissions,
        },
        cursor: {
          allowedCommands: cursorAllowedCommands,
          disallowedCommands: cursorDisallowedCommands,
          skipPermissions: cursorSkipPermissions,
        },
        codex: {
          permissionMode: codexPermissionMode,
        },
      });
    }
  }, [
    allowedTools,
    disallowedTools,
    skipPermissions,
    cursorAllowedCommands,
    cursorDisallowedCommands,
    cursorSkipPermissions,
    codexPermissionMode,
    onSettingsChange,
  ]);

  // Only render permissions content if we're on the permissions category
  if (selectedCategory !== 'permissions') {
    return null;
  }

  // Props for Claude permissions
  const claudeProps = {
    skipPermissions,
    setSkipPermissions,
    allowedTools,
    setAllowedTools,
    disallowedTools,
    setDisallowedTools,
    newAllowedTool,
    setNewAllowedTool,
    newDisallowedTool,
    setNewDisallowedTool,
  };

  // Props for Cursor permissions
  const cursorProps = {
    skipPermissions: cursorSkipPermissions,
    setSkipPermissions: setCursorSkipPermissions,
    allowedCommands: cursorAllowedCommands,
    setAllowedCommands: setCursorAllowedCommands,
    disallowedCommands: cursorDisallowedCommands,
    setDisallowedCommands: setCursorDisallowedCommands,
    newAllowedCommand: newCursorCommand,
    setNewAllowedCommand: setNewCursorCommand,
    newDisallowedCommand: newCursorDisallowedCommand,
    setNewDisallowedCommand: setNewCursorDisallowedCommand,
  };

  // Props for Codex permissions
  const codexProps = {
    permissionMode: codexPermissionMode,
    setPermissionMode: setCodexPermissionMode,
  };

  return (
    <PermissionsContent
      agent={selectedAgent}
      {...(selectedAgent === 'claude'
        ? claudeProps
        : selectedAgent === 'cursor'
          ? cursorProps
          : selectedAgent === 'codex'
            ? codexProps
            : {})}
    />
  );
};
export default PermissionSettingsManager;
