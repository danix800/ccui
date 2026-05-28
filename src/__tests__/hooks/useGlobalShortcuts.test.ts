import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useGlobalShortcuts } from '@/hooks/useGlobalShortcuts';

import type { GlobalShortcutCallbacks } from '@/hooks/useGlobalShortcuts';
import type { ShortcutEntry } from '@/hooks/useKeyboardShortcutConfig';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const DEFAULT_MODIFIERS = { meta: true, ctrl: true, shift: true, alt: false };

function makeCallbacks(): GlobalShortcutCallbacks {
  return {
    setActiveTab: vi.fn(),
    showSettings: false,
    setShowSettings: vi.fn(),
    setShowGlobalSearch: vi.fn(),
    setIsSplitEnabled: vi.fn(),
    activeTab: 'chat',
  };
}

function fireShortcut(key: string) {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: true,
    ctrlKey: true,
    shiftKey: true,
    altKey: false,
    bubbles: true,
  });
  window.dispatchEvent(event);
}

describe('useGlobalShortcuts', () => {
  let callbacks: GlobalShortcutCallbacks;

  beforeEach(() => {
    callbacks = makeCallbacks();
  });

  it('dispatches toggle-scheduler event on ⌃⌘⇧U', () => {
    const shortcuts: ShortcutEntry[] = [
      {
        action: 'toggle-scheduler',
        label: 'Scheduler',
        group: 'fab',
        config: { modifiers: { ...DEFAULT_MODIFIERS }, key: 'u' },
      },
    ];

    renderHook(() => useGlobalShortcuts(shortcuts, callbacks));

    const listener = vi.fn();
    window.addEventListener('toggle-scheduler', listener);

    fireShortcut('u');

    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener('toggle-scheduler', listener);
  });
});
