import Fuse from 'fuse.js';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { handleBuiltInCommand } from '@/utils/builtInCommands';
import { createLogger } from '@/utils/logger';
import { safeLocalStorage } from '@/utils/storageManager';

const log = createLogger('useCommandHandling');

import type { TokenBudget } from '@/features/chat/types';
import type { UiMessage } from '@/types/ui-message';
import type { CommandResult as BuiltInCommandResult } from '@/utils/builtInCommands';
import type { ProjectViewModel } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Dispatch, SetStateAction, MutableRefObject, RefObject } from 'react';

interface CommandMetadata {
  execution?: string;
  provider?: string;
  type?: string;
}

interface Command {
  name: string;
  description?: string;
  path?: string;
  type?: 'built-in' | 'custom' | 'provider' | string;
  metadata?: CommandMetadata & UnknownRecord;
  extra?: UnknownRecord;
}

type Message = Pick<UiMessage, 'role' | 'content'> & { timestamp: number };

interface CommandResult {
  type: 'builtin' | 'custom' | 'provider';
  content?: string;
  hasBashCommands?: boolean;
  action?: string;
  data?: unknown;
  extra?: UnknownRecord;
}

interface CommandContext {
  projectPath: string;
  projectName: string;
  sessionId: string | null;
  provider: string;
  model: string;
  tokenUsage: TokenBudget;
}

interface UseCommandHandlingReturn {
  showCommandMenu: boolean;
  slashCommands: Command[];
  filteredCommands: Command[];
  commandQuery: string;
  selectedCommandIndex: number;
  commandQueryTimerRef: MutableRefObject<NodeJS.Timeout | null>;
  setShowCommandMenu: Dispatch<SetStateAction<boolean>>;
  setSlashCommands: Dispatch<SetStateAction<Command[]>>;
  setFilteredCommands: Dispatch<SetStateAction<Command[]>>;
  setCommandQuery: Dispatch<SetStateAction<string>>;
  setSelectedCommandIndex: Dispatch<SetStateAction<number>>;
  executeCommand: (command: Command) => Promise<void>;
  selectCommand: (command: Command) => void;
  toggleCommandMenu: (textareaRef: RefObject<HTMLTextAreaElement>) => void;
}

/**
 * Hook to manage slash command functionality
 * Handles command loading, filtering, execution, and menu state
 */
export function useCommandHandling(
  selectedProject: ProjectViewModel | null,
  currentSessionId: string | null,
  provider: string,
  cursorModel: string,
  claudeModel: string,
  tokenBudget: TokenBudget,
  input: string,
  setInput: Dispatch<SetStateAction<string>>,
  setChatMessages: Dispatch<SetStateAction<Message[]>>,
  setSessionMessages: Dispatch<SetStateAction<Message[]>>,
  onFileOpen: (filePath: string) => void,
  onShowSettings: () => void,
  onSendPassthrough?: (text: string) => void,
  onSetModel?: (model: string) => void,
  onShowRewindSelector?: () => void
): UseCommandHandlingReturn {
  const [showCommandMenu, setShowCommandMenu] = useState<boolean>(false);
  const [slashCommands, setSlashCommands] = useState<Command[]>([]);
  const [filteredCommands, setFilteredCommands] = useState<Command[]>([]);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState<number>(-1);
  const commandQueryTimerRef = useRef<NodeJS.Timeout | null>(null);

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
            projectPath: selectedProject.path,
            provider,
          }),
        });

        if (!response.ok) {
          throw new Error('Failed to fetch commands');
        }

        const data = await response.json();

        // Combine built-in, provider, and custom commands
        const allCommands = [
          ...(data.builtIn || []).map((cmd: Command) => ({ ...cmd, type: 'built-in' })),
          ...(data.provider || []).map((cmd: Command) => ({ ...cmd, type: 'provider' })),
          ...(data.custom || []).map((cmd: Command) => ({ ...cmd, type: 'custom' })),
        ];

        setSlashCommands(allCommands);

        // Load command history from localStorage
        const historyKey = `command_history_${selectedProject.name}`;
        const history = safeLocalStorage.getItem(historyKey);
        if (history) {
          try {
            const parsedHistory = JSON.parse(history);
            // Sort commands by usage frequency
            const sortedCommands = allCommands.sort((a: Command, b: Command) => {
              const aCount = parsedHistory[a.name] || 0;
              const bCount = parsedHistory[b.name] || 0;
              return bCount - aCount;
            });
            setSlashCommands(sortedCommands);
          } catch (_e) {
            log.error('Error parsing command history', { err: _e });
          }
        }
      } catch (error) {
        log.error('Error fetching slash commands', { err: error });
        setSlashCommands([]);
      }
    };

    fetchCommands();
  }, [selectedProject, provider]);

  // Create Fuse instance for fuzzy search
  const fuse = useMemo(() => {
    if (!slashCommands.length) return null;

    return new Fuse(slashCommands, {
      keys: [
        { name: 'name', weight: 2 },
        { name: 'description', weight: 1 },
      ],
      threshold: 0.4,
      includeScore: true,
      minMatchCharLength: 1,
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
    setFilteredCommands(results.map((result) => result.item));
  }, [commandQuery, slashCommands, fuse]);

  // Wrapper for built-in command handler
  const handleBuiltInCommandWrapper = useCallback(
    (result: CommandResult) => {
      // Convert to BuiltInCommandResult format
      const builtInResult: BuiltInCommandResult = {
        action: result.action || '',
        data: result.data,
      };

      const setSessionMessagesForBuiltIn: Dispatch<SetStateAction<Message[]>> = (value) => {
        if (typeof value === 'function') {
          setSessionMessages((prev) => {
            const next = value(prev);
            if (Array.isArray(next) && next.length === 0) return [];
            return prev;
          });
          return;
        }

        if (Array.isArray(value) && value.length === 0) {
          setSessionMessages([]);
        }
      };

      handleBuiltInCommand(builtInResult, {
        setChatMessages: setChatMessages,
        setSessionMessages: setSessionMessagesForBuiltIn,
        onFileOpen,
        onShowSettings,
        setModel: onSetModel,
        onShowRewindSelector,
      });
    },
    [
      onFileOpen,
      onShowSettings,
      onSetModel,
      onShowRewindSelector,
      setChatMessages,
      setSessionMessages,
    ]
  );

  // Handle custom command execution
  const handleCustomCommand = useCallback(
    async (result: CommandResult, _args: string[]) => {
      const { content, hasBashCommands } = result;

      // Show confirmation for bash commands
      if (hasBashCommands) {
        const confirmed = window.confirm(
          'This command contains bash commands that will be executed. Do you want to proceed?'
        );
        if (!confirmed) {
          setChatMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: '❌ Command execution cancelled',
              timestamp: Date.now(),
            },
          ]);
          return;
        }
      }

      // Set the input to the command content
      if (content) {
        setInput(content);
      }
    },
    [setChatMessages, setInput]
  );

  const executeCommand = useCallback(
    async (command: Command) => {
      if (!command || !selectedProject) return;

      try {
        // Parse command and arguments from current input
        const commandMatch = input.match(new RegExp(`${command.name}\\s*(.*)`));
        const args = commandMatch && commandMatch[1] ? commandMatch[1].trim().split(/\s+/) : [];

        // Prepare context for command execution
        const context: CommandContext = {
          projectPath: selectedProject.path,
          projectName: selectedProject.name,
          sessionId: currentSessionId,
          provider,
          model: provider === 'cursor' ? cursorModel : claudeModel,
          tokenUsage: tokenBudget,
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
            context,
          }),
        });

        if (!response.ok) {
          throw new Error('Failed to execute command');
        }

        const result = (await response.json()) as CommandResult;

        // Check if this is a passthrough command (send to CLI as message)
        if (result.type === 'provider' || command.metadata?.execution === 'passthrough') {
          const commandText = `${command.name}${args.length > 0 ? ' ' + args.join(' ') : ''}`;
          onSendPassthrough?.(commandText);
          setInput('');
          setShowCommandMenu(false);
          setCommandQuery('');
          setSelectedCommandIndex(-1);
          return;
        }

        // Handle built-in commands
        if (result.type === 'builtin') {
          handleBuiltInCommandWrapper(result);
        } else if (result.type === 'custom') {
          // Handle custom commands - inject as system message
          handleCustomCommand(result, args);
        }

        // Clear the input after successful execution
        setInput('');
        setShowCommandMenu(false);
        setCommandQuery('');
        setSelectedCommandIndex(-1);
      } catch (error) {
        log.error('Error executing command', { err: error });
        // Show error message to user
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `Error executing command: ${error instanceof Error ? error.message : 'Unknown error'}`,
            timestamp: Date.now(),
          },
        ]);
      }
    },
    [
      input,
      selectedProject,
      currentSessionId,
      provider,
      cursorModel,
      claudeModel,
      tokenBudget,
      onSendPassthrough,
      handleBuiltInCommandWrapper,
      handleCustomCommand,
      setInput,
      setChatMessages,
    ]
  );

  const selectCommand = (command: Command): void => {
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

  const toggleCommandMenu = useCallback(
    (textareaRef: RefObject<HTMLTextAreaElement>) => {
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
    },
    [showCommandMenu, slashCommands]
  );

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
    toggleCommandMenu,
  };
}
