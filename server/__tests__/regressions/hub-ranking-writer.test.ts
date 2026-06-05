// server/__tests__/regressions/hub-ranking-writer.test.ts
//
// S5b Task 2.4 — writeAndBroadcast persists the snapshot via the DAO
// and pushes via ws-hub-handler. Version increments from DAO.

import { EventEmitter } from 'node:events';

import { getCurrentRankings } from '@server/database/conductor-hub-memory';
import { db } from '@server/database/connection';
import {
  __test_resetClients,
  clientCount,
  handleHubConnection,
} from '@server/index/ws-hub-handler';
import { writeAndBroadcast } from '@server/services/hub-agent/ranking-writer';

import type { AgentOutcome } from '@server/services/hub-agent/agent';

const TAG = `hub-writer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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

function outcome(): AgentOutcome {
  const ranked_at = Date.now();
  return {
    snapshot: {
      version: 0,
      ranked_at,
      buckets: {
        hot: [
          {
            task_ref: `${TAG}:pge:feature_items:a`,
            task_origin: 'pge',
            task_id: 'a',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 0,
            rationale: 'urgent',
          },
        ],
        warm: [],
        cool: [],
      },
    },
    rankingRows: [
      {
        version: 0,
        task_ref: `${TAG}:pge:feature_items:a`,
        task_origin: 'pge',
        task_id: 'a',
        session_id: null,
        project_path: null,
        bucket: 'hot',
        rank_in_bucket: 0,
        rationale: 'urgent',
        signals_summary: null,
        ranked_at,
      },
    ],
    audit: {
      version: 0,
      ran_at: ranked_at,
      model_used: 'claude-haiku-4-5-20251001',
      trigger_batch_size: 0,
      trigger_event_ids: '[]',
      input_signal_ids: '[]',
      ranking_summary: '{}',
      duration_ms: 5,
      tokens_in: 100,
      tokens_out: 50,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      notes: `${TAG} ok`,
    },
  };
}

describe('regression: hub ranking-writer', () => {
  it('persists snapshot rows + broadcasts to WS clients', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(clientCount()).toBe(1);

    const v = writeAndBroadcast(outcome());
    expect(v).toBeGreaterThan(0);

    const rows = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(v);

    expect(ws.sent).toHaveLength(1);
    const payload = JSON.parse(ws.sent[0]);
    expect(payload.type).toBe('hub.snapshot');
    expect(payload.snapshot.version).toBe(v);
  });

  it('returns null + does NOT broadcast when DAO throws', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);

    // Inject a row with a forbidden bucket → CHECK violation in DAO.
    const bad = outcome();
    (bad.rankingRows[0] as { bucket: string }).bucket = 'lukewarm';

    const v = writeAndBroadcast(bad);
    expect(v).toBeNull();
    expect(ws.sent).toHaveLength(0);
  });
});
