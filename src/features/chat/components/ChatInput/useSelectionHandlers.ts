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

interface SessionPick {
  id: string;
  projectPath: string;
  title: string;
}

interface UseSelectionHandlersReturn {
  selectFile: (file: FileItem) => void;
  selectCommand: (command: Command) => void;
  selectSession: (
    session: SessionPick,
    starPosition: number,
    currentInput: string,
    setInputArg: (v: string) => void,
    setCursorPositionArg: (n: number) => void,
    textareaRefArg: React.RefObject<HTMLTextAreaElement>
  ) => void;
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

  const selectSession = useCallback(
    (
      session: SessionPick,
      starPosition: number,
      currentInput: string,
      setInputArg: (v: string) => void,
      setCursorPositionArg: (n: number) => void,
      textareaRefArg: React.RefObject<HTMLTextAreaElement>
    ) => {
      if (starPosition < 0) return;
      // Strip CR/LF AND square brackets from the title. Brackets must be stripped
      // in pairs (both `[` and `]`) — when a referenced session's lastUserMessage
      // itself contains a session-ref markdown fragment, leaving `[` while
      // removing `]` produces an unbalanced bracket in the insert, which makes
      // CommonMark misparse the link (inner [..](..) wins, outer `[##` leaks as
      // bare text). See regression: session-ref-bracket-balance.test.ts.
      const safeTitle = session.title.replace(/[\r\n[\]]+/g, ' ').trim();
      const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
      const insert = `*[${label}](${session.projectPath}::${session.id})`;

      // Find the end of the current query (whitespace or newline, or end of string).
      const tail = currentInput.slice(starPosition + 1);
      const endOffset = tail.search(/[\s\n]/);
      const queryEnd = endOffset === -1 ? currentInput.length : starPosition + 1 + endOffset;

      const before = currentInput.slice(0, starPosition);
      const after = currentInput.slice(queryEnd);
      const next = `${before}${insert}${after}`;
      setInputArg(next);

      const nextCursor = before.length + insert.length;
      setCursorPositionArg(nextCursor);
      requestAnimationFrame(() => {
        const ta = textareaRefArg.current;
        if (ta) {
          if (!ta.matches(':focus')) ta.focus();
          ta.setSelectionRange(nextCursor, nextCursor);
        }
      });
    },
    []
  );

  return { selectFile, selectCommand, selectSession };
}
