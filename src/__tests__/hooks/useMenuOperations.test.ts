import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import useMenuPositioning, { useContextMenu, useCommandMenu } from '@/hooks/useMenuOperations';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockSafeLocalStorage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));
vi.mock('@/utils/storageManager', () => ({
  safeLocalStorage: mockSafeLocalStorage,
}));

// Mock fuse.js
const mockFuseSearch = vi.fn();
const mockFuseConstructor = vi.hoisted(() => vi.fn());
vi.mock('fuse.js', () => ({
  default: class MockFuse {
    constructor(...args: unknown[]) {
      mockFuseConstructor(...args);
    }
    search(...args: unknown[]) {
      return mockFuseSearch(...args);
    }
  },
}));

// Mock navigator.clipboard
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: vi.fn().mockResolvedValue(undefined) },
  configurable: true,
});

describe('useContextMenu', () => {
  const makeProps = () => {
    const contextMenu = null as null | { project: object; x: number; y: number };
    const setContextMenu = vi.fn();
    const copyToast = null as null | { message: string };
    const setCopyToast = vi.fn();
    const t = vi.fn((key: string, fallback?: string) => fallback ?? key);
    return { contextMenu, setContextMenu, copyToast, setCopyToast, t };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('returns all expected handler functions', () => {
    const props = makeProps();
    const { result } = renderHook(() =>
      useContextMenu(
        props.contextMenu,
        props.setContextMenu,
        props.copyToast,
        props.setCopyToast,
        props.t
      )
    );

    expect(typeof result.current.handleContextMenu).toBe('function');
    expect(typeof result.current.closeContextMenu).toBe('function');
    expect(typeof result.current.copyToClipboard).toBe('function');
    expect(typeof result.current.handleContextMenuRename).toBe('function');
    expect(typeof result.current.handleContextMenuCopyName).toBe('function');
    expect(typeof result.current.handleContextMenuCopyPath).toBe('function');
    expect(typeof result.current.handleContextMenuCopyJsonlProjectPath).toBe('function');
    expect(typeof result.current.handleContextMenuDelete).toBe('function');
    expect(typeof result.current.handleContextMenuDeleteAllSessions).toBe('function');
  });

  describe('handleContextMenu', () => {
    it('sets context menu with project and coordinates', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project', displayName: 'My Project' };
      const mockEvent = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        clientX: 100,
        clientY: 200,
      } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleContextMenu(
          mockEvent,
          project as object as Parameters<typeof result.current.handleContextMenu>[1]
        );
      });

      expect(props.setContextMenu).toHaveBeenCalledWith({
        project,
        x: 100,
        y: 200,
      });
      expect(mockEvent.preventDefault).toHaveBeenCalled();
      expect(mockEvent.stopPropagation).toHaveBeenCalled();
    });

    it('does not show context menu for AI Master project with marker path', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const aiMasterProject = { path: '/home/user/.claude-code-ui/ai-master', name: 'ai-master' };
      const mockEvent = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        clientX: 100,
        clientY: 200,
      } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleContextMenu(
          mockEvent,
          aiMasterProject as Parameters<typeof result.current.handleContextMenu>[1]
        );
      });

      expect(props.setContextMenu).not.toHaveBeenCalled();
    });

    it('does not show context menu for virtual AI Master project', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const virtualAIMaster = {
        path: '/some/path',
        name: 'ai-master',
        isVirtual: true,
        displayName: 'AI Master',
      };
      const mockEvent = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        clientX: 100,
        clientY: 200,
      } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleContextMenu(
          mockEvent,
          virtualAIMaster as Parameters<typeof result.current.handleContextMenu>[1]
        );
      });

      expect(props.setContextMenu).not.toHaveBeenCalled();
    });
  });

  describe('closeContextMenu', () => {
    it('calls setContextMenu(null)', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      act(() => {
        result.current.closeContextMenu();
      });

      expect(props.setContextMenu).toHaveBeenCalledWith(null);
    });
  });

  describe('copyToClipboard', () => {
    it('writes text to clipboard and shows toast', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      await act(async () => {
        await result.current.copyToClipboard('copied text', 'Copied!');
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('copied text');
      expect(props.setCopyToast).toHaveBeenCalledWith({ message: 'Copied!' });
    });

    it('clears toast after 2 seconds', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      await act(async () => {
        await result.current.copyToClipboard('text', 'msg');
      });

      act(() => {
        vi.advanceTimersByTime(2001);
      });

      expect(props.setCopyToast).toHaveBeenLastCalledWith(null);
    });
  });

  describe('handleContextMenuRename', () => {
    it('closes context menu and starts editing', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project' };
      const startEditing = vi.fn();

      act(() => {
        result.current.handleContextMenuRename(
          project as Parameters<typeof result.current.handleContextMenuRename>[0],
          startEditing
        );
      });

      expect(props.setContextMenu).toHaveBeenCalledWith(null);
      expect(startEditing).toHaveBeenCalledWith(project);
    });
  });

  describe('handleContextMenuCopyName', () => {
    it('copies displayName to clipboard', async () => {
      const props = makeProps();
      props.t.mockReturnValue('Name copied');
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project', displayName: 'My Project' };

      await act(async () => {
        result.current.handleContextMenuCopyName(
          project as Parameters<typeof result.current.handleContextMenuCopyName>[0]
        );
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('My Project');
    });

    it('falls back to name when no displayName', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project' };

      await act(async () => {
        result.current.handleContextMenuCopyName(
          project as Parameters<typeof result.current.handleContextMenuCopyName>[0]
        );
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('my-project');
    });
  });

  describe('handleContextMenuCopyPath', () => {
    it('copies project path to clipboard', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/home/user/my-project', name: 'my-project' };

      await act(async () => {
        result.current.handleContextMenuCopyPath(
          project as Parameters<typeof result.current.handleContextMenuCopyPath>[0]
        );
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('/home/user/my-project');
    });
  });

  describe('handleContextMenuCopyJsonlProjectPath', () => {
    it('encodes project path and copies JSONL path', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/home/user/my.project', name: 'my-project' };

      await act(async () => {
        result.current.handleContextMenuCopyJsonlProjectPath(
          project as Parameters<typeof result.current.handleContextMenuCopyJsonlProjectPath>[0]
        );
      });

      // path chars '/' and '.' replaced by '-'
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        '~/.claude/projects/-home-user-my-project'
      );
    });
  });

  describe('handleContextMenuDelete', () => {
    it('closes context menu and calls deleteProject', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project' };
      const deleteProject = vi.fn();
      const getAllSessions = vi.fn().mockReturnValue([]);

      act(() => {
        result.current.handleContextMenuDelete(
          project as Parameters<typeof result.current.handleContextMenuDelete>[0],
          deleteProject,
          getAllSessions
        );
      });

      expect(props.setContextMenu).toHaveBeenCalledWith(null);
      expect(deleteProject).toHaveBeenCalledWith(project, getAllSessions);
    });
  });

  describe('handleContextMenuDeleteAllSessions', () => {
    it('sets delete all sessions confirmation state', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useContextMenu(
          props.contextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      const project = { path: '/project', name: 'my-project' };
      const sessions = [{ id: 's1' }, { id: 's2' }];
      const getAllSessions = vi.fn().mockReturnValue(sessions);
      const setDeleteAllSessionsConfirmation = vi.fn();

      act(() => {
        result.current.handleContextMenuDeleteAllSessions(
          project as Parameters<typeof result.current.handleContextMenuDeleteAllSessions>[0],
          getAllSessions,
          setDeleteAllSessionsConfirmation
        );
      });

      expect(props.setContextMenu).toHaveBeenCalledWith(null);
      expect(setDeleteAllSessionsConfirmation).toHaveBeenCalledWith({
        project,
        sessionCount: 2,
      });
    });
  });

  describe('click outside effect', () => {
    it('adds event listeners when contextMenu is open', () => {
      const addEventSpy = vi.spyOn(document, 'addEventListener');
      const props = makeProps();
      const openContextMenu = { project: {}, x: 0, y: 0 } as unknown as typeof props.contextMenu;

      renderHook(() =>
        useContextMenu(
          openContextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      expect(addEventSpy).toHaveBeenCalledWith('click', expect.any(Function));
      expect(addEventSpy).toHaveBeenCalledWith('contextmenu', expect.any(Function));
      addEventSpy.mockRestore();
    });

    it('closes menu when clicking outside', () => {
      const props = makeProps();
      const openContextMenu = { project: {}, x: 0, y: 0 } as unknown as typeof props.contextMenu;

      renderHook(() =>
        useContextMenu(
          openContextMenu,
          props.setContextMenu,
          props.copyToast,
          props.setCopyToast,
          props.t
        )
      );

      act(() => {
        document.dispatchEvent(new MouseEvent('click'));
      });

      expect(props.setContextMenu).toHaveBeenCalledWith(null);
    });
  });
});

describe('useMenuPositioning', () => {
  const createRef = (element: HTMLElement | null = null) => ({
    current: element,
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns menuPosition and getMenuPosition', () => {
    const menuRef = createRef();
    const { result } = renderHook(() =>
      useMenuPositioning(
        { top: 100, left: 200 },
        false,
        vi.fn(),
        menuRef as unknown as React.RefObject<HTMLElement>
      )
    );

    expect(result.current.menuPosition).toBeDefined();
    expect(typeof result.current.getMenuPosition).toBe('function');
  });

  it('returns desktop position styles when viewport is wide', () => {
    // Mock desktop viewport
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });

    const menuRef = createRef();
    const { result } = renderHook(() =>
      useMenuPositioning(
        { top: 100, left: 200 },
        true,
        vi.fn(),
        menuRef as unknown as React.RefObject<HTMLElement>
      )
    );

    const pos = result.current.menuPosition;
    expect(pos.position).toBe('fixed');
    expect(pos.left).toBe('200px');
  });

  it('returns mobile position styles when viewport is narrow', () => {
    Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });

    const menuRef = createRef();
    const { result } = renderHook(() =>
      useMenuPositioning(
        { bottom: 90 },
        true,
        vi.fn(),
        menuRef as unknown as React.RefObject<HTMLElement>
      )
    );

    const pos = result.current.menuPosition;
    expect(pos.position).toBe('fixed');
    expect(pos.bottom).toBe('90px');
  });

  it('calls onClose when clicking outside the menu', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });

    const onClose = vi.fn();
    const menuElement = document.createElement('div');
    const menuRef = { current: menuElement };

    renderHook(() =>
      useMenuPositioning(
        { top: 100, left: 200 },
        true,
        onClose,
        menuRef as unknown as React.RefObject<HTMLElement>
      )
    );

    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    expect(onClose).toHaveBeenCalled();
  });

  it('does not call onClose when menu is not open', () => {
    const onClose = vi.fn();
    const menuRef = createRef();

    renderHook(() =>
      useMenuPositioning(
        { top: 100, left: 200 },
        false,
        onClose,
        menuRef as unknown as React.RefObject<HTMLElement>
      )
    );

    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('useCommandMenu', () => {
  const mockAuthFetch = vi.fn();

  const makeProps = (overrides = {}) => ({
    selectedProject: { path: '/project', name: 'my-project' },
    authenticatedFetch: mockAuthFetch,
    onBuiltInCommand: vi.fn(),
    currentSessionId: 'session-1',
    provider: 'claude',
    claudeModel: 'claude-opus-4-6',
    cursorModel: 'cursor-default',
    tokenBudget: null,
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockFuseSearch.mockReturnValue([]);
    mockSafeLocalStorage.getItem.mockReturnValue(null);

    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ builtIn: [], custom: [] }),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('initializes with default state', () => {
    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    expect(result.current.slashCommands).toEqual([]);
    expect(result.current.showCommandMenu).toBe(false);
    expect(result.current.commandQuery).toBe('');
    expect(result.current.selectedCommandIndex).toBe(-1);
  });

  it('fetches commands when selectedProject is set', async () => {
    const props = makeProps();

    renderHook(() => useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0]));

    await waitFor(() => {
      expect(mockAuthFetch).toHaveBeenCalledWith('/api/commands/list', expect.any(Object));
    });
  });

  it('does not fetch commands when no selectedProject', async () => {
    const props = makeProps({ selectedProject: null });

    renderHook(() => useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0]));

    await new Promise((r) => setTimeout(r, 50));
    expect(mockAuthFetch).not.toHaveBeenCalled();
  });

  it('combines built-in and custom commands', async () => {
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        builtIn: [{ name: '/help', description: 'Help' }],
        custom: [{ name: '/myCmd', description: 'Custom' }],
      }),
    });

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => {
      expect(result.current.slashCommands.length).toBe(2);
    });

    const names = result.current.slashCommands.map((c) => c.name);
    expect(names).toContain('/help');
    expect(names).toContain('/myCmd');
  });

  it('sorts commands by history frequency', async () => {
    mockSafeLocalStorage.getItem.mockReturnValue(JSON.stringify({ '/myCmd': 5, '/help': 1 }));
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        builtIn: [{ name: '/help', description: 'Help' }],
        custom: [{ name: '/myCmd', description: 'Custom' }],
      }),
    });

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => {
      expect(result.current.slashCommands.length).toBe(2);
    });

    // /myCmd has higher usage count so should appear first
    expect(result.current.slashCommands[0].name).toBe('/myCmd');
  });

  it('returns all commands when no commandQuery', async () => {
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        builtIn: [{ name: '/help' }],
        custom: [{ name: '/run' }],
      }),
    });

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => expect(result.current.slashCommands.length).toBe(2));

    expect(result.current.filteredCommands.length).toBe(2);
  });

  it('filters commands using fuse search when query set', async () => {
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        builtIn: [{ name: '/help', type: 'built-in' }],
        custom: [],
      }),
    });
    mockFuseSearch.mockReturnValue([{ item: { name: '/help', type: 'built-in' } }]);

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => expect(result.current.slashCommands.length).toBe(1));

    act(() => {
      result.current.setCommandQuery('hel');
    });

    await waitFor(() => {
      expect(result.current.filteredCommands.length).toBe(1);
    });
  });

  it('resetCommandMenu clears all command state', async () => {
    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    act(() => {
      result.current.setShowCommandMenu(true);
      result.current.setCommandQuery('test');
      result.current.setSelectedCommandIndex(2);
    });

    act(() => {
      result.current.resetCommandMenu();
    });

    expect(result.current.showCommandMenu).toBe(false);
    expect(result.current.commandQuery).toBe('');
    expect(result.current.selectedCommandIndex).toBe(-1);
  });

  it('handles fetch error gracefully', async () => {
    mockAuthFetch.mockRejectedValue(new Error('Network error'));

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => {
      // After error, slash commands should be empty
      expect(result.current.slashCommands).toEqual([]);
    });
  });

  it('handles fetch response not ok', async () => {
    mockAuthFetch.mockResolvedValue({ ok: false });

    const props = makeProps();
    const { result } = renderHook(() =>
      useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
    );

    await waitFor(() => {
      expect(result.current.slashCommands).toEqual([]);
    });
  });

  describe('handleCustomCommand', () => {
    it('sets input to command content', async () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
      );

      const mockSetInput = vi.fn();
      const commandResult = { content: 'echo hello', hasBashCommands: false };

      await act(async () => {
        await result.current.handleCustomCommand(
          commandResult as unknown as Parameters<typeof result.current.handleCustomCommand>[0],
          [],
          mockSetInput
        );
      });

      expect(mockSetInput).toHaveBeenCalledWith('echo hello');
    });

    it('shows confirm dialog for bash commands', async () => {
      window.confirm = vi.fn().mockReturnValue(false);

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandMenu(props as unknown as Parameters<typeof useCommandMenu>[0])
      );

      const mockSetInput = vi.fn();
      const commandResult = { content: 'rm -rf /', hasBashCommands: true };

      let ret: unknown;
      await act(async () => {
        ret = await result.current.handleCustomCommand(
          commandResult as unknown as Parameters<typeof result.current.handleCustomCommand>[0],
          [],
          mockSetInput
        );
      });

      expect(window.confirm).toHaveBeenCalled();
      expect(ret).toEqual({ cancelled: true });
    });
  });
});
