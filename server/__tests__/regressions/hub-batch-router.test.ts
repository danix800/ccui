// server/__tests__/regressions/hub-batch-router.test.ts
//
// S5b Task 2.5 — batch-router behaviors:
//   (a) merge window: 10 events in < window → 1 run with 10 events
//   (b) min gap: second window completes during gap → run delayed until gap elapses
//   (c) single-flight: events arriving DURING a run queue into the next window
//   (d) payload filter: message_status_changed dropped, conductor_hub-sourced dropped

import { jest } from '@jest/globals';

import { BatchRouter } from '@server/services/hub-agent/batch-router';

import type { EventRow } from '@server/services/event-bus';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 1,
  min_gap_seconds: 2,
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

function evt(
  id: number,
  type = 'stuck_signal:idle',
  source: 'conductor_hub' | undefined = undefined
): EventRow {
  const details = source ? { source } : undefined;
  return {
    id,
    source: 'messages',
    event_type: 'message_created',
    session_id: 's1',
    project_path: '/p',
    source_pk: String(id),
    payload: details ? { type, details } : { type },
    created_at: Date.now(),
  };
}

jest.useFakeTimers();

afterEach(() => {
  jest.clearAllTimers();
});

describe('regression: hub batch-router', () => {
  it('merges 10 events inside window into 1 run', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();

    for (let i = 0; i < 10; i++) router.acceptEvent(evt(i));
    jest.advanceTimersByTime(1100); // > merge_window_seconds * 1000
    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(10);
    router.stop();
  });

  it('enforces min gap between consecutive runs', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();

    router.acceptEvent(evt(1));
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);

    // Second batch arrives 500ms after run #1 → window closes at 1500ms,
    // but min_gap=2000ms ⇒ must be deferred until gap elapses.
    router.acceptEvent(evt(2));
    jest.advanceTimersByTime(1100); // window expires
    await Promise.resolve();
    expect(calls).toHaveLength(1); // still gated by gap

    jest.advanceTimersByTime(1000); // gap fully elapsed
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    router.stop();
  });

  it('drops message_status_changed events', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    const e = evt(99);
    (e as { event_type: string }).event_type = 'message_status_changed';
    router.acceptEvent(e);
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(0);
    router.stop();
  });

  it('drops events sourced from conductor_hub itself', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    router.acceptEvent(evt(1, 'stuck_signal:idle', 'conductor_hub'));
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(0);
    router.stop();
  });

  it('triggerColdStart fires once with an empty batch', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    router.triggerColdStart();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([]);
    router.stop();
  });
});
