import { useEffect, useMemo } from 'react';

import { matchesKeyEvent } from '@/hooks/useKeyboardShortcutConfig';

import type { ShortcutAction, ShortcutEntry } from '@/hooks/useKeyboardShortcutConfig';

export interface GlobalShortcutCallbacks {
  setActiveTab: (tab: string) => void;
  showSettings: boolean;
  setShowSettings: (show: boolean) => void;
  setShowGlobalSearch: (show: boolean | ((prev: boolean) => boolean)) => void;
  setIsSplitEnabled: (enabled: boolean) => void;
  activeTab: string;
}

const ACTION_HANDLERS: Record<ShortcutAction, (callbacks: GlobalShortcutCallbacks) => void> = {
  // FAB area - use custom events so ChatInterface can listen
  'toggle-outline': () => {
    window.dispatchEvent(new Event('toggle-outline'));
  },
  'toggle-terminal': () => {
    window.dispatchEvent(new Event('toggle-floating-terminal'));
  },
  'toggle-debug': () => {
    window.dispatchEvent(new Event('toggle-debug'));
  },
  'toggle-notebook': () => {
    window.dispatchEvent(new Event('toggle-notebook'));
  },
  'toggle-canvas': () => {
    window.dispatchEvent(new Event('toggle-canvas'));
  },
  // Tab navigation
  'tab-chat': (cb) => cb.setActiveTab('chat'),
  'tab-files': (cb) => cb.setActiveTab('files'),
  'tab-git': (cb) => cb.setActiveTab('git'),
  'tab-archives': (cb) => cb.setActiveTab('archives'),
  'toggle-split-view': (cb) => {
    if (cb.activeTab === 'chat') {
      // Read current value from localStorage since setter only takes boolean
      const current = localStorage.getItem('splitViewEnabled') === 'true';
      cb.setIsSplitEnabled(!current);
    }
  },
  // Sidebar - use custom event since state lives inside Sidebar component
  'new-project': () => {
    window.dispatchEvent(new Event('show-new-project'));
  },
  'quick-search': (cb) => cb.setShowGlobalSearch((prev: boolean) => !prev),
  'toggle-sidebar': () => {
    window.dispatchEvent(new Event('toggle-sidebar'));
  },
  // Settings
  'open-settings': (cb) => cb.setShowSettings(!cb.showSettings),
  // Help
  'show-shortcut-help': () => {
    window.dispatchEvent(new Event('toggle-shortcut-help'));
  },
};

// Actions that should work even when focus is in an input/textarea
const INPUT_ALLOWED_ACTIONS = new Set<ShortcutAction>(['show-shortcut-help']);

export function useGlobalShortcuts(
  shortcuts: ShortcutEntry[],
  callbacks: GlobalShortcutCallbacks
): void {
  // Memoize callbacks to avoid re-registering on every render
  const cb = useMemo(
    () => callbacks,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      callbacks.setActiveTab,
      callbacks.showSettings,
      callbacks.setShowSettings,
      callbacks.setShowGlobalSearch,
      callbacks.setIsSplitEnabled,
      callbacks.activeTab,
    ]
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Check for matches against all shortcuts
      for (const shortcut of shortcuts) {
        if (matchesKeyEvent(shortcut.config, e)) {
          // Don't trigger most shortcuts when typing in input fields
          const target = e.target as HTMLElement;
          if (
            !INPUT_ALLOWED_ACTIONS.has(shortcut.action) &&
            (target.tagName === 'INPUT' ||
              target.tagName === 'TEXTAREA' ||
              target.isContentEditable)
          ) {
            return;
          }

          e.preventDefault();
          const actionHandler = ACTION_HANDLERS[shortcut.action];
          actionHandler(cb);
          return;
        }
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [shortcuts, cb]);
}
