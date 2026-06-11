---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-metrics-trend-observability-design.md
---

# Metrics Trend & Lifecycle Observability Design

**Date**: 2026-04-14
**Branch**: feature/decentralized-memory
**Goal**: Add time-series trend charts and cleanup lifecycle visibility to the efficiency monitor tab.

---

## Motivation

The confidence decay model has been tuned. To observe its long-term effects, we need:

1. Daily snapshots of key metrics displayed as trend charts
2. Visibility into the daily cleanup job (countdown, last run result)

## Part 1: Data Layer — Snapshot Sampling

### New Table

```sql
CREATE TABLE IF NOT EXISTS knowledge_metrics_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_date TEXT NOT NULL,           -- 'YYYY-MM-DD'
  metric_key TEXT NOT NULL,             -- e.g. 'avg_confidence'
  value REAL NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX idx_kms_date_key
  ON knowledge_metrics_snapshots(snapshot_date, metric_key);
```

### Sampled Metrics (8 keys)

| metric_key         | Source                                    | Description             |
| ------------------ | ----------------------------------------- | ----------------------- |
| `avg_confidence`   | `AVG(confidence) WHERE status='active'`   | Core observation target |
| `active_count`     | `COUNT WHERE status='active'`             | Active entry count      |
| `deprecated_count` | `COUNT WHERE status='deprecated'`         | Deprecated count        |
| `stale_count`      | `COUNT WHERE last_used_at < now-30d`      | Stale/idle count        |
| `fts_hit_rate`     | Daily aggregate from knowledge_events     | FTS hit rate            |
| `empty_rate`       | Daily aggregate from knowledge_events     | Empty injection rate    |
| `total_entries`    | `COUNT WHERE status != 'deleted'`         | Total entries           |
| `citation_rate`    | Ratio of entries with injection_count > 0 | Citation rate           |

### Sampling Trigger

Called at the end of `KnowledgeLifecycleService.runCleanup()` after successful cleanup. Runs at most once per day (UNIQUE INDEX ensures idempotency via INSERT OR IGNORE).

### API

**`GET /api/internal/knowledge/metrics/history?days=30`**

Response:

```typescript
interface MetricsHistory {
  dates: string[]; // ['2026-04-01', '2026-04-02', ...]
  series: Record<string, number[]>; // { avg_confidence: [0.89, 0.88, ...], ... }
}
```

---

## Part 2: Cleanup Lifecycle Status

### Runtime State

Added to `KnowledgeLifecycleService`:

```typescript
interface CleanupStatus {
  lastRunAt: number | null; // epoch ms
  lastRunResult: 'success' | 'error' | null;
  lastRunStats: CleanupStats | null; // { decayed, deprecated, purged, ... }
  lastRunDurationMs: number | null;
  nextRunAt: number; // epoch ms — midnight timer target
  isRunning: boolean;
}
```

`nextRunAt` computed by `scheduleMidnight()` and stored in instance variable. Not persisted.

### API

**`GET /api/internal/knowledge/lifecycle/status`** — returns `CleanupStatus`.

### Frontend Display

Lifecycle status bar at the top of the efficiency tab:

```
下次衰减  02:34:17  |  上次运行  2026-04-14 00:00  成功  耗时 120ms  衰减3 废弃1
```

- Countdown uses `setInterval(1000)` locally, no polling
- Fetched once on mount via `/lifecycle/status`
- If `isRunning === true`, show spinner + "正在运行…"
- No separate "run logs" panel — cleanup is synchronous SQLite (<200ms), `lastRunStats` suffices

---

## Part 3: Frontend — SVG Sparkline Trends

### `<Sparkline>` Component

```typescript
interface SparklineProps {
  data: number[];
  labels?: string[]; // x-axis date labels, shown on hover
  width?: number; // default 200
  height?: number; // default 40
  color?: string; // line color, default currentColor
  fillOpacity?: number; // area fill opacity, default 0.1
  showDots?: boolean; // show data points, default false
  showLastValue?: boolean; // display current value at tail, default true
  formatValue?: (v: number) => string;
}
```

Pure SVG `<polyline>` + optional `<polygon>` area fill. On hover, highlight nearest data point via CSS `:hover` and display value.

### Layout

New "趋势" section below existing injection metrics cards:

```
┌─────────────────────────────────────────────────┐
│ 趋势  [7天] [30天]              ← reuses existing time selector
├────────────────┬────────────────┬────────────────┤
│ 平均置信度     │ 活跃条目       │ 闲置条目       │
│ ~~~sparkline~~ │ ~~~sparkline~~ │ ~~~sparkline~~ │
│ 0.89           │ 346            │ 12             │
├────────────────┼────────────────┼────────────────┤
│ FTS 命中率     │ 空注入率       │ 引用率         │
│ ~~~sparkline~~ │ ~~~sparkline~~ │ ~~~sparkline~~ │
│ 65%            │ 25%            │ 9%             │
└────────────────┴────────────────┴────────────────┘
```

6 sparklines in a 2×3 grid. Each card: title + sparkline + current value.

**Color rules:**

- Green: rising is good (confidence, hit rate, citation rate, active count)
- Red: rising is bad (empty rate, stale count)

### Data Fetching

Efficiency tab already has `days` state (7/30). On mount, fetch `/metrics/history?days=30`. Front-end slices `series` array tail based on selected day range.

---

## Non-Goals

- No real-time WebSocket updates for metrics — daily granularity is sufficient
- No separate cleanup log viewer — the status bar covers observability needs
- No third-party chart library — hand-written SVG sparklines, zero dependencies
