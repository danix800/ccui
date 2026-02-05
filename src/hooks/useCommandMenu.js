/**
 * Command menu hook for handling slash commands
 * Manages loading, filtering, and executing both built-in and custom commands
 */

import { useState, useCallback, useMemo, useEffect } from 'react';
import Fuse from 'fuse.js';
import { safeLocalStorage } from '../utils/storageManager';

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
  const [slashCommands, setSlashCommands] = useState([]);
  const [showCommandMenu, setShowCommandMenu] = useState(false);
  const [slashPosition, setSlashPosition] = useState(-1);
  const [commandQuery, setCommandQuery] = useState('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(-1);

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