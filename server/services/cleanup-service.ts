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

  // 10. DB: harness data (feature_lists and cascade)
  try {
    // feature_items and harness_events cascade from feature_lists
    // harness_reports references feature_lists but may not cascade
    const lists = db
      .prepare('SELECT id FROM feature_lists WHERE session_id = ?')
      .all(sessionId) as Array<{ id: string }>;

    if (lists.length > 0) {
      const listIds = lists.map((l) => l.id);
      const placeholders = listIds.map(() => '?').join(',');

      db.prepare(`DELETE FROM harness_reports WHERE feature_list_id IN (${placeholders})`).run(
        ...listIds
      );
      db.prepare(`DELETE FROM feature_lists WHERE id IN (${placeholders})`).run(...listIds);
    }

    // Also clean reports directly associated with this session
    db.prepare('DELETE FROM harness_reports WHERE session_id = ?').run(sessionId);

    // Clean harness_sessions entry
    db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sessionId);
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

    // feature_lists → orphans (not soft-deleted already)
    const flResult = db
      .prepare(
        `DELETE FROM feature_lists WHERE deleted_at IS NULL AND session_id NOT IN (SELECT app_session_id FROM app_sessions)`
      )
      .run() as { changes: number };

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
      flResult.changes +
      hrResult.changes;

    if (total > 0) {
      log.info('Pruned orphaned data', {
        session_knowledge_refs: skrResult.changes,
        extraction_progress: epResult.changes,
        knowledge_events: keResult.changes,
        knowledge_feedback: kfResult.changes,
        feature_lists: flResult.changes,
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
