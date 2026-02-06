import { useState, useEffect } from 'react';
import PermissionsContent from './PermissionsContent';
import { useSettingsPersistence } from '../../hooks/useSettingsPersistence';

/**
 * Manages permission settings state for Claude, Cursor, and Codex
 * Abstracts state management and persistence logic from the main Settings component
 */
export default function PermissionSettingsManager({
  selectedAgent,
  selectedCategory,
  onSettingsChange
}) {
  // Claude permission settings
  const [allowedTools, setAllowedTools] = useState([]);
  const [disallowedTools, setDisallowedTools] = useState([]);
  const [newAllowedTool, setNewAllowedTool] = useState('');
  const [newDisallowedTool, setNewDisallowedTool] = useState('');
  const [skipPermissions, setSkipPermissions] = useState(false);

  // Cursor permission settings
  const [cursorAllowedCommands, setCursorAllowedCommands] = useState([]);
  const [cursorDisallowedCommands, setCursorDisallowedCommands] = useState([]);
  const [cursorSkipPermissions, setCursorSkipPermissions] = useState(false);
  const [newCursorCommand, setNewCursorCommand] = useState('');
  const [newCursorDisallowedCommand, setNewCursorDisallowedCommand] = useState('');

  // Codex permission settings
  const [codexPermissionMode, setCodexPermissionMode] = useState('default');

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
          skipPermissions
        },
        cursor: {
          allowedCommands: cursorAllowedCommands,
          disallowedCommands: cursorDisallowedCommands,
          skipPermissions: cursorSkipPermissions
        },
        codex: {
          permissionMode: codexPermissionMode
        }
      });
    }
  }, [
    allowedTools, disallowedTools, skipPermissions,
    cursorAllowedCommands, cursorDisallowedCommands, cursorSkipPermissions,
    codexPermissionMode,
    onSettingsChange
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
    setNewDisallowedTool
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
    setNewDisallowedCommand: setNewCursorDisallowedCommand
  };

  // Props for Codex permissions
  const codexProps = {
    permissionMode: codexPermissionMode,
    setPermissionMode: setCodexPermissionMode
  };

  return (
    <PermissionsContent
      agent={selectedAgent}
      {...(selectedAgent === 'claude' ? claudeProps :
          selectedAgent === 'cursor' ? cursorProps :
          selectedAgent === 'codex' ? codexProps : {})}
    />
  );
}