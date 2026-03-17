import { useCallback } from 'react';

import type { Command } from '@/utils/commandGrouper';

interface FileItem {
  path: string;
}

interface UseSelectionHandlersParams {
  input: string;
  atSymbolPosition: number;
  slashPosition: number;
  cursorPosition: number;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setCursorPosition: React.Dispatch<React.SetStateAction<number>>;
  setFileMentions: React.Dispatch<React.SetStateAction<string[]>>;
  setShowFileDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setAtSymbolPosition: React.Dispatch<React.SetStateAction<number>>;
  resetCommandMenu: () => void;
  updateCommandStats: (commandName: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
}

interface UseSelectionHandlersReturn {
  selectFile: (file: FileItem) => void;
  selectCommand: (command: Command) => void;
}

/**
 * Hook for handling file and command selection in chat input
 */
export function useSelectionHandlers({
  input,
  atSymbolPosition,
  slashPosition,
  cursorPosition,
  setInput,
  setCursorPosition,
  setFileMentions,
  setShowFileDropdown,
  setAtSymbolPosition,
  resetCommandMenu,
  updateCommandStats,
  textareaRef,
}: UseSelectionHandlersParams): UseSelectionHandlersReturn {
  const selectFile = useCallback(
    (file: FileItem) => {
      const textBeforeAt = input.slice(0, atSymbolPosition);
      const textAfterAtQuery = input.slice(atSymbolPosition);
      const spaceIndex = textAfterAtQuery.indexOf(' ');
      const textAfterQuery = spaceIndex !== -1 ? textAfterAtQuery.slice(spaceIndex) : '';
      const newInput = textBeforeAt + file.path + ' ' + textAfterQuery;
      const newCursorPos = textBeforeAt.length + file.path.length + 1;

      if (textareaRef.current && !textareaRef.current.matches(':focus')) {
        textareaRef.current.focus();
      }
      setInput(newInput);
      setCursorPosition(newCursorPos);
      setFileMentions((prev) => (prev.includes(file.path) ? prev : [...prev, file.path]));
      setShowFileDropdown(false);
      setAtSymbolPosition(-1);

      if (textareaRef.current) {
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
            if (!textareaRef.current.matches(':focus')) textareaRef.current.focus();
          }
        });
      }
    },
    [
      input,
      atSymbolPosition,
      setInput,
      setCursorPosition,
      setFileMentions,
      setShowFileDropdown,
      setAtSymbolPosition,
      textareaRef,
    ]
  );

  const selectCommand = useCallback(
    (command: Command) => {
      const beforeSlash = input.slice(0, slashPosition);
      const afterCommand = input.slice(cursorPosition);
      // command.name already includes the leading "/" (e.g., "/help")
      const commandText = command.name?.startsWith('/') ? command.name : `/${command.name}`;
      const newInput = beforeSlash + commandText + ' ' + afterCommand;
      const newCursorPos = beforeSlash.length + commandText.length + 1;

      setInput(newInput);
      setCursorPosition(newCursorPos);
      resetCommandMenu();

      if (textareaRef.current) {
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
            textareaRef.current.focus();
          }
        });
      }
      updateCommandStats(command.name || '');
    },
    [
      input,
      slashPosition,
      cursorPosition,
      setInput,
      setCursorPosition,
      resetCommandMenu,
      updateCommandStats,
      textareaRef,
    ]
  );

  return { selectFile, selectCommand };
}
