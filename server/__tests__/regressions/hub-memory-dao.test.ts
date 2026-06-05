// server/__tests__/regressions/hub-memory-dao.test.ts
//
// S5b Task 1.2 — verify the 3-table DAO round-trips:
//   - writeRankingsTx atomically replaces snapshot + appends history
//   - getCurrentRankings returns rows of the latest version
//   - insertUserSignal + getActiveUserSignals filter expires_at
//   - cleanupExpiredUserSignals removes only expired rows

import {
  appendHistory,
  cleanupExpiredUserSignals,
  getActiveUserSignals,
  getCurrentRankings,
  getRecentHistory,
  insertUserSignal,
  writeRankingsTx,
} from '@server/database/conductor-hub-memory';
import { db } from '@server/database/connection';

import type { HistoryRow, RankingRow } from '@server/services/hub-agent/types';

const TAG = `hub-dao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function cleanup(): void {
  db.prepare(`DELETE FROM conductor_hub_rankings WHERE task_ref LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_history WHERE notes LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
}

beforeEach(cleanup);
afterEach(cleanup);

function makeRow(version: number, n: number): RankingRow {
  return {
    version,
    task_ref: `${TAG}:pge:feature_items:t${n}`,
    task_origin: 'pge',
    task_id: `t${n}`,
    session_id: null,
    project_path: null,
    bucket: n === 0 ? 'hot' : 'warm',
    rank_in_bucket: 0,
    rationale: n === 0 ? 'high severity' : null,
    signals_summary: null,
    ranked_at: Date.now(),
  };
}

function makeHistory(version: number): HistoryRow {
  return {
    version,
    ran_at: Date.now(),
    model_used: 'claude-haiku-4-5-20251001',
    trigger_batch_size: 0,
    trigger_event_ids: '[]',
    input_signal_ids: '[]',
    ranking_summary: '{}',
    duration_ms: 10,
    tokens_in: 100,
    tokens_out: 50,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    notes: `${TAG} cold start`,
  };
}

describe('regression: conductor-hub-memory DAO', () => {
  it('writeRankingsTx replaces snapshot + appends history atomically', () => {
    const v1 = writeRankingsTx([makeRow(1, 0), makeRow(1, 1)], makeHistory(1));
    expect(v1).toBeGreaterThanOrEqual(1);
    const rows1 = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows1).toHaveLength(2);

    // SECOND write: only one task, MUST evict the prior snapshot rows of THIS TAG.
    const v2 = writeRankingsTx([makeRow(2, 0)], makeHistory(2));
    expect(v2).toBe(v1 + 1);
    const rows2 = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows2).toHaveLength(1);
    expect(rows2[0].version).toBe(v2);
  });

  it('appendHistory + getRecentHistory return newest-first up to N', () => {
    appendHistory(makeHistory(10));
    appendHistory(makeHistory(11));
    appendHistory(makeHistory(12));
    const recent = getRecentHistory(50).filter((h) => h.notes.startsWith(TAG));
    expect(recent.slice(0, 3).map((r) => r.version)).toEqual([12, 11, 10]);
  });

  it('insertUserSignal + getActiveUserSignals filter expired', () => {
    const now = Date.now();
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t1`,
      signal_type: 'pin',
      payload: null,
      created_at: now,
      expires_at: null, // permanent pin
    });
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t2`,
      signal_type: 'snooze',
      payload: JSON.stringify({ until_ts: now - 60_000 }),
      created_at: now - 60_000,
      expires_at: now - 60_000, // already expired
    });

    const active = getActiveUserSignals(now).filter((s) => s.task_ref.startsWith(TAG));
    expect(active).toHaveLength(1);
    expect(active[0].signal_type).toBe('pin');
  });

  it('cleanupExpiredUserSignals deletes only expired', () => {
    const now = Date.now();
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t3`,
      signal_type: 'mark_seen',
      payload: null,
      created_at: now - 10_000,
      expires_at: now - 1,
    });
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t4`,
      signal_type: 'pin',
      payload: null,
      created_at: now,
      expires_at: null,
    });

    cleanupExpiredUserSignals(now);
    const remaining = getActiveUserSignals(now + 1).filter((s) => s.task_ref.startsWith(TAG));
    expect(remaining.map((s) => s.signal_type)).toEqual(['pin']);
  });
});
