/**
 * Regression test: turn/segment index resume from DB after restart.
 *
 * After server restart the in-memory sessionSegmentState Map is lost.
 * getOrCreateState() must resume turnIndex/segmentIndex from DB max values
 * to avoid UNIQUE constraint failures on turn_metrics(session_id, turn_index).
 *
 * NOTE: This test runs in the jest worker process, which uses the worker's own
 * DB connection (server/database/auth.db). We create the required tables in
 * beforeAll since migrations don't run in the worker. All seeding, function
 * calls, and assertions use the same in-process DB instance.
 */

import { db } from '@server/database/connection';
import { contextEfficiencyDb } from '@server/database/context-efficiency';
import {
  recordTurnComplete,
  onCompactionStart,
  onCompactionEnd,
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

// ── Seed helpers (insert into the worker's db directly) ──────────────────

const TEST_SESSION = 'test-resume-idx-001';
const YESTERDAY = new Date(Date.now() - 86400000).toISOString();

function seedTurnMetric(overrides: Record<string, unknown> = {}): void {
  const defaults = {
    session_id: TEST_SESSION,
    segment_index: 0,
    turn_index: 0,
    timestamp: YESTERDAY,
    input_tokens: 100,
    output_tokens: 500,
    cache_read_tokens: 40000,
    cache_creation_tokens: 1000,
    tool_call_count: 2,
    has_file_read: 0,
    has_agent_call: 0,
  };
  const row = { ...defaults, ...overrides };
  db.prepare(
    `INSERT OR IGNORE INTO turn_metrics
     (session_id, segment_index, turn_index, timestamp,
      input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
      tool_call_count, has_file_read, has_agent_call)
     VALUES (@session_id, @segment_index, @turn_index, @timestamp,
      @input_tokens, @output_tokens, @cache_read_tokens, @cache_creation_tokens,
      @tool_call_count, @has_file_read, @has_agent_call)`
  ).run(row);
}

function seedCompactionEvent(overrides: Record<string, unknown> = {}): void {
  const defaults = {
    session_id: TEST_SESSION,
    segment_index: 0,
    timestamp: YESTERDAY,
    trigger_type: 'auto',
    pre_tokens: 80000,
    segment_message_count: 10,
    segment_turn_count: 5,
    segment_duration_sec: 300,
    cumulative_input_tokens: 100,
    cumulative_output_tokens: 5000,
    cumulative_cache_read_tokens: 60000,
    cumulative_cache_creation_tokens: 2000,
  };
  const row = { ...defaults, ...overrides };
  db.prepare(
    `INSERT OR IGNORE INTO compaction_events
     (session_id, segment_index, timestamp, trigger_type, pre_tokens,
      segment_message_count, segment_turn_count, segment_duration_sec,
      cumulative_input_tokens, cumulative_output_tokens,
      cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
     VALUES (@session_id, @segment_index, @timestamp, @trigger_type, @pre_tokens,
      @segment_message_count, @segment_turn_count, @segment_duration_sec,
      @cumulative_input_tokens, @cumulative_output_tokens,
      @cumulative_cache_read_tokens, @cumulative_cache_creation_tokens)`
  ).run(row);
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('Context tracking: resume indices from DB after restart', () => {
  beforeAll(() => {
    ensureTablesExist();
  });

  afterAll(() => {
    // Clean up all seeded data
    db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
    db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
    cleanupSession(TEST_SESSION);
  });

  // ── getSessionMaxIndices direct tests ──

  describe('getSessionMaxIndices()', () => {
    afterAll(() => {
      db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
      db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
    });

    it('should return max indices from seeded data', () => {
      // Seed turn_metrics with turn_index 0, 1, 2
      seedTurnMetric({ turn_index: 0 });
      seedTurnMetric({ turn_index: 1 });
      seedTurnMetric({ turn_index: 2 });

      // Seed compaction_events with segment_index 0, 1
      seedCompactionEvent({ segment_index: 0 });
      seedCompactionEvent({ segment_index: 1 });

      const result = contextEfficiencyDb.getSessionMaxIndices(TEST_SESSION);
      expect(result).toEqual({ maxTurnIndex: 2, maxSegmentIndex: 1 });
    });

    it('should return { -1, -1 } for nonexistent session', () => {
      const result = contextEfficiencyDb.getSessionMaxIndices('nonexistent-session-xyz');
      expect(result).toEqual({ maxTurnIndex: -1, maxSegmentIndex: -1 });
    });
  });

  // ── Turn index resume via recordTurnComplete ──

  describe('Turn index resume via recordTurnComplete()', () => {
    beforeAll(() => {
      // Clean slate for this describe block
      db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
      db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
      cleanupSession(TEST_SESSION);

      // Seed turn_metrics with turn_index 0..4 (simulating prior runtime data)
      for (let i = 0; i < 5; i++) {
        seedTurnMetric({ turn_index: i, segment_index: 0 });
      }
    });

    afterAll(() => {
      db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
      cleanupSession(TEST_SESSION);
    });

    it('should resume turn_index from 5 (not 0) after simulated restart', () => {
      // recordTurnComplete calls getOrCreateState internally, which should
      // query DB and find maxTurnIndex=4, then start at 5
      recordTurnComplete(TEST_SESSION, {
        inputTokens: 200,
        outputTokens: 800,
        cacheReadTokens: 30000,
        cacheCreationTokens: 500,
      });

      // Query DB directly to verify the new row
      const rows = db
        .prepare(
          'SELECT turn_index FROM turn_metrics WHERE session_id = ? ORDER BY turn_index DESC LIMIT 1'
        )
        .all(TEST_SESSION) as { turn_index: number }[];

      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].turn_index).toBe(5);
    });
  });

  // ── Segment index resume via onCompactionStart/End ──

  describe('Segment index resume via compaction lifecycle', () => {
    beforeAll(() => {
      // Clean slate
      db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
      db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
      cleanupSession(TEST_SESSION);

      // Seed compaction_events with segment_index 0, 1 (simulating prior compactions)
      seedCompactionEvent({ segment_index: 0 });
      seedCompactionEvent({ segment_index: 1 });
    });

    afterAll(() => {
      db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
      cleanupSession(TEST_SESSION);
    });

    it('should resume segment_index from 2 (not 0) after simulated restart', () => {
      // Record a turn so the segment has non-zero counts (required by empty-event guard)
      recordTurnComplete(TEST_SESSION, {
        inputTokens: 200,
        outputTokens: 800,
        cacheReadTokens: 30000,
        cacheCreationTokens: 500,
      });

      // onCompactionStart calls getOrCreateState → finds maxSegmentIndex=1 → starts at 2
      onCompactionStart(TEST_SESSION, {
        inputTokens: 10000,
        outputTokens: 5000,
        cacheReadTokens: 80000,
        cacheCreationTokens: 3000,
      });

      // Complete the compaction — this writes the compaction_events row
      onCompactionEnd(TEST_SESSION, 90000);

      // Verify the new row has segment_index = 2
      const rows = db
        .prepare(
          'SELECT segment_index FROM compaction_events WHERE session_id = ? ORDER BY segment_index DESC LIMIT 1'
        )
        .all(TEST_SESSION) as { segment_index: number }[];

      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].segment_index).toBe(2);
    });
  });
});
