import { useCallback, useMemo, useSyncExternalStore } from 'react';

// All configurable shortcut actions
export type ShortcutAction =
  // Bottom-right FAB area
  | 'toggle-outline'
  | 'toggle-editor'
  | 'toggle-debug'
  | 'toggle-notebook'
  | 'toggle-canvas'
  | 'toggle-memory'
  | 'toggle-harness'
  | 'toggle-scheduler'
  // Top-right tabs
  | 'tab-chat'
  | 'tab-archives'
  | 'toggle-split-view'
  // Top-left sidebar
  | 'new-project'
  | 'quick-search'
  | 'toggle-sidebar'
  | 'manage-session-links'
  // Bottom-left
  | 'open-settings'
  // Input
  | 'toggle-input-autohide'
  // Help
  | 'show-shortcut-help';

export interface ShortcutModifiers {
  meta: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

export interface ShortcutConfig {
  modifiers: ShortcutModifiers;
  key: string;
}

export interface ShortcutEntry {
  action: ShortcutAction;
  label: string;
  group: 'fab' | 'tabs' | 'sidebar' | 'settings' | 'help';
  config: ShortcutConfig;
}

const DEFAULT_MODIFIERS: ShortcutModifiers = {
  meta: true,
  ctrl: true,
  shift: true,
  alt: false,
};

export const SHORTCUT_GROUPS: Record<string, string> = {
  fab: 'Floating Actions',
  tabs: 'Tab Navigation',
  sidebar: 'Sidebar',
  settings: 'Settings',
  help: 'Help',
};

export const DEFAULT_SHORTCUTS: ShortcutEntry[] = [
  // FAB area
  {
    action: 'toggle-outline',
    label: 'Outline',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'o' },
  },
  {
    action: 'toggle-editor',
    label: 'Editor',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 't' },
  },
  {
    action: 'toggle-debug',
    label: 'Debug',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'd' },
  },
  {
    action: 'toggle-notebook',
    label: 'Notebook',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'b' },
  },
  {
    action: 'toggle-canvas',
    label: 'Canvas',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'p' },
  },
  {
    action: 'toggle-memory',
    label: 'Memory',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'm' },
  },
  {
    action: 'toggle-harness',
    label: 'Harness',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'w' },
  },
  {
    action: 'toggle-scheduler',
    label: 'Scheduler',
    group: 'fab',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'u' },
  },
  // Tabs
  {
    action: 'tab-chat',
    label: 'Chat Tab',
    group: 'tabs',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'c' },
  },
  {
    action: 'tab-archives',
    label: 'Archives Tab',
    group: 'tabs',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'a' },
  },
  {
    action: 'toggle-split-view',
    label: 'Split View',
    group: 'tabs',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 's' },
  },
  // Sidebar
  {
    action: 'new-project',
    label: 'New Project',
    group: 'sidebar',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'n' },
  },
  {
    action: 'quick-search',
    label: 'Quick Search',
    group: 'sidebar',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'k' },
  },
  {
    action: 'toggle-sidebar',
    label: 'Toggle Sidebar',
    group: 'sidebar',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'l' },
  },
  {
    action: 'manage-session-links',
    label: 'Session Links',
    group: 'sidebar',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'r' },
  },
  // Settings
  {
    action: 'open-settings',
    label: 'Settings',
    group: 'settings',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'e' },
  },
  // Input
  {
    action: 'toggle-input-autohide',
    label: 'Toggle Input Auto-hide',
    group: 'settings',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'i' },
  },
  // Help
  {
    action: 'show-shortcut-help',
    label: 'Shortcut Help',
    group: 'help',
    config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'h' },
  },
];

const STORAGE_KEY = 'keyboard-shortcuts';

// Shared external store so all hook instances share the same state
let currentShortcuts: ShortcutEntry[] = loadShortcutsFromStorage();
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ShortcutEntry[] {
  return currentShortcuts;
}

function loadShortcutsFromStorage(): ShortcutEntry[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored)
      return DEFAULT_SHORTCUTS.map((s) => ({
        ...s,
        config: { modifiers: { ...s.config.modifiers }, key: s.config.key },
      }));

    const parsed = JSON.parse(stored) as Record<string, ShortcutConfig>;
    return DEFAULT_SHORTCUTS.map((entry) => {
      const override = parsed[entry.action];
      if (override) {
        return { ...entry, config: { modifiers: { ...override.modifiers }, key: override.key } };
      }
      return {
        ...entry,
        config: { modifiers: { ...entry.config.modifiers }, key: entry.config.key },
      };
    });
  } catch {
    return DEFAULT_SHORTCUTS.map((s) => ({
      ...s,
      config: { modifiers: { ...s.config.modifiers }, key: s.config.key },
    }));
  }
}

function saveShortcuts(shortcuts: ShortcutEntry[]): void {
  const configMap: Record<string, ShortcutConfig> = {};
  for (const entry of shortcuts) {
    configMap[entry.action] = entry.config;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(configMap));
  currentShortcuts = shortcuts;
  emitChange();
}

export function shortcutConfigToString(config: ShortcutConfig): string {
  const parts: string[] = [];
  if (config.modifiers.ctrl) parts.push('Ctrl');
  if (config.modifiers.meta) parts.push('Cmd');
  if (config.modifiers.shift) parts.push('Shift');
  if (config.modifiers.alt) parts.push('Alt');
  parts.push(config.key.toUpperCase());
  return parts.join('+');
}

export function shortcutConfigToSymbol(config: ShortcutConfig): string {
  const parts: string[] = [];
  if (config.modifiers.ctrl) parts.push('\u2303');
  if (config.modifiers.meta) parts.push('\u2318');
  if (config.modifiers.shift) parts.push('\u21E7');
  if (config.modifiers.alt) parts.push('\u2325');
  parts.push(config.key.toUpperCase());
  return parts.join('');
}

export function matchesKeyEvent(config: ShortcutConfig, e: KeyboardEvent): boolean {
  return (
    e.metaKey === config.modifiers.meta &&
    e.ctrlKey === config.modifiers.ctrl &&
    e.shiftKey === config.modifiers.shift &&
    e.altKey === config.modifiers.alt &&
    e.key.toLowerCase() === config.key.toLowerCase()
  );
}

export function findConflicts(shortcuts: ShortcutEntry[]): Map<string, ShortcutAction[]> {
  const comboMap = new Map<string, ShortcutAction[]>();
  for (const entry of shortcuts) {
    const key = shortcutConfigToString(entry.config);
    const existing = comboMap.get(key) || [];
    existing.push(entry.action);
    comboMap.set(key, existing);
  }
  // Only return entries with conflicts
  const conflicts = new Map<string, ShortcutAction[]>();
  for (const [key, actions] of comboMap) {
    if (actions.length > 1) {
      conflicts.set(key, actions);
    }
  }
  return conflicts;
}

export function useKeyboardShortcutConfig() {
  const shortcuts = useSyncExternalStore(subscribe, getSnapshot);

  const updateShortcut = useCallback((action: ShortcutAction, config: ShortcutConfig) => {
    const updated = currentShortcuts.map((entry) =>
      entry.action === action
        ? { ...entry, config: { modifiers: { ...config.modifiers }, key: config.key } }
        : entry
    );
    saveShortcuts(updated);
  }, []);

  const resetToDefaults = useCallback(() => {
    const defaults = DEFAULT_SHORTCUTS.map((s) => ({
      ...s,
      config: { modifiers: { ...s.config.modifiers }, key: s.config.key },
    }));
    saveShortcuts(defaults);
  }, []);

  const conflicts = useMemo(() => findConflicts(shortcuts), [shortcuts]);

  return { shortcuts, updateShortcut, resetToDefaults, conflicts };
}
