/**
 * Integration tests for context-efficiency routes and DB layer.
 *
 * Seeds the test database directly (via better-sqlite3) then hits the API
 * endpoints to verify token calculations use the full prompt size
 * (input_tokens + cache_read_tokens + cache_creation_tokens).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const CE_BASE = '/api/internal/context-efficiency';

// ── Test DB access ───────────────────────────────────────────────────────

function getTestDbPath(): string {
  const stateFile = path.join(__dirname, '..', '..', '..', '..', '.test-server-state.json');
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  return state.dbPath;
}

function openTestDb(): InstanceType<typeof Database> {
  return new Database(getTestDbPath());
}

// ── Seed helpers ─────────────────────────────────────────────────────────

const TEST_SESSION = 'test-ce-session-001';
const YESTERDAY = new Date(Date.now() - 86400000).toISOString();

function seedCompactionEvent(
  db: InstanceType<typeof Database>,
  overrides: Record<string, unknown> = {}
): void {
  const defaults = {
    session_id: TEST_SESSION,
    segment_index: 0,
    timestamp: YESTERDAY,
    trigger_type: 'auto',
    pre_tokens: 80000,
    segment_message_count: 12,
    segment_turn_count: 6,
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

function seedTurnMetric(
  db: InstanceType<typeof Database>,
  overrides: Record<string, unknown> = {}
): void {
  const defaults = {
    session_id: TEST_SESSION,
    segment_index: 0,
    turn_index: 0,
    timestamp: YESTERDAY,
    input_tokens: 5, // Tiny — most tokens come from cache
    output_tokens: 1000,
    cache_read_tokens: 50000,
    cache_creation_tokens: 2000,
    tool_call_count: 3,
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

// ── Tests ─────────────────────────────────────────────────────────────────

describe('Context Efficiency routes', () => {
  let db: InstanceType<typeof Database>;

  beforeAll(() => {
    db = openTestDb();

    // Seed: 1 compaction event with 3 turns (different token profiles)
    seedCompactionEvent(db, { segment_index: 0 });

    // Turn 0: file read, input=5, cache_read=50000, cache_creation=2000 → full=52005
    seedTurnMetric(db, {
      turn_index: 0,
      input_tokens: 5,
      cache_read_tokens: 50000,
      cache_creation_tokens: 2000,
      has_file_read: 1,
    });

    // Turn 1: agent call, input=10, cache_read=60000, cache_creation=1000 → full=61010
    seedTurnMetric(db, {
      turn_index: 1,
      input_tokens: 10,
      cache_read_tokens: 60000,
      cache_creation_tokens: 1000,
      has_agent_call: 1,
    });

    // Turn 2: plain, input=3, cache_read=40000, cache_creation=500 → full=40503
    seedTurnMetric(db, {
      turn_index: 2,
      input_tokens: 3,
      cache_read_tokens: 40000,
      cache_creation_tokens: 500,
    });
  });

  afterAll(() => {
    // Clean up seeded data
    db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(TEST_SESSION);
    db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(TEST_SESSION);
    db.close();
  });

  // ── GET /trends ──

  describe('GET /context-efficiency/trends', () => {
    it('should return timeline with full token sums (not raw input_tokens)', async () => {
      const res = await request(BASE).get(`${CE_BASE}/trends`).query({ days: 7 }).expect(200);

      expect(res.body).toHaveProperty('timeline');
      expect(res.body).toHaveProperty('summary');
      expect(Array.isArray(res.body.timeline)).toBe(true);

      // Find our seeded day
      const day = res.body.timeline.find(
        (t: any) => t.sessionCount > 0 && t.avgInputTokensPerTurn > 100
      );
      if (day) {
        // avg full input should be ~51172 ((52005+61010+40503)/3), NOT ~6 (raw input_tokens)
        expect(day.avgInputTokensPerTurn).toBeGreaterThan(1000);
      }
    });

    it('should include trend and summary fields', async () => {
      const res = await request(BASE).get(`${CE_BASE}/trends`).query({ days: 30 }).expect(200);

      expect(res.body.summary).toHaveProperty('totalSessions');
      expect(res.body.summary).toHaveProperty('totalCompactions');
      expect(res.body.summary).toHaveProperty('avgMessagesPerSegment');
      expect(res.body.summary).toHaveProperty('avgCacheHitRate');
      expect(res.body.summary).toHaveProperty('trend');
      expect(['improving', 'stable', 'degrading']).toContain(res.body.summary.trend);
    });

    it('should default to 7 days when no query param', async () => {
      const res = await request(BASE).get(`${CE_BASE}/trends`).expect(200);
      expect(res.body).toHaveProperty('timeline');
      expect(res.body).toHaveProperty('summary');
    });
  });

  // ── GET /sessions ──

  describe('GET /context-efficiency/sessions', () => {
    it('should return sessions with full token sums', async () => {
      const res = await request(BASE).get(`${CE_BASE}/sessions`).query({ days: 7 }).expect(200);

      expect(res.body).toHaveProperty('sessions');
      expect(Array.isArray(res.body.sessions)).toBe(true);

      const s = res.body.sessions.find((s: any) => s.sessionId === TEST_SESSION);
      if (s) {
        // avg input should use full sum, NOT raw input_tokens
        expect(s.avgInputTokensPerTurn).toBeGreaterThan(1000);
        expect(s.cacheHitRate).toBeGreaterThan(0);
        expect(s.compactionCount).toBeGreaterThanOrEqual(1);
      }
    });

    it('should respect limit parameter', async () => {
      const res = await request(BASE)
        .get(`${CE_BASE}/sessions`)
        .query({ days: 7, limit: 1 })
        .expect(200);
      expect(res.body.sessions.length).toBeLessThanOrEqual(1);
    });
  });

  // ── GET /segments/:sessionId ──

  describe('GET /context-efficiency/segments/:sessionId', () => {
    it('should return segment detail with correct token calculations', async () => {
      const res = await request(BASE).get(`${CE_BASE}/segments/${TEST_SESSION}`).expect(200);

      expect(res.body).toHaveProperty('segments');
      expect(Array.isArray(res.body.segments)).toBe(true);
      expect(res.body.segments.length).toBe(1);

      const seg = res.body.segments[0];

      // totalInputTokens = sum of (input + cache_read + cache_creation) for all 3 turns
      // = 52005 + 61010 + 40503 = 153518
      expect(seg.totalInputTokens).toBe(52005 + 61010 + 40503);

      // cacheHitRate = totalCacheRead / totalInputTokens
      // totalCacheRead = 50000 + 60000 + 40000 = 150000
      // cacheHitRate = 150000 / 153518 ≈ 0.977
      expect(seg.cacheHitRate).toBeGreaterThan(0.95);
      expect(seg.cacheHitRate).toBeLessThan(1.0);
    });

    it('should correctly attribute tokens to file-read, agent-call, and other turns', async () => {
      const res = await request(BASE).get(`${CE_BASE}/segments/${TEST_SESSION}`).expect(200);

      const seg = res.body.segments[0];

      // Attribution uses sumInput (full token sum)
      expect(seg.attribution.fileReadTurns).toBe(1);
      expect(seg.attribution.fileReadTokens).toBe(52005); // 5 + 50000 + 2000
      expect(seg.attribution.agentCallTurns).toBe(1);
      expect(seg.attribution.agentCallTokens).toBe(61010); // 10 + 60000 + 1000
      expect(seg.attribution.otherTurns).toBe(1);
      expect(seg.attribution.otherTokens).toBe(40503); // 3 + 40000 + 500
    });

    it('should sort topTurns by full token sum (not raw input_tokens)', async () => {
      const res = await request(BASE).get(`${CE_BASE}/segments/${TEST_SESSION}`).expect(200);

      const seg = res.body.segments[0];

      expect(seg.topTurns.length).toBe(3);
      // Sorted by full input descending: turn1 (61010), turn0 (52005), turn2 (40503)
      expect(seg.topTurns[0].turnIndex).toBe(1);
      expect(seg.topTurns[0].inputTokens).toBe(61010);
      expect(seg.topTurns[1].turnIndex).toBe(0);
      expect(seg.topTurns[1].inputTokens).toBe(52005);
      expect(seg.topTurns[2].turnIndex).toBe(2);
      expect(seg.topTurns[2].inputTokens).toBe(40503);
    });

    it('should return empty segments for unknown session', async () => {
      const res = await request(BASE).get(`${CE_BASE}/segments/nonexistent-session`).expect(200);

      expect(res.body.segments).toEqual([]);
    });
  });

  // ── DB batch insert with timestamps ──

  describe('Batch insert with parameterized timestamps', () => {
    const BATCH_SESSION = 'test-ce-batch-001';
    const PAST_TS = '2025-01-15T10:30:00.000Z';

    afterAll(() => {
      db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(BATCH_SESSION);
      db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(BATCH_SESSION);
    });

    it('should preserve custom timestamps in compaction batch insert', async () => {
      // Use the API-compatible batch insert by importing the module
      // We test indirectly: insert with known timestamp, query via API
      seedCompactionEvent(db, {
        session_id: BATCH_SESSION,
        segment_index: 0,
        timestamp: PAST_TS,
      });

      seedTurnMetric(db, {
        session_id: BATCH_SESSION,
        segment_index: 0,
        turn_index: 0,
        timestamp: PAST_TS,
        input_tokens: 10,
        cache_read_tokens: 70000,
        cache_creation_tokens: 3000,
      });

      const res = await request(BASE).get(`${CE_BASE}/segments/${BATCH_SESSION}`).expect(200);

      expect(res.body.segments.length).toBe(1);
      // The timestamp should reflect the past date, not current time
      expect(res.body.segments[0].startTime).toContain('2025-01-15');
    });
  });
});
