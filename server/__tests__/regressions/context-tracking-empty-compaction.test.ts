/**
 * Regression test: empty compaction events should not be written to DB.
 *
 * Sessions like AI Master trigger compaction status changes (isCompacting
 * true→false) without ever calling recordTurnComplete/recordMessage. Before
 * this fix, onCompactionEnd() would write rows with segment_turn_count=0 and
 * segment_message_count=0, polluting aggregation queries.
 *
 * This test verifies that onCompactionEnd() skips DB writes when both counters
 * are zero, and that the defensive WHERE filter in query functions excludes
 * zero-count rows.
 */

import { db } from '@server/database/connection';
import { contextEfficiencyDb } from '@server/database/context-efficiency';
import {
  onCompactionStart,
  onCompactionEnd,
  recordTurnComplete,
  cleanupSession,
} from '@server/services/context-tracking';

// ── Ensure tables exist in the worker's DB ───────────────────────────────

function ensureTablesExist(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS turn_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      segment_index INTEGER DEFAULT 0,
      turn_index INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_creation_tokens INTEGER,
      tool_call_count INTEGER DEFAULT 0,
      has_file_read INTEGER DEFAULT 0,
      has_agent_call INTEGER DEFAULT 0,
      UNIQUE(session_id, turn_index)
    );
    CREATE TABLE IF NOT EXISTS compaction_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      segment_index INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      trigger_type TEXT,
      pre_tokens INTEGER,
      segment_message_count INTEGER,
      segment_turn_count INTEGER,
      segment_duration_sec REAL,
      cumulative_input_tokens INTEGER,
      cumulative_output_tokens INTEGER,
      cumulative_cache_read_tokens INTEGER,
      cumulative_cache_creation_tokens INTEGER,
      UNIQUE(session_id, segment_index)
    );
  `);
}

const TEST_SESSION_GHOST = 'test-empty-compaction-ghost';
const TEST_SESSION_NORMAL = 'test-empty-compaction-normal';

// ── Tests ─────────────────────────────────────────────────────────────────

describe('Context tracking: empty compaction events are not written', () => {
  beforeAll(() => {
    ensureTablesExist();
  });

  afterAll(() => {
    db.prepare('DELETE FROM compaction_events WHERE session_id LIKE ?').run(
      'test-empty-compaction-%'
    );
    db.prepare('DELETE FROM turn_metrics WHERE session_id LIKE ?').run('test-empty-compaction-%');
    cleanupSession(TEST_SESSION_GHOST);
    cleanupSession(TEST_SESSION_NORMAL);
  });

  it('should NOT write a compaction event when turnCount and messageCount are both 0', () => {
    // Simulate AI Master: compaction starts without any prior turns
    onCompactionStart(TEST_SESSION_GHOST, {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    });

    // Compaction ends — no turns were recorded in between
    onCompactionEnd(TEST_SESSION_GHOST, 90000);

    // Verify no row was written
    const rows = db
      .prepare('SELECT * FROM compaction_events WHERE session_id = ?')
      .all(TEST_SESSION_GHOST);

    expect(rows).toHaveLength(0);
  });

  it('should write a compaction event when turns have been recorded', () => {
    // Simulate normal session: record a turn first
    recordTurnComplete(TEST_SESSION_NORMAL, {
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 40000,
      cacheCreationTokens: 1000,
    });

    // Then compaction fires
    onCompactionStart(TEST_SESSION_NORMAL, {
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 40000,
      cacheCreationTokens: 1000,
    });
    onCompactionEnd(TEST_SESSION_NORMAL, 90000);

    // Verify row was written with non-zero counts
    const rows = db
      .prepare('SELECT * FROM compaction_events WHERE session_id = ?')
      .all(TEST_SESSION_NORMAL) as Array<{
      segment_turn_count: number;
      segment_message_count: number;
    }>;

    expect(rows).toHaveLength(1);
    expect(rows[0].segment_turn_count).toBeGreaterThan(0);
  });

  it('getSegments() should exclude zero-count rows via defensive filter', () => {
    // Manually insert a ghost row to test the query filter
    db.prepare(
      `INSERT OR IGNORE INTO compaction_events
       (session_id, segment_index, trigger_type, pre_tokens,
        segment_message_count, segment_turn_count, segment_duration_sec,
        cumulative_input_tokens, cumulative_output_tokens,
        cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(TEST_SESSION_GHOST, 99, 'auto', 80000, 0, 0, 10, 0, 0, 0, 0);

    const { compactions } = contextEfficiencyDb.getSegments(TEST_SESSION_GHOST);
    expect(compactions).toHaveLength(0);
  });
});
