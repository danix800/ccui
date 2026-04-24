import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useCommandHandling } from '@/hooks/useCommandHandling';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockAuthenticatedFetch = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (...args: unknown[]) => mockAuthenticatedFetch(...args),
}));

const mockHandleBuiltInCommand = vi.hoisted(() => vi.fn());
vi.mock('@/utils/builtInCommands', () => ({
  handleBuiltInCommand: (...args: unknown[]) => mockHandleBuiltInCommand(...args),
}));

const mockSafeLocalStorage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));
vi.mock('@/utils/storageManager', () => ({
  safeLocalStorage: mockSafeLocalStorage,
}));

// Mock fuse.js for useCommandHandling
const mockFuseSearch = vi.fn();
vi.mock('fuse.js', () => ({
  default: class MockFuse {
    search(...args: unknown[]) {
      return mockFuseSearch(...args);
    }
  },
}));

const makeProps = (overrides = {}) => ({
  selectedProject: { path: '/project', name: 'my-project' } as { path: string; name: string },
  currentSessionId: 'session-1' as string | null,
  provider: 'claude',
  cursorModel: 'cursor-default',
  claudeModel: 'claude-opus-4-6',
  tokenBudget: null,
  input: '',
  setInput: vi.fn(),
  setChatMessages: vi.fn(),
  setSessionMessages: vi.fn(),
  onFileOpen: vi.fn(),
  onShowSettings: vi.fn(),
  onSendPassthrough: vi.fn(),
  onSetModel: vi.fn(),
  onShowRewindSelector: vi.fn(),
  ...overrides,
});

describe('useCommandHandling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFuseSearch.mockReturnValue([]);
    mockSafeLocalStorage.getItem.mockReturnValue(null);
    mockAuthenticatedFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('returns showCommandMenu=false initially', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.showCommandMenu).toBe(false);
    });

    it('returns empty slashCommands initially', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.slashCommands).toEqual([]);
    });

    it('returns empty filteredCommands initially', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.filteredCommands).toEqual([]);
    });

    it('returns empty commandQuery initially', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.commandQuery).toBe('');
    });

    it('returns selectedCommandIndex=-1 initially', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.selectedCommandIndex).toBe(-1);
    });

    it('returns commandQueryTimerRef', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );
      expect(result.current.commandQueryTimerRef).toBeDefined();
      expect(result.current.commandQueryTimerRef.current).toBeNull();
    });
  });

  describe('fetching commands', () => {
    it('fetches commands when selectedProject is set', async () => {
      const props = makeProps();
      renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => {
        expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
          '/api/commands/list',
          expect.objectContaining({ method: 'POST' })
        );
      });
    });

    it('sends projectPath and provider in request body', async () => {
      const props = makeProps();
      renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => {
        expect(mockAuthenticatedFetch).toHaveBeenCalled();
      });

      const callArgs = mockAuthenticatedFetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.projectPath).toBe('/project');
      expect(body.provider).toBe('claude');
    });

    it('does not fetch when selectedProject is null', async () => {
      const props = makeProps({ selectedProject: null });
      renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await new Promise((r) => setTimeout(r, 50));
      expect(mockAuthenticatedFetch).not.toHaveBeenCalled();
    });

    it('combines built-in, provider, and custom commands', async () => {
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          builtIn: [{ name: '/help' }],
          provider: [{ name: '/cursor-cmd' }],
          custom: [{ name: '/my-cmd' }],
        }),
      });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => expect(result.current.slashCommands.length).toBe(3));

      const names = result.current.slashCommands.map((c) => c.name);
      expect(names).toContain('/help');
      expect(names).toContain('/cursor-cmd');
      expect(names).toContain('/my-cmd');
    });

    it('marks built-in commands with type built-in', async () => {
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          builtIn: [{ name: '/help' }],
          provider: [],
          custom: [],
        }),
      });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => expect(result.current.slashCommands.length).toBe(1));
      expect(result.current.slashCommands[0].type).toBe('built-in');
    });

    it('sorts commands by usage frequency from localStorage', async () => {
      mockSafeLocalStorage.getItem.mockReturnValue(JSON.stringify({ '/my-cmd': 10, '/help': 2 }));
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          builtIn: [{ name: '/help' }],
          provider: [],
          custom: [{ name: '/my-cmd' }],
        }),
      });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => expect(result.current.slashCommands.length).toBe(2));
      // /my-cmd has higher count, should be first
      expect(result.current.slashCommands[0].name).toBe('/my-cmd');
    });

    it('handles fetch error and sets empty commands', async () => {
      mockAuthenticatedFetch.mockRejectedValue(new Error('Network error'));

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => {
        expect(result.current.slashCommands).toEqual([]);
      });
    });

    it('handles non-ok fetch response', async () => {
      mockAuthenticatedFetch.mockResolvedValue({ ok: false });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => {
        expect(result.current.slashCommands).toEqual([]);
      });
    });
  });

  describe('filtering commands', () => {
    it('sets filteredCommands to all commands when no query', async () => {
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          builtIn: [{ name: '/help' }],
          provider: [],
          custom: [{ name: '/run' }],
        }),
      });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => expect(result.current.slashCommands.length).toBe(2));
      expect(result.current.filteredCommands.length).toBe(2);
    });

    it('filters commands using fuse search when query is set', async () => {
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          builtIn: [{ name: '/help' }],
          provider: [],
          custom: [],
        }),
      });
      mockFuseSearch.mockReturnValue([{ item: { name: '/help', type: 'built-in' } }]);

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await waitFor(() => expect(result.current.slashCommands.length).toBe(1));

      act(() => {
        result.current.setCommandQuery('hel');
      });

      await waitFor(() => expect(result.current.filteredCommands.length).toBe(1));
    });

    it('returns empty filteredCommands when no fuse instance and query set', async () => {
      // Commands are empty, so fuse won't be created
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      act(() => {
        result.current.setCommandQuery('something');
      });

      expect(result.current.filteredCommands).toEqual([]);
    });
  });

  describe('selectCommand', () => {
    it('clears command menu state when selecting a command', async () => {
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
      });
      // Mock executeCommand to not throw
      mockAuthenticatedFetch.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
      });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      act(() => {
        result.current.setShowCommandMenu(true);
        result.current.setCommandQuery('test');
        result.current.setSelectedCommandIndex(1);
      });

      // Mock the execute call result
      mockAuthenticatedFetch.mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ type: 'builtin', action: 'clear' }),
      });

      act(() => {
        result.current.selectCommand({ name: '/help' } as Parameters<
          typeof result.current.selectCommand
        >[0]);
      });

      expect(result.current.showCommandMenu).toBe(false);
      expect(result.current.commandQuery).toBe('');
      expect(result.current.selectedCommandIndex).toBe(-1);
    });

    it('does nothing if command is null/undefined', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      // Should not throw
      expect(() => {
        act(() => {
          result.current.selectCommand(
            null as unknown as Parameters<typeof result.current.selectCommand>[0]
          );
        });
      }).not.toThrow();
    });
  });

  describe('toggleCommandMenu', () => {
    it('opens command menu when closed', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      const textareaRef = { current: { focus: vi.fn() } as unknown as HTMLTextAreaElement };

      act(() => {
        result.current.toggleCommandMenu(textareaRef);
      });

      expect(result.current.showCommandMenu).toBe(true);
    });

    it('closes command menu when open', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      const textareaRef = { current: { focus: vi.fn() } as unknown as HTMLTextAreaElement };

      act(() => {
        result.current.toggleCommandMenu(textareaRef);
      });
      act(() => {
        result.current.toggleCommandMenu(textareaRef);
      });

      expect(result.current.showCommandMenu).toBe(false);
    });

    it('focuses textarea when toggling', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      const focusFn = vi.fn();
      const textareaRef = { current: { focus: focusFn } as unknown as HTMLTextAreaElement };

      act(() => {
        result.current.toggleCommandMenu(textareaRef);
      });

      expect(focusFn).toHaveBeenCalled();
    });

    it('resets commandQuery on toggle', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      const textareaRef = { current: { focus: vi.fn() } as unknown as HTMLTextAreaElement };

      act(() => {
        result.current.setCommandQuery('test');
        result.current.toggleCommandMenu(textareaRef);
      });

      expect(result.current.commandQuery).toBe('');
    });
  });

  describe('executeCommand', () => {
    it('calls authenticatedFetch to execute command', async () => {
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'builtin', action: 'clear' }),
        });

      const props = makeProps({ input: '/help some arg' });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/help' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
        '/api/commands/execute',
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('does not execute when selectedProject is null', async () => {
      const props = makeProps({ selectedProject: null });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/help' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      // Only the initial fetch would be called if project was set, but it's null
      expect(mockAuthenticatedFetch).not.toHaveBeenCalled();
    });

    it('handles builtin command result', async () => {
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'builtin', action: 'clear-messages', data: {} }),
        });

      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/clear' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      expect(mockHandleBuiltInCommand).toHaveBeenCalled();
    });

    it('handles passthrough command - sends to CLI', async () => {
      const onSendPassthrough = vi.fn();
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'provider', content: 'passthrough' }),
        });

      const props = makeProps({ onSendPassthrough, input: '/cursor-cmd' });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({
          name: '/cursor-cmd',
          type: 'provider',
        } as Parameters<typeof result.current.executeCommand>[0]);
      });

      expect(onSendPassthrough).toHaveBeenCalledWith('/cursor-cmd');
    });

    it('handles passthrough via metadata.execution=passthrough', async () => {
      const onSendPassthrough = vi.fn();
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'custom', content: 'some content' }),
        });

      const props = makeProps({ onSendPassthrough, input: '/my-pass-cmd' });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({
          name: '/my-pass-cmd',
          metadata: { execution: 'passthrough' },
        } as Parameters<typeof result.current.executeCommand>[0]);
      });

      // With passthrough metadata - but note the type is 'custom' in the result, not 'provider',
      // but metadata.execution is 'passthrough'
      expect(onSendPassthrough).toHaveBeenCalled();
    });

    it('shows error message on failed execute', async () => {
      const setChatMessages = vi.fn();
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockRejectedValueOnce(new Error('Execute failed'));

      const props = makeProps({ setChatMessages });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/help' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      expect(setChatMessages).toHaveBeenCalled();
      const updaterFn = setChatMessages.mock.calls[0][0];
      const messages = updaterFn([]);
      expect(messages[0].content).toContain('Execute failed');
    });

    it('clears input and menu state after successful execute', async () => {
      const setInput = vi.fn();
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'builtin', action: 'clear' }),
        });

      const props = makeProps({ setInput });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/help' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      expect(setInput).toHaveBeenCalledWith('');
    });

    it('uses cursor model when provider is cursor', async () => {
      mockAuthenticatedFetch
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ builtIn: [], provider: [], custom: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn().mockResolvedValue({ type: 'builtin', action: 'clear' }),
        });

      const props = makeProps({ provider: 'cursor' });
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      await act(async () => {
        await result.current.executeCommand({ name: '/help' } as Parameters<
          typeof result.current.executeCommand
        >[0]);
      });

      const execCall = mockAuthenticatedFetch.mock.calls[1];
      const body = JSON.parse(execCall[1].body);
      expect(body.context.model).toBe('cursor-default');
    });
  });

  describe('state setters', () => {
    it('setShowCommandMenu updates showCommandMenu', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      act(() => {
        result.current.setShowCommandMenu(true);
      });

      expect(result.current.showCommandMenu).toBe(true);
    });

    it('setCommandQuery updates commandQuery', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      act(() => {
        result.current.setCommandQuery('hello');
      });

      expect(result.current.commandQuery).toBe('hello');
    });

    it('setSelectedCommandIndex updates selectedCommandIndex', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useCommandHandling(...(Object.values(props) as Parameters<typeof useCommandHandling>))
      );

      act(() => {
        result.current.setSelectedCommandIndex(3);
      });

      expect(result.current.selectedCommandIndex).toBe(3);
    });
  });
});
