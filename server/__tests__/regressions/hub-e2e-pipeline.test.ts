// server/__tests__/regressions/hub-e2e-pipeline.test.ts
//
// T5.3 / spec §15 acceptance #4 — end-to-end integration smoke covering
// the full Hub pipeline:
//
//   event_bus.emitEvent(stuck_signal)
//        ↓ (subscribe in startHubAgent registers the live listener)
//   BatchRouter.acceptEvent → merge_window timer → tryDrain → runWith
//        ↓ (our runFn synthesises an AgentOutcome from the batch)
//   ranking-writer.writeAndBroadcast
//        ↓ DAO writes rankings + history (real DB, transaction)
//   ws-hub-handler.broadcastSnapshot
//        ↓ FakeWs.send(hub.snapshot frame)
//
// Why we synthesise the AgentOutcome in the runFn instead of going through
// agent.ts (runAgentOnce): runAgentOnce hits the Anthropic SDK which (a)
// requires ANTHROPIC_API_KEY and (b) is non-deterministic. This test's
// contract is "events flow end-to-end through the BatchRouter into the WS
// broadcaster"; the model output itself is covered by hub-agent-validation
// and hub-ranking-writer separately.

import { EventEmitter } from 'node:events';

import { db } from '@server/database/connection';
import { __test_resetClients, handleHubConnection } from '@server/index/ws-hub-handler';
import { emitEvent } from '@server/services/event-bus/emit';
import { subscribe } from '@server/services/event-bus/subscribe';
import { BatchRouter } from '@server/services/hub-agent/batch-router';
import { writeAndBroadcast } from '@server/services/hub-agent/ranking-writer';

import type { EventRow } from '@server/services/event-bus/types';
import type { AgentOutcome } from '@server/services/hub-agent/agent';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const TAG = `hub-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TASK_REF = `${TAG}:pge:feature_items:stuck-task`;

const cfg: HubAgentConfig = {
  enabled: true,
  // Small window so the test does not wait long.
  merge_window_seconds: 1,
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

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(p: string): void {
    this.sent.push(p);
  }
}

function cleanup(): void {
  db.prepare(`DELETE FROM conductor_hub_rankings WHERE task_ref LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_history WHERE notes LIKE '${TAG}%'`).run();
  __test_resetClients();
}

beforeEach(cleanup);
afterEach(cleanup);

/** Synthesise an AgentOutcome that promotes the stuck task to the hot bucket. */
function buildOutcomeFromBatch(batch: EventRow[]): AgentOutcome {
  const ranked_at = Date.now();
  return {
    snapshot: {
      version: 0,
      ranked_at,
      buckets: {
        hot: [
          {
            task_ref: TASK_REF,
            task_origin: 'pge',
            task_id: 'stuck-task',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 0,
            rationale: 'stuck_signal:idle observed by Hub Agent',
          },
        ],
        warm: [],
        cool: [],
      },
    },
    rankingRows: [
      {
        version: 0,
        task_ref: TASK_REF,
        task_origin: 'pge',
        task_id: 'stuck-task',
        session_id: null,
        project_path: null,
        bucket: 'hot',
        rank_in_bucket: 0,
        rationale: 'stuck_signal:idle observed by Hub Agent',
        signals_summary: JSON.stringify(batch.map((r) => r.id)),
        ranked_at,
      },
    ],
    audit: {
      version: 0,
      ran_at: ranked_at,
      model_used: cfg.model_warm,
      trigger_batch_size: batch.length,
      trigger_event_ids: JSON.stringify(batch.map((r) => r.id)),
      input_signal_ids: '[]',
      ranking_summary: JSON.stringify({ hot: 1, warm: 0, cool: 0 }),
      duration_ms: 5,
      tokens_in: 100,
      tokens_out: 50,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      notes: `${TAG} e2e`,
    },
  };
}

describe('regression: hub T5.3 end-to-end pipeline', () => {
  it('stuck_signal → batch-router → writer → WS broadcast', async () => {
    // 1. Wire a FakeWs client.
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);

    // 2. Build the router with our deterministic runFn (calls writer).
    const seenBatches: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      seenBatches.push(batch);
      const outcome = buildOutcomeFromBatch(batch);
      writeAndBroadcast(outcome);
    });
    router.start();

    // 3. Subscribe to event_bus exactly the way startHubAgent() does so
    //    the wire-up under test matches the production path.
    const sub = subscribe(
      { sources: ['messages', 'tasks', 'session', 'feature_item', 'harness'] },
      (row) => router.acceptEvent(row)
    );
    router.attachSubscription(sub);

    // 4. Emit a stuck_signal event into event_bus.
    const evtRow = emitEvent({
      source: 'messages',
      event_type: 'stuck_signal:idle',
      session_id: null,
      project_path: null,
      source_pk: `${TAG}-signal-1`,
      payload: { task_ref: TASK_REF, reason: 'idle > 30m' },
    });
    expect(evtRow.id).toBeGreaterThan(0);

    // 5. Wait for the merge window to expire + microtasks to drain.
    await new Promise<void>((r) => setTimeout(r, cfg.merge_window_seconds * 1000 + 100));
    await Promise.resolve();
    await Promise.resolve();

    // 6. The router saw the batch.
    expect(seenBatches).toHaveLength(1);
    expect(seenBatches[0].map((r) => r.event_type)).toContain('stuck_signal:idle');

    // 7. The FakeWs received a hub.snapshot frame with our task in hot.
    expect(ws.sent.length).toBeGreaterThanOrEqual(1);
    const lastFrame = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(lastFrame.type).toBe('hub.snapshot');
    expect(lastFrame.snapshot.version).toBeGreaterThan(0);
    expect(lastFrame.snapshot.buckets.hot).toHaveLength(1);
    expect(lastFrame.snapshot.buckets.hot[0].task_ref).toBe(TASK_REF);

    // 8. DB row was actually persisted.
    const rows = db
      .prepare('SELECT version, bucket FROM conductor_hub_rankings WHERE task_ref = ?')
      .all(TASK_REF) as Array<{ version: number; bucket: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].bucket).toBe('hot');
    expect(rows[0].version).toBe(lastFrame.snapshot.version);

    router.stop();
  });
});
