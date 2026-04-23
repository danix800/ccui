import { describe, it, expect, vi } from 'vitest';

import {
  convertSessionMessages,
  mergeChildMessages,
  filterActiveBranch,
  buildLinearView,
  stripCcuiMetadata,
  type RawMessage,
  type ConvertedMessage,
} from '@/utils/messageConverter';

// Mock htmlUtils to avoid DOM dependency in unit tests
vi.mock('@/utils/htmlUtils', () => ({
  decodeHtmlEntities: (str: string) => str,
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMsg(overrides: Partial<RawMessage> = {}): RawMessage {
  return {
    timestamp: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeUserMsg(content: string | unknown[], overrides: Partial<RawMessage> = {}): RawMessage {
  return makeMsg({
    id: 'user-1',
    message: {
      role: 'user',
      content: content as string,
    },
    ...overrides,
  });
}

function makeAssistantMsg(
  content: string | unknown[],
  overrides: Partial<RawMessage> = {}
): RawMessage {
  return makeMsg({
    id: 'assistant-1',
    message: {
      role: 'assistant',
      content: content as string,
    },
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// convertSessionMessages
// ---------------------------------------------------------------------------

describe('convertSessionMessages', () => {
  // ---- empty / edge cases ----

  describe('empty and edge cases', () => {
    it('returns empty array for empty input', () => {
      expect(convertSessionMessages([])).toEqual([]);
    });

    it('handles messages without message field gracefully', () => {
      const msgs = [makeMsg({ type: 'system' })];
      expect(convertSessionMessages(msgs)).toHaveLength(0);
    });

    it('handles null-ish content without throwing', () => {
      const msgs = [makeMsg({ id: 'a1', message: { role: 'assistant', content: '' } })];
      expect(() => convertSessionMessages(msgs)).not.toThrow();
    });
  });

  // ---- user text messages ----

  describe('user text messages', () => {
    it('converts simple string user message', () => {
      const msgs = [makeUserMsg('Hello world')];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('user');
      expect(result[0].content).toBe('Hello world');
    });

    it('converts array content user message', () => {
      const msgs = [makeUserMsg([{ type: 'text', text: 'Hello from array' }])];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].content).toBe('Hello from array');
    });

    it('joins multiple text parts with newline', () => {
      const msgs = [
        makeUserMsg([
          { type: 'text', text: 'Part 1' },
          { type: 'text', text: 'Part 2' },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).toBe('Part 1\nPart 2');
    });

    it('skips tool_result parts in user message content', () => {
      const msgs = [
        makeUserMsg([
          { type: 'text', text: 'User said' },
          { type: 'tool_result', tool_use_id: 'tr-1', content: 'result' },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).toBe('User said');
    });

    it('extracts base64 images from user message content blocks', () => {
      const msgs = [
        makeUserMsg([
          { type: 'text', text: 'Look at this' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'iVBORw0KGgo=',
            },
          },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].base64Images).toHaveLength(1);
      expect(result[0].base64Images![0].mediaType).toBe('image/png');
      expect(result[0].base64Images![0].data).toBe('iVBORw0KGgo=');
    });

    it('ignores image blocks missing required source fields', () => {
      const msgs = [
        makeUserMsg([
          { type: 'text', text: 'No real image' },
          { type: 'image', source: { type: 'base64' /* no data/media_type */ } },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].base64Images).toBeUndefined();
    });

    it('preserves sourceId from the original message id', () => {
      const msgs = [makeUserMsg('Hello', { id: 'original-uuid-abc' })];
      const result = convertSessionMessages(msgs);
      expect(result[0].sourceId).toBe('original-uuid-abc');
    });

    it('uses message timestamp when available', () => {
      const ts = '2024-06-01T12:00:00.000Z';
      const msgs = [makeUserMsg('Hello', { timestamp: ts })];
      const result = convertSessionMessages(msgs);
      expect(result[0].timestamp).toBe(ts);
    });
  });

  // ---- messages that should be skipped ----

  describe('messages that should be skipped', () => {
    const SKIP_PREFIXES = [
      '<command-name>',
      '<command-message>',
      '<command-args>',
      '<local-command-stdout>',
      '<local-command-caveat>',
      '<system-reminder>',
      '<task-notification>',
      'ARGUMENTS:',
      'Caveat:',
      'This session is being continued from a previous',
      '[Request interrupted',
    ];

    for (const prefix of SKIP_PREFIXES) {
      it(`skips messages starting with: ${prefix}`, () => {
        const msgs = [makeUserMsg(`${prefix} something`)];
        expect(convertSessionMessages(msgs)).toHaveLength(0);
      });
    }

    it('skips "Continue from where you left off." exactly', () => {
      const msgs = [makeUserMsg('Continue from where you left off.')];
      expect(convertSessionMessages(msgs)).toHaveLength(0);
    });

    it('skips messages matching [Image: original NxN] pattern', () => {
      const msgs = [makeUserMsg('[Image: original 1920x1080 resized …]')];
      expect(convertSessionMessages(msgs)).toHaveLength(0);
    });

    it('skips empty content after stripping system-reminder', () => {
      const msgs = [makeUserMsg('<system-reminder>metadata</system-reminder>')];
      expect(convertSessionMessages(msgs)).toHaveLength(0);
    });
  });

  // ---- system-reminder stripping and sender detection ----

  describe('system-reminder stripping and sender detection', () => {
    it('strips system-reminder blocks from content', () => {
      const msgs = [
        makeUserMsg('<system-reminder>some metadata</system-reminder>\nActual content'),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).not.toContain('system-reminder');
      expect(result[0].content).toContain('Actual content');
    });

    it('detects sender-type=master from system-reminder', () => {
      const msgs = [
        makeUserMsg('<system-reminder><!-- sender-type:master --></system-reminder>\nHello'),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].senderType).toBe('master');
      expect(result[0].isFromAIMaster).toBe(true);
    });

    it('detects sender-type=session from system-reminder', () => {
      const msgs = [
        makeUserMsg('<system-reminder><!-- sender-type:session --></system-reminder>\nMessage'),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].senderType).toBe('session');
      expect(result[0].isFromAIMaster).toBe(false);
    });

    it('detects legacy AI Master prefix [AI Master]', () => {
      const msgs = [makeUserMsg('[AI Master] Hello from master')];
      const result = convertSessionMessages(msgs);
      expect(result[0].senderType).toBe('master');
      expect(result[0].content).toBe('Hello from master');
    });

    it('strips legacy sender-type prefix comment', () => {
      const msgs = [makeUserMsg('<!-- sender-type:session -->Session message')];
      const result = convertSessionMessages(msgs);
      expect(result[0].senderType).toBe('session');
      expect(result[0].content).toBe('Session message');
    });

    it('defaults senderType to "user"', () => {
      const msgs = [makeUserMsg('Normal user message')];
      const result = convertSessionMessages(msgs);
      expect(result[0].senderType).toBe('user');
    });

    it('extracts clientMessageId from system-reminder ccui-mid marker', () => {
      const msgs = [
        makeUserMsg('<system-reminder><!-- ccui-mid:msg-abc123 --></system-reminder>\nHello'),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].clientMessageId).toBe('msg-abc123');
    });

    it('falls back to msg.clientMessageId field', () => {
      const msgs = [
        makeMsg({
          id: 'u1',
          message: { role: 'user', content: 'Hello' },
          clientMessageId: 'fallback-id-456',
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].clientMessageId).toBe('fallback-id-456');
    });
  });

  // ---- image path extraction ----

  describe('image path extraction from content', () => {
    it('extracts numbered image paths and removes the block', () => {
      const content =
        'Look at this\n\n[Images provided at the following paths:]\n1. /tmp/image_0.png\n2. /tmp/image_1.jpg';
      const msgs = [makeUserMsg(content)];
      const result = convertSessionMessages(msgs);
      expect(result[0].imagePaths).toHaveLength(2);
      expect(result[0].imagePaths![0].path).toBe('/tmp/image_0.png');
      expect(result[0].imagePaths![0].name).toBe('image_0.png');
      expect(result[0].imagePaths![1].path).toBe('/tmp/image_1.jpg');
      expect(result[0].content).not.toContain('[Images provided');
    });

    it('returns no imagePaths when no image block is present', () => {
      const msgs = [makeUserMsg('Plain text message')];
      const result = convertSessionMessages(msgs);
      expect(result[0].imagePaths).toBeUndefined();
    });
  });

  // ---- video path extraction ----

  describe('video path extraction from content', () => {
    it('extracts video path and removes the block', () => {
      const content = 'Check this video\n\n[Video provided at the following path:]\n/tmp/video.mp4';
      const msgs = [makeUserMsg(content)];
      const result = convertSessionMessages(msgs);
      expect(result[0].video).toBeDefined();
      expect(result[0].video!.videoPath).toBe('/tmp/video.mp4');
      expect(result[0].video!.name).toBe('video.mp4');
      expect(result[0].content).not.toContain('[Video provided');
    });

    it('extracts video transcription prefix', () => {
      const content =
        '[Video transcription: "Hello world"]\n\nSome description\n\n[Video provided at the following path:]\n/tmp/clip.mp4';
      const msgs = [makeUserMsg(content)];
      const result = convertSessionMessages(msgs);
      expect(result[0].video!.transcription).toBe('Hello world');
    });

    it('returns no video when no video block is present', () => {
      const msgs = [makeUserMsg('Plain text message')];
      const result = convertSessionMessages(msgs);
      expect(result[0].video).toBeUndefined();
    });
  });

  // ---- skill content detection ----

  describe('skill content detection', () => {
    it('detects skill content messages and extracts skill name', () => {
      const content =
        'Base directory for this skill: /Users/user/.claude/skills/agent-browser\nSkill instructions here';
      const msgs = [makeUserMsg(content)];
      const result = convertSessionMessages(msgs);
      expect(result[0].isSkillContent).toBe(true);
      expect(result[0].skillName).toBe('agent-browser');
    });

    it('non-skill messages have isSkillContent=false', () => {
      const msgs = [makeUserMsg('Regular message')];
      const result = convertSessionMessages(msgs);
      expect(result[0].isSkillContent).toBe(false);
    });
  });

  // ---- assistant text messages ----

  describe('assistant text messages', () => {
    it('converts simple string assistant message', () => {
      const msgs = [makeAssistantMsg('Hello from assistant')];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('assistant');
      expect(result[0].content).toBe('Hello from assistant');
    });

    it('converts array content with text block', () => {
      const msgs = [makeAssistantMsg([{ type: 'text', text: 'Assistant response' }])];
      const result = convertSessionMessages(msgs);
      expect(result[0].type).toBe('assistant');
      expect(result[0].content).toBe('Assistant response');
    });

    it('unescapes \\n escape sequences in text', () => {
      const msgs = [makeAssistantMsg('Line 1\\nLine 2')];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).toBe('Line 1\nLine 2');
    });

    it('protects math formulas from escape processing', () => {
      const msgs = [makeAssistantMsg('Result: $x \\n y$')];
      const result = convertSessionMessages(msgs);
      // The formula should remain intact (\\n inside $ $ not replaced)
      expect(result[0].content).toContain('$x \\n y$');
    });

    it('unescapes \\t and \\r in text', () => {
      const msgs = [makeAssistantMsg('Col1\\tCol2\\rEnd')];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).toContain('\t');
      expect(result[0].content).toContain('\r');
    });
  });

  // ---- thinking / reasoning blocks ----

  describe('thinking and reasoning blocks', () => {
    it('converts thinking block in assistant message', () => {
      const msgs = [makeAssistantMsg([{ type: 'thinking', thinking: 'Let me think...' }])];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].isThinking).toBe(true);
      expect(result[0].content).toBe('Let me think...');
    });

    it('converts reasoning block (alternate type name)', () => {
      const msgs = [makeAssistantMsg([{ type: 'reasoning', text: 'Reasoning content' }])];
      const result = convertSessionMessages(msgs);
      expect(result[0].isThinking).toBe(true);
      expect(result[0].content).toBe('Reasoning content');
    });

    it('skips empty thinking blocks', () => {
      const msgs = [
        makeAssistantMsg([
          { type: 'thinking', thinking: '' },
          { type: 'text', text: 'Real answer' },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].content).toBe('Real answer');
    });

    it('handles Codex-style thinking messages (msg.type = "thinking")', () => {
      const msgs = [
        makeMsg({
          type: 'thinking',
          message: { role: 'assistant', content: 'Codex thinking' },
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(1);
      expect(result[0].isThinking).toBe(true);
      expect(result[0].content).toBe('Codex thinking');
    });
  });

  // ---- tool use blocks ----

  describe('tool use blocks', () => {
    it('converts tool use block with name and input', () => {
      const msgs = [
        makeAssistantMsg([
          { type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'ls -la' } },
        ]),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].isToolUse).toBe(true);
      expect(result[0].toolName).toBe('Bash');
      expect(result[0].toolCallId).toBe('tool-1');
      expect(result[0].toolId).toBe('tool-1');
      expect(result[0].toolInput).toBe(JSON.stringify({ command: 'ls -la' }));
      expect(result[0].toolResult).toBeNull();
    });

    it('attaches matching tool result to tool use (two-pass)', () => {
      const assistantMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'tool-1', name: 'Read', input: { file_path: '/a.txt' } }],
        { id: 'a-1' }
      );
      const userResult = makeMsg({
        id: 'u-2',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tool-1',
              content: 'File contents',
              is_error: false,
            },
          ],
        },
      });

      const result = convertSessionMessages([assistantMsg, userResult]);
      expect(result[0].toolResult?.content).toBe('File contents');
      expect(result[0].toolResult?.isError).toBe(false);
    });

    it('marks tool result error flag correctly', () => {
      const assistantMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'tool-err', name: 'Bash', input: {} }],
        { id: 'a-1' }
      );
      const userResult = makeMsg({
        id: 'u-2',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'tool-err', content: 'Error!', is_error: true },
          ],
        },
      });

      const result = convertSessionMessages([assistantMsg, userResult]);
      expect(result[0].toolResult?.isError).toBe(true);
      expect(result[0].toolError).toBe(true);
    });

    it('collects tool results from allRawMessages (separate set)', () => {
      const assistantMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'tool-x', name: 'Grep', input: { pattern: 'foo' } }],
        { id: 'a-1' }
      );
      const toolResultMsg = makeMsg({
        id: 'u-2',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'tool-x', content: 'grep result', is_error: false },
          ],
        },
      });

      // toolResultMsg is only in allRawMessages, not in rawMessages
      const result = convertSessionMessages([assistantMsg], [assistantMsg, toolResultMsg]);
      expect(result[0].toolResult?.content).toBe('grep result');
    });

    it('handles tool result with content block array (joins with double newline)', () => {
      const assistantMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'tool-blocks', name: 'Read', input: {} }],
        { id: 'a-1' }
      );
      const userResult = makeMsg({
        id: 'u-2',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tool-blocks',
              content: [
                { type: 'text', text: 'Block 1' },
                { type: 'text', text: 'Block 2' },
              ],
              is_error: false,
            },
          ],
        },
      });

      const result = convertSessionMessages([assistantMsg, userResult]);
      expect(result[0].toolResult?.content).toBe('Block 1\n\nBlock 2');
    });

    it('preserves toolUseResult from tool result message for Task grouping', () => {
      const assistantMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'task-id', name: 'Task', input: {} }],
        { id: 'a-1' }
      );
      const toolResultMsg = makeMsg({
        id: 'u-2',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'task-id', content: 'done', is_error: false },
          ],
        },
        toolUseResult: { agentId: 'agent-42', status: 'complete' },
      });

      const result = convertSessionMessages([assistantMsg, toolResultMsg]);
      expect(result[0].toolResult?.toolUseResult).toEqual({
        agentId: 'agent-42',
        status: 'complete',
      });
    });

    it('handles multiple tool uses in a single assistant message', () => {
      const msgs = [
        makeAssistantMsg(
          [
            { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'echo 1' } },
            { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/b.txt' } },
          ],
          { id: 'a-1' }
        ),
        makeMsg({
          id: 'u-1',
          message: {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: 't1', content: 'bash output', is_error: false },
              { type: 'tool_result', tool_use_id: 't2', content: 'file output', is_error: false },
            ],
          },
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].toolResult?.content).toBe('bash output');
      expect(result[1].toolResult?.content).toBe('file output');
    });

    it('carries cwd field from original message to tool use', () => {
      const msgs = [
        makeAssistantMsg([{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }], {
          id: 'a-1',
          cwd: '/home/user/project',
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].cwd).toBe('/home/user/project');
    });
  });

  // ---- Codex-style messages (type field approach) ----

  describe('Codex-style tool messages (type field)', () => {
    it('handles msg.type = "tool_use" (Codex tool call)', () => {
      const msgs = [
        makeMsg({
          type: 'tool_use',
          toolName: 'Bash',
          toolInput: { command: 'echo hello' },
          toolCallId: 'codex-1',
          timestamp: '2024-01-01T00:00:00.000Z',
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].isToolUse).toBe(true);
      expect(result[0].toolName).toBe('Bash');
      expect(result[0].toolCallId).toBe('codex-1');
    });

    it('handles msg.type = "tool_result" linking to tool use', () => {
      const toolUse = makeMsg({
        id: 't1',
        type: 'tool_use',
        toolName: 'Bash',
        toolCallId: 'codex-1',
      });
      const toolResult = makeMsg({
        type: 'tool_result',
        toolCallId: 'codex-1',
        output: 'hello world',
      });
      const result = convertSessionMessages([toolUse, toolResult]);
      expect(result[0].toolResult?.content).toBe('hello world');
    });

    it('links codex tool_result to last unmatched tool_use when no callId', () => {
      const toolUse = makeMsg({
        id: 't1',
        type: 'tool_use',
        toolName: 'Read',
      });
      const toolResult = makeMsg({
        type: 'tool_result',
        output: 'file contents',
      });
      const result = convertSessionMessages([toolUse, toolResult]);
      expect(result[0].toolResult?.content).toBe('file contents');
    });
  });

  // ---- compact boundary and summary ----

  describe('compact boundary and summary', () => {
    it('converts compact_boundary to a divider message', () => {
      const msgs = [
        makeMsg({
          id: 'b-1',
          type: 'system',
          subtype: 'compact_boundary',
          compactTrigger: 'manual',
          compactPreTokens: 50000,
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].isCompactBoundary).toBe(true);
      expect(result[0].compactTrigger).toBe('manual');
      expect(result[0].compactPreTokens).toBe(50000);
      expect(result[0].type).toBe('assistant');
    });

    it('converts compact summary with string content', () => {
      const msgs = [
        makeMsg({
          id: 's-1',
          isCompactSummary: true,
          message: { role: 'assistant', content: 'Summary of conversation.' },
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].isCompactSummary).toBe(true);
      expect(result[0].content).toBe('Summary of conversation.');
    });

    it('converts compact summary with array content', () => {
      const msgs = [
        makeMsg({
          id: 's-2',
          isCompactSummary: true,
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Summary part 1' },
              { type: 'text', text: 'Summary part 2' },
            ],
          },
        }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result[0].content).toBe('Summary part 1\nSummary part 2');
    });

    it('skips compact summary with empty content', () => {
      const msgs = [
        makeMsg({ id: 's-3', isCompactSummary: true, message: { role: 'assistant', content: '' } }),
      ];
      expect(convertSessionMessages(msgs)).toHaveLength(0);
    });
  });

  // ---- multi-turn conversations ----

  describe('multi-turn conversations', () => {
    it('preserves message order in a multi-turn conversation', () => {
      const msgs = [
        makeUserMsg('Q1', { id: 'u1' }),
        makeAssistantMsg('A1', { id: 'a1' }),
        makeUserMsg('Q2', { id: 'u2' }),
        makeAssistantMsg('A2', { id: 'a2' }),
      ];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(4);
      expect(result[0].content).toBe('Q1');
      expect(result[1].content).toBe('A1');
      expect(result[2].content).toBe('Q2');
      expect(result[3].content).toBe('A2');
    });

    it('handles mixed text and tool use in assistant messages', () => {
      const msgs = [
        makeAssistantMsg(
          [
            { type: 'text', text: 'I will run this command.' },
            { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pwd' } },
          ],
          { id: 'a1' }
        ),
      ];
      const result = convertSessionMessages(msgs);
      expect(result).toHaveLength(2);
      expect(result[0].content).toBe('I will run this command.');
      expect(result[1].isToolUse).toBe(true);
    });
  });

  // ---- child message grouping ----

  describe('child message grouping', () => {
    it('groups children by parentToolUseId (strategy 1, real-time)', () => {
      const taskMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'task-1', name: 'Task', input: { description: 'do work' } }],
        { id: 'parent-1' }
      );
      const childMsg = makeAssistantMsg([{ type: 'text', text: 'Child doing work' }], {
        id: 'child-1',
        parentToolUseId: 'task-1',
      });

      const result = convertSessionMessages([taskMsg, childMsg]);
      const taskCard = result.find((m) => m.isToolUse && m.toolName === 'Task');
      expect(taskCard?.childMessages).toBeDefined();
      expect(taskCard?.childMessages!.length).toBeGreaterThan(0);
      expect(taskCard?.childMessages![0].content).toBe('Child doing work');
    });

    it('skips agent sidechain user messages from main stream', () => {
      const sidechainMsg = makeMsg({
        id: 'sc-1',
        agentId: 'agent-xyz',
        message: { role: 'user', content: 'Task prompt for agent' },
      });
      const normalMsg = makeUserMsg('Normal user message', { id: 'n-1' });

      const result = convertSessionMessages([sidechainMsg, normalMsg]);
      expect(result.some((m) => m.content === 'Normal user message')).toBe(true);
      // Sidechain user message does not appear as a top-level message
      expect(result.every((m) => m.content !== 'Task prompt for agent')).toBe(true);
    });

    it('groups by agentId from toolUseResult (strategy 2, history loading)', () => {
      const taskMsg = makeAssistantMsg(
        [{ type: 'tool_use', id: 'task-2', name: 'Agent', input: {} }],
        { id: 'parent-2' }
      );
      const toolResultMsg = makeMsg({
        id: 'u-1',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'task-2', content: 'done', is_error: false },
          ],
        },
        toolUseResult: { agentId: 'agent-hist', output: 'completed' },
      });
      const childMsg = makeAssistantMsg([{ type: 'text', text: 'Agent output' }], {
        id: 'child-2',
        agentId: 'agent-hist',
      });

      const result = convertSessionMessages([taskMsg, toolResultMsg, childMsg]);
      const agentCard = result.find((m) => m.isToolUse && m.toolName === 'Agent');
      expect(agentCard?.childMessages).toBeDefined();
      expect(agentCard?.childMessages!.some((c) => c.content === 'Agent output')).toBe(true);
    });
  });

  // ---- message ID assignment ----

  describe('message ID assignment', () => {
    it('assigns unique IDs to all output messages', () => {
      const msgs = [
        makeUserMsg('Msg 1', { id: 'u1' }),
        makeAssistantMsg('Msg 2', { id: 'a1' }),
        makeUserMsg('Msg 3', { id: 'u2' }),
      ];
      const result = convertSessionMessages(msgs);
      const ids = result.map((m) => m.id);
      const unique = new Set(ids);
      expect(unique.size).toBe(result.length);
    });
  });
});

// ---------------------------------------------------------------------------
// mergeChildMessages
// ---------------------------------------------------------------------------

describe('mergeChildMessages', () => {
  it('returns the same array when no previous children exist', () => {
    const newMsgs: ConvertedMessage[] = [{ type: 'user', content: 'Hello', timestamp: 't1' }];
    const result = mergeChildMessages(newMsgs, []);
    expect(result).toEqual(newMsgs);
  });

  it('merges child messages from previous into matching tool use card', () => {
    const child: ConvertedMessage = { type: 'assistant', content: 'Child work', timestamp: 't2' };
    const prevMsgs: ConvertedMessage[] = [
      {
        type: 'assistant',
        content: '',
        timestamp: 't1',
        isToolUse: true,
        toolId: 'tool-abc',
        childMessages: [child],
      },
    ];
    const newMsgs: ConvertedMessage[] = [
      {
        type: 'assistant',
        content: '',
        timestamp: 't1',
        isToolUse: true,
        toolId: 'tool-abc',
      },
    ];

    const result = mergeChildMessages(newMsgs, prevMsgs);
    expect(result[0].childMessages).toHaveLength(1);
    expect(result[0].childMessages![0].content).toBe('Child work');
  });

  it('does not overwrite existing childMessages already in newMsgs', () => {
    const existingChild: ConvertedMessage = { type: 'user', content: 'Existing', timestamp: 't3' };
    const prevChild: ConvertedMessage = { type: 'assistant', content: 'Previous', timestamp: 't2' };
    const prevMsgs: ConvertedMessage[] = [
      {
        type: 'assistant',
        content: '',
        timestamp: 't1',
        isToolUse: true,
        toolId: 'tool-abc',
        childMessages: [prevChild],
      },
    ];
    const newMsgs: ConvertedMessage[] = [
      {
        type: 'assistant',
        content: '',
        timestamp: 't1',
        isToolUse: true,
        toolId: 'tool-abc',
        childMessages: [existingChild],
      },
    ];

    const result = mergeChildMessages(newMsgs, prevMsgs);
    expect(result[0].childMessages![0].content).toBe('Existing');
  });

  it('does not merge when toolId does not match', () => {
    const child: ConvertedMessage = { type: 'assistant', content: 'Child', timestamp: 't2' };
    const prevMsgs: ConvertedMessage[] = [
      {
        type: 'assistant',
        content: '',
        timestamp: 't1',
        isToolUse: true,
        toolId: 'tool-OTHER',
        childMessages: [child],
      },
    ];
    const newMsgs: ConvertedMessage[] = [
      { type: 'assistant', content: '', timestamp: 't1', isToolUse: true, toolId: 'tool-abc' },
    ];

    const result = mergeChildMessages(newMsgs, prevMsgs);
    expect(result[0].childMessages).toBeUndefined();
  });

  it('does not modify messages that are not tool uses', () => {
    const prevMsgs: ConvertedMessage[] = [{ type: 'user', content: 'Hello', timestamp: 't1' }];
    const newMsgs: ConvertedMessage[] = [{ type: 'user', content: 'Hello', timestamp: 't1' }];
    const result = mergeChildMessages(newMsgs, prevMsgs);
    expect(result[0]).toEqual(newMsgs[0]);
  });
});

// ---------------------------------------------------------------------------
// filterActiveBranch
// ---------------------------------------------------------------------------

type MinMsg = {
  id?: string;
  parentUuid?: string;
  agentId?: string;
  subtype?: string;
  type?: string;
  logicalParentUuid?: string;
};

describe('filterActiveBranch', () => {
  it('returns empty array for empty input', () => {
    expect(filterActiveBranch<MinMsg>([])).toEqual([]);
  });

  it('returns messages as-is when none have parentUuid', () => {
    const msgs: MinMsg[] = [
      { id: 'a', type: 'user' },
      { id: 'b', type: 'assistant' },
    ];
    expect(filterActiveBranch(msgs)).toEqual(msgs);
  });

  it('keeps all messages in a linear chain', () => {
    const msgs: MinMsg[] = [
      { id: 'a' },
      { id: 'b', parentUuid: 'a' },
      { id: 'c', parentUuid: 'b' },
    ];
    const result = filterActiveBranch(msgs);
    expect(result.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps only the active branch when a fork exists', () => {
    const msgs: MinMsg[] = [
      { id: 'root' },
      { id: 'branch-old', parentUuid: 'root' }, // inactive branch (earlier)
      { id: 'branch-new', parentUuid: 'root' }, // active branch (latest)
    ];
    const result = filterActiveBranch(msgs);
    const ids = result.map((m) => m.id);
    expect(ids).toContain('root');
    expect(ids).toContain('branch-new');
    expect(ids).not.toContain('branch-old');
  });

  it('always keeps sidechain messages (agentId set)', () => {
    const msgs: MinMsg[] = [
      { id: 'a' },
      { id: 'b', parentUuid: 'a' },
      { id: 'sc-1', agentId: 'agent-123' },
    ];
    const result = filterActiveBranch(msgs);
    expect(result.some((m) => m.agentId === 'agent-123')).toBe(true);
  });

  it('always keeps messages without id (metadata entries)', () => {
    const msgs: MinMsg[] = [
      { id: 'a' },
      { parentUuid: 'a' }, // metadata, no id
      { id: 'b', parentUuid: 'a' },
    ];
    const result = filterActiveBranch(msgs);
    expect(result.some((m) => !m.id)).toBe(true);
  });

  it('returns all messages when chain is broken (incomplete data)', () => {
    // b's parent 'missing-uuid' is not in the list → chainBroken
    const msgs: MinMsg[] = [{ id: 'a' }, { id: 'b', parentUuid: 'missing-uuid' }];
    const result = filterActiveBranch(msgs);
    expect(result).toHaveLength(msgs.length);
  });

  it('keeps non-conversation types (progress, queue-operation, last-prompt)', () => {
    const msgs: MinMsg[] = [
      { id: 'a' },
      { id: 'p', type: 'progress', parentUuid: 'a' },
      { id: 'b', parentUuid: 'a' },
    ];
    const result = filterActiveBranch(msgs);
    expect(result.some((m) => m.type === 'progress')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// buildLinearView
// ---------------------------------------------------------------------------

type SlimMsg = { id?: string; parentUuid?: string };

describe('buildLinearView', () => {
  it('returns all messages for empty branchPath', () => {
    const msgs: SlimMsg[] = [{ id: 'a' }, { id: 'b' }];
    expect(buildLinearView(msgs, [])).toEqual(msgs);
  });

  it('filters to only entries on the branch path', () => {
    const msgs: SlimMsg[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const result = buildLinearView(msgs, ['a', 'c']);
    expect(result.map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('keeps metadata entries (no id) whose parentUuid is on the path', () => {
    const msgs: SlimMsg[] = [
      { id: 'a' },
      { parentUuid: 'a' }, // metadata, no id, parent on path
      { id: 'b' },
    ];
    const result = buildLinearView(msgs, ['a']);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('a');
    expect(result[1].id).toBeUndefined();
  });

  it('excludes entries not on the branch path', () => {
    const msgs: SlimMsg[] = [
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
      { parentUuid: 'b' }, // metadata whose parent is NOT on path ['a']
    ];
    const result = buildLinearView(msgs, ['a']);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a');
  });
});

// ---------------------------------------------------------------------------
// stripCcuiMetadata
// ---------------------------------------------------------------------------

describe('stripCcuiMetadata', () => {
  it('returns empty string for empty input', () => {
    expect(stripCcuiMetadata('')).toBe('');
  });

  it('returns plain text unchanged', () => {
    expect(stripCcuiMetadata('Just normal text')).toBe('Just normal text');
  });

  it('removes sender-type prefix comment', () => {
    expect(stripCcuiMetadata('<!-- sender-type:master -->Hello')).toBe('Hello');
    expect(stripCcuiMetadata('<!-- sender-type:session -->World')).toBe('World');
    expect(stripCcuiMetadata('<!-- sender-type:user -->User msg')).toBe('User msg');
  });

  it('removes session-identity start/end blocks', () => {
    const text =
      '<!-- session-identity:parent-start -->some data<!-- session-identity:parent-end -->Content';
    const result = stripCcuiMetadata(text);
    expect(result).not.toContain('session-identity');
    expect(result).toContain('Content');
  });

  it('removes child session-identity blocks', () => {
    const text =
      '<!-- session-identity:child-start -->child info<!-- session-identity:child-end -->After';
    const result = stripCcuiMetadata(text);
    expect(result).not.toContain('session-identity');
    expect(result).toBe('After');
  });

  it('removes AI Master legacy prefix', () => {
    expect(stripCcuiMetadata('[AI Master] From master')).toBe('From master');
  });

  it('does not remove [AI Master] when not at start', () => {
    const text = 'Message from [AI Master] in the middle';
    expect(stripCcuiMetadata(text)).toBe('Message from [AI Master] in the middle');
  });

  it('removes system-reminder blocks', () => {
    const text = 'Before\n<system-reminder>Metadata here</system-reminder>\nAfter';
    const result = stripCcuiMetadata(text);
    expect(result).not.toContain('system-reminder');
    expect(result).toContain('After');
  });

  it('removes multiple system-reminder blocks', () => {
    const text =
      '<system-reminder>Block 1</system-reminder>\nContent\n<system-reminder>Block 2</system-reminder>';
    const result = stripCcuiMetadata(text);
    expect(result).not.toContain('system-reminder');
    expect(result).toContain('Content');
  });

  it('trims leading and trailing whitespace', () => {
    expect(stripCcuiMetadata('  hello world  ')).toBe('hello world');
  });

  it('handles multiline system-reminder content', () => {
    const text = 'Prefix\n<system-reminder>\nLine 1\nLine 2\n</system-reminder>\nSuffix';
    const result = stripCcuiMetadata(text);
    expect(result).not.toContain('Line 1');
    expect(result).toContain('Suffix');
  });
});
