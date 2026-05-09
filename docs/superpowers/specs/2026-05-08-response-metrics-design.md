# Response Metrics — Model Speed Observability

## Summary

Add response speed metrics (TTFT, TPS, total latency) to Claude Code UI with:

- Per-message inline display (next to timestamp)
- Global trend chart in the debug panel (new "Performance" tab)
- Two-layer DB storage (per-request + daily aggregation)

## Motivation

Users need visibility into model response performance to:

- Know how long they waited for first output (TTFT)
- Understand output throughput (TPS)
- Detect API degradation trends over time
- Compare performance across models

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  message-loop.ts (timing capture)                       │
│  queryStartTime → firstTokenTime → completedTime        │
│  Calculate: TTFT, TPS, totalLatency                     │
└───────────────────┬─────────────────────────────────────┘
                    │
         ┌──────────┴──────────┐
         ▼                     ▼
┌─────────────────┐   ┌────────────────────┐
│ WebSocket event │   │ DB persistence     │
│ claude-complete │   │ response_metrics   │
│ + metrics field │   │ + daily aggregate  │
└────────┬────────┘   └────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────┐
│ Frontend                                    │
│ • MessageTimestamp: "1.2s · 42 tps"         │
│ • PerformanceTab: TTFT/TPS trend charts     │
└─────────────────────────────────────────────┘
```

## Backend

### Timing Capture

Location: `server/claude-sdk/message-loop.ts` — `runPersistentMessageLoop`

1. Record `queryStartTime = Date.now()` at loop entry
2. Record `firstTokenTime` on first `assistant` type message (first non-metadata content)
3. On `result` message arrival, calculate metrics and:
   - Attach to the `claude-complete` WebSocket event
   - Persist to database

```typescript
interface ResponseMetrics {
  ttftMs: number | null; // firstTokenTime - queryStartTime
  totalLatencyMs: number; // completedTime - queryStartTime
  outputTokens: number; // from result message modelUsage
  tps: number | null; // outputTokens / streaming_duration_seconds
}
```

**TPS calculation**: `outputTokens / ((completedTime - firstTokenTime) / 1000)`. Uses the streaming window (first token to completion), not total latency, for accurate throughput measurement.

### WebSocket Event Enhancement

Modify the `claude-complete` event to include metrics:

```typescript
ws.send({
  type: 'claude-complete',
  sessionId,
  exitCode: 0,
  isNewSession: boolean,
  metrics: {
    ttftMs: number | null,
    totalLatencyMs: number,
    tps: number | null,
    outputTokens: number,
  },
});
```

### Edge Cases

| Scenario                         | Handling                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| User aborts (no `result`)        | No metrics recorded — incomplete data discarded                                         |
| No assistant message (pure tool) | `ttftMs = null`, `tps = null` — only `totalLatencyMs` recorded                          |
| Subagent messages                | Only record for top-level (where `parent_tool_use_id` is absent on first assistant msg) |
| Server restart mid-request       | In-flight timing lost — acceptable, already-persisted data unaffected                   |
| Very short responses (<5 tokens) | TPS may be noisy — still record, frontend can filter                                    |

## Database

### Table: `response_metrics` (per-request)

```sql
CREATE TABLE IF NOT EXISTS response_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_session_id TEXT NOT NULL,
  model TEXT,
  ttft_ms INTEGER,
  total_latency_ms INTEGER NOT NULL,
  output_tokens INTEGER,
  tps REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_response_metrics_session ON response_metrics(app_session_id);
CREATE INDEX idx_response_metrics_date ON response_metrics(created_at);
```

### Table: `response_metrics_daily` (aggregated)

```sql
CREATE TABLE IF NOT EXISTS response_metrics_daily (
  date TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'unknown',
  request_count INTEGER NOT NULL DEFAULT 0,
  avg_ttft_ms REAL,
  p95_ttft_ms INTEGER,
  avg_tps REAL,
  avg_latency_ms REAL,
  PRIMARY KEY (date, model)
);
```

### Aggregation Strategy

On each insert into `response_metrics`, also UPSERT into `response_metrics_daily`:

- Incrementally update averages using running-mean formula: `new_avg = old_avg + (value - old_avg) / new_count`
- P95 approximation: maintain via periodic recalculation from `response_metrics` (or use a simple "max of recent N" heuristic for low-volume days)

**Simpler P95 approach**: Since SQLite supports window functions, the API endpoint can compute P95 at query time from `response_metrics` rows for the requested date range. The `response_metrics_daily` table stores only averages; P95 is computed on-demand. This avoids complex incremental P95 logic.

### Data Module

New file: `server/database/response-metrics.ts`

Exports:

- `insertResponseMetric(metric: ResponseMetricRow): void`
- `getResponseMetricsHistory(query: { from?: string; to?: string }): ResponseMetricsTimeline`
- `getSessionMetrics(appSessionId: string): ResponseMetricRow[]`

## Frontend

### A. Message-Level Display

**Location**: `src/features/chat/components/MessageTimestamp.tsx`

For assistant messages that have metrics data, display inline:

```
2:34 PM · 1.2s · 42 tps
```

- `1.2s` = TTFT (time user waited for first output)
- `42 tps` = output speed

Format rules:

- TTFT < 1000ms → show as "890ms"
- TTFT >= 1000ms → show as "1.2s", "3.4s"
- TPS rounded to integer
- If `ttftMs` is null → don't show TTFT
- If `tps` is null → don't show TPS

**Data flow**: `claude-complete` WebSocket event → store metrics in message state → `MessageTimestamp` reads from message.

### B. Performance Tab (Debug Panel)

**Location**: New file `src/components/debug/PerformanceTab.tsx`

Register in `MemoryDebugWindow` as a new tab alongside "costs".

**Components**:

1. **Summary cards** (top row):
   - Today's avg TTFT
   - Today's avg TPS
   - Today's request count

2. **TTFT Trend Chart**:
   - X-axis: dates
   - Y-axis: milliseconds
   - Lines: avg TTFT (+ optional P95 as dotted line)
   - Time range selector: today / 7d / 30d (reuse CostsTab pattern)

3. **TPS Trend Chart**:
   - X-axis: dates
   - Y-axis: tokens/sec
   - Line: avg TPS

4. **Model breakdown** (optional, if multiple models used):
   - Stacked or multi-line chart showing per-model trends

**Styling**: Match existing `CostTrendChart` patterns (same chart library, same color scheme).

## API Endpoints

### `GET /api/internal/response-metrics/history`

Query params: `from`, `to` (YYYY-MM-DD)

Response:

```typescript
interface ResponseMetricsHistoryResult {
  from?: string;
  to: string;
  totalRequests: number;
  avgTtftMs: number | null;
  avgTps: number | null;
  avgLatencyMs: number;
  timeline: {
    date: string;
    requestCount: number;
    avgTtftMs: number | null;
    p95TtftMs: number | null;
    avgTps: number | null;
    avgLatencyMs: number;
  }[];
  byModel: Record<
    string,
    {
      requestCount: number;
      avgTtftMs: number | null;
      avgTps: number | null;
    }
  >;
}
```

### `GET /api/internal/response-metrics/session/:appSessionId`

Returns per-request metrics for a specific session (for future drill-down).

## Non-Goals

- Real-time streaming TPS indicator (SDK doesn't expose per-chunk events)
- Per-session trend charts (can add later using existing `response_metrics` table)
- Network latency measurement (we measure server-side only)
- Alerting on degradation (out of scope)

## Implementation Order

1. DB schema + data module (`response-metrics.ts`)
2. Backend timing capture in `message-loop.ts`
3. WebSocket event enhancement (`claude-complete` + metrics)
4. API endpoint for history
5. Frontend: message-level metrics display
6. Frontend: PerformanceTab in debug panel
