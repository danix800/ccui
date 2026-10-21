import { useCallback } from 'react';

import type { SessionPickerItem } from '@/hooks/useSessionMentions';
import type { Command } from '@/utils/commandGrouper';
import type { SessionListItem } from '@shared/models';

interface FileItem {
  path: string;
}

interface KnowledgeItem {
  id: string;
  content: string;
}

interface UseKeyboardHandlersParams {
  showCommandMenu: boolean;
  filteredCommands: Command[];
  selectedCommandIndex: number;
  handleCommandKeyDown: (e: React.KeyboardEvent) => boolean;
  selectCommand: (command: Command) => void;
  showFileDropdown: boolean;
  filteredFiles: FileItem[];
  selectedFileIndex: number;
  setSelectedFileIndex: React.Dispatch<React.SetStateAction<number>>;
  selectFile: (file: FileItem) => void;
  setShowFileDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  showKnowledgeDropdown?: boolean;
  knowledgeEntries?: KnowledgeItem[];
  knowledgeSelectedIndex?: number;
  setKnowledgeSelectedIndex?: React.Dispatch<React.SetStateAction<number>>;
  selectKnowledge?: (entry: KnowledgeItem) => void;
  setShowKnowledgeDropdown?: React.Dispatch<React.SetStateAction<boolean>>;
  showSessionDropdown?: boolean;
  sessionSelectedIndex?: number;
  filteredSessions?: SessionPickerItem[];
  setSessionSelectedIndex?: React.Dispatch<React.SetStateAction<number>>;
  setShowSessionDropdown?: React.Dispatch<React.SetStateAction<boolean>>;
  onSelectSession?: (s: SessionPickerItem) => void;
  provider: string;
  permissionMode: string;
  setPermissionMode: React.Dispatch<React.SetStateAction<string>>;
  selectedSession: SessionListItem | null;
  sendByCtrlEnter: boolean;
  handleSubmit: (e: React.FormEvent | React.KeyboardEvent) => void;
  promptSuggestion?: string | null;
  onAcceptSuggestion?: () => string | null;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
}

interface UseKeyboardHandlersReturn {
  handleKeyDown: (e: React.KeyboardEvent) => void;
}

/**
 * Hook for handling keyboard events in chat input
 */
export function useKeyboardHandlers({
  showCommandMenu,
  filteredCommands,
  selectedCommandIndex,
  handleCommandKeyDown,
  selectCommand,
  showFileDropdown,
  filteredFiles,
  selectedFileIndex,
  setSelectedFileIndex,
  selectFile,
  setShowFileDropdown,
  showKnowledgeDropdown,
  knowledgeEntries,
  knowledgeSelectedIndex,
  setKnowledgeSelectedIndex,
  selectKnowledge,
  setShowKnowledgeDropdown,
  showSessionDropdown,
  sessionSelectedIndex,
  filteredSessions,
  setSessionSelectedIndex,
  setShowSessionDropdown,
  onSelectSession,
  provider,
  permissionMode,
  setPermissionMode,
  selectedSession,
  sendByCtrlEnter,
  handleSubmit,
  promptSuggestion,
  onAcceptSuggestion,
  input,
  setInput,
}: UseKeyboardHandlersParams): UseKeyboardHandlersReturn {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Handle command menu navigation
      if (showCommandMenu && filteredCommands.length > 0) {
        if (handleCommandKeyDown(e)) return;
        if (e.key === 'Tab' || e.key === 'Enter') {
          e.preventDefault();
          if (selectedCommandIndex >= 0) {
            selectCommand(filteredCommands[selectedCommandIndex]);
          } else if (filteredCommands.length > 0) {
            selectCommand(filteredCommands[0]);
          }
          return;
        }
      }

      // Handle file dropdown navigation
      if (showFileDropdown && filteredFiles.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedFileIndex((prev) => (prev < filteredFiles.length - 1 ? prev + 1 : 0));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedFileIndex((prev) => (prev > 0 ? prev - 1 : filteredFiles.length - 1));
          return;
        }
        if (e.key === 'Tab' || e.key === 'Enter') {
          e.preventDefault();
          if (selectedFileIndex >= 0) {
            selectFile(filteredFiles[selectedFileIndex]);
          } else if (filteredFiles.length > 0) {
            selectFile(filteredFiles[0]);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowFileDropdown(false);
          return;
        }
      }

      // Handle session dropdown navigation (priority over knowledge)
      if (showSessionDropdown && filteredSessions && filteredSessions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSessionSelectedIndex?.((i) => Math.min(i + 1, filteredSessions.length - 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSessionSelectedIndex?.((i) => Math.max(i - 1, 0));
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          if (sessionSelectedIndex !== undefined && sessionSelectedIndex >= 0) {
            e.preventDefault();
            onSelectSession?.(filteredSessions[sessionSelectedIndex]);
            setShowSessionDropdown?.(false);
            return;
          }
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowSessionDropdown?.(false);
          return;
        }
      }

      // Handle knowledge dropdown navigation
      if (showKnowledgeDropdown && knowledgeEntries && knowledgeEntries.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setKnowledgeSelectedIndex?.((prev) =>
            prev < knowledgeEntries.length - 1 ? prev + 1 : 0
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setKnowledgeSelectedIndex?.((prev) =>
            prev > 0 ? prev - 1 : knowledgeEntries.length - 1
          );
          return;
        }
        if (e.key === 'Tab' || e.key === 'Enter') {
          e.preventDefault();
          const idx = knowledgeSelectedIndex ?? -1;
          if (idx >= 0) {
            selectKnowledge?.(knowledgeEntries[idx]);
          } else if (knowledgeEntries.length > 0) {
            selectKnowledge?.(knowledgeEntries[0]);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowKnowledgeDropdown?.(false);
          return;
        }
      }

      // Handle Tab key — suggestion acceptance takes priority over mode switching
      if (e.key === 'Tab' && !showFileDropdown && !showCommandMenu) {
        e.preventDefault();
        // If input is empty and we have a suggestion, accept it
        if (!input.trim() && promptSuggestion && onAcceptSuggestion) {
          const text = onAcceptSuggestion();
          if (text) {
            setInput(text);
            return;
          }
        }
        // Fallback: cycle permission modes
        const modes =
          provider === 'codex' || provider === 'opencode' || provider === 'dsh'
            ? ['default', 'acceptEdits', 'bypassPermissions']
            : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
        const currentIndex = modes.indexOf(permissionMode);
        const nextIndex = (currentIndex + 1) % modes.length;
        const newMode = modes[nextIndex];
        setPermissionMode(newMode);

        if (selectedSession?.id) {
          localStorage.setItem(`permissionMode-${selectedSession.id}`, newMode);
        }
        return;
      }

      // Handle Right Arrow — accept suggestion when input is empty
      if (e.key === 'ArrowRight' && !input.trim() && promptSuggestion && onAcceptSuggestion) {
        const text = onAcceptSuggestion();
        if (text) {
          e.preventDefault();
          setInput(text);
          return;
        }
      }

      // Handle Enter key
      if (e.key === 'Enter') {
        if ((e.nativeEvent as KeyboardEvent).isComposing) return;

        if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
          e.preventDefault();
          handleSubmit(e);
        } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
          if (!sendByCtrlEnter) {
            e.preventDefault();
            handleSubmit(e);
          }
        }
      }
    },
    [
      showCommandMenu,
      filteredCommands,
      selectedCommandIndex,
      handleCommandKeyDown,
      selectCommand,
      showFileDropdown,
      filteredFiles,
      selectedFileIndex,
      setSelectedFileIndex,
      selectFile,
      setShowFileDropdown,
      showKnowledgeDropdown,
      knowledgeEntries,
      knowledgeSelectedIndex,
      setKnowledgeSelectedIndex,
      selectKnowledge,
      setShowKnowledgeDropdown,
      showSessionDropdown,
      sessionSelectedIndex,
      filteredSessions,
      setSessionSelectedIndex,
      setShowSessionDropdown,
      onSelectSession,
      provider,
      permissionMode,
      setPermissionMode,
      selectedSession,
      sendByCtrlEnter,
      handleSubmit,
      promptSuggestion,
      onAcceptSuggestion,
      input,
      setInput,
    ]
  );

  return { handleKeyDown };
}
