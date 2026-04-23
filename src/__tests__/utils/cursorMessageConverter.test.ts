import { beforeEach, describe, expect, it, vi } from 'vitest';

import { convertCursorMessages } from '@/utils/cursorMessageConverter';

import type { CursorBlob } from '@/utils/cursorMessageConverter';

// Mock logger to prevent console noise in tests
vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const PROJECT = '/project/path';

describe('convertCursorMessages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('basic message conversion', () => {
    it('returns empty array for empty blobs', () => {
      expect(convertCursorMessages(PROJECT, [])).toEqual([]);
    });

    it('skips blobs with non-object content (string)', () => {
      const blobs: CursorBlob[] = [{ id: 'b1', content: 'string content' }];
      expect(convertCursorMessages(PROJECT, blobs)).toEqual([]);
    });

    it('skips blobs with null content', () => {
      const blobs: CursorBlob[] = [{ id: 'b1', content: null }];
      expect(convertCursorMessages(PROJECT, blobs)).toEqual([]);
    });

    it('skips system messages (direct format)', () => {
      const blobs: CursorBlob[] = [
        { id: 'b1', content: { role: 'system', content: 'system instructions' } },
      ];
      expect(convertCursorMessages(PROJECT, blobs)).toEqual([]);
    });

    it('converts user message with text content array', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'user',
            content: [{ type: 'text', text: 'Hello assistant' }],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('user');
      expect(result[0].content).toBe('Hello assistant');
      expect(result[0].blobId).toBe('b1');
    });

    it('converts assistant message with text content array', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello user' }],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('assistant');
      expect(result[0].content).toBe('Hello user');
    });

    it('converts message with string content', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: { role: 'user', content: 'Plain string message' },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].content).toBe('Plain string message');
    });

    it('skips messages with empty/whitespace-only text', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: { role: 'user', content: '   ' },
          sequence: 1,
        },
      ];
      expect(convertCursorMessages(PROJECT, blobs)).toHaveLength(0);
    });

    it('stores sequence on converted messages', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: { role: 'user', content: 'hello' },
          sequence: 5,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result[0].sequence).toBe(5);
    });

    it('stores rowid on converted messages', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: { role: 'user', content: 'hello' },
          rowid: 42,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result[0].rowid).toBe(42);
    });
  });

  describe('nested message format', () => {
    it('converts nested user message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            message: {
              role: 'user',
              content: [{ type: 'text', text: 'Nested user message' }],
            },
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('user');
      expect(result[0].content).toBe('Nested user message');
    });

    it('converts nested assistant message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            message: { role: 'assistant', content: 'Nested string content' },
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('assistant');
      expect(result[0].content).toBe('Nested string content');
    });

    it('skips nested system messages', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: { message: { role: 'system', content: 'system prompt' } },
        },
      ];
      expect(convertCursorMessages(PROJECT, blobs)).toEqual([]);
    });
  });

  describe('tool calls', () => {
    it('converts tool-call part to tool use message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolName: 'Read',
                toolCallId: 'call-1',
                args: { path: 'foo.ts' },
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg).toBeDefined();
      expect(toolMsg?.toolName).toBe('Read');
      expect(toolMsg?.toolId).toBe('call-1');
      expect(toolMsg?.type).toBe('assistant');
    });

    it('maps ApplyPatch to Edit for tool-call', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolName: 'ApplyPatch',
                toolCallId: 'call-1',
                args: { patch: '@@ -1,1 +1,1 @@\n-old\n+new', file_path: 'file.ts' },
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolName).toBe('Edit');
    });

    it('handles tool_use type (old format) in assistant message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                name: 'Read',
                id: 'tool-old-1',
                input: { file_path: '/foo/bar.ts' },
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolName).toBe('Read');
      expect(toolMsg?.toolId).toBe('tool-old-1');
      expect(toolMsg?.toolInput).toContain('file_path');
    });

    it('sets toolResult=null initially on tool use message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [{ type: 'tool-call', toolName: 'Read', toolCallId: 'c1', args: {} }],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolResult).toBeNull();
    });

    it('generates fallback toolId when toolCallId is missing', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [{ type: 'tool-call', toolName: 'Read', args: {} }],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolId).toBeDefined();
      expect(toolMsg?.toolId).toContain('tool_');
    });

    it('links tool result message to matching tool use', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              { type: 'tool-call', toolName: 'Read', toolCallId: 'link-1', args: { path: 'x.ts' } },
            ],
          },
          sequence: 1,
        },
        {
          id: 'b2',
          content: {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolName: 'Read',
                toolCallId: 'link-1',
                result: 'file content here',
              },
            ],
          },
          sequence: 2,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse && m.toolId === 'link-1');
      expect(toolMsg?.toolResult?.content).toBe('file content here');
      expect(toolMsg?.toolResult?.isError).toBe(false);
    });

    it('creates standalone tool result when no matching tool use found', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolName: 'Unknown',
                toolCallId: 'orphan-1',
                result: 'orphan result',
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
      expect(result[0].isToolUse).toBe(true);
      expect(result[0].toolResult?.content).toBe('orphan result');
    });

    it('skips tool messages from regular output (no duplicate messages)', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'tool',
            content: [{ type: 'tool-result', toolCallId: 'c1', result: 'result' }],
          },
          sequence: 1,
        },
      ];
      // Tool message without a matching use creates exactly 1 standalone msg
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(1);
    });

    it('emits preceding text before tool-call part', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              { type: 'text', text: 'I will read the file.' },
              { type: 'tool-call', toolName: 'Read', toolCallId: 'c1', args: { path: 'a.ts' } },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const textMsg = result.find((m) => m.content === 'I will read the file.');
      expect(textMsg).toBeDefined();
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg).toBeDefined();
    });
  });

  describe('reasoning content', () => {
    it('attaches reasoning to text message', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'My internal reasoning' },
              { type: 'text', text: 'My response' },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const msg = result.find((m) => m.content === 'My response');
      expect(msg?.reasoning).toBe('My internal reasoning');
    });

    it('produces no output for reasoning-only blob (no text parts)', () => {
      // When only a reasoning part is present (no text parts), textParts.length === 0
      // so the reasoning-only branch inside `if (textParts.length > 0)` is never entered.
      // The final `if (text && text.trim())` is also false. Nothing is pushed.
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [{ type: 'reasoning', text: 'Thinking...' }],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result).toHaveLength(0);
    });
  });

  describe('sorting', () => {
    it('sorts messages by sequence ascending', () => {
      const blobs: CursorBlob[] = [
        { id: 'b2', content: { role: 'assistant', content: 'second' }, sequence: 2 },
        { id: 'b1', content: { role: 'user', content: 'first' }, sequence: 1 },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result[0].type).toBe('user');
      expect(result[1].type).toBe('assistant');
    });

    it('sorts messages by rowid when sequence is absent', () => {
      const blobs: CursorBlob[] = [
        { id: 'b2', content: { role: 'assistant', content: 'second' }, rowid: 2 },
        { id: 'b1', content: { role: 'user', content: 'first' }, rowid: 1 },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      expect(result[0].type).toBe('user');
      expect(result[1].type).toBe('assistant');
    });
  });

  describe('path resolution in tool inputs', () => {
    it('resolves relative Read path to absolute using projectPath', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolName: 'Read',
                toolCallId: 'c1',
                args: { path: 'src/foo.ts' },
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolInput).toContain(`${PROJECT}/src/foo.ts`);
    });

    it('preserves absolute Read path as-is', () => {
      const blobs: CursorBlob[] = [
        {
          id: 'b1',
          content: {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolName: 'Read',
                toolCallId: 'c1',
                args: { path: '/absolute/path.ts' },
              },
            ],
          },
          sequence: 1,
        },
      ];
      const result = convertCursorMessages(PROJECT, blobs);
      const toolMsg = result.find((m) => m.isToolUse);
      expect(toolMsg?.toolInput).toContain('/absolute/path.ts');
      expect(toolMsg?.toolInput).not.toContain(`${PROJECT}/absolute`);
    });
  });
});
