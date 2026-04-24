# Context Efficiency Observability Design

**Date**: 2026-04-24
**Status**: Draft
**Approach**: Hybrid (Compaction events + per-turn metrics)

## Problem

Context compaction frequency has been increasing, reducing the amount of useful work completed per compaction cycle. There is no observability into why this is happening — no persistent tracking of compaction events, no per-turn token breakdown, and no trend analysis across sessions.

## Goals

1. Capture compaction events and per-turn token metrics persistently
2. Provide cross-session historical trend analysis (not just current session)
3. Enable deep attribution: identify which types of turns consume the most context
4. Surface degradation signals with actionable diagnostics
5. Integrate into the existing Debug panel as a new "上下文" (Context) tab

## Non-Goals

- Real-time context utilization bar for the current session (future work)
- Modifying Claude SDK behavior or compaction thresholds
- Per-tool-call token breakdown (too granular; we use `has_file_read` / `has_agent_call` flags instead)

---

## 1. Data Model

### 1.1 `compaction_events` Table

One row per compaction event. Written when a `compact_boundary` is detected.

| Column                             | Type          | Description                                                      |
| ---------------------------------- | ------------- | ---------------------------------------------------------------- |
| `id`                               | INTEGER PK    | Auto-increment                                                   |
| `session_id`                       | TEXT NOT NULL | app_session_id                                                   |
| `segment_index`                    | INTEGER       | Nth compaction within this session (starts at 1)                 |
| `timestamp`                        | DATETIME      | When compaction occurred                                         |
| `trigger`                          | TEXT          | `'auto'` or `'manual'`                                           |
| `pre_tokens`                       | INTEGER       | Token count before compaction (from JSONL `preTokens`, nullable) |
| `segment_message_count`            | INTEGER       | Messages in the segment between this and the previous compaction |
| `segment_turn_count`               | INTEGER       | Assistant turns in the segment                                   |
| `segment_duration_sec`             | REAL          | Time span of the segment (seconds)                               |
| `cumulative_input_tokens`          | INTEGER       | Session cumulative input tokens at compaction time               |
| `cumulative_output_tokens`         | INTEGER       | Session cumulative output tokens at compaction time              |
| `cumulative_cache_read_tokens`     | INTEGER       | Session cumulative cache read tokens at compaction time          |
| `cumulative_cache_creation_tokens` | INTEGER       | Session cumulative cache creation tokens at compaction time      |

**Indexes**: `(session_id)`, `(timestamp)`

### 1.2 `turn_metrics` Table

One row per assistant turn completion.

| Column                  | Type              | Description                                                  |
| ----------------------- | ----------------- | ------------------------------------------------------------ |
| `id`                    | INTEGER PK        | Auto-increment                                               |
| `session_id`            | TEXT NOT NULL     | app_session_id                                               |
| `segment_index`         | INTEGER           | Which compaction segment (0 = initial, pre-first-compaction) |
| `turn_index`            | INTEGER           | Global turn number within session                            |
| `timestamp`             | DATETIME          | Turn completion time                                         |
| `input_tokens`          | INTEGER           | This turn's input tokens                                     |
| `output_tokens`         | INTEGER           | This turn's output tokens                                    |
| `cache_read_tokens`     | INTEGER           | This turn's cache read tokens                                |
| `cache_creation_tokens` | INTEGER           | This turn's cache creation tokens                            |
| `tool_call_count`       | INTEGER           | Number of tool calls in this turn                            |
| `has_file_read`         | INTEGER DEFAULT 0 | 1 if turn includes a file read operation                     |
| `has_agent_call`        | INTEGER DEFAULT 0 | 1 if turn includes an Agent sub-task                         |

**Indexes**: `(session_id, segment_index)`, `(session_id, turn_index)`

### 1.3 Segment-Level Aggregation

No separate table. Segment-level stats are computed by grouping `turn_metrics` on `(session_id, segment_index)`:

- Total input/output tokens per segment
- Top-3 token-consuming turns per segment
- File-read / agent-call turn ratio and token share

---

## 2. Data Collection Pipeline

### 2.1 Turn Completion Signal

**Capture point**: `server/ws/adapters/index.ts` — `toWsEventFromClaude()` function.

The SDK already emits `claude-response` events with `message.usage` objects. Currently these are only accumulated at the session level in `stream-handlers.ts`.

**Enhancement**:

1. Detect turn completion: SDK `result` event (`data.type === 'result'`) or assistant message with `stop_reason`
2. Extract `usage` from `message.usage`: `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`
3. Emit new WsEvent: `session.turn_complete` carrying usage + tool call metadata
4. Backend handler listens for `session.turn_complete` and writes to `turn_metrics`

**Tool call detection** (for `has_file_read`, `has_agent_call`):

- Track tool use names within the current turn in the adapter
- `has_file_read`: tool name matches `Read`, `Glob` result with file content, or similar file-reading tools
- `has_agent_call`: tool name is `Agent`

### 2.2 Compaction Event Enhancement

**Real-time path** (currently in `server/ws/adapters/index.ts`):

The adapter already detects `data.type === 'system' && data.subtype === 'status' && data.status === 'compacting'` and emits `session.compacting`.

Enhancement: two-phase capture.

**Phase 1 — compaction start**: when `isCompacting` becomes `true`, snapshot the current segment counters and cumulative tokens from `app_sessions` into a pending compaction record in memory.

**Phase 2 — compaction end**: when `isCompacting` becomes `false`:

1. Retrieve the pending compaction record from phase 1
2. Enrich with `preTokens` if available (the SDK may include `preTokens` in the status event or the subsequent `compact_boundary` JSONL entry; check both sources)
3. Write `compaction_events` row
4. Reset segment-level counters, increment `segment_index`

**Fallback for `preTokens`**: if the real-time `session.compacting` event does not carry `preTokens`, the backfill script (Section 6) will populate it from the JSONL `compact_boundary` entry. For real-time sessions, `pre_tokens` may be NULL until the JSONL is parsed — this is acceptable since the cumulative token snapshot provides equivalent information for trend analysis.

**JSONL replay path** (for `compact_boundary` entries in `messageConverter.ts`):

No change needed — JSONL replay is for UI rendering only. Persistent metrics come from the real-time path above.

### 2.3 Segment Index State Management

New file: `server/services/context-tracking.ts`

```typescript
interface SegmentState {
  segmentIndex: number; // incremented on each compaction
  turnIndex: number; // global turn counter
  segmentStartTime: number; // epoch ms
  segmentMessageCount: number;
  segmentTurnCount: number;
}

const sessionSegmentState = new Map<string, SegmentState>();
```

Lifecycle:

- **Session start**: `segmentIndex = 0, turnIndex = 0`
- **Turn complete**: `turnIndex++`, `segmentTurnCount++`
- **Compaction ends**: `segmentIndex++`, reset segment counters
- **Session end / archive**: delete Map entry

---

## 3. API Design

All endpoints in `server/routes/internal/context-efficiency.ts`, mounted at `/api/internal/context-efficiency/`.

### 3.1 `GET /trends?days=7`

Cross-session historical trends aggregated by day.

```typescript
interface TrendsResponse {
  timeline: {
    date: string;
    sessionCount: number;
    compactionCount: number;
    avgMessagesPerSegment: number;
    avgTurnsPerSegment: number;
    avgSegmentDurationSec: number;
    avgInputTokensPerTurn: number;
    avgOutputTokensPerTurn: number;
    cacheHitRate: number; // cache_read / (cache_read + input)
    avgPreTokens: number;
  }[];
  summary: {
    totalSessions: number;
    totalCompactions: number;
    avgMessagesPerSegment: number;
    avgCacheHitRate: number;
    trend: 'improving' | 'stable' | 'degrading';
    degradationSignals?: {
      metric: string;
      direction: 'up' | 'down';
      changePercent: number;
    }[];
  };
}
```

### 3.2 `GET /sessions?days=7&limit=20`

Per-session compaction overview, sorted by compaction frequency (most frequent first).

```typescript
interface SessionsResponse {
  sessions: {
    sessionId: string;
    projectPath: string;
    createdAt: string;
    compactionCount: number;
    totalTurns: number;
    avgMessagesPerSegment: number;
    avgInputTokensPerTurn: number;
    cacheHitRate: number;
    totalDurationSec: number;
  }[];
}
```

### 3.3 `GET /segments/:sessionId`

Segment-level attribution for a specific session.

```typescript
interface SegmentsResponse {
  segments: {
    segmentIndex: number;
    startTime: string;
    endTime: string;
    trigger: 'auto' | 'manual';
    preTokens: number | null;
    messageCount: number;
    turnCount: number;
    durationSec: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    cacheHitRate: number;
    attribution: {
      fileReadTurns: number;
      fileReadTokens: number;
      agentCallTurns: number;
      agentCallTokens: number;
      otherTurns: number;
      otherTokens: number;
    };
    topTurns: {
      turnIndex: number;
      inputTokens: number;
      outputTokens: number;
      hasFileRead: boolean;
      hasAgentCall: boolean;
      toolCallCount: number;
    }[]; // top 3 by input_tokens
  }[];
}
```

### 3.4 Frontend Hook

New hook: `src/hooks/useContextEfficiency.ts`

```typescript
function useContextEfficiency(
  days: number,
  enabled: boolean
): {
  trends: TrendsResponse | null;
  sessions: SessionsResponse | null;
  isLoading: boolean;
  error: string | null;
};
```

- Calls `/trends` and `/sessions` endpoints
- 60-second auto-refresh (same pattern as `useObservability`)
- Segment attribution loaded on demand (user clicks a session row)

---

## 4. Frontend UI — "上下文" Tab

### 4.1 Component Structure

New file: `src/components/debug/ContextTab.tsx`

Registered in `MemoryDebugWindow.tsx`:

- Add `'context'` to `TabId` union type
- Add to `TAB_IDS` array
- Add i18n label `debug.tabs.context`
- Render `<ContextTab />` in the tab switch

### 4.2 Layout (top to bottom)

**Row 1: Time Range Selector**

`[今天] [7天] [30天] [全部]` — same pattern as CostsTab.

**Row 2: Metric Cards (6 cards, 2 rows of 3)**

| Card            | Source                          | Negative Signal Color    |
| --------------- | ------------------------------- | ------------------------ |
| Msgs/Segment    | `summary.avgMessagesPerSegment` | Decrease = red           |
| Compactions/Day | `totalCompactions / days`       | Increase = red           |
| Cache Hit Rate  | `summary.avgCacheHitRate`       | Decrease = red           |
| Input/Turn      | avg from timeline               | Increase = red           |
| Output/Turn     | avg from timeline               | Neutral                  |
| Trend           | `summary.trend`                 | `degrading` = orange/red |

Each card shows the current value + percentage change vs previous period.

**Row 3: Trend Chart (dual Y-axis line chart)**

- Left Y-axis: messages/segment (primary efficiency metric)
- Right Y-axis: cache hit rate
- Additional line: input tokens/turn (dotted)
- X-axis: dates

Implementation: lightweight inline SVG chart (same approach as CostTrendChart / TokenTrendChart).

**Row 4: Diagnosis Panel (conditional)**

Rendered only when `summary.trend === 'degrading'`. Shows `degradationSignals` from the API:

```
⚠ 上下文效率近期下降，可能原因：
  • 平均每轮 input tokens 上升 22%
  • 文件读取占 segment token 的 43%
  • cache 命中率下降 5%
```

**Row 5: Session Table**

Sortable table from `/sessions` endpoint. Columns: session ID (truncated), compaction count, msgs/segment, input/turn, cache hit rate.

Click to expand → fetches `/segments/:sessionId` and renders segment attribution:

```
Segment #3: 8 turns, 12 messages
  文件读取: 4 turns (62% tokens)
  Agent调用: 1 turn (18% tokens)
  其他: 3 turns (20% tokens)
  Top turn: #47 — 38K input (file read)
```

### 4.3 i18n

All labels via `useTranslation('chat')` under `debug.context.*` namespace. Both Chinese and English.

---

## 5. Trend Judgment Algorithm

### 5.1 Core Algorithm

Primary metric: `avgMessagesPerSegment` — the most direct measure of "how much work gets done per compaction cycle".

```typescript
function computeTrend(timeline: DayMetric[]): 'improving' | 'stable' | 'degrading' {
  if (timeline.length < 4) return 'stable';

  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);

  const avgFirst = mean(firstHalf, 'avgMessagesPerSegment');
  const avgSecond = mean(secondHalf, 'avgMessagesPerSegment');

  if (avgFirst === 0) return 'stable';
  const changeRate = (avgSecond - avgFirst) / avgFirst;

  if (changeRate < -0.15) return 'degrading';
  if (changeRate > 0.15) return 'improving';
  return 'stable';
}
```

### 5.2 Degradation Signals

When `trend === 'degrading'`, compute additional signals by comparing the same two halves:

- `inputTokensPerTurn`: increase > 15% → signal
- `cacheHitRate`: decrease > 5 percentage points → signal
- `compactionsPerDay`: increase > 20% → signal

Returned in `summary.degradationSignals` array.

---

## 6. Historical Backfill

One-time script: `scripts/backfill-context-metrics.ts`

### 6.1 Logic

1. Enumerate all session JSONL files
2. Parse `compact_boundary` entries → insert into `compaction_events`
3. Parse assistant messages with `usage` object → insert into `turn_metrics`
4. Segment boundaries determined by `compact_boundary` timestamps
5. Idempotent: uses `INSERT OR IGNORE` on `(session_id, segment_index)` and `(session_id, turn_index)`

### 6.2 Limitations

- Historical JSONL may lack `preTokens` (older versions) → `pre_tokens` column will be NULL
- Historical JSONL may not have `usage` on all messages → missing turns are skipped
- Should run with dev server stopped (or rely on SQLite WAL mode for concurrent access)

---

## 7. Data Cleanup

- **Cascade delete**: when a session is archived or deleted, its `compaction_events` and `turn_metrics` rows are deleted (via explicit delete in the archive/delete flow, or `ON DELETE CASCADE` if foreign key is feasible)
- **No periodic purge**: these metrics are the foundation for historical trends; retention matches session retention
- **Query-time filtering**: API `days` parameter limits the time window per request

---

## 8. File Inventory

| File                                           | Action | Purpose                                                          |
| ---------------------------------------------- | ------ | ---------------------------------------------------------------- |
| `server/database/connection.ts`                | Modify | Add migration for 2 new tables                                   |
| `server/database/context-efficiency.ts`        | New    | DB access layer for compaction_events + turn_metrics             |
| `server/services/context-tracking.ts`          | New    | In-memory segment state management                               |
| `server/ws/adapters/index.ts`                  | Modify | Emit `session.turn_complete` event, enhance compaction detection |
| `server/routes/internal/context-efficiency.ts` | New    | 3 API endpoints                                                  |
| `server/index/api-routes.ts`                   | Modify | Register new route                                               |
| `src/hooks/useContextEfficiency.ts`            | New    | Frontend data hook                                               |
| `src/components/debug/ContextTab.tsx`          | New    | "上下文" tab component                                           |
| `src/components/debug/MemoryDebugWindow.tsx`   | Modify | Register new tab                                                 |
| `src/i18n/locales/en/chat.json`                | Modify | Add `debug.context.*` keys                                       |
| `src/i18n/locales/zh-CN/chat.json`             | Modify | Add `debug.context.*` keys                                       |
| `scripts/backfill-context-metrics.ts`          | New    | One-time historical backfill                                     |
