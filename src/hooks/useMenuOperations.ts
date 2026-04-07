/**
 * Menu operations hooks consolidation
 * Contains: useContextMenu, useMenuPositioning, useCommandMenu
 */

import Fuse from 'fuse.js';
import { useState, useEffect, useCallback, useMemo } from 'react';

import { createLogger } from '@/utils/logger';
import { safeLocalStorage } from '@/utils/storageManager';

const log = createLogger('useMenuOperations');

import type {
  ContextMenuState,
  CopyToastState,
  DeleteMultiSessionsConfirmation,
} from '@/types/hooks';
import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';
import type { RefObject, Dispatch, SetStateAction, CSSProperties } from 'react';

interface MenuPosition {
  top?: number;
  left?: number;
  bottom?: number;
}

interface Command {
  name: string;
  description?: string;
  path?: string;
  type?: string;
  extra?: UnknownRecord;
}

type TokenBudget = {
  used?: number;
  total?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} | null;

interface CommandResult {
  content: string;
  hasBashCommands?: boolean;
  hasFileIncludes?: boolean;
  type?: string;
  extra?: UnknownRecord;
}

type TFunction = (key: string, fallback?: string) => string;

// ============================================================
// useContextMenu
// ============================================================

export const useContextMenu = (
  contextMenu: ContextMenuState | null,
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>,
  copyToast: CopyToastState | null,
  setCopyToast: Dispatch<SetStateAction<CopyToastState | null>>,
  t: TFunction
) => {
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

  const handleContextMenu = (e: React.MouseEvent, project: ProjectViewModel) => {
    e.preventDefault();
    e.stopPropagation();
    // Don't show context menu for AI Master projects
    const isAIMasterProject = (proj: ProjectViewModel) => {
      const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';
      const path = proj.path || '';
      if (path.includes(AI_MASTER_PATH_MARKER)) return true;
      if (proj.isVirtual && proj.displayName === 'AI Master') return true;
      return false;
    };

    if (isAIMasterProject(project)) return;
    setContextMenu({
      project,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const closeContextMenu = () => {
    setContextMenu(null);
  };

  // Copy to clipboard with toast feedback
  const copyToClipboard = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast({ message });
      setTimeout(() => setCopyToast(null), 2000);
    } catch (_error) {
      log.error('Failed to copy', { err: _error });
    }
  };

  // Context menu item handlers
  const handleContextMenuRename = (
    project: ProjectViewModel,
    startEditing: (p: ProjectViewModel) => void
  ) => {
    closeContextMenu();
    startEditing(project);
  };

  const handleContextMenuCopyName = (project: ProjectViewModel) => {
    closeContextMenu();
    const name = project.displayName || project.name;
    copyToClipboard(name, t('messages.copiedName'));
  };

  const handleContextMenuCopyPath = (project: ProjectViewModel) => {
    closeContextMenu();
    copyToClipboard(project.path || '', t('messages.copiedPath'));
  };

  const handleContextMenuCopyJsonlProjectPath = (project: ProjectViewModel) => {
    closeContextMenu();
    const encoded = (project.path || '').replace(/[/.]/g, '-');
    copyToClipboard(`~/.claude/projects/${encoded}`, t('messages.copiedPath'));
  };

  const handleContextMenuDelete = (
    project: ProjectViewModel,
    deleteProject: (
      p: ProjectViewModel,
      getAllSessions: (proj: ProjectViewModel) => SessionListItem[]
    ) => void,
    getAllSessions: (proj: ProjectViewModel) => SessionListItem[]
  ) => {
    closeContextMenu();
    deleteProject(project, getAllSessions);
  };

  const handleContextMenuDeleteAllSessions = (
    project: ProjectViewModel,
    getAllSessions: (proj: ProjectViewModel) => SessionListItem[],
    setDeleteAllSessionsConfirmation: Dispatch<
      SetStateAction<DeleteMultiSessionsConfirmation | null>
    >
  ) => {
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
    handleContextMenuCopyJsonlProjectPath,
    handleContextMenuDelete,
    handleContextMenuDeleteAllSessions,
  };
};

// ============================================================
// useMenuPositioning
// ============================================================

/**
 * Custom hook for handling menu positioning and click-outside behavior
 *
 * @param position - Position object { top, left, bottom } for absolute positioning
 * @param isOpen - Whether the menu is open
 * @param onClose - Callback when menu should close
 * @param menuRef - Ref to the menu element
 * @returns Menu positioning styles and handlers
 */
const useMenuPositioning = (
  position: MenuPosition,
  isOpen: boolean,
  onClose: () => void,
  menuRef: RefObject<HTMLElement>
) => {
  // Calculate responsive positioning
  const getMenuPosition = useCallback((): CSSProperties => {
    const isMobile = window.innerWidth < 640;
    const viewportHeight = window.innerHeight;

    if (isMobile) {
      // On mobile, calculate bottom position dynamically to appear above the input
      // Use the bottom value which is calculated as: window.innerHeight - textarea.top + spacing
      const inputBottom = position.bottom || 90; // Use provided bottom or default

      return {
        position: 'fixed' as const,
        bottom: `${inputBottom}px`, // Position above the input with spacing already included
        left: '16px',
        right: '16px',
        width: 'auto',
        maxWidth: 'calc(100vw - 32px)',
        maxHeight: 'min(50vh, 300px)', // Limit to smaller of 50vh or 300px
      };
    }

    // On desktop, use provided position but ensure it stays on screen
    return {
      position: 'fixed' as const,
      top: `${Math.max(16, Math.min(position.top || 0, viewportHeight - 316))}px`,
      left: `${position.left || 0}px`,
      width: 'min(400px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: '300px',
    };
  }, [position]);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node) && isOpen) {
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
    getMenuPosition,
  };
};

export default useMenuPositioning;

// ============================================================
// useCommandMenu
// ============================================================

/**
 * Hook for managing command menu functionality
 * @param params - Hook parameters
 * @param params.selectedProject - Currently selected project
 * @param params.authenticatedFetch - Authenticated fetch function
 * @param params.onBuiltInCommand - Callback for built-in command results
 * @param params.currentSessionId - Current session ID
 * @param params.provider - Current provider (claude/cursor/codex)
 * @param params.claudeModel - Claude model
 * @param params.cursorModel - Cursor model
 * @param params.tokenBudget - Token budget info
 * @returns Command menu state and handlers
 */
export function useCommandMenu({
  selectedProject,
  authenticatedFetch: authFetch,
  onBuiltInCommand: _onBuiltInCommand,
  currentSessionId,
  provider,
  claudeModel,
  cursorModel,
  tokenBudget,
}: {
  selectedProject: ProjectViewModel | null;
  authenticatedFetch: typeof fetch;
  onBuiltInCommand?: (result: CommandResult) => void;
  currentSessionId: string | null;
  provider: string;
  claudeModel: string;
  cursorModel: string;
  tokenBudget: TokenBudget;
}) {
  const [slashCommands, setSlashCommands] = useState<Command[]>([]);
  const [showCommandMenu, setShowCommandMenu] = useState<boolean>(false);
  const [slashPosition, setSlashPosition] = useState<number>(-1);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState<number>(-1);

  // Fetch commands when project changes
  useEffect(() => {
    const fetchCommands = async () => {
      if (!selectedProject) return;

      try {
        const response = await authFetch('/api/commands/list', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            projectPath: selectedProject.path,
          }),
        });

        if (!response.ok) {
          throw new Error('Failed to fetch commands');
        }

        const data = await response.json();

        // Combine built-in and custom commands
        const allCommands: Command[] = [
          ...(data.builtIn || []).map((cmd: Command) => ({ ...cmd, type: 'built-in' })),
          ...(data.custom || []).map((cmd: Command) => ({ ...cmd, type: 'custom' })),
        ];

        setSlashCommands(allCommands);

        // Load command history from localStorage
        const historyKey = `command_history_${selectedProject.name}`;
        const history = safeLocalStorage.getItem(historyKey);
        if (history) {
          try {
            const parsedHistory = JSON.parse(history) as Record<string, number>;
            // Sort commands by usage frequency
            const sortedCommands = [...allCommands].sort((a, b) => {
              const aCount = parsedHistory[a.name] || 0;
              const bCount = parsedHistory[b.name] || 0;
              return bCount - aCount;
            });
            setSlashCommands(sortedCommands);
          } catch (_e) {
            log.error('Error parsing command history', { err: _e });
          }
        }
      } catch (_error) {
        log.error('Error fetching slash commands', { err: _error });
        setSlashCommands([]);
      }
    };

    fetchCommands();
  }, [selectedProject, authFetch]);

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
  const filteredCommands = useMemo(() => {
    if (!commandQuery) return slashCommands;
    if (!fuse) return [];

    const results = fuse.search(commandQuery);
    return results.map((result) => result.item);
  }, [commandQuery, slashCommands, fuse]);

  // Handle custom command execution
  const handleCustomCommand = useCallback(
    async (result: CommandResult, args: string[], setInput: Dispatch<SetStateAction<string>>) => {
      const { content, hasBashCommands } = result;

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
    },
    []
  );

  // Execute a command
  const executeCommand = useCallback(
    async (command: Command, input: string) => {
      if (!command || !selectedProject) return;

      try {
        // Parse command and arguments from current input
        const commandMatch = input.match(new RegExp(`${command.name}\\s*(.*)`));
        const args = commandMatch && commandMatch[1] ? commandMatch[1].trim().split(/\s+/) : [];

        // Prepare context for command execution
        const context = {
          projectPath: selectedProject.path,
          projectName: selectedProject.name,
          sessionId: currentSessionId,
          provider,
          model: provider === 'cursor' ? cursorModel : claudeModel,
          tokenUsage: tokenBudget,
        };

        // Call the execute endpoint
        const response = await authFetch('/api/commands/execute', {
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

        // Update command usage history
        const historyKey = `command_history_${selectedProject.name}`;
        const history = safeLocalStorage.getItem(historyKey);
        const commandHistory = history ? (JSON.parse(history) as Record<string, number>) : {};
        commandHistory[command.name] = (commandHistory[command.name] || 0) + 1;
        safeLocalStorage.setItem(historyKey, JSON.stringify(commandHistory));

        return { result, args };
      } catch (_error) {
        log.error('Error executing command', { err: _error });
        throw _error;
      }
    },
    [selectedProject, currentSessionId, provider, claudeModel, cursorModel, tokenBudget, authFetch]
  );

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
    resetCommandMenu,
  };
}
