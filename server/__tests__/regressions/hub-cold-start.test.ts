// server/__tests__/regressions/hub-cold-start.test.ts
//
// S5b Task 2.6 + T5.1 — when conductor_hub.enabled flips to true,
// startHubAgent must dispatch ONE immediate run with an empty batch.
// We exercise the batch-router directly with a spy runFn so we don't
// need ANTHROPIC_API_KEY.
//
// T5.1 (spec §15 vc-06, architectural budget §14): cold-start must
// invoke runFn well under 2 s. The router's triggerColdStart() path
// goes straight to runWith([]) with no setTimeout / merge-window /
// min-gap. We assert the latency at the router level — that is the
// only timing that depends on Hub-Agent code; the rest of boot time
// (DB init, express, ws upgrade) is shared with the rest of the
// server and out of scope for this regression.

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

  it('T5.1: cold-start latency from triggerColdStart to runFn invocation is < 2000ms (vc-06)', async () => {
    let invokedAt = 0;
    const router = new BatchRouter(cfg, async () => {
      invokedAt = Date.now();
    });
    router.start();
    const startedAt = Date.now();
    router.triggerColdStart();
    // The runFn is queued as a microtask inside runWith(); flush
    // microtasks so we observe the actual invocation timestamp.
    await Promise.resolve();
    await Promise.resolve();
    expect(invokedAt).toBeGreaterThan(0);
    const latencyMs = invokedAt - startedAt;
    // Architectural guarantee: cold-start path uses no setTimeout,
    // no merge_window_seconds wait, no min_gap_seconds wait. The
    // path is sync up to the runFn boundary, so the only delay is
    // microtask scheduling (sub-ms in practice). 2 s is the spec
    // budget; assert well under it to make any future regression
    // (e.g. accidental setTimeout) visible.
    expect(latencyMs).toBeLessThan(2000);
    router.stop();
  });

  it('T5.1: cold-start ignores merge_window_seconds (no window wait)', async () => {
    // Use a long merge window to prove the cold-start path bypasses it.
    const slowCfg: HubAgentConfig = { ...cfg, merge_window_seconds: 30 };
    let invokedAt = 0;
    const router = new BatchRouter(slowCfg, async () => {
      invokedAt = Date.now();
    });
    router.start();
    const startedAt = Date.now();
    router.triggerColdStart();
    await Promise.resolve();
    await Promise.resolve();
    expect(invokedAt).toBeGreaterThan(0);
    // Even with a 30 s merge_window_seconds, cold start fires immediately.
    expect(invokedAt - startedAt).toBeLessThan(2000);
    router.stop();
  });
});
