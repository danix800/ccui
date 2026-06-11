---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-efficiency-monitor-tab-plan.md
---

# FloatingMemory Efficiency Monitor Tab — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add an "效率" tab to the FloatingMemory floating window showing injection metrics, feedback distribution, threshold status, and calibration history.

**Architecture:** New `useObservability` hook fetches data from the existing `GET /api/internal/knowledge/observability` endpoint. New `EfficiencyMonitor` component renders 4 display sections. FloatingMemory gets tab state in the title bar (MemoryDebugWindow pattern).

**Tech Stack:** React 18, TailwindCSS, i18n (react-i18next), `authenticatedFetch` utility

---

### Task 1: i18n Keys

**Files:**

- Modify: `src/i18n/locales/zh-CN/chat.json:322-344` (inside `"memory"` object)
- Modify: `src/i18n/locales/en/chat.json:322-344` (inside `"memory"` object)

**Step 1: Add keys to zh-CN**

In `src/i18n/locales/zh-CN/chat.json`, add inside the `"memory"` object (after `"window"` block, before `"metrics"`):

```json
"tabs": {
  "knowledge": "知识库",
  "efficiency": "效率"
},
"efficiency": {
  "ftsHitRate": "FTS 命中",
  "fallbackRate": "回退率",
  "emptyRate": "空注入率",
  "totalEvents": "样本",
  "avgInjected": "平均注入",
  "entries": "条",
  "feedback": "反馈分布",
  "relevance": "相关性",
  "quality": "质量",
  "source": "来源",
  "human": "人工",
  "agent": "Agent",
  "thresholds": "阈值状态",
  "category": "分类",
  "currentValue": "当前值",
  "range": "范围",
  "updatedBy": "更新者",
  "updatedAt": "更新时间",
  "system": "系统",
  "auto": "自动",
  "adjustments": "最近调整",
  "noAdjustments": "暂无调整记录",
  "days7": "7天",
  "days30": "30天",
  "noData": "暂无数据",
  "timeAgo": {
    "justNow": "刚刚",
    "minutesAgo": "{{count}}分钟前",
    "hoursAgo": "{{count}}小时前",
    "daysAgo": "{{count}}天前"
  }
},
```

**Step 2: Add keys to en**

Same structure in `src/i18n/locales/en/chat.json`:

```json
"tabs": {
  "knowledge": "Knowledge",
  "efficiency": "Efficiency"
},
"efficiency": {
  "ftsHitRate": "FTS Hit",
  "fallbackRate": "Fallback",
  "emptyRate": "Empty",
  "totalEvents": "samples",
  "avgInjected": "avg injected",
  "entries": "entries",
  "feedback": "Feedback",
  "relevance": "Relevance",
  "quality": "Quality",
  "source": "Source",
  "human": "Human",
  "agent": "Agent",
  "thresholds": "Thresholds",
  "category": "Category",
  "currentValue": "Value",
  "range": "Range",
  "updatedBy": "Updated By",
  "updatedAt": "Updated At",
  "system": "system",
  "auto": "auto",
  "adjustments": "Recent Adjustments",
  "noAdjustments": "No adjustments yet",
  "days7": "7d",
  "days30": "30d",
  "noData": "No data",
  "timeAgo": {
    "justNow": "just now",
    "minutesAgo": "{{count}}m ago",
    "hoursAgo": "{{count}}h ago",
    "daysAgo": "{{count}}d ago"
  }
},
```

**Step 3: Verify**

Run: `npm run check`

**Step 4: Commit**

```bash
git add src/i18n/locales/zh-CN/chat.json src/i18n/locales/en/chat.json
git commit -m "feat: add i18n keys for efficiency monitor tab"
```

---

### Task 2: useObservability Hook

**Files:**

- Create: `src/hooks/useObservability.ts`

**Step 1: Create hook**

```typescript
import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useObservability');

// ── Types ──────────────────────────────────────────────────────────────────

export interface ObservabilityData {
  injection: {
    totalEvents: number;
    ftsHitRate: number;
    fallbackRate: number;
    emptyRate: number;
    avgInjectedCount: number;
    filterRate: number;
  };
  feedback: {
    relevance: { positive: number; negative: number };
    quality: { positive: number; negative: number };
    bySource: { human: number; agent: number };
  };
  thresholds: Array<{
    key: string;
    value: number;
    minBound: number | null;
    maxBound: number | null;
    updatedAt: string;
    updatedBy: string | null;
  }>;
  recentAdjustments: Array<{
    configKey: string;
    oldValue: number;
    newValue: number;
    reason: string;
    timestamp: string;
  }>;
}

// ── Hook ───────────────────────────────────────────────────────────────────

const REFRESH_INTERVAL = 60_000; // 60 seconds

export function useObservability(
  days: number,
  enabled: boolean
): {
  data: ObservabilityData | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [data, setData] = useState<ObservabilityData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await authenticatedFetch(`/api/internal/knowledge/observability?days=${days}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as ObservabilityData;
      setData(json);
      log.debug('Observability data fetched', { days, totalEvents: json.injection.totalEvents });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      log.error('Failed to fetch observability data', { err: msg });
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  // Fetch on mount and when days/enabled changes
  useEffect(() => {
    if (!enabled) return;
    fetchData();
  }, [enabled, fetchData]);

  // Auto-refresh when enabled
  useEffect(() => {
    if (!enabled) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = setInterval(fetchData, REFRESH_INTERVAL);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, fetchData]);

  return { data, isLoading, error, refresh: fetchData };
}
```

**Step 2: Verify**

Run: `npm run check`

**Step 3: Commit**

```bash
git add src/hooks/useObservability.ts
git commit -m "feat: add useObservability hook for efficiency monitoring"
```

---

### Task 3: EfficiencyMonitor Component

**Files:**

- Create: `src/components/EfficiencyMonitor.tsx`

**Step 1: Create component**

```tsx
import { Loader2 } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useObservability } from '@/hooks/useObservability';

import type { ObservabilityData } from '@/hooks/useObservability';

// ── Helpers ────────────────────────────────────────────────────────────────

function rateColor(value: number, greenBelow: boolean, thresholds: [number, number]): string {
  const [good, warn] = thresholds;
  if (greenBelow) {
    if (value < good) return 'text-green-600 dark:text-green-400';
    if (value < warn) return 'text-yellow-600 dark:text-yellow-400';
    return 'text-red-600 dark:text-red-400';
  }
  // greenAbove
  if (value > good) return 'text-green-600 dark:text-green-400';
  if (value > warn) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

function formatTimeAgo(
  iso: string,
  t: (key: string, opts?: Record<string, unknown>) => string
): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return t('memory.efficiency.timeAgo.justNow');
  if (minutes < 60) return t('memory.efficiency.timeAgo.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('memory.efficiency.timeAgo.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return t('memory.efficiency.timeAgo.daysAgo', { count: days });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function extractCategory(key: string): string {
  return key.replace('score_threshold_', '');
}

// ── Sub-sections ───────────────────────────────────────────────────────────

function InjectionCards({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.ftsHitRate, false, [0.7, 0.4])}`}
        >
          {(data.injection.ftsHitRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.ftsHitRate')}
        </div>
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.fallbackRate, true, [0.2, 0.5])}`}
        >
          {(data.injection.fallbackRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.fallbackRate')}
        </div>
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.emptyRate, true, [0.1, 0.3])}`}
        >
          {(data.injection.emptyRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.emptyRate')}
        </div>
      </div>
    </div>
  );
}

function FeedbackRow({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
      <span className="font-medium">{t('memory.efficiency.relevance')}</span>
      <span className="text-green-600 dark:text-green-400">
        👍 {data.feedback.relevance.positive}
      </span>
      <span className="text-red-600 dark:text-red-400">👎 {data.feedback.relevance.negative}</span>
      <span className="mx-1 text-gray-300 dark:text-gray-600">|</span>
      <span className="font-medium">{t('memory.efficiency.quality')}</span>
      <span className="text-green-600 dark:text-green-400">
        👍 {data.feedback.quality.positive}
      </span>
      <span className="text-red-600 dark:text-red-400">👎 {data.feedback.quality.negative}</span>
      <span className="mx-1 text-gray-300 dark:text-gray-600">|</span>
      <span className="font-medium">{t('memory.efficiency.source')}</span>
      <span>
        {t('memory.efficiency.human')} {data.feedback.bySource.human}
      </span>
      <span>
        · {t('memory.efficiency.agent')} {data.feedback.bySource.agent}
      </span>
    </div>
  );
}

function ThresholdTable({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  const thresholds = data.thresholds.filter((th) => th.key !== 'calibration_window');

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
            <th className="text-left py-1 font-medium">{t('memory.efficiency.category')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.currentValue')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.range')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.updatedBy')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.updatedAt')}</th>
          </tr>
        </thead>
        <tbody>
          {thresholds.map((th) => (
            <tr key={th.key} className="border-b border-gray-100 dark:border-gray-800">
              <td className="py-1 text-gray-700 dark:text-gray-300">{extractCategory(th.key)}</td>
              <td className="py-1 text-right font-mono text-gray-700 dark:text-gray-300">
                {th.value.toFixed(2)}
              </td>
              <td className="py-1 text-right text-gray-400 dark:text-gray-500">
                [{th.minBound ?? '?'} - {th.maxBound ?? '?'}]
              </td>
              <td className="py-1 text-right">
                <span
                  className={
                    th.updatedBy === 'auto'
                      ? 'text-blue-600 dark:text-blue-400 font-medium'
                      : 'text-gray-400 dark:text-gray-500'
                  }
                >
                  {th.updatedBy === 'auto'
                    ? t('memory.efficiency.auto')
                    : t('memory.efficiency.system')}
                </span>
              </td>
              <td className="py-1 text-right text-gray-400 dark:text-gray-500">
                {formatDate(th.updatedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdjustmentsList({
  data,
  t,
}: {
  data: ObservabilityData;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  if (data.recentAdjustments.length === 0) {
    return (
      <p className="text-xs text-gray-400 dark:text-gray-500 italic">
        {t('memory.efficiency.noAdjustments')}
      </p>
    );
  }

  return (
    <div className="space-y-1">
      {data.recentAdjustments.slice(0, 5).map((adj, i) => (
        <div key={i} className="flex items-center justify-between text-xs">
          <span className="text-gray-700 dark:text-gray-300">
            <span className="font-medium">{extractCategory(adj.configKey)}</span>:{' '}
            <span className="font-mono">{adj.oldValue.toFixed(2)}</span>
            {' → '}
            <span className="font-mono">{adj.newValue.toFixed(2)}</span>
          </span>
          <span className="text-gray-400 dark:text-gray-500 ml-2 shrink-0">
            {formatTimeAgo(adj.timestamp, t)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────

interface EfficiencyMonitorProps {
  enabled: boolean;
}

const EfficiencyMonitor: React.FC<EfficiencyMonitorProps> = ({ enabled }) => {
  const { t } = useTranslation('chat');
  const [days, setDays] = useState(7);
  const { data, isLoading, error } = useObservability(days, enabled);

  if (isLoading && !data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <Loader2 size={20} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <p className="text-xs text-gray-400">{t('memory.efficiency.noData')}</p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-3">
      {/* Time range selector */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {data.injection.totalEvents} {t('memory.efficiency.totalEvents')}
          {data.injection.totalEvents > 0 && (
            <span className="ml-2">
              · {t('memory.efficiency.avgInjected')} {data.injection.avgInjectedCount.toFixed(1)}{' '}
              {t('memory.efficiency.entries')}
            </span>
          )}
        </span>
        <div className="flex rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
          {[7, 30].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-2 py-0.5 text-[10px] transition-colors ${
                days === d
                  ? 'bg-blue-500 text-white'
                  : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {d === 7 ? t('memory.efficiency.days7') : t('memory.efficiency.days30')}
            </button>
          ))}
        </div>
      </div>

      {/* Section 1: Injection metrics */}
      <InjectionCards data={data} t={t} />

      {/* Section 2: Feedback distribution */}
      <div>
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.feedback')}
        </h4>
        <FeedbackRow data={data} t={t} />
      </div>

      {/* Section 3: Threshold status */}
      <div>
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.thresholds')}
        </h4>
        <ThresholdTable data={data} t={t} />
      </div>

      {/* Section 4: Recent adjustments */}
      <div>
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.adjustments')}
        </h4>
        <AdjustmentsList data={data} t={t} />
      </div>
    </div>
  );
};

export default EfficiencyMonitor;
```

**Step 2: Verify**

Run: `npm run check`

**Step 3: Commit**

```bash
git add src/components/EfficiencyMonitor.tsx
git commit -m "feat: add EfficiencyMonitor component for knowledge observability"
```

---

### Task 4: Integrate Tabs into FloatingMemory

**Files:**

- Modify: `src/components/FloatingMemory.tsx:15,345-570`

**Step 1: Add imports and tab state**

At top of file, add import (after existing imports around line 20-23):

```typescript
import EfficiencyMonitor from '@/components/EfficiencyMonitor';
```

Inside `FloatingMemory` component (around line 345-400, near other state declarations), add:

```typescript
type MemoryTab = 'knowledge' | 'efficiency';

// Tab state (persisted in localStorage)
const [activeTab, setActiveTab] = useState<MemoryTab>(() => {
  try {
    const saved = localStorage.getItem('floatingMemoryTab') as MemoryTab | null;
    if (saved && ['knowledge', 'efficiency'].includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  return 'knowledge';
});

const setTab = useCallback((tab: MemoryTab) => {
  setActiveTab(tab);
  try {
    localStorage.setItem('floatingMemoryTab', tab);
  } catch {
    /* ignore */
  }
}, []);
```

**Step 2: Add tab buttons to title bar**

In the title bar section (around line 532-534, between the title `</div>` and the right controls `<div>`), insert tab buttons:

```tsx
        </div>

        {/* Tab buttons (between title and right controls) */}
        {!isMinimized && (
          <div className="flex">
            {(['knowledge', 'efficiency'] as const).map((tabId) => (
              <button
                key={tabId}
                onClick={(e) => {
                  e.stopPropagation();
                  setTab(tabId);
                }}
                className={`px-2.5 py-1 text-[11px] border-b-2 transition-colors ${
                  activeTab === tabId
                    ? 'text-gray-700 dark:text-gray-200 border-blue-500'
                    : 'text-gray-400 dark:text-gray-500 border-transparent hover:text-gray-600 dark:hover:text-gray-300'
                }`}
              >
                {t(`memory.tabs.${tabId}`)}
              </button>
            ))}
          </div>
        )}

        {/* Right controls */}
```

**Step 3: Conditional content rendering**

Wrap the existing content area (from line ~571 toolbar through footer) with `activeTab === 'knowledge'` condition, and add the efficiency tab:

Find the `{/* Content */}` section (around line 570-571):

```tsx
      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
```

Replace with:

```tsx
      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'efficiency' ? (
            <EfficiencyMonitor enabled={activeTab === 'efficiency'} />
          ) : (
            <>
```

Then find the closing of the content div (right before the resize handles, near the end of the component). The existing content section ends with footer and pagination. After the last `</div>` that closes the scrollable entry list area and before the resize handles, add the closing:

```tsx
            </>
          )}
```

**Step 4: Verify**

Run: `npm run check`

**Step 5: Commit**

```bash
git add src/components/FloatingMemory.tsx
git commit -m "feat: add efficiency tab to FloatingMemory with title bar tabs"
```

---

### Task 5: Visual Verification

**Step 1: Start dev server** (if not already running)

```bash
npm run dev:status
```

**Step 2: Browser test**

Open the UI, click the Memory (记忆) floating window. Verify:

- Two tabs visible in title bar: "知识库" and "效率"
- Knowledge tab shows existing functionality unchanged
- Efficiency tab shows injection metrics, feedback, thresholds, adjustments
- 7天/30天 toggle works
- Tab state persists across window close/reopen
- Minimized state hides tabs
- Dark mode renders correctly

**Step 3: Commit if any fixes needed**

```bash
git commit -m "fix: efficiency monitor visual adjustments"
```
