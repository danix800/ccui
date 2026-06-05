// server/__tests__/regressions/hub-cold-start.test.ts
//
// S5b Task 2.6 — when conductor_hub.enabled flips to true, startHubAgent
// must dispatch ONE immediate run with an empty batch. We exercise the
// batch-router directly with a spy runFn so we don't need ANTHROPIC_API_KEY.

import { BatchRouter } from '@server/services/hub-agent/batch-router';

import type { EventRow } from '@server/services/event-bus';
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

describe('regression: hub cold start', () => {
  it('triggerColdStart fires runFn with empty batch', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (b) => {
      calls.push(b);
    });
    router.start();
    router.triggerColdStart();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([[]]);
    router.stop();
  });
});
