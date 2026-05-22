import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  useMessagePermissions,
  usePermissionHandling,
  usePermissionManagement,
} from '@/hooks/usePermissions';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockGetClaudePermissionSuggestion = vi.fn();
vi.mock('@/utils/messageUtils', () => ({
  getClaudePermissionSuggestion: (...args: unknown[]) => mockGetClaudePermissionSuggestion(...args),
}));

const mockSafeLocalStorage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));
vi.mock('@/utils/storageManager', () => ({
  safeLocalStorage: mockSafeLocalStorage,
}));

// Mock localStorage globally
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string): string | null => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

describe('useMessagePermissions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.clear();
    mockGetClaudePermissionSuggestion.mockReturnValue(null);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('initializes with idle permissionGrantState', () => {
    const message = { toolId: 'tool-1' };
    const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

    expect(result.current.permissionGrantState).toBe('idle');
  });

  it('returns permissionSuggestion from messageUtils', () => {
    const suggestion = { entry: 'Bash' };
    mockGetClaudePermissionSuggestion.mockReturnValue(suggestion);

    const message = { toolId: 'tool-1' };
    const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

    expect(result.current.permissionSuggestion).toEqual(suggestion);
    expect(mockGetClaudePermissionSuggestion).toHaveBeenCalledWith(message, 'claude');
  });

  it('resets permissionGrantState to idle when message.toolId changes', () => {
    const message = { toolId: 'tool-1' };
    const { result, rerender } = renderHook(
      ({ msg }: { msg: { toolId: string } }) => useMessagePermissions(msg, 'claude'),
      { initialProps: { msg: message } }
    );

    // Simulate state change to granted (by calling handler)
    const mockOnGrant = vi.fn().mockReturnValue({ success: true });
    act(() => {
      const handler = result.current.handlePermissionGrant(mockOnGrant);
      handler({ entry: 'Bash' });
    });

    expect(result.current.permissionGrantState).toBe('granted');

    // Change toolId - should reset to idle
    rerender({ msg: { toolId: 'tool-2' } });

    expect(result.current.permissionGrantState).toBe('idle');
  });

  describe('handlePermissionGrant', () => {
    it('sets granted when handler returns success=true', () => {
      const message = { toolId: 'tool-1' };
      const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

      const mockOnGrant = vi.fn().mockReturnValue({ success: true });

      act(() => {
        const handler = result.current.handlePermissionGrant(mockOnGrant);
        handler({ entry: 'Bash' });
      });

      expect(result.current.permissionGrantState).toBe('granted');
    });

    it('sets error when handler returns success=false', () => {
      const message = { toolId: 'tool-1' };
      const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

      const mockOnGrant = vi.fn().mockReturnValue({ success: false });

      act(() => {
        const handler = result.current.handlePermissionGrant(mockOnGrant);
        handler({ entry: 'Bash' });
      });

      expect(result.current.permissionGrantState).toBe('error');
    });

    it('returns null if onGrantToolPermission is not provided', () => {
      const message = { toolId: 'tool-1' };
      const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

      let returnVal: unknown;
      act(() => {
        const handler = result.current.handlePermissionGrant(undefined);
        returnVal = handler({ entry: 'Bash' });
      });

      expect(returnVal).toBeNull();
      expect(result.current.permissionGrantState).toBe('idle');
    });

    it('returns the result from onGrantToolPermission', () => {
      const message = { toolId: 'tool-1' };
      const { result } = renderHook(() => useMessagePermissions(message, 'claude'));

      const mockReturn = { success: true, extra: 'data' };
      const mockOnGrant = vi.fn().mockReturnValue(mockReturn);

      let returnVal: unknown;
      act(() => {
        const handler = result.current.handlePermissionGrant(mockOnGrant);
        returnVal = handler({ entry: 'Bash' });
      });

      expect(returnVal).toEqual(mockReturn);
    });
  });
});

describe('usePermissionHandling', () => {
  const makeProps = (overrides = {}) => ({
    selectedSession: { id: 'session-1' },
    currentSessionId: null,
    pendingPermissionRequests: [],
    isLoading: false,
    provider: 'claude',
    sendMessage: vi.fn(),
    setPermissionMode: vi.fn(),
    setPendingPermissionRequests: vi.fn(),
    setIsLoading: vi.fn(),
    setCanAbortSession: vi.fn(),
    setClaudeStatus: vi.fn(),
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.clear();
    mockSafeLocalStorage.getItem.mockReturnValue(null);
  });

  it('loads permission mode from localStorage on mount', () => {
    localStorageMock.getItem.mockReturnValue('auto_safe');
    const props = makeProps();

    renderHook(() => usePermissionHandling(props));

    expect(localStorageMock.getItem).toHaveBeenCalledWith('permissionMode-session-1');
    expect(props.setPermissionMode).toHaveBeenCalledWith('auto_safe');
  });

  it('sets default permission mode when no saved value', () => {
    localStorageMock.getItem.mockReturnValue(null);
    const props = makeProps();

    renderHook(() => usePermissionHandling(props));

    expect(props.setPermissionMode).toHaveBeenCalledWith('default');
  });

  it('does not load permission mode if no selected session', () => {
    const props = makeProps({ selectedSession: null });

    renderHook(() => usePermissionHandling(props));

    expect(props.setPermissionMode).not.toHaveBeenCalled();
  });

  it('restores waiting UI state when there are pending permission requests', () => {
    const props = makeProps({
      pendingPermissionRequests: [{ requestId: 'req-1', sessionId: 'session-1', toolName: 'Bash' }],
    });

    renderHook(() => usePermissionHandling(props));

    expect(props.setIsLoading).toHaveBeenCalledWith(true);
    expect(props.setCanAbortSession).toHaveBeenCalledWith(true);
    expect(props.setClaudeStatus).toHaveBeenCalledWith({
      text: 'Waiting for permission',
      tokens: 0,
      can_interrupt: true,
    });
  });

  it('does not restore UI state when no pending permission requests', () => {
    const props = makeProps({ pendingPermissionRequests: [] });

    renderHook(() => usePermissionHandling(props));

    expect(props.setIsLoading).not.toHaveBeenCalled();
  });

  it('handles requests with no sessionId matching global', () => {
    const props = makeProps({
      selectedSession: null,
      currentSessionId: null,
      pendingPermissionRequests: [{ requestId: 'req-1', toolName: 'Bash' }],
    });

    renderHook(() => usePermissionHandling(props));

    expect(props.setIsLoading).toHaveBeenCalledWith(true);
  });

  describe('handleGrantToolPermission', () => {
    it('returns false success when suggestion is null', () => {
      const props = makeProps();
      const { result } = renderHook(() => usePermissionHandling(props));

      let ret: unknown;
      act(() => {
        ret = result.current.handleGrantToolPermission(null as unknown as { entry: string });
      });

      expect(ret).toEqual({ success: false });
    });

    it('returns false success when provider is not claude', () => {
      const props = makeProps({ provider: 'cursor' });
      const { result } = renderHook(() => usePermissionHandling(props));

      let ret: unknown;
      act(() => {
        ret = result.current.handleGrantToolPermission({ entry: 'Bash' });
      });

      expect(ret).toEqual({ success: false });
    });

    it('adds entry to allowedTools and saves to localStorage', () => {
      mockSafeLocalStorage.getItem.mockReturnValue(
        JSON.stringify({ allowedTools: [], disallowedTools: [] })
      );
      const props = makeProps({ provider: 'claude' });
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handleGrantToolPermission({ entry: 'Bash' });
      });

      expect(mockSafeLocalStorage.setItem).toHaveBeenCalledWith(
        'claude-settings',
        expect.stringContaining('Bash')
      );
    });

    it('does not duplicate entry if already in allowedTools', () => {
      mockSafeLocalStorage.getItem.mockReturnValue(
        JSON.stringify({ allowedTools: ['Bash'], disallowedTools: [] })
      );
      const props = makeProps({ provider: 'claude' });
      const { result } = renderHook(() => usePermissionHandling(props));

      let ret: { success: boolean; alreadyAllowed?: boolean } | undefined;
      act(() => {
        ret = result.current.handleGrantToolPermission({ entry: 'Bash' }) as typeof ret;
      });

      expect(ret?.alreadyAllowed).toBe(true);
    });

    it('removes entry from disallowedTools when granting', () => {
      mockSafeLocalStorage.getItem.mockReturnValue(
        JSON.stringify({ allowedTools: [], disallowedTools: ['Bash'] })
      );
      const props = makeProps({ provider: 'claude' });
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handleGrantToolPermission({ entry: 'Bash' });
      });

      const saved = JSON.parse(mockSafeLocalStorage.setItem.mock.calls[0][1]);
      expect(saved.disallowedTools).not.toContain('Bash');
    });

    it('handles invalid JSON in localStorage', () => {
      mockSafeLocalStorage.getItem.mockReturnValue('invalid-json');
      const props = makeProps({ provider: 'claude' });
      const { result } = renderHook(() => usePermissionHandling(props));

      let ret: unknown;
      act(() => {
        ret = result.current.handleGrantToolPermission({ entry: 'Bash' });
      });

      expect((ret as { success: boolean }).success).toBe(true);
    });
  });

  describe('handlePermissionDecision', () => {
    it('calls sendMessage for a single requestId', () => {
      const props = makeProps({
        pendingPermissionRequests: [
          { requestId: 'req-1', sessionId: 'session-1', toolName: 'Bash' },
        ],
      });
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision('req-1', { allow: true });
      });

      expect(props.sendMessage).toHaveBeenCalledWith({
        type: 'claude-permission-response',
        requestId: 'req-1',
        sessionId: 'session-1',
        allow: true,
        updatedInput: undefined,
        message: undefined,
        rememberEntry: undefined,
      });
    });

    it('calls sendMessage for multiple requestIds', () => {
      const props = makeProps({
        pendingPermissionRequests: [
          { requestId: 'req-1', sessionId: 'session-1', toolName: 'Bash' },
          { requestId: 'req-2', sessionId: 'session-1', toolName: 'Read' },
        ],
      });
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision(['req-1', 'req-2'], { allow: false });
      });

      expect(props.sendMessage).toHaveBeenCalledTimes(2);
    });

    it('does nothing when requestIds is empty array', () => {
      const props = makeProps();
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision([], { allow: true });
      });

      expect(props.sendMessage).not.toHaveBeenCalled();
    });

    it('filters out falsy request IDs', () => {
      const props = makeProps();
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision(['' as string, null as unknown as string], {
          allow: true,
        });
      });

      expect(props.sendMessage).not.toHaveBeenCalled();
    });

    it('calls setClaudeStatus(null) when all pending requests are cleared', () => {
      const setPendingPermissionRequests = vi.fn((updater: (prev: unknown[]) => unknown[]) => {
        updater([{ requestId: 'req-1', sessionId: 'session-1', toolName: 'Bash' }]);
      });
      const props = makeProps({ setPendingPermissionRequests });
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision('req-1', { allow: true });
      });

      expect(props.setClaudeStatus).toHaveBeenLastCalledWith(null);
    });

    it('passes decision properties correctly', () => {
      const props = makeProps();
      const { result } = renderHook(() => usePermissionHandling(props));

      act(() => {
        result.current.handlePermissionDecision('req-1', {
          allow: true,
          updatedInput: { key: 'val' },
          message: 'custom msg',
          rememberEntry: 'always',
        });
      });

      expect(props.sendMessage).toHaveBeenCalledWith({
        type: 'claude-permission-response',
        requestId: 'req-1',
        allow: true,
        updatedInput: { key: 'val' },
        message: 'custom msg',
        rememberEntry: 'always',
      });
    });
  });
});

describe('usePermissionManagement', () => {
  it('returns createAddHandler and createRemoveHandler', () => {
    const { result } = renderHook(() => usePermissionManagement());

    expect(typeof result.current.createAddHandler).toBe('function');
    expect(typeof result.current.createRemoveHandler).toBe('function');
  });

  describe('createAddHandler', () => {
    it('adds item to list when not already present', () => {
      const { result } = renderHook(() => usePermissionManagement());

      const items = ['a', 'b'];
      const setItems = vi.fn();
      const setNewItem = vi.fn();

      act(() => {
        const addHandler = result.current.createAddHandler(items, setItems, setNewItem);
        addHandler('c');
      });

      expect(setItems).toHaveBeenCalledWith(['a', 'b', 'c']);
      expect(setNewItem).toHaveBeenCalledWith('');
    });

    it('does not add duplicate item', () => {
      const { result } = renderHook(() => usePermissionManagement());

      const items = ['a', 'b'];
      const setItems = vi.fn();
      const setNewItem = vi.fn();

      act(() => {
        const addHandler = result.current.createAddHandler(items, setItems, setNewItem);
        addHandler('a');
      });

      expect(setItems).not.toHaveBeenCalled();
    });

    it('does not add falsy item', () => {
      const { result } = renderHook(() => usePermissionManagement());

      const items = ['a'];
      const setItems = vi.fn();
      const setNewItem = vi.fn();

      act(() => {
        const addHandler = result.current.createAddHandler(items, setItems, setNewItem);
        addHandler('' as string);
      });

      expect(setItems).not.toHaveBeenCalled();
    });
  });

  describe('createRemoveHandler', () => {
    it('removes item from list', () => {
      const { result } = renderHook(() => usePermissionManagement());

      const items = ['a', 'b', 'c'];
      const setItems = vi.fn();

      act(() => {
        const removeHandler = result.current.createRemoveHandler(items, setItems);
        removeHandler('b');
      });

      expect(setItems).toHaveBeenCalledWith(['a', 'c']);
    });

    it('is no-op when item not in list', () => {
      const { result } = renderHook(() => usePermissionManagement());

      const items = ['a', 'b'];
      const setItems = vi.fn();

      act(() => {
        const removeHandler = result.current.createRemoveHandler(items, setItems);
        removeHandler('z');
      });

      expect(setItems).toHaveBeenCalledWith(['a', 'b']);
    });
  });
});
