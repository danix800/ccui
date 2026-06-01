/**
 * Cleanup Service
 *
 * Centralizes resource cleanup for session and project deletion.
 * Ensures in-memory caches, DB rows, and child processes are released
 * when sessions or projects are removed.
 */

import { cleanupQueryTiming, cleanupSessionTokens } from '@server/claude-sdk/message-loop';
import { db } from '@server/database/connection';
import { contextEfficiencyDb } from '@server/database/context-efficiency';
import { sessionLinksDb } from '@server/database/knowledge';
import { messageIndexDb } from '@server/database/sessions';
import { cleanupSession as cleanupContextTracking } from '@server/services/context-tracking';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * Delete every harness row that belongs to the given feature_list IDs in the
 * correct bottom-up order, then delete the feature_lists themselves.
 *
 * Order rationale (init.sql):
 *   feature_items.feature_list_id        → ON DELETE CASCADE
 *   harness_events.feature_list_id       → ON DELETE CASCADE
 *   harness_sessions.feature_list_id     → NO ACTION (must delete first)
 *   harness_reports.feature_list_id      → NO ACTION (must delete first)
 *   harness_metrics.feature_list_id      → no FK (runtime-created table)
 *   harness_dependencies.{source,depends_on}_id → no FK, but logically orphaned
 *
 * Explicit deletes for the CASCADE children are kept so the audit log shows
 * what was removed and we are not depending on cascade behavior surviving
 * future schema changes.
 *
 * The whole batch runs in a transaction so a partial failure does not leave
 * a half-deleted tree behind.
 */
function deleteHarnessRowsForFeatureLists(listIds: string[]): void {
  if (listIds.length === 0) return;
  const ph = listIds.map(() => '?').join(',');

  const runInTx = db.transaction((ids: string[]) => {
    // a) harness_dependencies — no FK but must not be left dangling.
    //    The source/depends_on ids may be either a feature_list id or a
    //    feature_item id, so collect the item ids first.
    const itemIds = db
      .prepare(`SELECT id FROM feature_items WHERE feature_list_id IN (${ph})`)
      .all(...ids)
      .map((r) => (r as { id: string }).id);
    const allIds = [...ids, ...itemIds];
    if (allIds.length > 0) {
      const ph2 = allIds.map(() => '?').join(',');
      db.prepare(
        `DELETE FROM harness_dependencies WHERE source_id IN (${ph2}) OR depends_on_id IN (${ph2})`
      ).run(...allIds, ...allIds);
    }

    // b) ON DELETE CASCADE children — explicit so logs show the count.
    db.prepare(`DELETE FROM harness_events WHERE feature_list_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM feature_items WHERE feature_list_id IN (${ph})`).run(...ids);

    // c) THE FIX: NO-ACTION FK children must come before the parent.
    db.prepare(`DELETE FROM harness_sessions WHERE feature_list_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM harness_reports WHERE feature_list_id IN (${ph})`).run(...ids);

    // d) harness_metrics: no FK declared, but the table only exists if the
    //    runtime migration in harness-db has executed. Guard so this works
    //    on fresh DBs / older schemas.
    const hasMetrics = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='harness_metrics'`)
      .get();
    if (hasMetrics) {
      db.prepare(`DELETE FROM harness_metrics WHERE feature_list_id IN (${ph})`).run(...ids);
    }

    // e) finally the parent.
    db.prepare(`DELETE FROM feature_lists WHERE id IN (${ph})`).run(...ids);
  });

  runInTx(listIds);
}

/**
 * Delete every harness row owned by `sessionId` (as the Planner that created the
 * feature_list) plus the session's own harness_sessions / harness_reports rows.
 */
function deleteHarnessRowsForSession(sessionId: string): void {
  const lists = db
    .prepare('SELECT id FROM feature_lists WHERE session_id = ?')
    .all(sessionId) as Array<{ id: string }>;
  deleteHarnessRowsForFeatureLists(lists.map((l) => l.id));

  // Reports/sessions tied to this session directly (e.g. evaluator reports filed
  // before its FL was created, or Generators on someone else's FL).
  db.prepare('DELETE FROM harness_reports WHERE session_id = ?').run(sessionId);
  db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sessionId);
}

/**
 * Clean up all resources associated with a single session.
 * Covers: in-memory token map, context tracking state,
 * DB rows (message index, context-efficiency, knowledge, harness).
 */
export function cleanupSessionData(sessionId: string): void {
  log.debug('Cleaning up session resources', { sessionId });

  // 1. In-memory: token tracking cache
  cleanupSessionTokens(sessionId);

  // 2. In-memory: query timing state (TTFT/TPS measurement)
  cleanupQueryTiming(sessionId);

  // 3. In-memory: context tracking state
  cleanupContextTracking(sessionId);

  // 4. DB: message index
  try {
    messageIndexDb.deleteSessionIndex(sessionId);
  } catch (err) {
    log.warn('Failed to delete message index for session', { sessionId, err });
  }

  // 5. DB: context-efficiency metrics
  try {
    contextEfficiencyDb.deleteSession(sessionId);
  } catch (err) {
    log.warn('Failed to delete context-efficiency data for session', { sessionId, err });
  }

  // 6. DB: knowledge entries and session links
  try {
    db.prepare('DELETE FROM knowledge_entries WHERE scope = ?').run(`session:${sessionId}`);
    sessionLinksDb.deleteSessionLinks(sessionId);
  } catch (err) {
    log.warn('Failed to clean up session-scoped knowledge', { sessionId, err });
  }

  // 7. DB: knowledge feedback
  try {
    db.prepare('DELETE FROM knowledge_feedback WHERE session_id = ?').run(sessionId);
  } catch (err) {
    log.warn('Failed to clean up knowledge feedback for session', { sessionId, err });
  }

  // 8. DB: session_knowledge_refs
  try {
    db.prepare('DELETE FROM session_knowledge_refs WHERE session_id = ?').run(sessionId);
  } catch (err) {
    log.warn('Failed to clean up session_knowledge_refs', { sessionId, err });
  }

  // 9. DB: extraction_progress
  try {
    db.prepare('DELETE FROM extraction_progress WHERE session_id = ?').run(sessionId);
  } catch (err) {
    log.warn('Failed to clean up extraction_progress', { sessionId, err });
  }

  // 10. DB: harness data — must delete bottom-up to satisfy FKs.
  // init.sql: harness_sessions.feature_list_id and harness_reports.feature_list_id
  // both REFERENCE feature_lists(id) with default NO ACTION. The previous order
  // (reports → list) left child-Generator harness_sessions rows still pointing
  // at the list and SQLite rejected the DELETE, leaving everything orphan.
  try {
    deleteHarnessRowsForSession(sessionId);
  } catch (err) {
    log.warn('Failed to clean up harness data for session', { sessionId, err });
  }

  log.debug('Session resource cleanup complete', { sessionId });
}

/**
 * Clean up all sessions associated with a project path.
 * Used during project deletion to release all session resources.
 */
export function cleanupProjectSessions(sessionIds: string[]): void {
  log.info('Cleaning up resources for project sessions', { count: sessionIds.length });

  for (const sessionId of sessionIds) {
    try {
      cleanupSessionData(sessionId);
    } catch (err) {
      log.warn('Failed to clean up session during project deletion', { sessionId, err });
    }
  }
}

/**
 * Prune orphaned DB records left by previous deletions (historical leak cleanup).
 * Runs on startup to remove data referencing sessions that no longer exist in app_sessions.
 * Safe to call multiple times — idempotent.
 */
export function pruneOrphanedData(): void {
  log.info('Pruning orphaned data from previous session deletions...');

  try {
    // session_knowledge_refs → orphans where session_id not in app_sessions
    const skrResult = db
      .prepare(
        `DELETE FROM session_knowledge_refs WHERE session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

    // extraction_progress → orphans
    const epResult = db
      .prepare(
        `DELETE FROM extraction_progress WHERE session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

    // knowledge_events → orphans (only those with session_id set)
    const keResult = db
      .prepare(
        `DELETE FROM knowledge_events WHERE session_id IS NOT NULL AND session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

    // knowledge_feedback → orphans
    const kfResult = db
      .prepare(
        `DELETE FROM knowledge_feedback WHERE session_id IS NOT NULL AND session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

    // feature_lists → orphans (not soft-deleted already).
    // Use the same bottom-up helper to avoid FK violations from child
    // harness_sessions / harness_reports rows still referencing the FL.
    const orphanFlRows = db
      .prepare(
        `SELECT id FROM feature_lists WHERE deleted_at IS NULL AND session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .all() as Array<{ id: string }>;
    const orphanFlIds = orphanFlRows.map((r) => r.id);
    const flChanges = orphanFlIds.length;
    if (flChanges > 0) {
      deleteHarnessRowsForFeatureLists(orphanFlIds);
    }

    // harness_reports → orphans by session
    const hrResult = db
      .prepare(
        `DELETE FROM harness_reports WHERE session_id IS NOT NULL AND session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

    const total =
      skrResult.changes +
      epResult.changes +
      keResult.changes +
      kfResult.changes +
      flChanges +
      hrResult.changes;

    if (total > 0) {
      log.info('Pruned orphaned data', {
        session_knowledge_refs: skrResult.changes,
        extraction_progress: epResult.changes,
        knowledge_events: keResult.changes,
        knowledge_feedback: kfResult.changes,
        feature_lists: flChanges,
        harness_reports: hrResult.changes,
        total,
      });
    } else {
      log.info('No orphaned data found');
    }
  } catch (err) {
    log.warn('Error during orphaned data pruning (non-fatal)', { err });
  }
}
