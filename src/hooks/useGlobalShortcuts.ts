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
  'toggle-editor': () => {
    window.dispatchEvent(new Event('toggle-editor'));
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
  'toggle-memory': () => {
    window.dispatchEvent(new Event('toggle-memory'));
  },
  'toggle-harness': () => {
    window.dispatchEvent(new Event('toggle-harness'));
  },
  'toggle-scheduler': () => {
    window.dispatchEvent(new Event('toggle-scheduler'));
  },
  // Tab navigation
  'tab-chat': (cb) => cb.setActiveTab('chat'),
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
  'manage-session-links': () => {
    window.dispatchEvent(new Event('manage-session-links'));
  },
  // Settings
  'open-settings': (cb) => cb.setShowSettings(!cb.showSettings),
  // Input
  'toggle-input-autohide': () => {
    window.dispatchEvent(new Event('toggle-input-autohide'));
  },
  // Help
  'show-shortcut-help': () => {
    window.dispatchEvent(new Event('toggle-shortcut-help'));
  },
};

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
