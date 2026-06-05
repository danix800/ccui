// server/__tests__/regressions/hub-prompt-builder.test.ts
//
// S5b Task 2.2 — buildPrompt assembles 5 sections in the spec order
// (system + history + user_signals = CACHED; triage tail + tasks + batch = FRESH).

import { buildPrompt } from '@server/services/hub-agent/prompt-builder';

import type { HubAgentConfig } from '@server/utils/knowledge-config';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
};

describe('regression: hub prompt-builder', () => {
  it('produces system blocks with cache_control on first 3 cached blocks', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [],
      recent_triage: [],
      batch_events: [],
    });
    expect(out.system).toHaveLength(3);
    for (const blk of out.system) {
      expect(blk.cache_control).toEqual({ type: 'ephemeral' });
      expect(blk.type).toBe('text');
    }
  });

  it('inlines hot_bucket_max + warm_bucket_max into the system role block', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [],
      recent_triage: [],
      batch_events: [],
    });
    expect(out.system[0].text).toContain('Cap = 5'); // hot_bucket_max
    expect(out.system[0].text).toContain('Cap = 15'); // warm_bucket_max
    expect(out.system[0].text).toContain('Cap = 60'); // max_tasks_in_prompt
  });

  it('fresh user message contains all 3 fresh sections labeled', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [
        {
          task_ref: 'pge:feature_items:1',
          task_origin: 'pge',
          task_id: '1',
          session_id: null,
          project_path: null,
          content: 'x',
          status: 'pending',
          updated_at: 0,
          created_at: 0,
        },
      ],
      recent_triage: [{ id: 7, type: 'triage:investigate', summary: 's' }],
      batch_events: [{ id: 9, event_type: 'stuck_signal:idle' }],
    });
    const userText = out.messages[0].content;
    expect(typeof userText).toBe('string');
    expect(userText).toContain('## Current task list');
    expect(userText).toContain('## Recent triage rows');
    expect(userText).toContain('## Batch events');
    expect(userText).toContain('pge:feature_items:1');
  });

  it('caps tasks at cfg.max_tasks_in_prompt', () => {
    const tasks = Array.from({ length: 200 }, (_, i) => ({
      task_ref: `pge:feature_items:${i}`,
      task_origin: 'pge' as const,
      task_id: String(i),
      session_id: null,
      project_path: null,
      content: 'x',
      status: 'pending',
      updated_at: 1_000_000 - i,
      created_at: 0,
    }));
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks,
      recent_triage: [],
      batch_events: [],
    });
    const userText = out.messages[0].content;
    // Spot-check: capped to 60 → task #59 still present, #60 not.
    expect(userText).toContain('"pge:feature_items:0"');
    expect(userText).toContain('"pge:feature_items:59"');
    expect(userText).not.toContain('"pge:feature_items:60"');
  });
});
