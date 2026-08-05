/**
 * Regression: `attachment` child (SessionStart / hook_additional_context) sibling
 * of a real message was mis-classified as `rewind` by both classifiers.
 *
 * Root cause (spec §1.1): Claude CLI writes SessionStart / hook injections as
 * `type='attachment'` entries whose `parentUuid` points at the real message,
 * producing a same-parent sibling with the actual next user/assistant turn.
 * classifyFork / classifyRawFork had no `attachment` branch and fell through
 * to `rewind`, which polluted the UI with fake branch/timeline entries.
 *
 * Fix: highest-priority rule in BOTH classifiers — if any child has
 * `type === 'attachment'`, return `'hook_attachment'` (new ForkType) so the
 * frontend can render it as an internal (flattened) fork like parallel_tools.
 *
 * Reference fixture: ~/.claude/projects/-Users-dingfei-Sources-Alibaba-inc/
 * b0925ade-ad2d-4410-b29e-80d6905f0543.jsonl fork parent
 * uuid ffc78fe9-7ef2-42b9-9849-4c40186f5c57.
 */

import { describe, it, expect } from '@jest/globals';

import { classifyRawFork } from '@server/projects/claude-sessions';
import { classifyFork } from '@server/projects/outline-tree-builder';

describe('regression: attachment misclassified as rewind', () => {
  it('classifyFork: attachment + user(tool_result) → hook_attachment (not rewind)', () => {
    const parent = {
      type: 'assistant' as const,
      uuid: 'parent-uuid',
      globalIndex: 10,
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', name: 'Bash', id: 'toolu_x', input: {} }],
      },
    };
    const attachmentChild = {
      type: 'attachment',
      uuid: 'child-attachment',
      parentUuid: 'parent-uuid',
      globalIndex: 11,
    };
    const toolResultChild = {
      type: 'user' as const,
      uuid: 'child-tool-result',
      parentUuid: 'parent-uuid',
      globalIndex: 12,
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_x',
          } as unknown as { type: string },
        ],
      },
    };

    const forkType = classifyFork(parent as any, [attachmentChild, toolResultChild] as any);
    expect(forkType).toBe('hook_attachment');
  });

  it('classifyRawFork: attachment + user(tool_result) → hook_attachment (not rewind)', () => {
    const attachmentChild = {
      globalIndex: 11,
      type: 'attachment',
      uuid: 'child-attachment',
      parentUuid: 'parent-uuid',
      summary: '',
      raw: {},
      fileId: 'f1',
    };
    const toolResultChild = {
      globalIndex: 12,
      type: 'user',
      uuid: 'child-tool-result',
      parentUuid: 'parent-uuid',
      summary: '',
      raw: {
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_x' }],
        },
      },
      fileId: 'f1',
    };

    const forkType = classifyRawFork([attachmentChild, toolResultChild] as any);
    expect(forkType).toBe('hook_attachment');
  });
});
