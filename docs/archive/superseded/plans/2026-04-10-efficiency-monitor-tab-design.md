---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-efficiency-monitor-tab-design.md
---

# FloatingMemory Efficiency Monitor Tab — Design

**Date**: 2026-04-10
**Branch**: feature/decentralized-memory
**Priority**: P2 (depends on P1 observability API, already implemented)

---

## Goal

Add an "效率" (Efficiency) tab to the FloatingMemory floating window, displaying knowledge injection metrics, feedback distribution, threshold status, and calibration history. Data source: `GET /api/internal/knowledge/observability?days=N` (already implemented).

---

## Module 1: Tab System

### Approach

Reuse the MemoryDebugWindow tab pattern: tabs in the title bar, right of the title, left of window controls.

```
┌─ ● ● ●  ◎ 记忆 ────────── 知识库 │ 效率  ↻ ⤡ ✕ ─┐
```

### State

- `tab: 'knowledge' | 'efficiency'` — persisted in `localStorage` key `floatingMemoryTab`
- Minimized state hides tab buttons (same as MemoryDebugWindow)

### Content Switching

- `tab === 'knowledge'`: existing content unchanged (toolbar + metrics bar + entries + footer)
- `tab === 'efficiency'`: `<EfficiencyMonitor />` component

---

## Module 2: Efficiency Tab Layout

Top-to-bottom, 4 sections:

### 2.1 Injection Metrics Cards

3 cards in a row, matching existing metrics bar style:

| Card     | Source field             | Green | Yellow | Red  |
| -------- | ------------------------ | ----- | ------ | ---- |
| FTS 命中 | `injection.ftsHitRate`   | >70%  | >40%   | ≤40% |
| 回退率   | `injection.fallbackRate` | <20%  | <50%   | ≥50% |
| 空注入率 | `injection.emptyRate`    | <10%  | <30%   | ≥30% |

Below cards: `totalEvents` sample count + `avgInjectedCount` average injected entries (small text).

### 2.2 Feedback Distribution

Single compact row:

```
相关性  👍 19  👎 30    质量  👍 1  👎 0    来源  人工 49 · Agent 1
```

- Source: `feedback.relevance`, `feedback.quality`, `feedback.bySource`
- Positive numbers in green, negative in red

### 2.3 Threshold Status Table

One row per category, filter out `calibration_window`:

| Column   | Source                              |
| -------- | ----------------------------------- |
| 分类     | category name from key              |
| 当前值   | `value`                             |
| 范围     | `[minBound - maxBound]`             |
| 更新者   | `updatedBy` (highlight when `auto`) |
| 更新时间 | `updatedAt` (date only)             |

### 2.4 Recent Adjustments

List of up to 5 most recent calibration events:

```
fact: 2.00 → 1.60  filter_rate=0.75 > 0.7    3小时前
```

- Source: `recentAdjustments` array
- Empty state: gray text "(暂无调整记录)"
- Relative timestamps (X分钟前 / X小时前)

### Time Range Selector

Top-right of section 2.1: `7天 | 30天` toggle controlling `days` parameter.

---

## Module 3: Files & Components

### New Files

```
src/hooks/useObservability.ts       # Data fetching hook
src/components/EfficiencyMonitor.tsx # Efficiency tab content
```

### Modified Files

```
src/components/FloatingMemory.tsx   # Add tab state + conditional rendering
src/i18n/locales/zh-CN/chat.json    # Chinese i18n keys
src/i18n/locales/en/chat.json       # English i18n keys
```

### Hook Design

```typescript
useObservability(days: number, enabled: boolean)
// enabled=false → no request (tab not visible)
// Returns { data: ObservabilityData | null, isLoading, error, refresh }
// Auto-refresh every 60s when enabled=true
```

### Why No Sub-Components

EfficiencyMonitor has 4 display-only sections with no complex interaction logic. ~200 lines in a single file is cleaner than 4 tiny sub-components with prop-drilling.

### i18n Keys

```json
{
  "memory.tabs.knowledge": "知识库" / "Knowledge",
  "memory.tabs.efficiency": "效率" / "Efficiency",
  "memory.efficiency.ftsHitRate": "FTS 命中" / "FTS Hit",
  "memory.efficiency.fallbackRate": "回退率" / "Fallback",
  "memory.efficiency.emptyRate": "空注入率" / "Empty",
  "memory.efficiency.feedback": "反馈分布" / "Feedback",
  "memory.efficiency.thresholds": "阈值状态" / "Thresholds",
  "memory.efficiency.adjustments": "最近调整" / "Recent Adjustments",
  "memory.efficiency.noAdjustments": "暂无调整记录" / "No adjustments yet",
  "memory.efficiency.sample": "样本" / "samples",
  "memory.efficiency.avgInjected": "平均注入" / "avg injected"
}
```

---

## Data Contract

Backend API response (already implemented):

```typescript
interface ObservabilityResponse {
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
```
