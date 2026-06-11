---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-metrics-trend-observability-plan.md
---

# Metrics Trend & Lifecycle Observability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task.

**Goal:** Add time-series trend charts and cleanup lifecycle visibility to the efficiency monitor tab for observing confidence decay model behavior over time.

**Architecture:** Three-layer approach: (1) Database snapshot sampling at daily cleanup, (2) REST API endpoints for history and status, (3) SVG sparkline components with local countdown timer.

**Tech Stack:** SQLite (better-sqlite3), Node.js/Express, React 18 + TypeScript, hand-written SVG sparklines (zero dependencies).

---

### Task 1: Database Migration — Metrics Snapshots Table

**Files:**

- Modify: `server/database/knowledge.ts`
- Test: Run `npm run dev:stop && npm run start` to apply migration

**Step 1: Add table creation to database initialization**

In `server/database/knowledge.ts`, find the `open()` or initialization section and add:

```typescript
// Metrics snapshots for trend observability
db.exec(`
  CREATE TABLE IF NOT EXISTS knowledge_metrics_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_date TEXT NOT NULL,
    metric_key TEXT NOT NULL,
    value REAL NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  )
`);
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_kms_date_key
  ON knowledge_metrics_snapshots(snapshot_date, metric_key)
`);
```

**Step 2: Add metrics snapshot method**

Add to the `knowledgeDb` object:

```typescript
/**
 * Take a daily snapshot of key metrics for trend analysis.
 * Called by KnowledgeLifecycleService after successful cleanup.
 */
takeMetricsSnapshot: (): void => {
  const today = new Date().toISOString().split('T')[0]; // 'YYYY-MM-DD'

  const metrics = [
    ['avg_confidence', db.prepare(`SELECT AVG(confidence) as v FROM knowledge_entries WHERE status = 'active'`).get() as { v: number | null }],
    ['active_count', db.prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active'`).get() as { v: number }],
    ['deprecated_count', db.prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'deprecated'`).get() as { v: number }],
    ['stale_count', db.prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active' AND (last_used_at IS NULL OR last_used_at < datetime('now', '-30 days'))`).get() as { v: number }],
    ['total_entries', db.prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status != 'deleted'`).get() as { v: number }],
  ];

  const stmt = db.prepare(`INSERT OR IGNORE INTO knowledge_metrics_snapshots (snapshot_date, metric_key, value) VALUES (?, ?, ?)`);

  const transaction = db.transaction((rows: Array<[string, number]>) => {
    for (const [key, raw] of rows) {
      const value = raw?.v ?? 0;
      stmt.run(today, key, typeof value === 'number' ? value : 0);
    }
  });

  transaction(metrics as Array<[string, number]>);
},
```

**Step 3: Add history query method**

```typescript
/**
 * Get metrics history for trend charts.
 */
getMetricsHistory: (days: number = 30): { dates: string[]; series: Record<string, number[]> } => {
  const rows = db.prepare(`
    SELECT snapshot_date, metric_key, value
    FROM knowledge_metrics_snapshots
    WHERE snapshot_date >= date('now', '-' || ? || 'days')
    ORDER BY snapshot_date ASC, metric_key ASC
  `).all(days) as Array<{ snapshot_date: string; metric_key: string; value: number }>;

  const dateSet = new Set<string>();
  const series: Record<string, Array<{ date: string; value: number }>> = {};

  for (const row of rows) {
    dateSet.add(row.snapshot_date);
    if (!series[row.metric_key]) {
      series[row.metric_key] = [];
    }
    series[row.metric_key].push({ date: row.snapshot_date, value: row.value });
  });

  // Fill missing dates with null/last-known for each metric
  const dates = Array.from(dateSet).sort();
  const result: Record<string, number[]> = {};

  for (const [key, data] of Object.entries(series)) {
    const dateToValue = new Map(data.map(d => [d.date, d.value]));
    result[key] = dates.map(d => dateToValue.get(d) ?? null);
  }

  return { dates, series: result };
},
```

**Step 4: Run migration and verify**

```bash
npm run dev:stop && npm run start
```

Expected: Server starts without errors, table created.

**Step 5: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "db: add knowledge_metrics_snapshots table and methods"
```

---

### Task 2: Lifecycle Service — Integrate Snapshot Sampling

**Files:**

- Modify: `server/services/knowledge-lifecycle.ts`

**Step 1: Import metrics snapshot function**

At top of file, verify import:

```typescript
import { knowledgeDb } from '@server/database/knowledge';
```

**Step 2: Add snapshot call after successful cleanup**

Modify `runCleanup()` method, after `knowledgeDb.setConfig(LAST_CLEANUP_KEY, Date.now(), 'auto');`:

```typescript
// Take metrics snapshot for trend observability
knowledgeDb.takeMetricsSnapshot();
```

**Step 3: Add runtime status tracking**

Add class-level property:

```typescript
interface CleanupStatus {
  lastRunAt: number | null;
  lastRunResult: 'success' | 'error' | null;
  lastRunStats: { decayed: number; deprecated: number; purgedDeprecated: number; purgedDeleted: number; resolved: number } | null;
  lastRunDurationMs: number | null;
  nextRunAt: number;
  isRunning: boolean;
}

private status: CleanupStatus = {
  lastRunAt: null,
  lastRunResult: null,
  lastRunStats: null,
  lastRunDurationMs: null,
  nextRunAt: Date.now() + msUntilMidnight(),
  isRunning: false,
};
```

**Step 4: Update runCleanup to track status**

```typescript
private runCleanup(): void {
  const startTime = Date.now();
  this.status.isRunning = true;

  try {
    const stats = runKnowledgeCleanup();
    knowledgeDb.setConfig(LAST_CLEANUP_KEY, Date.now(), 'auto');
    knowledgeDb.takeMetricsSnapshot();

    this.status.lastRunAt = Date.now();
    this.status.lastRunResult = 'success';
    this.status.lastRunStats = stats;
    this.status.lastRunDurationMs = Date.now() - startTime;

    const { decayed, deprecated, purgedDeprecated, purgedDeleted, resolved } = stats;
    if (decayed > 0 || deprecated > 0 || purgedDeprecated > 0 || purgedDeleted > 0 || resolved > 0) {
      log.info('Knowledge lifecycle cleanup completed', { ...stats, durationMs: this.status.lastRunDurationMs });
    } else {
      log.debug('Knowledge lifecycle cleanup: nothing to do');
    }
  } catch (err) {
    this.status.lastRunResult = 'error';
    this.status.lastRunDurationMs = Date.now() - startTime;
    log.error('Knowledge lifecycle cleanup failed', { err });
  } finally {
    this.status.isRunning = false;
  }
}
```

**Step 5: Update scheduleMidnight to track nextRunAt**

```typescript
private scheduleMidnight(): void {
  const delay = msUntilMidnight();
  this.status.nextRunAt = Date.now() + delay;

  log.debug('Knowledge cleanup scheduled for next midnight', {
    delayMs: delay,
    delayHours: +(delay / 3600000).toFixed(1),
    nextRunAt: new Date(this.status.nextRunAt).toISOString(),
  });

  this.midnightTimer = setTimeout(() => {
    this.triggerIfStale();
    this.scheduleMidnight();
  }, delay);

  this.midnightTimer.unref();
}
```

**Step 6: Add getter method**

```typescript
/** Get current lifecycle status for API */
getStatus(): CleanupStatus {
  return { ...this.status };
}
```

**Step 7: Commit**

```bash
git add server/services/knowledge-lifecycle.ts
git commit -m "feat: track cleanup lifecycle status and trigger metrics snapshot"
```

---

### Task 3: API Routes — Metrics History and Lifecycle Status

**Files:**

- Modify: `server/routes/internal.ts` (or wherever internal API routes live)

**Step 1: Add metrics history endpoint**

```typescript
// GET /api/internal/knowledge/metrics/history?days=30
router.get('/knowledge/metrics/history', (req: Request, res: Response) => {
  const days = parseInt(req.query.days as string, 10) || 30;
  const clampedDays = Math.min(Math.max(days, 1), 90); // 1-90 day range

  try {
    const history = knowledgeDb.getMetricsHistory(clampedDays);
    res.json(history);
  } catch (err) {
    log.error('Failed to get metrics history', { err, days: clampedDays });
    res.status(500).json({ error: 'Failed to retrieve metrics history' });
  }
});
```

**Step 2: Add lifecycle status endpoint**

```typescript
// GET /api/internal/knowledge/lifecycle/status
router.get('/knowledge/lifecycle/status', (req: Request, res: Response) => {
  try {
    import('@server/services/knowledge-lifecycle').then(({ default: svc }) => {
      const status = svc.getStatus();
      res.json(status);
    });
  } catch (err) {
    log.error('Failed to get lifecycle status', { err });
    res.status(500).json({ error: 'Failed to retrieve lifecycle status' });
  }
});
```

**Step 3: Verify routes compile**

```bash
npm run typecheck
```

Expected: No new errors related to routes.

**Step 4: Commit**

```bash
git add server/routes/internal.ts
git commit -m "feat: add metrics history and lifecycle status API endpoints"
```

---

### Task 4: Frontend — Sparkline Component

**Files:**

- Create: `src/components/efficiency/Sparkline.tsx`

**Step 1: Create base component**

```typescript
import React, { useMemo } from 'react';

export interface SparklineProps {
  data: number[];
  labels?: string[];
  width?: number;
  height?: number;
  color?: string;
  fillOpacity?: number;
  showDots?: boolean;
  showLastValue?: boolean;
  formatValue?: (v: number) => string;
  trend?: 'up' | 'down' | 'neutral'; // for color determination
}

export const Sparkline: React.FC<SparklineProps> = ({
  data,
  labels = [],
  width = 200,
  height = 40,
  color = 'currentColor',
  fillOpacity = 0.1,
  showDots = false,
  showLastValue = true,
  formatValue = (v) => String(v),
  trend,
}) => {
  const { pathD, areaD, dots, lastValue, minValue, maxValue } = useMemo(() => {
    const validData = data.map((v, i) => ({ v, i })).filter(d => d.v != null);
    if (validData.length === 0) {
      return { pathD: '', areaD: '', dots: [], lastValue: null, minValue: 0, maxValue: 0 };
    }

    const values = validData.map(d => d.v);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = maxValue - minValue || 1;

    const padding = 4;
    const chartHeight = height - padding * 2;

    const points = validData.map(({ v, i }, idx) => {
      const x = (idx / (validData.length - 1)) * width;
      const y = padding + chartHeight - ((v - minValue) / range) * chartHeight;
      return { x, y, v, label: labels[i] };
    });

    const pathD = points.map((p, i) => (i === 0 ? `M ${p.x},${p.y}` : `L ${p.x},${p.y}`)).join(' ');

    const areaD = points.length > 1
      ? `${pathD} L ${width},${height} L 0,${height} Z`
      : '';

    const dots = showDots
      ? points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={2}
            fill={color}
            opacity={i === points.length - 1 ? 1 : 0.5}
          />
        ))
      : [];

    const lastValue = showLastValue && points.length > 0
      ? points[points.length - 1].v
      : null;

    return { pathD, areaD, dots, lastValue, minValue, maxValue };
  }, [data, labels, width, height, color, fillOpacity, showDots, showLastValue]);

  // Determine stroke color based on trend
  const strokeColor = trend === 'up' ? '#22c55e' : trend === 'down' ? '#ef4444' : color;

  return (
    <div className="relative inline-flex items-center gap-2">
      <svg width={width} height={height} className="overflow-visible">
        {areaD && (
          <path
            d={areaD}
            fill={strokeColor}
            fillOpacity={fillOpacity}
          />
        )}
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {dots}
      </svg>
      {lastValue != null && (
        <span className="text-xs font-medium tabular-nums" style={{ color: strokeColor }}>
          {formatValue(lastValue)}
        </span>
      )}
    </div>
  );
};
```

**Step 2: Commit**

```bash
git add src/components/efficiency/Sparkline.tsx
git commit -m "feat: add hand-written SVG sparkline component"
```

---

### Task 5: Frontend — Efficiency Monitor Trend Section

**Files:**

- Modify: `src/components/EfficiencyMonitor.tsx`

**Step 1: Import Sparkline and add state**

```typescript
import { Sparkline } from '@/components/efficiency/Sparkline';
```

Add state for metrics history:

```typescript
interface MetricsHistory {
  dates: string[];
  series: Record<string, number[]>;
}

const [metricsHistory, setMetricsHistory] = useState<MetricsHistory | null>(null);
const [loadingHistory, setLoadingHistory] = useState(false);
```

**Step 2: Add fetch function**

```typescript
const fetchMetricsHistory = useCallback(async (days: number) => {
  setLoadingHistory(true);
  try {
    const res = await fetch(`/api/internal/knowledge/metrics/history?days=${days}`);
    const data = await res.json();
    setMetricsHistory(data);
  } catch (err) {
    console.error('Failed to fetch metrics history:', err);
  } finally {
    setLoadingHistory(false);
  }
}, []);
```

Call on mount:

```typescript
useEffect(() => {
  fetchMetricsHistory(30);
}, []);
```

**Step 3: Add lifecycle status state**

```typescript
interface LifecycleStatus {
  lastRunAt: number | null;
  lastRunResult: 'success' | 'error' | null;
  lastRunStats: {
    decayed: number;
    deprecated: number;
    purgedDeprecated: number;
    purgedDeleted: number;
    resolved: number;
  } | null;
  lastRunDurationMs: number | null;
  nextRunAt: number;
  isRunning: boolean;
}

const [lifecycleStatus, setLifecycleStatus] = useState<LifecycleStatus | null>(null);
const [timeUntilNext, setTimeUntilNext] = useState<string>('');
```

Fetch on mount:

```typescript
useEffect(() => {
  fetch('/api/internal/knowledge/lifecycle/status')
    .then((res) => res.json())
    .then(setLifecycleStatus)
    .catch(console.error);
}, []);
```

**Step 4: Add countdown timer**

```typescript
useEffect(() => {
  if (!lifecycleStatus?.nextRunAt) return;

  const updateCountdown = () => {
    const now = Date.now();
    const diff = lifecycleStatus.nextRunAt - now;
    if (diff <= 0) {
      setTimeUntilNext('00:00:00');
      fetch('/api/internal/knowledge/lifecycle/status')
        .then((res) => res.json())
        .then(setLifecycleStatus)
        .catch(console.error);
      return;
    }

    const hours = Math.floor(diff / 3600000);
    const minutes = Math.floor((diff % 3600000) / 60000);
    const seconds = Math.floor((diff % 60000) / 1000);
    setTimeUntilNext(
      `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    );
  };

  updateCountdown();
  const interval = setInterval(updateCountdown, 1000);
  return () => clearInterval(interval);
}, [lifecycleStatus?.nextRunAt]);
```

**Step 5: Render lifecycle bar**

Add at top of component, before the day toggle:

```typescript
{/* Lifecycle status bar */}
{lifecycleStatus && (
  <div className="flex items-center gap-4 py-2 px-3 bg-muted/30 rounded-lg mb-3">
    <div className="flex items-center gap-2">
      {lifecycleStatus.isRunning ? (
        <>
          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-xs">正在运行...</span>
        </>
      ) : (
        <>
          <span className="text-xs text-muted-foreground">下次衰减</span>
          <span className="text-xs font-mono font-medium">{timeUntilNext}</span>
        </>
      )}
    </div>
    <div className="h-3.5 w-px bg-border" />
    <div className="flex items-center gap-3 text-[10px]">
      <span className="text-muted-foreground">
        上次运行:{' '}
        {lifecycleStatus.lastRunAt
          ? new Date(lifecycleStatus.lastRunAt).toLocaleString('zh-CN', {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '—'}
      </span>
      {lifecycleStatus.lastRunResult && (
        <>
          <span className={lifecycleStatus.lastRunResult === 'success' ? 'text-green-500' : 'text-red-500'}>
            {lifecycleStatus.lastRunResult === 'success' ? '成功' : '失败'}
          </span>
          {lifecycleStatus.lastRunDurationMs && (
            <span className="text-muted-foreground">耗时 {lifecycleStatus.lastRunDurationMs}ms</span>
          )}
        </>
      )}
      {lifecycleStatus.lastRunStats && (
        <span className="text-muted-foreground">
          衰减{lifecycleStatus.lastRunStats.decayed} 废弃{lifecycleStatus.lastRunStats.deprecated}
        </span>
      )}
    </div>
  </div>
)}
```

**Step 6: Render trend section**

Add after the extraction section (if shown), or at the end of injection metrics:

```typescript
{/* Trend section */}
{metricsHistory && metricsHistory.dates.length > 0 && (
  <div className="border-t border-gray-200 dark:border-gray-700 pt-2 mt-3">
    <div className="flex items-center justify-between mb-2">
      <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
        趋势
      </h4>
      <span className="text-[10px] text-muted-foreground">
        {metricsHistory.dates.length} 天
      </span>
    </div>
    <div className="grid grid-cols-3 gap-2">
      {/* Row 1 */}
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">平均置信度</div>
        <Sparkline
          data={metricsHistory.series.avg_confidence?.slice(-days) || []}
          trend="up"
          formatValue={(v) => v.toFixed(2)}
        />
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">活跃条目</div>
        <Sparkline
          data={metricsHistory.series.active_count?.slice(-days) || []}
          trend="up"
          formatValue={(v) => String(Math.round(v))}
        />
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">闲置条目</div>
        <Sparkline
          data={metricsHistory.series.stale_count?.slice(-days) || []}
          trend="down"
          formatValue={(v) => String(Math.round(v))}
        />
      </div>
      {/* Row 2 */}
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">FTS 命中率</div>
        <Sparkline
          data={metricsHistory.series.fts_hit_rate?.slice(-days) || []}
          trend="up"
          formatValue={(v) => `${(v * 100).toFixed(0)}%`}
        />
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">空注入率</div>
        <Sparkline
          data={metricsHistory.series.empty_rate?.slice(-days) || []}
          trend="down"
          formatValue={(v) => `${(v * 100).toFixed(0)}%`}
        />
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 space-y-1">
        <div className="text-[10px] text-gray-500 dark:text-gray-400">引用率</div>
        <Sparkline
          data={metricsHistory.series.citation_rate?.slice(-days) || []}
          trend="up"
          formatValue={(v) => `${(v * 100).toFixed(0)}%`}
        />
      </div>
    </div>
  </div>
)}
```

**Step 7: Commit**

```bash
git add src/components/EfficiencyMonitor.tsx
git commit -m "feat: add lifecycle status bar and metrics trend sparklines"
```

---

### Task 6: i18n — Add Translation Keys

**Files:**

- Modify: `src/locales/zh/chat.json` (Chinese)
- Modify: `src/locales/en/chat.json` (English, if exists)

**Step 1: Add translation keys**

In `src/locales/zh/chat.json`, add under `memory.efficiency`:

```json
{
  "memory": {
    "efficiency": {
      "lifecycle": {
        "nextRun": "下次衰减",
        "lastRun": "上次运行",
        "success": "成功",
        "failed": "失败",
        "running": "正在运行...",
        "decayed": "衰减",
        "deprecated": "废弃"
      },
      "trend": {
        "title": "趋势",
        "avgConfidence": "平均置信度",
        "activeCount": "活跃条目",
        "staleCount": "闲置条目",
        "ftsHitRate": "FTS 命中率",
        "emptyRate": "空注入率",
        "citationRate": "引用率"
      }
    }
  }
}
```

**Step 2: Update component to use translations**

Replace hardcoded strings:

- `"下次衰减"` → `{t('memory.efficiency.lifecycle.nextRun')}`
- `"正在运行..."` → `{t('memory.efficiency.lifecycle.running')}`
- etc.

**Step 3: Commit**

```bash
git add src/locales/zh/chat.json src/locales/en/chat.json src/components/EfficiencyMonitor.tsx
git commit -m "i18n: add lifecycle and trend translation keys"
```

---

### Task 7: Verification

**Step 1: Run typecheck**

```bash
npm run typecheck
```

Expected: No errors.

**Step 2: Start dev server and test**

```bash
npm run dev
```

Verify:

- Lifecycle bar shows countdown and last run status
- Trend section shows 6 sparkline charts
- Day toggle (7/30) works
- No console errors

**Step 3: Test API endpoints manually**

```bash
curl http://localhost:5173/api/internal/knowledge/metrics/history?days=7
curl http://localhost:5173/api/internal/knowledge/lifecycle/status
```

Expected: Valid JSON responses.

**Step 4: Final commit**

```bash
git push
```

---

## Execution Options

Plan complete. Two execution options:

**1. Subagent-Driven (this session)** — I dispatch fresh subagent per task, review between tasks, fast iteration

**2. Parallel Session (separate)** — Open new session with executing-plans, batch execution with checkpoints

Which approach?
