/**
 * Menu operations hooks consolidation
 * Contains: useContextMenu, useMenuPositioning, useCommandMenu
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Fuse from 'fuse.js';
import { safeLocalStorage } from '../utils/storageManager';

// ============================================================
// useContextMenu
// ============================================================

export const useContextMenu = (contextMenu, setContextMenu, copyToast, setCopyToast, t) => {

  // Close context menu when clicking outside
  useEffect(() => {
    if (contextMenu) {
      const handleClickOutside = () => setContextMenu(null);
      document.addEventListener('click', handleClickOutside);
      document.addEventListener('contextmenu', handleClickOutside);
      return () => {
        document.removeEventListener('click', handleClickOutside);
        document.removeEventListener('contextmenu', handleClickOutside);
      };
    }
  }, [contextMenu, setContextMenu]);

  const handleContextMenu = (e, project) => {
    e.preventDefault();
    e.stopPropagation();
    // Don't show context menu for AI Master projects
    const isAIMasterProject = (project) => {
      const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';
      const path = project.path || project.projectPath || project.fullPath || '';
      if (path.includes(AI_MASTER_PATH_MARKER)) return true;
      if (project.isVirtual && project.displayName === 'AI Master') return true;
      return false;
    };

    if (isAIMasterProject(project)) return;
    setContextMenu({
      project,
      x: e.clientX,
      y: e.clientY
    });
  };

  const closeContextMenu = () => {
    setContextMenu(null);
  };

  // Copy to clipboard with toast feedback
  const copyToClipboard = async (text, message) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast({ message });
      setTimeout(() => setCopyToast(null), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  // Context menu item handlers
  const handleContextMenuRename = (project, startEditing) => {
    closeContextMenu();
    startEditing(project);
  };

  const handleContextMenuCopyName = (project) => {
    closeContextMenu();
    const name = project.displayName || project.name;
    copyToClipboard(name, t('messages.copiedName'));
  };

  const handleContextMenuCopyPath = (project) => {
    closeContextMenu();
    copyToClipboard(project.fullPath, t('messages.copiedPath'));
  };

  const handleContextMenuDelete = (project, deleteProject, getAllSessions) => {
    closeContextMenu();
    deleteProject(project, getAllSessions);
  };

  const handleContextMenuDeleteAllSessions = (project, getAllSessions, setDeleteAllSessionsConfirmation) => {
    closeContextMenu();
    const sessionCount = getAllSessions(project).length;
    setDeleteAllSessionsConfirmation({ project, sessionCount });
  };

  return {
    handleContextMenu,
    closeContextMenu,
    copyToClipboard,
    handleContextMenuRename,
    handleContextMenuCopyName,
    handleContextMenuCopyPath,
    handleContextMenuDelete,
    handleContextMenuDeleteAllSessions
  };
};

// ============================================================
// useMenuPositioning
// ============================================================

/**
 * Custom hook for handling menu positioning and click-outside behavior
 *
 * @param {Object} position - Position object { top, left, bottom } for absolute positioning
 * @param {boolean} isOpen - Whether the menu is open
 * @param {Function} onClose - Callback when menu should close
 * @param {React.RefObject} menuRef - Ref to the menu element
 * @returns {Object} - Menu positioning styles and handlers
 */
const useMenuPositioning = (position, isOpen, onClose, menuRef) => {
  // Calculate responsive positioning
  const getMenuPosition = useCallback(() => {
    const isMobile = window.innerWidth < 640;
    const viewportHeight = window.innerHeight;

    if (isMobile) {
      // On mobile, calculate bottom position dynamically to appear above the input
      // Use the bottom value which is calculated as: window.innerHeight - textarea.top + spacing
      const inputBottom = position.bottom || 90; // Use provided bottom or default

      return {
        position: 'fixed',
        bottom: `${inputBottom}px`, // Position above the input with spacing already included
        left: '16px',
        right: '16px',
        width: 'auto',
        maxWidth: 'calc(100vw - 32px)',
        maxHeight: 'min(50vh, 300px)' // Limit to smaller of 50vh or 300px
      };
    }

    // On desktop, use provided position but ensure it stays on screen
    return {
      position: 'fixed',
      top: `${Math.max(16, Math.min(position.top, viewportHeight - 316))}px`,
      left: `${position.left}px`,
      width: 'min(400px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: '300px'
    };
  }, [position]);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target) && isOpen) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [isOpen, onClose, menuRef]);

  return {
    menuPosition: getMenuPosition(),
    getMenuPosition
  };
};

export default useMenuPositioning;

// ============================================================
// useCommandMenu
// ============================================================

/**
 * Hook for managing command menu functionality
 * @param {Object} params - Hook parameters
 * @param {Object} params.selectedProject - Currently selected project
 * @param {Function} params.authenticatedFetch - Authenticated fetch function
 * @param {Function} params.onBuiltInCommand - Callback for built-in command results
 * @param {string} params.currentSessionId - Current session ID
 * @param {string} params.provider - Current provider (claude/cursor/codex)
 * @param {string} params.claudeModel - Claude model
 * @param {string} params.cursorModel - Cursor model
 * @param {Object} params.tokenBudget - Token budget info
 * @returns {Object} Command menu state and handlers
 */
export function useCommandMenu({
  selectedProject,
  authenticatedFetch,
  onBuiltInCommand,
  currentSessionId,
  provider,
  claudeModel,
  cursorModel,
  tokenBudget
}) {
  const [slashCommands, setSlashCommands] = useState<any>([]);
  const [showCommandMenu, setShowCommandMenu] = useState<any>(false);
  const [slashPosition, setSlashPosition] = useState<any>(-1);
  const [commandQuery, setCommandQuery] = useState<any>('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState<any>(-1);

  // Fetch commands when project changes
  useEffect(() => {
    const fetchCommands = async () => {
      if (!selectedProject) return;

      try {
        const response = await authenticatedFetch('/api/commands/list', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            projectPath: selectedProject.path
          })
        });

        if (!response.ok) {
          throw new Error('Failed to fetch commands');
        }

        const data = await response.json();

        // Combine built-in and custom commands
        const allCommands = [
          ...(data.builtIn || []).map(cmd => ({ ...cmd, type: 'built-in' })),
          ...(data.custom || []).map(cmd => ({ ...cmd, type: 'custom' }))
        ];

        setSlashCommands(allCommands);

        // Load command history from localStorage
        const historyKey = `command_history_${selectedProject.name}`;
        const history = safeLocalStorage.getItem(historyKey);
        if (history) {
          try {
            const parsedHistory = JSON.parse(history);
            // Sort commands by usage frequency
            const sortedCommands = allCommands.sort((a, b) => {
              const aCount = parsedHistory[a.name] || 0;
              const bCount = parsedHistory[b.name] || 0;
              return bCount - aCount;
            });
            setSlashCommands(sortedCommands);
          } catch (e) {
            console.error('Error parsing command history:', e);
          }
        }
      } catch (error) {
        console.error('Error fetching slash commands:', error);
        setSlashCommands([]);
      }
    };

    fetchCommands();
  }, [selectedProject, authenticatedFetch]);

  // Create Fuse instance for fuzzy search
  const fuse = useMemo(() => {
    if (!slashCommands.length) return null;

    return new Fuse(slashCommands, {
      keys: [
        { name: 'name', weight: 2 },
        { name: 'description', weight: 1 }
      ],
      threshold: 0.4,
      includeScore: true,
      minMatchCharLength: 1
    });
  }, [slashCommands]);

  // Filter commands based on query
  const filteredCommands = useMemo(() => {
    if (!commandQuery) return slashCommands;
    if (!fuse) return [];

    const results = fuse.search(commandQuery);
    return results.map(result => result.item);
  }, [commandQuery, slashCommands, fuse]);

  // Handle custom command execution
  const handleCustomCommand = useCallback(async (result, args, setInput) => {
    const { content, hasBashCommands, hasFileIncludes } = result;

    // Show confirmation for bash commands
    if (hasBashCommands) {
      const confirmed = window.confirm(
        'This command contains bash commands that will be executed. Do you want to proceed?'
      );
      if (!confirmed) {
        return { cancelled: true };
      }
    }

    // Set the input to the command content
    setInput(content);
    return { success: true };
  }, []);

  // Execute a command
  const executeCommand = useCallback(async (command, input) => {
    if (!command || !selectedProject) return;

    try {
      // Parse command and arguments from current input
      const commandMatch = input.match(new RegExp(`${command.name}\\s*(.*)`));
      const args = commandMatch && commandMatch[1]
        ? commandMatch[1].trim().split(/\s+/)
        : [];

      // Prepare context for command execution
      const context = {
        projectPath: selectedProject.path,
        projectName: selectedProject.name,
        sessionId: currentSessionId,
        provider,
        model: provider === 'cursor' ? cursorModel : claudeModel,
        tokenUsage: tokenBudget
      };

      // Call the execute endpoint
      const response = await authenticatedFetch('/api/commands/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          commandName: command.name,
          commandPath: command.path,
          args,
          context
        })
      });

      if (!response.ok) {
        throw new Error('Failed to execute command');
      }

      const result = await response.json();

      // Update command usage history
      const historyKey = `command_history_${selectedProject.name}`;
      const history = safeLocalStorage.getItem(historyKey);
      const commandHistory = history ? JSON.parse(history) : {};
      commandHistory[command.name] = (commandHistory[command.name] || 0) + 1;
      safeLocalStorage.setItem(historyKey, JSON.stringify(commandHistory));

      return { result, args };
    } catch (error) {
      console.error('Error executing command:', error);
      throw error;
    }
  }, [selectedProject, currentSessionId, provider, claudeModel, cursorModel, tokenBudget, authenticatedFetch]);

  // Reset command menu state
  const resetCommandMenu = useCallback(() => {
    setShowCommandMenu(false);
    setSlashPosition(-1);
    setCommandQuery('');
    setSelectedCommandIndex(-1);
  }, []);

  return {
    slashCommands,
    showCommandMenu,
    setShowCommandMenu,
    slashPosition,
    setSlashPosition,
    commandQuery,
    setCommandQuery,
    selectedCommandIndex,
    setSelectedCommandIndex,
    filteredCommands,
    executeCommand,
    handleCustomCommand,
    resetCommandMenu
  };
}
