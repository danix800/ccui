// server/database/conductor-hub-memory.ts
//
// S5b Conductor Hub — DAO for the 3 hub tables.
//
//   conductor_hub_rankings    → current snapshot (full-table replace per version)
//   conductor_hub_history     → append-only audit + agent learning context
//   conductor_hub_user_signals → user pin/snooze/mark_seen with expires_at
//
// Spec cross-refs: §4.1 / §4.2 / §4.3 / §9 (writeRankingsTx).
//
// All functions are synchronous (better-sqlite3 convention). The
// writeRankingsTx wrapper uses db.transaction() so DELETE + INSERTs
// are observed atomically by concurrent readers; the broadcast call in
// ranking-writer.ts must happen AFTER this returns successfully.

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { HistoryRow, RankingRow, UserSignal } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

interface RankingDbRow {
  id: number;
  version: number;
  task_ref: string;
  task_origin: string;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: string;
  rank_in_bucket: number;
  rationale: string | null;
  signals_summary: string | null;
  ranked_at: number;
}

interface HistoryDbRow {
  id: number;
  version: number;
  ran_at: number;
  model_used: string;
  trigger_batch_size: number;
  trigger_event_ids: string | null;
  input_signal_ids: string | null;
  ranking_summary: string;
  duration_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  notes: string;
}

interface UserSignalDbRow {
  id: number;
  task_ref: string;
  signal_type: string;
  payload: string | null;
  created_at: number;
  expires_at: number | null;
}

// ---- rankings + history ------------------------------------------------

/**
 * Replace the entire rankings snapshot AND append one history row in a
 * single transaction. Returns the assigned version (max(version)+1 of
 * BEFORE-replace history, so the new snapshot is monotonically newer).
 *
 * The version is allocated from history (NOT rankings) because rankings
 * is fully replaced and an empty table would reset us to 1. History is
 * append-only.
 */
export function writeRankingsTx(rows: RankingRow[], audit: HistoryRow): number {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM conductor_hub_history')
      .get() as { v: number };
    const version = row.v + 1;

    db.prepare('DELETE FROM conductor_hub_rankings').run();

    const insertRanking = db.prepare(`
      INSERT INTO conductor_hub_rankings
        (version, task_ref, task_origin, task_id, session_id, project_path,
         bucket, rank_in_bucket, rationale, signals_summary, ranked_at)
      VALUES
        (@version, @task_ref, @task_origin, @task_id, @session_id, @project_path,
         @bucket, @rank_in_bucket, @rationale, @signals_summary, @ranked_at)
    `);
    for (const r of rows) {
      insertRanking.run({ ...r, version });
    }

    db.prepare(
      `
      INSERT INTO conductor_hub_history
        (version, ran_at, model_used, trigger_batch_size, trigger_event_ids,
         input_signal_ids, ranking_summary, duration_ms, tokens_in, tokens_out,
         cache_read_tokens, cache_write_tokens, notes)
      VALUES
        (@version, @ran_at, @model_used, @trigger_batch_size, @trigger_event_ids,
         @input_signal_ids, @ranking_summary, @duration_ms, @tokens_in, @tokens_out,
         @cache_read_tokens, @cache_write_tokens, @notes)
    `
    ).run({ ...audit, version });

    return version;
  });
  const v = tx();
  log.debug('hub: writeRankingsTx complete', { version: v, rows: rows.length });
  return v;
}

export function getCurrentRankings(): RankingRow[] {
  const rows = db
    .prepare(
      `
      SELECT id, version, task_ref, task_origin, task_id, session_id, project_path,
             bucket, rank_in_bucket, rationale, signals_summary, ranked_at
      FROM conductor_hub_rankings
      ORDER BY bucket, rank_in_bucket
    `
    )
    .all() as RankingDbRow[];
  return rows.map((r) => ({
    ...r,
    bucket: r.bucket as RankingRow['bucket'],
    task_origin: r.task_origin as RankingRow['task_origin'],
  }));
}

export function appendHistory(audit: HistoryRow): number {
  const result = db
    .prepare(
      `
    INSERT INTO conductor_hub_history
      (version, ran_at, model_used, trigger_batch_size, trigger_event_ids,
       input_signal_ids, ranking_summary, duration_ms, tokens_in, tokens_out,
       cache_read_tokens, cache_write_tokens, notes)
    VALUES
      (@version, @ran_at, @model_used, @trigger_batch_size, @trigger_event_ids,
       @input_signal_ids, @ranking_summary, @duration_ms, @tokens_in, @tokens_out,
       @cache_read_tokens, @cache_write_tokens, @notes)
  `
    )
    .run(audit);
  return Number(result.lastInsertRowid);
}

export function getRecentHistory(limit: number): HistoryRow[] {
  const rows = db
    .prepare(
      `
      SELECT * FROM conductor_hub_history
      ORDER BY ran_at DESC, id DESC
      LIMIT ?
    `
    )
    .all(limit) as HistoryDbRow[];
  return rows;
}

// ---- user signals ------------------------------------------------------

export function insertUserSignal(signal: Omit<UserSignal, 'id'>): number {
  const result = db
    .prepare(
      `
    INSERT INTO conductor_hub_user_signals
      (task_ref, signal_type, payload, created_at, expires_at)
    VALUES
      (@task_ref, @signal_type, @payload, @created_at, @expires_at)
  `
    )
    .run(signal);
  return Number(result.lastInsertRowid);
}

export function getActiveUserSignals(now: number): UserSignal[] {
  const rows = db
    .prepare(
      `
      SELECT id, task_ref, signal_type, payload, created_at, expires_at
      FROM conductor_hub_user_signals
      WHERE expires_at IS NULL OR expires_at > ?
      ORDER BY created_at DESC
    `
    )
    .all(now) as UserSignalDbRow[];
  return rows.map((r) => ({
    ...r,
    signal_type: r.signal_type as UserSignal['signal_type'],
  }));
}

export function cleanupExpiredUserSignals(now: number): number {
  const result = db
    .prepare(
      'DELETE FROM conductor_hub_user_signals WHERE expires_at IS NOT NULL AND expires_at <= ?'
    )
    .run(now);
  return result.changes;
}
