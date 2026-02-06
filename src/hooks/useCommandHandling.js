import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { authenticatedFetch } from '../utils/api';
import { handleBuiltInCommand } from '../utils/builtInCommands';
import Fuse from 'fuse.js';

/**
 * Hook to manage slash command functionality
 * Handles command loading, filtering, execution, and menu state
 */
export function useCommandHandling(selectedProject, currentSessionId, provider, cursorModel, claudeModel, tokenBudget, input, setInput, setChatMessages, setSessionMessages, onFileOpen, onShowSettings) {
  const [showCommandMenu, setShowCommandMenu] = useState(false);
  const [slashCommands, setSlashCommands] = useState([]);
  const [filteredCommands, setFilteredCommands] = useState([]);
  const [commandQuery, setCommandQuery] = useState('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(-1);
  const commandQueryTimerRef = useRef(null);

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
  useEffect(() => {
    if (!commandQuery) {
      setFilteredCommands(slashCommands);
      return;
    }

    if (!fuse) {
      setFilteredCommands([]);
      return;
    }

    const results = fuse.search(commandQuery);
    setFilteredCommands(results.map(result => result.item));
  }, [commandQuery, slashCommands, fuse]);

  // Wrapper for built-in command handler
  const handleBuiltInCommandWrapper = useCallback((result) => {
    handleBuiltInCommand(result, {
      setChatMessages,
      setSessionMessages,
      onFileOpen,
      onShowSettings
    });
  }, [setChatMessages, setSessionMessages, onFileOpen, onShowSettings]);

  // Handle custom command execution
  const handleCustomCommand = useCallback(async (result, args) => {
    const { content, hasBashCommands } = result;

    // Show confirmation for bash commands
    if (hasBashCommands) {
      const confirmed = window.confirm(
        'This command contains bash commands that will be executed. Do you want to proceed?'
      );
      if (!confirmed) {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: '❌ Command execution cancelled',
          timestamp: Date.now()
        }]);
        return;
      }
    }

    // Set the input to the command content
    setInput(content);
  }, [setChatMessages, setInput]);

  const executeCommand = useCallback(async (command) => {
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

      // Handle built-in commands
      if (result.type === 'builtin') {
        handleBuiltInCommandWrapper(result);
      } else if (result.type === 'custom') {
        // Handle custom commands - inject as system message
        await handleCustomCommand(result, args);
      }

      // Clear the input after successful execution
      setInput('');
      setShowCommandMenu(false);
      setCommandQuery('');
      setSelectedCommandIndex(-1);

    } catch (error) {
      console.error('Error executing command:', error);
      // Show error message to user
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: `Error executing command: ${error.message}`,
        timestamp: Date.now()
      }]);
    }
  }, [input, selectedProject, currentSessionId, provider, cursorModel, claudeModel, tokenBudget, handleBuiltInCommandWrapper, handleCustomCommand, setInput, setShowCommandMenu, setCommandQuery, setSelectedCommandIndex, setChatMessages]);

  const selectCommand = (command) => {
    if (!command) return;

    // Clear command menu
    setShowCommandMenu(false);
    setCommandQuery('');
    setSelectedCommandIndex(-1);

    // Clear debounce timer
    if (commandQueryTimerRef.current) {
      clearTimeout(commandQueryTimerRef.current);
    }

    // Execute the command (which will load its content and send to Claude)
    executeCommand(command);
  };

  const toggleCommandMenu = useCallback((textareaRef) => {
    const isOpening = !showCommandMenu;
    setShowCommandMenu(isOpening);
    setCommandQuery('');
    setSelectedCommandIndex(-1);

    // When opening, ensure all commands are shown
    if (isOpening) {
      setFilteredCommands(slashCommands);
    }

    if (textareaRef && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [showCommandMenu, slashCommands]);

  return {
    showCommandMenu,
    slashCommands,
    filteredCommands,
    commandQuery,
    selectedCommandIndex,
    commandQueryTimerRef,
    setShowCommandMenu,
    setSlashCommands,
    setFilteredCommands,
    setCommandQuery,
    setSelectedCommandIndex,
    executeCommand,
    selectCommand,
    toggleCommandMenu
  };
}