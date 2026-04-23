/**
 * Unit tests for transformCodexEvent — pure transformation logic.
 * No external runtime dependencies (only type imports from shared).
 */

import { transformCodexEvent } from '@server/utils/codexEventTransformer';

describe('transformCodexEvent', () => {
  // ---------------------------------------------------------------------------
  // item.started / item.updated / item.completed with various item types
  // ---------------------------------------------------------------------------
  describe('item events', () => {
    const itemEventTypes = ['item.started', 'item.updated', 'item.completed'] as const;

    it.each(itemEventTypes)('%s with no item returns unknown item', (eventType) => {
      const result = transformCodexEvent({ type: eventType });
      expect(result).toEqual({ type: 'item', itemType: 'unknown', item: null });
    });

    it.each(itemEventTypes)('%s with agent_message returns correct shape', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'agent_message', text: 'Hello from agent' },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'agent_message',
        message: { role: 'assistant', content: 'Hello from agent' },
      });
    });

    it.each(itemEventTypes)(
      '%s with agent_message empty text defaults to empty string',
      (eventType) => {
        const result = transformCodexEvent({
          type: eventType,
          item: { type: 'agent_message' },
        });
        expect(result).toMatchObject({
          type: 'item',
          itemType: 'agent_message',
          message: { content: '' },
        });
      }
    );

    it.each(itemEventTypes)('%s with reasoning returns isReasoning=true', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'reasoning', text: 'My reasoning' },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'reasoning',
        message: { role: 'assistant', content: 'My reasoning', isReasoning: true },
      });
    });

    it.each(itemEventTypes)('%s with command_execution returns correct shape', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: {
          type: 'command_execution',
          command: 'ls -la',
          aggregated_output: 'file1\nfile2',
          exit_code: 0,
          status: 'completed',
        },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'command_execution',
        command: 'ls -la',
        output: 'file1\nfile2',
        exitCode: 0,
        status: 'completed',
      });
    });

    it.each(itemEventTypes)('%s with file_change returns correct shape', (eventType) => {
      const changes = [{ file: 'foo.ts', delta: '+1 -0' }];
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'file_change', changes, status: 'applied' },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'file_change',
        changes,
        status: 'applied',
      });
    });

    it.each(itemEventTypes)('%s with mcp_tool_call returns correct shape', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: {
          type: 'mcp_tool_call',
          server: 'my-server',
          tool: 'my-tool',
          arguments: { key: 'val' },
          result: 'ok',
          error: null,
          status: 'completed',
        },
      });
      expect(result).toMatchObject({
        type: 'item',
        itemType: 'mcp_tool_call',
        server: 'my-server',
        tool: 'my-tool',
      });
    });

    it.each(itemEventTypes)('%s with web_search returns query', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'web_search', query: 'TypeScript generics' },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'web_search',
        query: 'TypeScript generics',
      });
    });

    it.each(itemEventTypes)('%s with todo_list returns items', (eventType) => {
      const items = [{ id: 1, text: 'task' }];
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'todo_list', items },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'todo_list',
        items,
      });
    });

    it.each(itemEventTypes)('%s with error item returns error shape', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'error', message: 'Something went wrong' },
      });
      expect(result).toEqual({
        type: 'item',
        itemType: 'error',
        message: { role: 'error', content: 'Something went wrong' },
      });
    });

    it.each(itemEventTypes)('%s with unknown item type returns generic item', (eventType) => {
      const result = transformCodexEvent({
        type: eventType,
        item: { type: 'custom_unknown_type' },
      }) as { type: string; itemType: string; item: unknown };
      expect(result.type).toBe('item');
      expect(result.itemType).toBe('custom_unknown_type');
      expect(result.item).toBeDefined();
    });
  });

  // ---------------------------------------------------------------------------
  // turn events
  // ---------------------------------------------------------------------------
  describe('turn events', () => {
    it('turn.started → turn_started', () => {
      expect(transformCodexEvent({ type: 'turn.started' })).toEqual({ type: 'turn_started' });
    });

    it('turn.completed → turn_complete with usage', () => {
      const usage = { input_tokens: 10, output_tokens: 20 };
      const result = transformCodexEvent({ type: 'turn.completed', usage });
      expect(result).toEqual({ type: 'turn_complete', usage });
    });

    it('turn.completed → turn_complete with undefined usage', () => {
      const result = transformCodexEvent({ type: 'turn.completed' });
      expect(result).toEqual({ type: 'turn_complete', usage: undefined });
    });

    it('turn.failed → turn_failed with error', () => {
      const error = { message: 'timeout' };
      const result = transformCodexEvent({ type: 'turn.failed', error });
      expect(result).toEqual({ type: 'turn_failed', error });
    });
  });

  // ---------------------------------------------------------------------------
  // thread events
  // ---------------------------------------------------------------------------
  describe('thread events', () => {
    it('thread.started → thread_started with threadId from id field', () => {
      const result = transformCodexEvent({ type: 'thread.started', id: 'thread-123' });
      expect(result).toEqual({ type: 'thread_started', threadId: 'thread-123' });
    });

    it('thread.started without id → threadId undefined', () => {
      const result = transformCodexEvent({ type: 'thread.started' });
      expect(result).toMatchObject({ type: 'thread_started' });
    });
  });

  // ---------------------------------------------------------------------------
  // error event
  // ---------------------------------------------------------------------------
  describe('error event', () => {
    it('error → error message', () => {
      const result = transformCodexEvent({ type: 'error', message: 'Fatal error' });
      expect(result).toEqual({ type: 'error', message: 'Fatal error' });
    });

    it('error without message → error with undefined message', () => {
      const result = transformCodexEvent({ type: 'error' });
      expect(result).toMatchObject({ type: 'error' });
    });
  });

  // ---------------------------------------------------------------------------
  // unknown event type falls through to default
  // ---------------------------------------------------------------------------
  describe('unknown events', () => {
    it('unknown event type returns generic data wrapper', () => {
      const event = { type: 'some.unknown.event', extra: 'field' };
      const result = transformCodexEvent(event) as { type: string; data: unknown };
      expect(result.type).toBe('some.unknown.event');
      expect(result.data).toBe(event);
    });
  });
});
