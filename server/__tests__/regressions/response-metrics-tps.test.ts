/**
 * Regression test: TPS calculation and aggregation hardening.
 *
 * Verifies:
 * 1. computeTps respects the 1000ms stream duration threshold
 * 2. computeTps does not artificially clamp values (preserves bug visibility)
 * 3. getSummary returns median TPS (not AVG) and excludes outliers
 * 4. getTimeline returns trimmed mean for TPS
 * 5. getCumulativeTokens returns correct sums for DB fallback
 */

import { computeTps } from '@server/claude-sdk/message-loop';
import { db } from '@server/database/connection';
import { responseMetricsDb } from '@server/database/response-metrics';

// ── Ensure response_metrics table exists ──────────────
function ensureTableExists(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS response_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      model TEXT NOT NULL,
      ttft_ms REAL NOT NULL,
      tps REAL NOT NULL,
      total_latency_ms REAL NOT NULL,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_response_metrics_session
      ON response_metrics(session_id);
    CREATE INDEX IF NOT EXISTS idx_response_metrics_created
      ON response_metrics(created_at);
  `);
}

beforeAll(() => {
  ensureTableExists();
});

afterEach(() => {
  // Clean up test data
  db.prepare("DELETE FROM response_metrics WHERE session_id LIKE 'test-tps-%'").run();
});

// ════════════════════════════════════════════════════════
// computeTps unit tests
// ════════════════════════════════════════════════════════

describe('computeTps', () => {
  it('returns 0 when outputTokens is 0', () => {
    expect(computeTps(0, 5000, 10000)).toBe(0);
  });

  it('returns 0 when outputTokens is negative', () => {
    expect(computeTps(-10, 5000, 10000)).toBe(0);
  });

  it('uses streamDuration when >= 1000ms', () => {
    // 100 tokens in 2000ms = 50 tok/s
    expect(computeTps(100, 2000, 10000)).toBe(50);
  });

  it('falls back to totalLatency when streamDuration < 1000ms', () => {
    // Stream duration 500ms < 1000ms threshold, so uses totalLatency 5000ms
    // 100 tokens / 5s = 20 tok/s
    expect(computeTps(100, 500, 5000)).toBe(20);
  });

  it('falls back to totalLatency when streamDuration is 0', () => {
    // 200 tokens / 4s = 50 tok/s
    expect(computeTps(200, 0, 4000)).toBe(50);
  });

  it('does not clamp high TPS (allows bug visibility)', () => {
    // 10000 tokens in 1000ms = 10000 tok/s — no artificial ceiling
    expect(computeTps(10000, 1000, 1000)).toBe(10000);
  });

  it('computes correctly for moderate throughput', () => {
    // 1000 tokens in 1000ms = 1000 tok/s
    expect(computeTps(1000, 1000, 1000)).toBe(1000);
  });

  it('returns 0 when totalLatency is 0 and streamDuration < threshold', () => {
    expect(computeTps(100, 50, 0)).toBe(0);
  });

  it('correctly handles the threshold boundary (exactly 1000ms)', () => {
    // Exactly 1000ms should use streamDuration
    // 500 tokens / 1s = 500 tok/s
    expect(computeTps(500, 1000, 10000)).toBe(500);
  });

  it('correctly handles just below threshold (999ms)', () => {
    // 999ms < 1000ms → falls back to totalLatency
    // 500 tokens / 10s = 50 tok/s
    expect(computeTps(500, 999, 10000)).toBe(50);
  });
});

// ════════════════════════════════════════════════════════
// getCumulativeTokens integration tests
// ════════════════════════════════════════════════════════

describe('responseMetricsDb.getCumulativeTokens', () => {
  it('returns zeros for unknown session', () => {
    const result = responseMetricsDb.getCumulativeTokens('test-tps-nonexistent');
    expect(result).toEqual({ outputTokens: 0, inputTokens: 0 });
  });

  it('returns sum of all recorded deltas for a session', () => {
    responseMetricsDb.record({
      sessionId: 'test-tps-cumulative',
      model: 'claude-sonnet-4-6',
      ttftMs: 100,
      tps: 50,
      totalLatencyMs: 2000,
      outputTokens: 100,
      inputTokens: 500,
    });
    responseMetricsDb.record({
      sessionId: 'test-tps-cumulative',
      model: 'claude-sonnet-4-6',
      ttftMs: 120,
      tps: 60,
      totalLatencyMs: 1800,
      outputTokens: 150,
      inputTokens: 600,
    });

    const result = responseMetricsDb.getCumulativeTokens('test-tps-cumulative');
    expect(result.outputTokens).toBe(250); // 100 + 150
    expect(result.inputTokens).toBe(1100); // 500 + 600
  });
});

// ════════════════════════════════════════════════════════
// getSummary median TPS tests
// ════════════════════════════════════════════════════════

describe('responseMetricsDb.getSummary median TPS', () => {
  it('returns median TPS excluding outliers', () => {
    const sessionId = 'test-tps-median';
    // Insert data: TPS values [10, 20, 30, 40, 50] → median = 30
    // Plus one outlier at 50000 (should be excluded by tps <= 2000 filter)
    const values = [10, 20, 30, 40, 50, 50000];
    for (const tps of values) {
      responseMetricsDb.record({
        sessionId,
        model: 'claude-sonnet-4-6',
        ttftMs: 100,
        tps,
        totalLatencyMs: 2000,
        outputTokens: 100,
        inputTokens: 500,
      });
    }

    const summary = responseMetricsDb.getSummary({ sessionId });
    // Only valid TPS values: [10, 20, 30, 40, 50] → median index = floor(5/2) = 2 → value 30
    expect(summary.avgTps).toBe(30);
    expect(summary.totalQueries).toBe(6); // All counted
  });

  it('returns 0 when all TPS values are outliers', () => {
    const sessionId = 'test-tps-all-outliers';
    responseMetricsDb.record({
      sessionId,
      model: 'claude-sonnet-4-6',
      ttftMs: 100,
      tps: 50000,
      totalLatencyMs: 2000,
      outputTokens: 100,
      inputTokens: 500,
    });

    const summary = responseMetricsDb.getSummary({ sessionId });
    expect(summary.avgTps).toBe(0);
  });

  it('excludes tps=0 from median calculation', () => {
    const sessionId = 'test-tps-with-zeros';
    // TPS values: [0, 0, 0, 100, 200] → filtered to [100, 200], median = 100 or 200
    for (const tps of [0, 0, 0, 100, 200]) {
      responseMetricsDb.record({
        sessionId,
        model: 'claude-sonnet-4-6',
        ttftMs: 100,
        tps,
        totalLatencyMs: 2000,
        outputTokens: 100,
        inputTokens: 500,
      });
    }

    const summary = responseMetricsDb.getSummary({ sessionId });
    // Filtered to [100, 200], count=2, medianOffset=floor(2/2)=1 → value 200
    expect(summary.avgTps).toBe(200);
  });
});

// ════════════════════════════════════════════════════════
// getTimeline trimmed mean tests
// ════════════════════════════════════════════════════════

describe('responseMetricsDb.getTimeline trimmed mean', () => {
  it('excludes outliers from timeline TPS average', () => {
    const sessionId = 'test-tps-timeline';
    // Insert all on same day with varying TPS
    const tpsValues = [50, 60, 70, 80, 90, 99999];
    for (const tps of tpsValues) {
      responseMetricsDb.record({
        sessionId,
        model: 'claude-sonnet-4-6',
        ttftMs: 100,
        tps,
        totalLatencyMs: 2000,
        outputTokens: 100,
        inputTokens: 500,
      });
    }

    const timeline = responseMetricsDb.getTimeline({ sessionId });
    expect(timeline.length).toBe(1);
    // Trimmed mean of [50, 60, 70, 80, 90] (99999 excluded) = 70
    expect(timeline[0].avgTps).toBe(70);
    // Count includes all rows
    expect(timeline[0].count).toBe(6);
  });
});
