import { describe, it, expect } from 'vitest';

import { filterActiveBranch } from '@/utils/messageConverter';

/**
 * Regression test: parallel agent tool calls must not be pruned by filterActiveBranch.
 *
 * When the SDK dispatches N parallel Agent tool calls, JSONL records them as a
 * linear chain of assistant messages:
 *
 *   text (assistant) → agent_1 (assistant) → agent_2 (assistant) → agent_3 → agent_4
 *
 * Each tool_result (user message) has parentUuid pointing to its own agent:
 *   tool_result_1 → agent_1, tool_result_2 → agent_2, etc.
 *
 * The final response chain continues from tool_result_1:
 *   tool_result_1 → attachment → final_response
 *
 * Before the fix, backward walk from final_response chose tool_result_1 at the
 * agent_1 fork, pruning agent_2/3/4 and their results.
 */

type MinMsg = {
  id?: string;
  parentUuid?: string;
  agentId?: string;
  subtype?: string;
  type?: string;
  logicalParentUuid?: string;
};

describe('filterActiveBranch — parallel agent tool calls', () => {
  it('preserves all parallel agent tool_use and tool_result messages', () => {
    // Simulates 4 parallel agent tool calls:
    //
    // user_msg (user)
    //   └─ thinking (assistant)
    //        └─ text (assistant)
    //             └─ agent_1 (assistant)
    //                  ├─ tool_result_1 (user) parent→agent_1
    //                  │    └─ attachment (assistant) parent→tool_result_1
    //                  │         └─ final_response (assistant) parent→attachment
    //                  └─ agent_2 (assistant) parent→agent_1
    //                       ├─ tool_result_2 (user) parent→agent_2
    //                       └─ agent_3 (assistant) parent→agent_2
    //                            ├─ tool_result_3 (user) parent→agent_3
    //                            └─ agent_4 (assistant) parent→agent_3
    //                                 └─ tool_result_4 (user) parent→agent_4

    const messages: MinMsg[] = [
      { id: 'user_msg', type: 'user' },
      { id: 'thinking', type: 'assistant', parentUuid: 'user_msg' },
      { id: 'text', type: 'assistant', parentUuid: 'thinking' },
      { id: 'agent_1', type: 'assistant', parentUuid: 'text' },
      { id: 'tool_result_1', type: 'user', parentUuid: 'agent_1' },
      { id: 'agent_2', type: 'assistant', parentUuid: 'agent_1' },
      { id: 'tool_result_2', type: 'user', parentUuid: 'agent_2' },
      { id: 'agent_3', type: 'assistant', parentUuid: 'agent_2' },
      { id: 'tool_result_3', type: 'user', parentUuid: 'agent_3' },
      { id: 'agent_4', type: 'assistant', parentUuid: 'agent_3' },
      { id: 'tool_result_4', type: 'user', parentUuid: 'agent_4' },
      { id: 'attachment', type: 'assistant', parentUuid: 'tool_result_1' },
      { id: 'final_response', type: 'assistant', parentUuid: 'attachment' },
    ];

    const result = filterActiveBranch(messages);
    const ids = result.map((m) => m.id);

    // All agents must be present
    expect(ids).toContain('agent_1');
    expect(ids).toContain('agent_2');
    expect(ids).toContain('agent_3');
    expect(ids).toContain('agent_4');

    // All tool results must be present
    expect(ids).toContain('tool_result_1');
    expect(ids).toContain('tool_result_2');
    expect(ids).toContain('tool_result_3');
    expect(ids).toContain('tool_result_4');

    // The rest of the chain must be intact
    expect(ids).toContain('user_msg');
    expect(ids).toContain('thinking');
    expect(ids).toContain('text');
    expect(ids).toContain('attachment');
    expect(ids).toContain('final_response');

    // Everything should be preserved — no messages pruned
    expect(ids).toHaveLength(13);
  });

  it('still prunes rewind forks (user-type fork points)', () => {
    // A rewind fork: user message is the fork point, two assistant children
    // Only the one on the active chain should survive.
    const messages: MinMsg[] = [
      { id: 'user_1', type: 'user' },
      { id: 'assistant_old', type: 'assistant', parentUuid: 'user_1' },
      { id: 'user_2', type: 'user', parentUuid: 'user_1' }, // rewind: user→user
      { id: 'assistant_new', type: 'assistant', parentUuid: 'user_2' },
    ];

    const result = filterActiveBranch(messages);
    const ids = result.map((m) => m.id);

    // Active chain: user_1 → user_2 → assistant_new
    expect(ids).toContain('user_1');
    expect(ids).toContain('user_2');
    expect(ids).toContain('assistant_new');

    // Old branch should be pruned
    expect(ids).not.toContain('assistant_old');
  });

  it('handles mixed parallel agents and sidechain (subagent) messages', () => {
    // Sidechain messages (with agentId) should not interfere with parallel expansion
    const messages: MinMsg[] = [
      { id: 'user_msg', type: 'user' },
      { id: 'text', type: 'assistant', parentUuid: 'user_msg' },
      { id: 'agent_1', type: 'assistant', parentUuid: 'text' },
      { id: 'agent_2', type: 'assistant', parentUuid: 'agent_1' },
      { id: 'tool_result_1', type: 'user', parentUuid: 'agent_1' },
      { id: 'tool_result_2', type: 'user', parentUuid: 'agent_2' },
      { id: 'final', type: 'assistant', parentUuid: 'tool_result_1' },
      // Sidechain messages (belong to subagent execution)
      { id: 'sc_1', type: 'user', parentUuid: 'agent_1', agentId: 'sub-1' },
      { id: 'sc_2', type: 'assistant', parentUuid: 'sc_1', agentId: 'sub-1' },
    ];

    const result = filterActiveBranch(messages);
    const ids = result.map((m) => m.id);

    // Parallel agents and results preserved
    expect(ids).toContain('agent_1');
    expect(ids).toContain('agent_2');
    expect(ids).toContain('tool_result_1');
    expect(ids).toContain('tool_result_2');
    expect(ids).toContain('final');

    // Sidechain messages preserved (they bypass the filter)
    expect(ids).toContain('sc_1');
    expect(ids).toContain('sc_2');
  });
});
