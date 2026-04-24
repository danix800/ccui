import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  useKeyboardShortcutConfig,
  shortcutConfigToString,
  shortcutConfigToSymbol,
  matchesKeyEvent,
  findConflicts,
  DEFAULT_SHORTCUTS,
  SHORTCUT_GROUPS,
} from '@/hooks/useKeyboardShortcutConfig';

import type { ShortcutConfig } from '@/hooks/useKeyboardShortcutConfig';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const STORAGE_KEY = 'keyboard-shortcuts';

function makeConfig(
  key: string,
  overrides: Partial<ShortcutConfig['modifiers']> = {}
): ShortcutConfig {
  return {
    modifiers: {
      meta: false,
      ctrl: false,
      shift: false,
      alt: false,
      ...overrides,
    },
    key,
  };
}

function makeKeyEvent(key: string, modifiers: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  } as KeyboardEvent;
}

describe('shortcutConfigToString', () => {
  it('returns just the key when no modifiers', () => {
    const config = makeConfig('a');
    expect(shortcutConfigToString(config)).toBe('A');
  });

  it('includes Ctrl when ctrl is true', () => {
    const config = makeConfig('a', { ctrl: true });
    expect(shortcutConfigToString(config)).toBe('Ctrl+A');
  });

  it('includes Cmd when meta is true', () => {
    const config = makeConfig('a', { meta: true });
    expect(shortcutConfigToString(config)).toBe('Cmd+A');
  });

  it('includes Shift when shift is true', () => {
    const config = makeConfig('a', { shift: true });
    expect(shortcutConfigToString(config)).toBe('Shift+A');
  });

  it('includes Alt when alt is true', () => {
    const config = makeConfig('a', { alt: true });
    expect(shortcutConfigToString(config)).toBe('Alt+A');
  });

  it('joins multiple modifiers in order: Ctrl, Cmd, Shift, Alt', () => {
    const config = makeConfig('x', { ctrl: true, meta: true, shift: true, alt: true });
    expect(shortcutConfigToString(config)).toBe('Ctrl+Cmd+Shift+Alt+X');
  });

  it('uppercases the key', () => {
    const config = makeConfig('z');
    expect(shortcutConfigToString(config)).toBe('Z');
  });
});

describe('shortcutConfigToSymbol', () => {
  it('returns just the key when no modifiers', () => {
    const config = makeConfig('a');
    expect(shortcutConfigToSymbol(config)).toBe('A');
  });

  it('includes ctrl symbol \u2303', () => {
    const config = makeConfig('a', { ctrl: true });
    expect(shortcutConfigToSymbol(config)).toContain('\u2303');
  });

  it('includes meta symbol \u2318', () => {
    const config = makeConfig('a', { meta: true });
    expect(shortcutConfigToSymbol(config)).toContain('\u2318');
  });

  it('includes shift symbol \u21E7', () => {
    const config = makeConfig('a', { shift: true });
    expect(shortcutConfigToSymbol(config)).toContain('\u21E7');
  });

  it('includes alt symbol \u2325', () => {
    const config = makeConfig('a', { alt: true });
    expect(shortcutConfigToSymbol(config)).toContain('\u2325');
  });

  it('produces correct combined symbol string', () => {
    const config = makeConfig('o', { ctrl: true, meta: true });
    const result = shortcutConfigToSymbol(config);
    expect(result).toBe('\u2303\u2318O');
  });
});

describe('matchesKeyEvent', () => {
  it('matches when all conditions are equal', () => {
    const config = makeConfig('a', { meta: true, ctrl: true });
    const event = makeKeyEvent('a', { metaKey: true, ctrlKey: true });
    expect(matchesKeyEvent(config, event)).toBe(true);
  });

  it('does not match when key differs', () => {
    const config = makeConfig('a');
    const event = makeKeyEvent('b');
    expect(matchesKeyEvent(config, event)).toBe(false);
  });

  it('does not match when modifier differs', () => {
    const config = makeConfig('a', { meta: true });
    const event = makeKeyEvent('a', { metaKey: false });
    expect(matchesKeyEvent(config, event)).toBe(false);
  });

  it('matches case-insensitively', () => {
    const config = makeConfig('A');
    const event = makeKeyEvent('a');
    expect(matchesKeyEvent(config, event)).toBe(true);
  });

  it('does not match when shiftKey differs', () => {
    const config = makeConfig('s', { shift: true });
    const event = makeKeyEvent('s', { shiftKey: false });
    expect(matchesKeyEvent(config, event)).toBe(false);
  });
});

describe('findConflicts', () => {
  it('returns empty map when no conflicts', () => {
    const shortcuts = DEFAULT_SHORTCUTS;
    const conflicts = findConflicts(shortcuts);
    // Default shortcuts should not conflict with each other
    expect(conflicts.size).toBe(0);
  });

  it('detects conflicts when two shortcuts share the same key combo', () => {
    const shortcuts = [
      { ...DEFAULT_SHORTCUTS[0], action: 'toggle-outline' as const },
      { ...DEFAULT_SHORTCUTS[0], action: 'toggle-editor' as const },
    ];
    const conflicts = findConflicts(shortcuts);
    expect(conflicts.size).toBe(1);
    const [actions] = [...conflicts.values()];
    expect(actions).toContain('toggle-outline');
    expect(actions).toContain('toggle-editor');
  });

  it('only returns entries with multiple actions', () => {
    const unique = DEFAULT_SHORTCUTS.slice(0, 2);
    const conflicts = findConflicts(unique);
    // Each has a different key (o, t with same modifiers so it depends)
    // Since DEFAULT_SHORTCUTS use different keys, should be 0 conflicts
    expect(conflicts.size).toBe(0);
  });
});

describe('SHORTCUT_GROUPS', () => {
  it('contains expected group names', () => {
    expect(SHORTCUT_GROUPS).toHaveProperty('fab', 'Floating Actions');
    expect(SHORTCUT_GROUPS).toHaveProperty('tabs', 'Tab Navigation');
    expect(SHORTCUT_GROUPS).toHaveProperty('sidebar', 'Sidebar');
    expect(SHORTCUT_GROUPS).toHaveProperty('settings', 'Settings');
    expect(SHORTCUT_GROUPS).toHaveProperty('help', 'Help');
  });
});

describe('DEFAULT_SHORTCUTS', () => {
  it('has 17 shortcuts', () => {
    expect(DEFAULT_SHORTCUTS).toHaveLength(17);
  });

  it('contains toggle-outline action', () => {
    const found = DEFAULT_SHORTCUTS.find((s) => s.action === 'toggle-outline');
    expect(found).toBeDefined();
    expect(found?.label).toBe('Outline');
    expect(found?.group).toBe('fab');
  });

  it('all shortcuts have required fields', () => {
    for (const s of DEFAULT_SHORTCUTS) {
      expect(s).toHaveProperty('action');
      expect(s).toHaveProperty('label');
      expect(s).toHaveProperty('group');
      expect(s).toHaveProperty('config');
      expect(s.config).toHaveProperty('modifiers');
      expect(s.config).toHaveProperty('key');
    }
  });
});

describe('useKeyboardShortcutConfig', () => {
  beforeEach(() => {
    localStorage.clear();
    // Reset the module-level shared state between tests
    vi.resetModules();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns default shortcuts when localStorage is empty', () => {
    const { result } = renderHook(() => useKeyboardShortcutConfig());

    expect(result.current.shortcuts).toHaveLength(DEFAULT_SHORTCUTS.length);
    expect(result.current.shortcuts[0].action).toBe(DEFAULT_SHORTCUTS[0].action);
  });

  it('reflects updated shortcut immediately via shared store', () => {
    // The module uses a shared external store; updates via updateShortcut
    // are visible immediately to all hook instances
    const { result } = renderHook(() => useKeyboardShortcutConfig());

    const newConfig = makeConfig('z');

    act(() => {
      result.current.updateShortcut('toggle-outline', newConfig);
    });

    const toggleOutline = result.current.shortcuts.find((s) => s.action === 'toggle-outline');
    expect(toggleOutline?.config.key).toBe('z');

    // Cleanup: reset to defaults so other tests aren't affected
    act(() => {
      result.current.resetToDefaults();
    });
  });

  it('returns default shortcuts when localStorage has invalid JSON', () => {
    localStorage.setItem(STORAGE_KEY, 'not-json{{{');

    const { result } = renderHook(() => useKeyboardShortcutConfig());

    expect(result.current.shortcuts).toHaveLength(DEFAULT_SHORTCUTS.length);
  });

  it('returns no conflicts for default shortcuts', () => {
    const { result } = renderHook(() => useKeyboardShortcutConfig());

    expect(result.current.conflicts.size).toBe(0);
  });

  describe('updateShortcut', () => {
    it('updates a specific shortcut action', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      const newConfig = makeConfig('z', { ctrl: true });

      act(() => {
        result.current.updateShortcut('toggle-outline', newConfig);
      });

      const updated = result.current.shortcuts.find((s) => s.action === 'toggle-outline');
      expect(updated?.config.key).toBe('z');
      expect(updated?.config.modifiers.ctrl).toBe(true);
    });

    it('persists the update to localStorage', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      const newConfig = makeConfig('q');

      act(() => {
        result.current.updateShortcut('toggle-editor', newConfig);
      });

      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<
        string,
        ShortcutConfig
      >;
      expect(stored['toggle-editor']?.key).toBe('q');
    });

    it('does not affect other shortcuts', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      const originalEditorKey = result.current.shortcuts.find((s) => s.action === 'toggle-editor')
        ?.config.key;

      act(() => {
        result.current.updateShortcut('toggle-outline', makeConfig('z'));
      });

      const editorAfter = result.current.shortcuts.find((s) => s.action === 'toggle-editor');
      expect(editorAfter?.config.key).toBe(originalEditorKey);
    });

    it('detects conflicts after update creates duplicate key combo', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      // Find the key used by toggle-editor to create a conflict with toggle-outline
      const editorConfig = result.current.shortcuts.find(
        (s) => s.action === 'toggle-editor'
      )?.config;

      if (editorConfig) {
        act(() => {
          result.current.updateShortcut('toggle-outline', { ...editorConfig });
        });

        expect(result.current.conflicts.size).toBeGreaterThan(0);
      }
    });
  });

  describe('resetToDefaults', () => {
    it('restores all shortcuts to defaults', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      // First modify a shortcut
      act(() => {
        result.current.updateShortcut('toggle-outline', makeConfig('z'));
      });

      const modified = result.current.shortcuts.find((s) => s.action === 'toggle-outline');
      expect(modified?.config.key).toBe('z');

      // Reset
      act(() => {
        result.current.resetToDefaults();
      });

      const reset = result.current.shortcuts.find((s) => s.action === 'toggle-outline');
      const defaultEntry = DEFAULT_SHORTCUTS.find((s) => s.action === 'toggle-outline');
      expect(reset?.config.key).toBe(defaultEntry?.config.key);
    });

    it('persists the reset to localStorage', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      act(() => {
        result.current.updateShortcut('toggle-outline', makeConfig('z'));
        result.current.resetToDefaults();
      });

      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<
        string,
        ShortcutConfig
      >;
      const defaultEntry = DEFAULT_SHORTCUTS.find((s) => s.action === 'toggle-outline');
      expect(stored['toggle-outline']?.key).toBe(defaultEntry?.config.key);
    });

    it('clears conflicts after reset', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      // Create conflict by making toggle-outline same as toggle-editor
      const editorConfig = result.current.shortcuts.find(
        (s) => s.action === 'toggle-editor'
      )?.config;

      if (editorConfig) {
        act(() => {
          result.current.updateShortcut('toggle-outline', { ...editorConfig });
        });

        expect(result.current.conflicts.size).toBeGreaterThan(0);

        act(() => {
          result.current.resetToDefaults();
        });

        expect(result.current.conflicts.size).toBe(0);
      }
    });
  });

  describe('external store sharing', () => {
    it('shortcuts property contains all expected actions', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      const actions = result.current.shortcuts.map((s) => s.action);
      expect(actions).toContain('toggle-outline');
      expect(actions).toContain('toggle-editor');
      expect(actions).toContain('toggle-debug');
      expect(actions).toContain('toggle-notebook');
      expect(actions).toContain('toggle-canvas');
      expect(actions).toContain('toggle-memory');
      expect(actions).toContain('toggle-harness');
      expect(actions).toContain('tab-chat');
      expect(actions).toContain('tab-archives');
      expect(actions).toContain('toggle-split-view');
      expect(actions).toContain('new-project');
      expect(actions).toContain('quick-search');
      expect(actions).toContain('toggle-sidebar');
      expect(actions).toContain('manage-session-links');
      expect(actions).toContain('open-settings');
      expect(actions).toContain('toggle-input-autohide');
      expect(actions).toContain('show-shortcut-help');
    });

    it('conflicts is a Map', () => {
      const { result } = renderHook(() => useKeyboardShortcutConfig());

      expect(result.current.conflicts).toBeInstanceOf(Map);
    });
  });
});
