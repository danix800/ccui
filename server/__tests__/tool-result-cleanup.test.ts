/**
 * Tests for paged-out tool result cleanup on session deletion.
 *
 * Covers extractToolUseIds() and cleanupPagedOutToolResults() from claude-sessions.ts.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { extractToolUseIds, cleanupPagedOutToolResults } from '@server/projects/claude-sessions';

describe('extractToolUseIds', () => {
  it('extracts tool_use ids from JSONL content', () => {
    const jsonl = [
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'tu_abc123', name: 'Read', input: {} },
            { type: 'text', text: 'hello' },
            { type: 'tool_use', id: 'tu_def456', name: 'Bash', input: {} },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'tu_abc123', content: 'file contents' }],
        },
      }),
    ].join('\n');

    const ids = extractToolUseIds(jsonl);
    expect(ids).toEqual(['tu_abc123', 'tu_def456']);
  });

  it('returns empty array for content with no tool_use blocks', () => {
    const jsonl = [
      JSON.stringify({ type: 'user', message: { content: 'hello' } }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'hi' }] },
      }),
    ].join('\n');

    expect(extractToolUseIds(jsonl)).toEqual([]);
  });

  it('handles empty/blank lines', () => {
    const jsonl =
      '\n\n' +
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'tu_001', name: 'Grep', input: {} }] },
      }) +
      '\n\n';

    expect(extractToolUseIds(jsonl)).toEqual(['tu_001']);
  });

  it('skips malformed JSON lines', () => {
    const jsonl = [
      'not json at all',
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'tu_valid', name: 'Read', input: {} }] },
      }),
      '{broken json',
    ].join('\n');

    expect(extractToolUseIds(jsonl)).toEqual(['tu_valid']);
  });

  it('handles messages with string content (not array)', () => {
    const jsonl = JSON.stringify({
      type: 'assistant',
      message: { content: 'plain text response' },
    });

    expect(extractToolUseIds(jsonl)).toEqual([]);
  });

  it('handles messages without message.content', () => {
    const jsonl = [
      JSON.stringify({ type: 'queue-operation' }),
      JSON.stringify({ type: 'user', message: {} }),
    ].join('\n');

    expect(extractToolUseIds(jsonl)).toEqual([]);
  });
});

describe('cleanupPagedOutToolResults', () => {
  let tmpDir: string;
  let originalCwd: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-result-cleanup-'));
    originalCwd = process.cwd();
    process.chdir(tmpDir);

    // Create .claude-code-ui/tool-results/ directory
    const toolResultsDir = path.join(tmpDir, '.claude-code-ui', 'tool-results');
    fs.mkdirSync(toolResultsDir, { recursive: true });
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('deletes existing page-out files', async () => {
    const toolResultsDir = path.join(tmpDir, '.claude-code-ui', 'tool-results');
    fs.writeFileSync(path.join(toolResultsDir, 'tu_aaa.txt'), 'content A');
    fs.writeFileSync(path.join(toolResultsDir, 'tu_bbb.txt'), 'content B');

    const deleted = await cleanupPagedOutToolResults(['tu_aaa', 'tu_bbb']);
    expect(deleted).toBe(2);

    expect(fs.existsSync(path.join(toolResultsDir, 'tu_aaa.txt'))).toBe(false);
    expect(fs.existsSync(path.join(toolResultsDir, 'tu_bbb.txt'))).toBe(false);
  });

  it('ignores non-existent files silently', async () => {
    const deleted = await cleanupPagedOutToolResults(['tu_nonexistent', 'tu_also_missing']);
    expect(deleted).toBe(0);
  });

  it('handles mixed existing and non-existent files', async () => {
    const toolResultsDir = path.join(tmpDir, '.claude-code-ui', 'tool-results');
    fs.writeFileSync(path.join(toolResultsDir, 'tu_exists.txt'), 'content');

    const deleted = await cleanupPagedOutToolResults(['tu_exists', 'tu_missing']);
    expect(deleted).toBe(1);

    expect(fs.existsSync(path.join(toolResultsDir, 'tu_exists.txt'))).toBe(false);
  });

  it('returns 0 for empty input', async () => {
    const deleted = await cleanupPagedOutToolResults([]);
    expect(deleted).toBe(0);
  });

  it('does not touch other files in the directory', async () => {
    const toolResultsDir = path.join(tmpDir, '.claude-code-ui', 'tool-results');
    fs.writeFileSync(path.join(toolResultsDir, 'tu_target.txt'), 'delete me');
    fs.writeFileSync(path.join(toolResultsDir, 'tu_keep.txt'), 'keep me');

    await cleanupPagedOutToolResults(['tu_target']);

    expect(fs.existsSync(path.join(toolResultsDir, 'tu_target.txt'))).toBe(false);
    expect(fs.existsSync(path.join(toolResultsDir, 'tu_keep.txt'))).toBe(true);
  });
});
