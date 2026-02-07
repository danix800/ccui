import { useCallback } from 'react';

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
}) {
  const selectFile = useCallback((file) => {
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
    setFileMentions(prev => (prev.includes(file.path) ? prev : [...prev, file.path]));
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
  }, [input, atSymbolPosition, setInput, setCursorPosition, setFileMentions, setShowFileDropdown, setAtSymbolPosition, textareaRef]);

  const selectCommand = useCallback((command) => {
    const beforeSlash = input.slice(0, slashPosition);
    const afterCommand = input.slice(cursorPosition);
    const newInput = beforeSlash + '/' + command.name + ' ' + afterCommand;
    const newCursorPos = slashPosition + command.name.length + 2;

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
    updateCommandStats(command.name);
  }, [input, slashPosition, cursorPosition, setInput, setCursorPosition, resetCommandMenu, updateCommandStats, textareaRef]);

  return { selectFile, selectCommand };
}
