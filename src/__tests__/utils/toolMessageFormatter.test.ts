import { describe, it, expect } from 'vitest';

import { createToolMessage, mapToolName } from '@/utils/toolMessageFormatter';

import type { Blob, ToolCallPart } from '@/utils/toolMessageFormatter';

const PROJECT_PATH = '/home/user/project';
const DUMMY_BLOB: Blob = { id: 'blob-1', sequence: 0, rowid: 1 };

describe('toolMessageFormatter', () => {
  describe('mapToolName', () => {
    it('maps ApplyPatch to Edit', () => {
      expect(mapToolName('ApplyPatch')).toBe('Edit');
    });

    it('returns Bash unchanged', () => {
      expect(mapToolName('Bash')).toBe('Bash');
    });

    it('returns Read unchanged', () => {
      expect(mapToolName('Read')).toBe('Read');
    });

    it('returns Write unchanged', () => {
      expect(mapToolName('Write')).toBe('Write');
    });

    it('returns Edit unchanged', () => {
      expect(mapToolName('Edit')).toBe('Edit');
    });

    it('returns unknown tool names unchanged', () => {
      expect(mapToolName('SomeFutureTool')).toBe('SomeFutureTool');
    });
  });

  describe('createToolMessage', () => {
    describe('message shape', () => {
      it('sets type to assistant', () => {
        const part: ToolCallPart = {
          toolName: 'Bash',
          toolCallId: 'tc-1',
          args: { command: 'ls' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.type).toBe('assistant');
      });

      it('sets isToolUse to true', () => {
        const part: ToolCallPart = { toolName: 'Read', args: { path: 'src/foo.ts' } };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.isToolUse).toBe(true);
      });

      it('sets toolResult to null', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolResult).toBeNull();
      });

      it('copies blobId from the blob', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.blobId).toBe('blob-1');
      });

      it('copies sequence and rowid from the blob', () => {
        const blob: Blob = { id: 'b2', sequence: 5, rowid: 12 };
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 0, blob, PROJECT_PATH);
        expect(msg.sequence).toBe(5);
        expect(msg.rowid).toBe(12);
      });

      it('content is empty string', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.content).toBe('');
      });
    });

    describe('toolName', () => {
      it('uses toolName from part', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolName).toBe('Bash');
      });

      it('maps ApplyPatch to Edit', () => {
        const part: ToolCallPart = {
          toolName: 'ApplyPatch',
          args: { patch: '@@ -1 +1 @@\n-old\n+new\n', file_path: 'src/foo.ts' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolName).toBe('Edit');
      });

      it('falls back to "Unknown Tool" when toolName is missing', () => {
        const part: ToolCallPart = {};
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolName).toBe('Unknown Tool');
      });
    });

    describe('toolId', () => {
      it('uses toolCallId from part', () => {
        const part: ToolCallPart = { toolName: 'Bash', toolCallId: 'my-id', args: {} };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolId).toBe('my-id');
      });

      it('generates tool_N id from blobIdx when toolCallId is missing', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const msg = createToolMessage(part, 7, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolId).toBe('tool_7');
      });
    });

    describe('toolInput', () => {
      it('serializes args as JSON string', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: { command: 'echo hello' } };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolInput).not.toBeNull();
        const parsed = JSON.parse(msg.toolInput!);
        expect(parsed.command).toBe('echo hello');
      });

      it('sets toolInput to null when args is undefined', () => {
        const part: ToolCallPart = { toolName: 'Bash' };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        expect(msg.toolInput).toBeNull();
      });
    });

    describe('timestamp', () => {
      it('is offset by blobIdx * 1000ms from current time', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const before = Date.now();
        const msg = createToolMessage(part, 3, DUMMY_BLOB, PROJECT_PATH);
        const after = Date.now();
        expect(msg.timestamp.getTime()).toBeGreaterThanOrEqual(before + 3000);
        expect(msg.timestamp.getTime()).toBeLessThanOrEqual(after + 3000);
      });

      it('blobIdx=0 produces a timestamp close to Date.now()', () => {
        const part: ToolCallPart = { toolName: 'Bash', args: {} };
        const before = Date.now();
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const after = Date.now();
        expect(msg.timestamp.getTime()).toBeGreaterThanOrEqual(before);
        expect(msg.timestamp.getTime()).toBeLessThanOrEqual(after);
      });
    });

    describe('Read tool formatting', () => {
      it('maps path to file_path', () => {
        const part: ToolCallPart = { toolName: 'Read', args: { path: 'src/app.ts' } };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toBe(`${PROJECT_PATH}/src/app.ts`);
      });

      it('keeps file_path when already present', () => {
        const part: ToolCallPart = { toolName: 'Read', args: { file_path: 'src/app.ts' } };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toBe(`${PROJECT_PATH}/src/app.ts`);
      });

      it('does not prefix already-absolute file paths', () => {
        const part: ToolCallPart = { toolName: 'Read', args: { file_path: '/absolute/path.ts' } };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toBe('/absolute/path.ts');
      });
    });

    describe('Write tool formatting', () => {
      it('maps path + contents to file_path + content', () => {
        const part: ToolCallPart = {
          toolName: 'Write',
          args: { path: 'out.txt', contents: 'hello world' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toBe(`${PROJECT_PATH}/out.txt`);
        expect(input.content).toBe('hello world');
      });

      it('uses content field when contents is absent', () => {
        const part: ToolCallPart = {
          toolName: 'Write',
          args: { file_path: 'out.txt', content: 'data' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.content).toBe('data');
      });

      it('does not prefix already-absolute paths', () => {
        const part: ToolCallPart = {
          toolName: 'Write',
          args: { path: '/abs/out.txt', contents: 'data' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toBe('/abs/out.txt');
      });
    });

    describe('Edit (ApplyPatch) tool formatting', () => {
      const patch = '@@ -1,2 +1,2 @@\n context\n-removed line\n+added line\n';

      it('converts patch to old_string / new_string', () => {
        const part: ToolCallPart = {
          toolName: 'ApplyPatch',
          args: { patch, file_path: 'src/foo.ts' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input).toHaveProperty('old_string');
        expect(input).toHaveProperty('new_string');
      });

      it('resolves relative file_path to absolute', () => {
        const part: ToolCallPart = {
          toolName: 'ApplyPatch',
          args: { patch, file_path: 'src/foo.ts' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.file_path).toContain('src/foo.ts');
        expect(input.file_path).toContain(PROJECT_PATH);
      });

      it('passes through direct edit format without patch field', () => {
        const part: ToolCallPart = {
          toolName: 'Edit',
          args: { file_path: 'src/bar.ts', old_string: 'old', new_string: 'new' },
        };
        const msg = createToolMessage(part, 0, DUMMY_BLOB, PROJECT_PATH);
        const input = JSON.parse(msg.toolInput!);
        expect(input.old_string).toBe('old');
        expect(input.new_string).toBe('new');
      });
    });
  });
});
