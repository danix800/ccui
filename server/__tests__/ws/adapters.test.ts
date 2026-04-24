/**
 * Unit tests for WebSocket Event Adapters.
 *
 * These adapters are pure transformation functions — no side effects,
 * no database, no I/O. They can be imported directly without mocking.
 */

import {
  toWsEventFromClaude,
  toWsEventFromCursor,
  toWsEventFromCodex,
  toWsEventFromGeneric,
  transformToContractEvents,
} from '@server/ws/adapters/index';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClaudeEvent(type: string, extra: Record<string, unknown> = {}): unknown {
  return { type, sessionId: 'sess-1', ...extra };
}

// ---------------------------------------------------------------------------
// toWsEventFromClaude
// ---------------------------------------------------------------------------

describe('toWsEventFromClaude', () => {
  it('returns [] for non-plain-record input', () => {
    expect(toWsEventFromClaude(null)).toEqual([]);
    expect(toWsEventFromClaude('string')).toEqual([]);
    expect(toWsEventFromClaude(42)).toEqual([]);
    expect(toWsEventFromClaude([])).toEqual([]);
  });

  it('returns [] when type field is missing', () => {
    expect(toWsEventFromClaude({ sessionId: 'x' })).toEqual([]);
  });

  it('returns [] for unknown event types', () => {
    expect(toWsEventFromClaude({ type: 'unknown-type' })).toEqual([]);
  });

  describe('claude-response — text streaming (content_block_delta / text_delta)', () => {
    it('emits chat.delta for text_delta stream_event', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            delta: { type: 'text_delta', text: 'Hello' },
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'message',
        delta: 'Hello',
        sessionId: 'sess-1',
      });
    });

    it('emits chat.delta for raw content_block_delta (non-stream_event)', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'World' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'chat.delta', kind: 'message', delta: 'World' });
    });

    it('emits delta event for text_delta with empty text', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: '' },
        },
      });
      // Empty text_delta should still produce a delta event (delta === '')
      const events = toWsEventFromClaude(raw);
      // The adapter checks `typeof effective.delta.text === 'string'` — empty string passes
      expect(events[0]).toMatchObject({ type: 'chat.delta', kind: 'message', delta: '' });
    });
  });

  describe('claude-response — thinking delta', () => {
    it('emits chat.delta with kind=thinking for thinking_delta', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'thinking_delta', thinking: 'deep thought' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'thinking',
        delta: 'deep thought',
      });
    });

    it('emits chat.delta with kind=thinking for reasoning_delta', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'reasoning_delta', reasoning: 'step-by-step' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'thinking',
        delta: 'step-by-step',
      });
    });

    it('skips thinking_delta when no text is extractable', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'thinking_delta' }, // no thinking/text/reasoning field
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toEqual([]);
    });
  });

  describe('claude-response — content_block_start', () => {
    it('emits chat.delta for text content_block_start with non-empty text', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_start',
          content_block: { type: 'text', text: 'initial text' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'message',
        delta: 'initial text',
      });
    });

    it('does NOT emit for text content_block_start with empty text', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_start',
          content_block: { type: 'text', text: '' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toEqual([]);
    });

    it('emits thinking delta for thinking content_block_start', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_start',
          content_block: { type: 'thinking', thinking: 'pondering' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'chat.delta', kind: 'thinking', delta: 'pondering' });
    });
  });

  describe('claude-response — input_json_delta', () => {
    it('emits chat.delta for input_json_delta', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          delta: { type: 'input_json_delta', partial_json: '{"ke' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'chat.delta', kind: 'message', delta: '{"ke' });
    });
  });

  describe('claude-response — tool_use from inner stream event', () => {
    it('emits chat.tool_call for tool_use', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'stream_event',
          event: {
            type: 'tool_use',
            id: 'tool-123',
            name: 'Read',
            input: { file_path: '/tmp/x' },
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.tool_call',
        toolCallId: 'tool-123',
        toolName: 'Read',
        input: { file_path: '/tmp/x' },
      });
    });

    it('emits chat.tool_result for tool_result', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'stream_event',
          event: {
            type: 'tool_result',
            tool_use_id: 'tool-123',
            content: 'file contents',
            is_error: false,
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.tool_result',
        toolCallId: 'tool-123',
        output: 'file contents',
        isError: false,
      });
    });
  });

  describe('claude-response — SDKAssistantMessage (type: assistant)', () => {
    it('emits chat.message for assistant message with text content', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'assistant',
          message: {
            content: [{ type: 'text', text: 'Hello world' }],
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events.some((e) => e.type === 'chat.message')).toBe(true);
      const msg = events.find((e) => e.type === 'chat.message')!;
      expect(msg).toMatchObject({
        type: 'chat.message',
        role: 'assistant',
        content: 'Hello world',
      });
    });

    it('emits tool_call for tool_use block in assistant message', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'assistant',
          message: {
            content: [{ type: 'tool_use', id: 'tc-1', name: 'Bash', input: { command: 'ls' } }],
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events.some((e) => e.type === 'chat.tool_call')).toBe(true);
    });

    it('emits tool_result for tool_result block in user message', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'user',
          message: {
            content: [
              { type: 'tool_result', tool_use_id: 'tc-1', content: 'output', is_error: false },
            ],
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect(events.some((e) => e.type === 'chat.tool_result')).toBe(true);
    });

    it('preserves messageUuid from SDKAssistantMessage', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'assistant',
          uuid: 'msg-uuid-xyz',
          message: {
            content: [{ type: 'text', text: 'Hi' }],
          },
        },
      });
      const events = toWsEventFromClaude(raw);
      const msg = events.find((e) => e.type === 'chat.message')!;
      expect((msg as Record<string, unknown>).messageUuid).toBe('msg-uuid-xyz');
    });
  });

  describe('claude-response — system/status compacting', () => {
    it('emits session.compacting for system status compacting', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: { type: 'system', subtype: 'status', status: 'compacting' },
      });
      const events = toWsEventFromClaude(raw);
      expect(events.some((e) => e.type === 'session.compacting')).toBe(true);
      const evt = events.find((e) => e.type === 'session.compacting')!;
      expect((evt as Record<string, unknown>).isCompacting).toBe(true);
    });

    it('emits session.compacting=false for non-compacting status', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: { type: 'system', subtype: 'status', status: 'idle' },
      });
      const events = toWsEventFromClaude(raw);
      const evt = events.find((e) => e.type === 'session.compacting');
      if (evt) {
        expect((evt as Record<string, unknown>).isCompacting).toBe(false);
      }
    });
  });

  describe('claude-permission-request', () => {
    it('emits permission.request event', () => {
      const raw = makeClaudeEvent('claude-permission-request', {
        requestId: 'req-1',
        toolName: 'Bash',
        input: { command: 'rm -rf' },
        fileBasedHook: false,
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'permission.request',
        provider: 'claude',
        requestId: 'req-1',
        toolName: 'Bash',
        fileBasedHook: false,
      });
    });

    it('falls back to id field when requestId is missing', () => {
      const raw = makeClaudeEvent('claude-permission-request', {
        id: 'fallback-id',
        toolName: 'Read',
      });
      const events = toWsEventFromClaude(raw);
      expect((events[0] as Record<string, unknown>).requestId).toBe('fallback-id');
    });
  });

  describe('claude-permission-cancelled', () => {
    it('emits permission.cancelled event', () => {
      const raw = makeClaudeEvent('claude-permission-cancelled', {
        requestId: 'req-2',
        reason: 'user denied',
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'permission.cancelled',
        provider: 'claude',
        requestId: 'req-2',
        reason: 'user denied',
      });
    });
  });

  describe('claude-permission-auto-allowed', () => {
    it('emits permission.auto_allowed event', () => {
      const raw = makeClaudeEvent('claude-permission-auto-allowed', {
        toolName: 'Read',
        reason: 'allowed by policy',
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'permission.auto_allowed',
        provider: 'claude',
        toolName: 'Read',
        reason: 'allowed by policy',
      });
    });
  });

  describe('claude-permission-auto-denied', () => {
    it('emits permission.auto_denied event', () => {
      const raw = makeClaudeEvent('claude-permission-auto-denied', {
        toolName: 'Bash',
        reason: 'denied by policy',
      });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'permission.auto_denied',
        provider: 'claude',
        toolName: 'Bash',
      });
    });
  });

  describe('claude-complete', () => {
    it('emits session.status with isProcessing=false', () => {
      const raw = makeClaudeEvent('claude-complete');
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'session.status',
        provider: 'claude',
        isProcessing: false,
      });
    });
  });

  describe('claude-error', () => {
    it('emits error event with message', () => {
      const raw = makeClaudeEvent('claude-error', { error: 'Something went wrong' });
      const events = toWsEventFromClaude(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'error', error: 'Something went wrong' });
    });

    it('uses fallback error message when error field is missing', () => {
      const raw = makeClaudeEvent('claude-error');
      const events = toWsEventFromClaude(raw);
      expect((events[0] as Record<string, unknown>).error).toBe('Unknown Claude error');
    });
  });

  describe('parentToolUseId propagation', () => {
    it('attaches parentToolUseId from data.parent_tool_use_id', () => {
      const raw = makeClaudeEvent('claude-response', {
        data: {
          type: 'content_block_delta',
          parent_tool_use_id: 'parent-tool-1',
          delta: { type: 'text_delta', text: 'Hi' },
        },
      });
      const events = toWsEventFromClaude(raw);
      expect((events[0] as Record<string, unknown>).parentToolUseId).toBe('parent-tool-1');
    });
  });
});

// ---------------------------------------------------------------------------
// toWsEventFromCursor
// ---------------------------------------------------------------------------

describe('toWsEventFromCursor', () => {
  it('returns [] for non-plain-record input', () => {
    expect(toWsEventFromCursor(null)).toEqual([]);
    expect(toWsEventFromCursor('string')).toEqual([]);
  });

  it('returns [] when type field is missing', () => {
    expect(toWsEventFromCursor({ sessionId: 'x' })).toEqual([]);
  });

  it('returns [] for unknown event types', () => {
    expect(toWsEventFromCursor({ type: 'unknown' })).toEqual([]);
  });

  describe('claude-response (cursor passthrough)', () => {
    it('emits chat.delta for text_delta content_block_delta', () => {
      const raw = {
        type: 'claude-response',
        sessionId: 'sess-c',
        data: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'cursor text' },
        },
      };
      const events = toWsEventFromCursor(raw);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'message',
        delta: 'cursor text',
      });
    });

    it('emits nothing for non-text-delta data', () => {
      const raw = {
        type: 'claude-response',
        data: { type: 'content_block_start', content_block: { type: 'text', text: '' } },
      };
      expect(toWsEventFromCursor(raw)).toEqual([]);
    });
  });

  describe('cursor-system', () => {
    it('emits chat.message with role=system', () => {
      const raw = { type: 'cursor-system', data: 'system init message' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({
        type: 'chat.message',
        role: 'system',
        content: 'system init message',
      });
    });
  });

  describe('cursor-user', () => {
    it('emits chat.message with role=user', () => {
      const raw = { type: 'cursor-user', data: 'user query' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({
        type: 'chat.message',
        role: 'user',
        content: 'user query',
      });
    });
  });

  describe('cursor-result', () => {
    it('emits chat.message with role=assistant for string data', () => {
      const raw = { type: 'cursor-result', data: 'result text' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({
        type: 'chat.message',
        role: 'assistant',
        content: 'result text',
      });
    });

    it('JSON-stringifies non-string data', () => {
      const raw = { type: 'cursor-result', data: { key: 'value' } };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({ type: 'chat.message', content: '{"key":"value"}' });
    });
  });

  describe('cursor-output', () => {
    it('emits chat.message with role=assistant', () => {
      const raw = { type: 'cursor-output', data: 'raw output' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({
        type: 'chat.message',
        role: 'assistant',
        content: 'raw output',
      });
    });

    it('uses empty string for non-string data', () => {
      const raw = { type: 'cursor-output', data: 42 };
      const events = toWsEventFromCursor(raw);
      expect((events[0] as Record<string, unknown>).content).toBe('');
    });
  });

  describe('cursor-error', () => {
    it('emits error event', () => {
      const raw = { type: 'cursor-error', error: 'cursor failed' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({ type: 'error', error: 'cursor failed' });
    });

    it('uses fallback error message', () => {
      const raw = { type: 'cursor-error' };
      const events = toWsEventFromCursor(raw);
      expect((events[0] as Record<string, unknown>).error).toBe('Unknown Cursor error');
    });
  });

  describe('claude-complete (reused by cursor)', () => {
    it('emits session.status with provider=cursor', () => {
      const raw = { type: 'claude-complete', sessionId: 'sess-c' };
      const events = toWsEventFromCursor(raw);
      expect(events[0]).toMatchObject({
        type: 'session.status',
        provider: 'cursor',
        isProcessing: false,
      });
    });
  });
});

// ---------------------------------------------------------------------------
// toWsEventFromCodex
// ---------------------------------------------------------------------------

describe('toWsEventFromCodex', () => {
  it('returns [] for non-plain-record input', () => {
    expect(toWsEventFromCodex(null)).toEqual([]);
    expect(toWsEventFromCodex(undefined)).toEqual([]);
  });

  it('returns [] for unknown types', () => {
    expect(toWsEventFromCodex({ type: 'unknown-codex' })).toEqual([]);
  });

  describe('codex-response', () => {
    it('emits chat.delta for text_delta', () => {
      const raw = {
        type: 'codex-response',
        sessionId: 'sess-codex',
        data: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'codex output' },
        },
      };
      const events = toWsEventFromCodex(raw);
      expect(events[0]).toMatchObject({
        type: 'chat.delta',
        kind: 'message',
        delta: 'codex output',
      });
    });

    it('emits nothing for non-text-delta', () => {
      const raw = { type: 'codex-response', data: { type: 'other' } };
      expect(toWsEventFromCodex(raw)).toEqual([]);
    });
  });

  describe('codex-complete', () => {
    it('emits session.status with provider=codex', () => {
      const raw = { type: 'codex-complete', sessionId: 'sess-codex' };
      const events = toWsEventFromCodex(raw);
      expect(events[0]).toMatchObject({
        type: 'session.status',
        provider: 'codex',
        isProcessing: false,
      });
    });
  });

  describe('codex-error', () => {
    it('emits error event', () => {
      const raw = { type: 'codex-error', error: 'codex failure' };
      const events = toWsEventFromCodex(raw);
      expect(events[0]).toMatchObject({ type: 'error', error: 'codex failure' });
    });

    it('uses fallback error message', () => {
      const raw = { type: 'codex-error' };
      const events = toWsEventFromCodex(raw);
      expect((events[0] as Record<string, unknown>).error).toBe('Unknown Codex error');
    });
  });
});

// ---------------------------------------------------------------------------
// toWsEventFromGeneric
// ---------------------------------------------------------------------------

describe('toWsEventFromGeneric', () => {
  it('returns [] for input that does not match WsEvent schema', () => {
    expect(toWsEventFromGeneric(null)).toEqual([]);
    expect(toWsEventFromGeneric({})).toEqual([]);
    expect(toWsEventFromGeneric({ type: 'not-a-real-type' })).toEqual([]);
  });

  it('returns [event] for a valid WsEvent (session.status)', () => {
    const valid = {
      type: 'session.status',
      provider: 'claude',
      isProcessing: false,
      sessionId: 'sess-1',
      timestamp: Date.now(),
    };
    const events = toWsEventFromGeneric(valid);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'session.status', isProcessing: false });
  });

  it('returns [event] for a valid chat.message', () => {
    const valid = {
      type: 'chat.message',
      role: 'assistant',
      content: 'hello',
      sessionId: 'sess-1',
      timestamp: Date.now(),
    };
    const events = toWsEventFromGeneric(valid);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'chat.message', content: 'hello' });
  });
});

// ---------------------------------------------------------------------------
// transformToContractEvents
// ---------------------------------------------------------------------------

describe('transformToContractEvents', () => {
  it('returns [] for null', () => {
    expect(transformToContractEvents(null)).toEqual([]);
  });

  it('returns [] for plain record with no type', () => {
    expect(transformToContractEvents({})).toEqual([]);
  });

  it('passes already-valid WsEvent through unchanged', () => {
    const valid = {
      type: 'session.status',
      provider: 'claude',
      isProcessing: true,
      sessionId: 'sess-x',
      timestamp: Date.now(),
    };
    const events = transformToContractEvents(valid);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'session.status', isProcessing: true });
  });

  it('routes claude- events to toWsEventFromClaude', () => {
    const raw = {
      type: 'claude-complete',
      sessionId: 'sess-claude',
    };
    const events = transformToContractEvents(raw);
    expect(events[0]).toMatchObject({ type: 'session.status', provider: 'claude' });
  });

  it('routes cursor- events to toWsEventFromCursor', () => {
    const raw = { type: 'cursor-error', error: 'oops' };
    const events = transformToContractEvents(raw);
    expect(events[0]).toMatchObject({ type: 'error', error: 'oops' });
  });

  it('routes codex- events to toWsEventFromCodex', () => {
    const raw = { type: 'codex-complete', sessionId: 'sess-codex' };
    const events = transformToContractEvents(raw);
    expect(events[0]).toMatchObject({ type: 'session.status', provider: 'codex' });
  });

  it('falls through to generic for other event types', () => {
    const raw = { type: 'unknown-provider-event' };
    // Generic fallback via safeParseWsEvent — should fail and return []
    expect(transformToContractEvents(raw)).toEqual([]);
  });

  it('includes timestamp on all emitted events', () => {
    const before = Date.now();
    const raw = { type: 'claude-complete', sessionId: 'sess-t' };
    const events = transformToContractEvents(raw);
    const after = Date.now();
    expect(events).toHaveLength(1);
    const ts = (events[0] as Record<string, unknown>).timestamp;
    expect(ts as number).toBeGreaterThanOrEqual(before);
    expect(ts as number).toBeLessThanOrEqual(after);
  });
});
