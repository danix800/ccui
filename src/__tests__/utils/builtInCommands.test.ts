import { beforeEach, describe, expect, it, vi } from 'vitest';

import { handleBuiltInCommand } from '@/utils/builtInCommands';

import type { CommandHandlers, CommandResult } from '@/utils/builtInCommands';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ChatMessage = { role: 'user' | 'assistant'; content: string; timestamp: number };

function createHandlers(overrides: Partial<CommandHandlers> = {}): CommandHandlers {
  return {
    setChatMessages: vi.fn(),
    setSessionMessages: vi.fn(),
    ...overrides,
  };
}

/**
 * When a state setter is called with a functional updater, invoke it against
 * `prev` and return the resulting array. When called with a plain array,
 * return it directly.
 */
function applyUpdater(
  mockFn: ReturnType<typeof vi.fn>,
  callIndex: number,
  prev: ChatMessage[]
): ChatMessage[] {
  const arg = mockFn.mock.calls[callIndex][0] as
    | ChatMessage[]
    | ((prev: ChatMessage[]) => ChatMessage[]);
  return typeof arg === 'function' ? arg(prev) : arg;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('handleBuiltInCommand', () => {
  let handlers: CommandHandlers;

  beforeEach(() => {
    handlers = createHandlers();
    vi.clearAllMocks();
  });

  // ─── clear ──────────────────────────────────────────────────────────────

  describe('action: clear', () => {
    it('clears chat messages with an empty array', () => {
      handleBuiltInCommand({ action: 'clear' }, handlers);
      expect(handlers.setChatMessages).toHaveBeenCalledWith([]);
    });

    it('clears session messages with an empty array', () => {
      handleBuiltInCommand({ action: 'clear' }, handlers);
      expect(handlers.setSessionMessages).toHaveBeenCalledWith([]);
    });

    it('calls both setters exactly once each', () => {
      handleBuiltInCommand({ action: 'clear' }, handlers);
      expect(handlers.setChatMessages).toHaveBeenCalledTimes(1);
      expect(handlers.setSessionMessages).toHaveBeenCalledTimes(1);
    });
  });

  // ─── help ───────────────────────────────────────────────────────────────

  describe('action: help', () => {
    it('appends an assistant message with the help content', () => {
      const result: CommandResult = { action: 'help', data: { content: 'Help text here.' } };
      handleBuiltInCommand(result, handlers);

      expect(handlers.setChatMessages).toHaveBeenCalledTimes(1);
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('assistant');
      expect(messages[0].content).toBe('Help text here.');
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'help', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when data is missing', () => {
      handleBuiltInCommand({ action: 'help' }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when content is not a string', () => {
      handleBuiltInCommand({ action: 'help', data: { content: 42 } }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('appends to existing messages', () => {
      handleBuiltInCommand({ action: 'help', data: { content: 'Hi' } }, handlers);
      const prev: ChatMessage[] = [{ role: 'user', content: 'hello', timestamp: 0 }];
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, prev);
      expect(messages).toHaveLength(2);
    });
  });

  // ─── model ──────────────────────────────────────────────────────────────

  describe('action: model', () => {
    const validModelData = {
      current: { model: 'claude-3' },
      available: { claude: ['claude-3-opus', 'claude-3-sonnet'], cursor: ['gpt-4'] },
    };

    it('appends an assistant message with the current model and available models', () => {
      handleBuiltInCommand({ action: 'model', data: validModelData }, handlers);

      expect(handlers.setChatMessages).toHaveBeenCalledTimes(1);
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].role).toBe('assistant');
      expect(messages[0].content).toContain('claude-3');
      expect(messages[0].content).toContain('claude-3-opus');
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'model', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when current.model is not a string', () => {
      handleBuiltInCommand(
        {
          action: 'model',
          data: { current: { model: 42 }, available: { claude: [], cursor: [] } },
        },
        handlers
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when available arrays contain non-strings', () => {
      handleBuiltInCommand(
        {
          action: 'model',
          data: { current: { model: 'gpt' }, available: { claude: [1, 2], cursor: [] } },
        },
        handlers
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('lists Claude models in the message', () => {
      handleBuiltInCommand({ action: 'model', data: validModelData }, handlers);
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('claude-3-sonnet');
    });
  });

  // ─── cost ───────────────────────────────────────────────────────────────

  describe('action: cost', () => {
    const validCostData = {
      tokenUsage: { used: 1000, total: 10000, percentage: '10' },
      cost: { input: '0.01', output: '0.02', total: '0.03' },
      model: 'claude-3',
    };

    it('appends an assistant message with token usage info', () => {
      handleBuiltInCommand({ action: 'cost', data: validCostData }, handlers);

      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].role).toBe('assistant');
      expect(messages[0].content).toContain('1,000');
      expect(messages[0].content).toContain('10,000');
    });

    it('includes cost values in the message', () => {
      handleBuiltInCommand({ action: 'cost', data: validCostData }, handlers);
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('$0.03');
      expect(messages[0].content).toContain('$0.01');
    });

    it('includes the model name in the message', () => {
      handleBuiltInCommand({ action: 'cost', data: validCostData }, handlers);
      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('claude-3');
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'cost', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when tokenUsage.used is not a number', () => {
      handleBuiltInCommand(
        {
          action: 'cost',
          data: { tokenUsage: { used: 'x', total: 0, percentage: '0' }, cost: {}, model: 'x' },
        },
        handlers
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when cost fields are missing', () => {
      handleBuiltInCommand(
        {
          action: 'cost',
          data: {
            tokenUsage: { used: 1, total: 2, percentage: '50' },
            cost: { input: 1, output: 2, total: 3 }, // numbers, not strings
            model: 'x',
          },
        },
        handlers
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });
  });

  // ─── status ─────────────────────────────────────────────────────────────

  describe('action: status', () => {
    const validStatusData = {
      version: '1.0.0',
      uptime: '5m',
      model: 'claude-3',
      provider: 'anthropic',
      nodeVersion: 'v20',
      platform: 'darwin',
    };

    it('appends an assistant message with all status fields', () => {
      handleBuiltInCommand({ action: 'status', data: validStatusData }, handlers);

      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].role).toBe('assistant');
      expect(messages[0].content).toContain('1.0.0');
      expect(messages[0].content).toContain('5m');
      expect(messages[0].content).toContain('anthropic');
      expect(messages[0].content).toContain('darwin');
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'status', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when a required field is a number instead of string', () => {
      handleBuiltInCommand(
        { action: 'status', data: { ...validStatusData, version: 1 } },
        handlers
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });
  });

  // ─── memory ─────────────────────────────────────────────────────────────

  describe('action: memory', () => {
    it('appends an assistant message with the path on success', () => {
      handleBuiltInCommand(
        {
          action: 'memory',
          data: { message: 'Memory loaded', path: '/path/to/memory', exists: true },
        },
        handlers
      );

      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('Memory loaded');
      expect(messages[0].content).toContain('/path/to/memory');
    });

    it('calls onFileOpen when exists is true and onFileOpen is provided', () => {
      const onFileOpen = vi.fn();
      handleBuiltInCommand(
        { action: 'memory', data: { message: 'OK', path: '/tmp/memory.md', exists: true } },
        createHandlers({ onFileOpen })
      );
      expect(onFileOpen).toHaveBeenCalledWith('/tmp/memory.md');
    });

    it('does not call onFileOpen when exists is false', () => {
      const onFileOpen = vi.fn();
      handleBuiltInCommand(
        { action: 'memory', data: { message: 'Not found', path: '/tmp/memory.md', exists: false } },
        createHandlers({ onFileOpen })
      );
      expect(onFileOpen).not.toHaveBeenCalled();
    });

    it('shows an error message with ⚠️ prefix when error is true', () => {
      handleBuiltInCommand(
        { action: 'memory', data: { message: 'File not found', error: true } },
        handlers
      );

      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('⚠️');
      expect(messages[0].content).toContain('File not found');
    });

    it('does not call onFileOpen when error is true', () => {
      const onFileOpen = vi.fn();
      handleBuiltInCommand(
        { action: 'memory', data: { message: 'Err', error: true, path: '/p', exists: true } },
        createHandlers({ onFileOpen })
      );
      expect(onFileOpen).not.toHaveBeenCalled();
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'memory', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when message is not a string', () => {
      handleBuiltInCommand({ action: 'memory', data: { message: 42 } }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });
  });

  // ─── config ─────────────────────────────────────────────────────────────

  describe('action: config', () => {
    it('calls onShowSettings when provided', () => {
      const onShowSettings = vi.fn();
      handleBuiltInCommand({ action: 'config' }, createHandlers({ onShowSettings }));
      expect(onShowSettings).toHaveBeenCalledTimes(1);
    });

    it('does not throw when onShowSettings is not provided', () => {
      expect(() => handleBuiltInCommand({ action: 'config' }, handlers)).not.toThrow();
    });

    it('does not modify messages', () => {
      const onShowSettings = vi.fn();
      handleBuiltInCommand({ action: 'config' }, createHandlers({ onShowSettings }));
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });
  });

  // ─── rewind ─────────────────────────────────────────────────────────────

  describe('action: rewind', () => {
    it('shows an error message with ⚠️ prefix when error is true', () => {
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Nothing to rewind', error: true } },
        handlers
      );

      const messages = applyUpdater(handlers.setChatMessages as ReturnType<typeof vi.fn>, 0, []);
      expect(messages[0].content).toContain('⚠️');
      expect(messages[0].content).toContain('Nothing to rewind');
    });

    it('calls onShowRewindSelector when mode is select', () => {
      const onShowRewindSelector = vi.fn();
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Select a message', mode: 'select' } },
        createHandlers({ onShowRewindSelector })
      );
      expect(onShowRewindSelector).toHaveBeenCalledTimes(1);
    });

    it('does not modify messages when mode is select', () => {
      const onShowRewindSelector = vi.fn();
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Select', mode: 'select' } },
        createHandlers({ onShowRewindSelector })
      );
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('slices messages with steps=1 by default', () => {
      const setChatMessages = vi.fn();
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Rewound' } },
        createHandlers({ setChatMessages })
      );

      const prev: ChatMessage[] = [
        { role: 'user', content: 'a', timestamp: 0 },
        { role: 'assistant', content: 'b', timestamp: 0 },
      ];
      const sliceResult = applyUpdater(setChatMessages, 0, prev);
      // 1 step * 2 = remove last 2 messages
      expect(sliceResult).toHaveLength(0);
    });

    it('slices messages by the specified number of steps', () => {
      const setChatMessages = vi.fn();
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Rewound 2', steps: 2 } },
        createHandlers({ setChatMessages })
      );

      const prev: ChatMessage[] = [
        { role: 'user', content: 'a', timestamp: 0 },
        { role: 'assistant', content: 'b', timestamp: 0 },
        { role: 'user', content: 'c', timestamp: 0 },
        { role: 'assistant', content: 'd', timestamp: 0 },
      ];
      const sliceResult = applyUpdater(setChatMessages, 0, prev);
      expect(sliceResult).toHaveLength(0); // 2 steps * 2 = 4 messages removed
    });

    it('appends a confirmation message with ⏪ after slicing', () => {
      const setChatMessages = vi.fn();
      handleBuiltInCommand(
        { action: 'rewind', data: { message: 'Rewound 1 step', steps: 1 } },
        createHandlers({ setChatMessages })
      );

      // Second call appends the confirmation
      const sliced: ChatMessage[] = [];
      const afterRewind = applyUpdater(setChatMessages, 1, sliced);
      expect(afterRewind[afterRewind.length - 1].content).toContain('⏪');
      expect(afterRewind[afterRewind.length - 1].content).toContain('Rewound 1 step');
    });

    it('does nothing when data is null', () => {
      handleBuiltInCommand({ action: 'rewind', data: null }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });

    it('does nothing when message is not a string', () => {
      handleBuiltInCommand({ action: 'rewind', data: { message: 99 } }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
    });
  });

  // ─── export ─────────────────────────────────────────────────────────────

  describe('action: export', () => {
    beforeEach(() => {
      Object.defineProperty(globalThis, 'navigator', {
        writable: true,
        value: {
          clipboard: {
            writeText: vi.fn().mockResolvedValue(undefined),
          },
        },
      });
    });

    it('calls clipboard.writeText with formatted message content', () => {
      const getChatMessages = vi.fn(() => [
        { role: 'user' as const, content: 'hello', timestamp: 0 },
        { role: 'assistant' as const, content: 'world', timestamp: 1 },
      ]);

      handleBuiltInCommand({ action: 'export' }, createHandlers({ getChatMessages }));

      expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
      const text = (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as string;
      expect(text).toContain('[user]: hello');
      expect(text).toContain('[assistant]: world');
    });

    it('produces an empty string for an empty message list', () => {
      const getChatMessages = vi.fn(() => [] as ChatMessage[]);
      handleBuiltInCommand({ action: 'export' }, createHandlers({ getChatMessages }));
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('');
    });

    it('uses empty list when getChatMessages is not provided', () => {
      handleBuiltInCommand({ action: 'export' }, handlers);
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('');
    });

    it('JSON-stringifies non-string content in messages', () => {
      const getChatMessages = vi.fn(() => [
        {
          role: 'assistant' as const,
          content: [{ text: 'complex' }] as unknown as string,
          timestamp: 0,
        },
      ]);
      handleBuiltInCommand({ action: 'export' }, createHandlers({ getChatMessages }));
      const text = (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as string;
      expect(text).toContain('complex');
    });
  });

  // ─── fast ───────────────────────────────────────────────────────────────

  describe('action: fast', () => {
    it('calls toggleFastMode with the specified mode', () => {
      const toggleFastMode = vi.fn();
      handleBuiltInCommand(
        { action: 'fast', data: { mode: 'on' } },
        createHandlers({ toggleFastMode })
      );
      expect(toggleFastMode).toHaveBeenCalledWith('on');
    });

    it('falls back to "toggle" when mode is not a string in data', () => {
      const toggleFastMode = vi.fn();
      handleBuiltInCommand({ action: 'fast', data: {} }, createHandlers({ toggleFastMode }));
      expect(toggleFastMode).toHaveBeenCalledWith('toggle');
    });

    it('falls back to "toggle" when data is absent', () => {
      const toggleFastMode = vi.fn();
      handleBuiltInCommand({ action: 'fast' }, createHandlers({ toggleFastMode }));
      expect(toggleFastMode).toHaveBeenCalledWith('toggle');
    });

    it('does not throw when toggleFastMode is not provided', () => {
      expect(() =>
        handleBuiltInCommand({ action: 'fast', data: { mode: 'on' } }, handlers)
      ).not.toThrow();
    });
  });

  // ─── effort ─────────────────────────────────────────────────────────────

  describe('action: effort', () => {
    it('calls setEffortLevel with the specified level', () => {
      const setEffortLevel = vi.fn();
      handleBuiltInCommand(
        { action: 'effort', data: { level: 'high' } },
        createHandlers({ setEffortLevel })
      );
      expect(setEffortLevel).toHaveBeenCalledWith('high');
    });

    it('falls back to "show" when level is not a string in data', () => {
      const setEffortLevel = vi.fn();
      handleBuiltInCommand({ action: 'effort', data: {} }, createHandlers({ setEffortLevel }));
      expect(setEffortLevel).toHaveBeenCalledWith('show');
    });

    it('falls back to "show" when data is absent', () => {
      const setEffortLevel = vi.fn();
      handleBuiltInCommand({ action: 'effort' }, createHandlers({ setEffortLevel }));
      expect(setEffortLevel).toHaveBeenCalledWith('show');
    });

    it('does not throw when setEffortLevel is not provided', () => {
      expect(() =>
        handleBuiltInCommand({ action: 'effort', data: { level: 'low' } }, handlers)
      ).not.toThrow();
    });
  });

  // ─── unknown action ─────────────────────────────────────────────────────

  describe('unknown action', () => {
    it('does not throw for an unknown action', () => {
      expect(() => handleBuiltInCommand({ action: 'totally-unknown' }, handlers)).not.toThrow();
    });

    it('does not modify any messages for an unknown action', () => {
      handleBuiltInCommand({ action: 'totally-unknown' }, handlers);
      expect(handlers.setChatMessages).not.toHaveBeenCalled();
      expect(handlers.setSessionMessages).not.toHaveBeenCalled();
    });
  });
});
