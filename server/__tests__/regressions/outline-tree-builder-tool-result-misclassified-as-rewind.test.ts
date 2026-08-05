/**
 * Regression: `progress` child paired with a `user` child whose content is an
 * array containing ONLY `tool_result` blocks was mis-classified as `rewind`.
 *
 * Root cause (spec §1.2, §2 rule 5→6): Claude CLI reconnect flows write
 * `type='progress'` sibling entries. The next user turn is often the
 * synthetic tool_result echo (message.content = [{type:'tool_result',...}])
 * — this is NOT a real user rewind. Previous classifyFork returned 'rewind'
 * whenever ANY user child existed alongside progress, which fabricated
 * branches in the outline UI.
 *
 * Fix: distinguish "real user text" from "synthetic tool_result echo" via
 * a new module-private helper `isRealUserTextChild`. Progress + tool_result-
 * only child → `'multi_turn'`; progress + real user text child → `'rewind'`
 * (preserved).
 *
 * All three cases live in this file so the invariant is auditable in one place.
 */

import { describe, it, expect } from '@jest/globals';

import { classifyFork } from '@server/projects/outline-tree-builder';

describe('regression: progress + tool_result misclassified as rewind', () => {
  const assistantParent = {
    type: 'assistant' as const,
    uuid: 'parent-uuid',
    globalIndex: 100,
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', name: 'Bash', id: 'toolu_x', input: {} }],
    },
  };

  const progressChild = {
    type: 'progress',
    uuid: 'child-progress',
    parentUuid: 'parent-uuid',
    globalIndex: 101,
  };

  it('case 1: progress + user(tool_result-only array) → multi_turn (not rewind)', () => {
    const toolResultOnlyUserChild = {
      type: 'user' as const,
      uuid: 'child-tool-result',
      parentUuid: 'parent-uuid',
      globalIndex: 102,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_x' } as unknown as { type: string }],
      },
    };

    const forkType = classifyFork(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      assistantParent as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [progressChild, toolResultOnlyUserChild] as any,
    );
    expect(forkType).toBe('multi_turn');
  });

  it('case 2: progress + user(string content) → rewind (real user text preserved)', () => {
    const realUserChild = {
      type: 'user' as const,
      uuid: 'child-real-user',
      parentUuid: 'parent-uuid',
      globalIndex: 103,
      message: {
        role: 'user',
        content: 'Sorry, actually go back and try a different approach.',
      },
    };

    const forkType = classifyFork(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      assistantParent as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [progressChild, realUserChild] as any,
    );
    expect(forkType).toBe('rewind');
  });

  it('case 3: progress + user(mixed tool_result + text content) → rewind', () => {
    const mixedUserChild = {
      type: 'user' as const,
      uuid: 'child-mixed',
      parentUuid: 'parent-uuid',
      globalIndex: 104,
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_x' } as unknown as { type: string },
          { type: 'text', text: 'And also please summarize what you did.' } as unknown as {
            type: string;
          },
        ],
      },
    };

    const forkType = classifyFork(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      assistantParent as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [progressChild, mixedUserChild] as any,
    );
    expect(forkType).toBe('rewind');
  });
});
