import { useState, useEffect, useCallback, useRef } from 'react';

import { authenticatedFetch } from '../../../utils/api';

import type { ProjectViewModel } from '@shared/models';

interface SlashCommand {
  name: string;
  description?: string;
}

interface SafeLocalStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

interface CommandStats {
  count: number;
  recent: number;
}

interface HookParams {
  selectedProject: ProjectViewModel | null;
  safeLocalStorage: SafeLocalStorage;
}

/**
 * Custom hook for managing slash command input detection and menu display
 * Handles command loading, filtering, selection, and stats tracking
 */
export function useChatInputCommands({ selectedProject, safeLocalStorage }: HookParams) {
  const commandQueryTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [slashCommands, setSlashCommands] = useState<SlashCommand[]>([]);
  const [showCommandMenu, setShowCommandMenu] = useState<boolean>(false);
  const [slashPosition, setSlashPosition] = useState<number>(-1);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState<number>(-1);
  const [filteredCommands, setFilteredCommands] = useState<SlashCommand[]>([]);
  const [frequentCommands, setFrequentCommands] = useState<string[]>([]);

  // Load slash commands
  useEffect(() => {
    const loadSlashCommands = async () => {
      if (!selectedProject) return;

      try {
        const response = await authenticatedFetch(
          `/api/projects/${selectedProject.name}/slash-commands`
        );
        if (response.ok) {
          const contentType = response.headers.get('content-type');
          // Only parse JSON if response is actually JSON
          if (contentType && contentType.includes('application/json')) {
            const commands = await response.json();
            setSlashCommands(commands);
          }
        }
        // Silently ignore 404 - slash commands endpoint may not exist
      } catch (_error) {
        // Silently ignore - slash commands are optional
      }
    };

    loadSlashCommands();
  }, [selectedProject, selectedProject?.name]);

  // Load frequent commands from localStorage
  useEffect(() => {
    const saved = safeLocalStorage.getItem('commandStats');
    if (saved) {
      try {
        const stats: Record<string, CommandStats> = JSON.parse(saved);
        const sorted = Object.entries(stats)
          .sort(([, a], [, b]) => b.count + b.recent * 2 - (a.count + a.recent * 2))
          .slice(0, 3)
          .map(([name]) => name);
        setFrequentCommands(sorted);
      } catch (_e) {
        console.error('Failed to parse command stats:', _e);
      }
    }
  }, [safeLocalStorage]);

  // Filter slash commands based on query
  useEffect(() => {
    if (!showCommandMenu) {
      setFilteredCommands([]);
      return;
    }

    const filtered = slashCommands.filter(
      (cmd) =>
        cmd.name.toLowerCase().includes(commandQuery.toLowerCase()) ||
        cmd.description?.toLowerCase().includes(commandQuery.toLowerCase())
    );

    setFilteredCommands(filtered);
  }, [commandQuery, slashCommands, showCommandMenu]);

  // Detect slash command in input
  const detectCommand = useCallback((inputValue: string, cursorPos: number) => {
    // Handle height reset when input becomes empty
    if (!inputValue.trim()) {
      setShowCommandMenu(false);
      setSlashPosition(-1);
      setCommandQuery('');
      return;
    }

    // Detect slash command at cursor position
    const textBeforeCursor = inputValue.slice(0, cursorPos);

    // Check if we're in a code block
    const backticksBefore = (textBeforeCursor.match(/```/g) || []).length;
    const inCodeBlock = backticksBefore % 2 === 1;

    if (inCodeBlock) {
      setShowCommandMenu(false);
      setSlashPosition(-1);
      setCommandQuery('');
      return;
    }

    // Find the last slash before cursor that could start a command
    const slashPattern = /(^|\s)\/(\S*)$/;
    const match = textBeforeCursor.match(slashPattern);

    if (match) {
      const slashPos = match.index! + match[1].length;
      const query = match[2];

      setSlashPosition(slashPos);
      setCommandQuery(query);
      setSelectedCommandIndex(-1);

      // Debounce command menu display
      if (commandQueryTimerRef.current) {
        clearTimeout(commandQueryTimerRef.current);
      }

      commandQueryTimerRef.current = setTimeout(() => {
        setShowCommandMenu(true);
      }, 100);
    } else {
      setShowCommandMenu(false);
      setSlashPosition(-1);
      setCommandQuery('');
      setSelectedCommandIndex(-1);
      if (commandQueryTimerRef.current) {
        clearTimeout(commandQueryTimerRef.current);
      }
    }
  }, []);

  // Update command stats when a command is selected
  const updateCommandStats = useCallback(
    (commandName: string) => {
      const stats = safeLocalStorage.getItem('commandStats');
      let commandStats: Record<string, CommandStats> = {};

      try {
        if (stats) commandStats = JSON.parse(stats);
      } catch (_e) {
        console.error('Failed to parse command stats:', _e);
      }

      if (!commandStats[commandName]) {
        commandStats[commandName] = { count: 0, recent: 0 };
      }

      commandStats[commandName].count++;
      commandStats[commandName].recent = Date.now();

      safeLocalStorage.setItem('commandStats', JSON.stringify(commandStats));
    },
    [safeLocalStorage]
  );

  // Reset command menu state
  const resetCommandMenu = useCallback(() => {
    setShowCommandMenu(false);
    setSlashPosition(-1);
    setCommandQuery('');
    setSelectedCommandIndex(-1);
    if (commandQueryTimerRef.current) {
      clearTimeout(commandQueryTimerRef.current);
    }
  }, []);

  // Handle keyboard navigation
  const handleCommandKeyDown = useCallback(
    (e: React.KeyboardEvent): boolean => {
      if (!showCommandMenu || filteredCommands.length === 0) {
        return false;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedCommandIndex((prev) => (prev < filteredCommands.length - 1 ? prev + 1 : 0));
        return true;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedCommandIndex((prev) => (prev > 0 ? prev - 1 : filteredCommands.length - 1));
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        resetCommandMenu();
        return true;
      }

      return false;
    },
    [showCommandMenu, filteredCommands.length, resetCommandMenu]
  );

  return {
    // State
    slashCommands,
    showCommandMenu,
    slashPosition,
    commandQuery,
    selectedCommandIndex,
    filteredCommands,
    frequentCommands,

    // Setters
    setShowCommandMenu,
    setSlashPosition,
    setCommandQuery,
    setSelectedCommandIndex,

    // Handlers
    detectCommand,
    updateCommandStats,
    resetCommandMenu,
    handleCommandKeyDown,

    // Refs
    commandQueryTimerRef,
  };
}
