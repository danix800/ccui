import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  useKeyboardShortcuts,
  useCodeEditorKeyboardShortcuts,
  useGlobalKeyboardShortcuts,
} from '@/hooks/useKeyboardShortcuts';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useKeyboardShortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('object options API', () => {
    it('calls handleSave on Ctrl+S', () => {
      const handleSave = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave }));

      const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).toHaveBeenCalledTimes(1);
    });

    it('calls handleSave on Cmd+S (metaKey)', () => {
      const handleSave = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave }));

      const event = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).toHaveBeenCalledTimes(1);
    });

    it('calls onClose on Ctrl+Escape', () => {
      const onClose = vi.fn();
      // Must include handleSave key (even as undefined) so isOptionsObject recognizes it
      renderHook(() => useKeyboardShortcuts({ handleSave: undefined, onClose }));

      const event = new KeyboardEvent('keydown', { key: 'Escape', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose on Cmd+Escape', () => {
      const onClose = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave: undefined, onClose }));

      const event = new KeyboardEvent('keydown', { key: 'Escape', metaKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not call handleSave without modifier key', () => {
      const handleSave = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave }));

      const event = new KeyboardEvent('keydown', { key: 's', bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).not.toHaveBeenCalled();
    });

    it('does not call onClose without modifier key', () => {
      const onClose = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave: undefined, onClose }));

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
      document.dispatchEvent(event);

      expect(onClose).not.toHaveBeenCalled();
    });

    it('handles missing handlers gracefully (does not throw)', () => {
      renderHook(() => useKeyboardShortcuts({}));

      expect(() => {
        const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true });
        document.dispatchEvent(event);
      }).not.toThrow();
    });

    it('ignores unrelated keys with modifier', () => {
      const handleSave = vi.fn();
      const onClose = vi.fn();
      renderHook(() => useKeyboardShortcuts({ handleSave, onClose }));

      const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('positional arguments API', () => {
    it('calls handleSave positional arg on Ctrl+S', () => {
      const handleSave = vi.fn();
      const onClose = vi.fn();
      // Pass content as first arg and handlers as 2nd/3rd
      renderHook(() => useKeyboardShortcuts('some content', handleSave, onClose));

      const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).toHaveBeenCalledTimes(1);
    });

    it('calls onClose positional arg on Ctrl+Escape', () => {
      const handleSave = vi.fn();
      const onClose = vi.fn();
      renderHook(() => useKeyboardShortcuts('some content', handleSave, onClose));

      const event = new KeyboardEvent('keydown', { key: 'Escape', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('effect cleanup', () => {
    it('removes event listener on unmount', () => {
      const handleSave = vi.fn();
      const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');

      const { unmount } = renderHook(() => useKeyboardShortcuts({ handleSave }));
      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
      removeEventListenerSpy.mockRestore();
    });

    it('does not fire handler after unmount', () => {
      const handleSave = vi.fn();
      const { unmount } = renderHook(() => useKeyboardShortcuts({ handleSave }));

      unmount();

      const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true });
      document.dispatchEvent(event);

      expect(handleSave).not.toHaveBeenCalled();
    });
  });

  describe('called with no arguments', () => {
    it('does not throw when called with undefined', () => {
      expect(() => {
        renderHook(() => useKeyboardShortcuts(undefined));
      }).not.toThrow();
    });
  });
});

describe('useCodeEditorKeyboardShortcuts (alias)', () => {
  it('is the same function as useKeyboardShortcuts', () => {
    expect(useCodeEditorKeyboardShortcuts).toBe(useKeyboardShortcuts);
  });

  it('works the same way with save handler', () => {
    const handleSave = vi.fn();
    renderHook(() => useCodeEditorKeyboardShortcuts({ handleSave }));

    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true });
    document.dispatchEvent(event);

    expect(handleSave).toHaveBeenCalledTimes(1);
  });
});

describe('useGlobalKeyboardShortcuts', () => {
  it('toggles global search on Cmd+K', () => {
    const setShowGlobalSearch = vi.fn();
    renderHook(() => useGlobalKeyboardShortcuts({ setShowGlobalSearch }));

    const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true });
    document.dispatchEvent(event);

    expect(setShowGlobalSearch).toHaveBeenCalledTimes(1);
    // Should receive a function (toggle callback)
    const toggleFn = setShowGlobalSearch.mock.calls[0][0];
    expect(typeof toggleFn).toBe('function');
    expect(toggleFn(false)).toBe(true);
    expect(toggleFn(true)).toBe(false);
  });

  it('toggles global search on Ctrl+K', () => {
    const setShowGlobalSearch = vi.fn();
    renderHook(() => useGlobalKeyboardShortcuts({ setShowGlobalSearch }));

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true });
    document.dispatchEvent(event);

    expect(setShowGlobalSearch).toHaveBeenCalledTimes(1);
  });

  it('does not trigger without modifier key', () => {
    const setShowGlobalSearch = vi.fn();
    renderHook(() => useGlobalKeyboardShortcuts({ setShowGlobalSearch }));

    const event = new KeyboardEvent('keydown', { key: 'k', bubbles: true });
    document.dispatchEvent(event);

    expect(setShowGlobalSearch).not.toHaveBeenCalled();
  });

  it('removes event listener on unmount', () => {
    const setShowGlobalSearch = vi.fn();
    const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');

    const { unmount } = renderHook(() => useGlobalKeyboardShortcuts({ setShowGlobalSearch }));
    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
    removeEventListenerSpy.mockRestore();
  });

  it('does not fire after unmount', () => {
    const setShowGlobalSearch = vi.fn();
    const { unmount } = renderHook(() => useGlobalKeyboardShortcuts({ setShowGlobalSearch }));

    unmount();

    const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true });
    document.dispatchEvent(event);

    expect(setShowGlobalSearch).not.toHaveBeenCalled();
  });
});
