import { useEffect } from 'react';

import type { SetStateAction } from 'react';
import type React from 'react';

type KeyboardShortcutsOptions<TContent = never> = {
  handleSave?: () => void;
  onClose?: () => void;
  content?: TContent;
};

/**
 * Hook for handling keyboard shortcuts (Ctrl/Cmd+S for save, Escape for close)
 * Consolidated from useKeyboardShortcuts, useCodeEditorKeyboardShortcuts, and useGlobalKeyboardShortcuts
 *
 * @param {Object|*} options - Options object or content (for backward compatibility)
 * @param {Function} options.handleSave - Save handler
 * @param {Function} options.onClose - Close handler
 * @param {*} options.content - Content dependency for effect (optional)
 * @param {Function} handleSaveFn - Save handler (positional arg for backward compat)
 * @param {Function} onCloseFn - Close handler (positional arg for backward compat)
 */
export function useKeyboardShortcuts<TContent = never>(
  options?: KeyboardShortcutsOptions<TContent> | TContent,
  handleSaveFn?: () => void,
  onCloseFn?: () => void
): void {
  const isOptionsObject = <TContent>(
    value: KeyboardShortcutsOptions<TContent> | TContent | undefined
  ): value is KeyboardShortcutsOptions<TContent> => {
    return Boolean(
      value && typeof value === 'object' && 'handleSave' in value && !Array.isArray(value)
    );
  };

  // Support both object and positional argument signatures
  const isObjectArgs = isOptionsObject(options);

  const handleSave = isObjectArgs ? options.handleSave : handleSaveFn;
  const onClose = isObjectArgs ? options.onClose : onCloseFn;
  const content = isObjectArgs ? options.content : options;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 's') {
          e.preventDefault();
          handleSave?.();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onClose?.();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [content, handleSave, onClose]);
}

// Backward compatibility alias
export const useCodeEditorKeyboardShortcuts = useKeyboardShortcuts;

/**
 * Hook for managing global keyboard shortcuts
 * Handles the global search shortcut (Cmd/Ctrl+K)
 * Previously in useGlobalKeyboardShortcuts.js
 */
export function useGlobalKeyboardShortcuts({
  setShowGlobalSearch,
}: {
  setShowGlobalSearch: React.Dispatch<SetStateAction<boolean>>;
}): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      // Check for Cmd+K on Mac or Ctrl+K on Windows/Linux
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowGlobalSearch((prev) => !prev);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [setShowGlobalSearch]);
}
