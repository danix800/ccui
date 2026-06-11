---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-extraction-quality-metrics-design.md
---

# P3: Extraction Quality Metrics — Design

**Date**: 2026-04-10
**Branch**: feature/decentralized-memory
**Dependencies**: P1 (observability, done), P2a (extraction_progress table, in progress)

---

## Goal

Extend the existing observability framework with extraction-specific metrics, enabling users to assess the quality and effectiveness of knowledge archaeology extraction.

---

## Architecture Decision

**Extend, not duplicate.**

- Backend: add `extraction` field to `getObservabilityStats()` return value
- Frontend: add Section 5 to `EfficiencyMonitor` component
- API: same `/api/internal/knowledge/observability` endpoint, no new routes
- Hook: same `useObservability` hook, `ObservabilityData` type extended

This keeps the single-request, single-hook pattern and avoids proliferating API endpoints.

---

## Prerequisites

### Index Migration

P3 queries heavily filter by `source_type = 'extraction'`. The current schema has no `source_type` index — all 5 extraction queries would full-scan `knowledge_entries`. Add this index as part of P3 implementation:

```sql
CREATE INDEX IF NOT EXISTS idx_knowledge_source_type ON knowledge_entries(source_type);
```

### P2 Event Metadata Contract

The `dedupSkipRate` metric depends on `extraction_archaeology` events recording specific metadata keys. The archaeology agent (P2) **must** record events with this metadata shape:

```typescript
metadata: {
  extractedCount: number,   // entries successfully created
  dedupMatchCount: number,  // candidates skipped due to dedup
}
```

---

## Metrics Definition

### 7 Metrics in `extraction` Object

| Metric                 | Type         | Source                | SQL Logic                                                                                                                        |
| ---------------------- | ------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `totalExtracted`       | number       | `knowledge_entries`   | `COUNT(*) WHERE source_type = 'extraction'`                                                                                      |
| `sessionsProcessed`    | number       | `extraction_progress` | `COUNT(*) WHERE processed_up_to > 0`                                                                                             |
| `pendingSessions`      | number       | `extraction_progress` | `COUNT(*) WHERE total_messages = 0 OR processed_up_to < total_messages`                                                          |
| `survivalRate`         | number (0-1) | `knowledge_entries`   | Active entries created >30 days ago / total entries created >30 days ago, `WHERE source_type = 'extraction'`                     |
| `citationRate`         | number (0-1) | `knowledge_events`    | Extraction entries that appear in `injected_ids` of injection events / total extraction entries                                  |
| `avgCurrentConfidence` | number (0-1) | `knowledge_entries`   | `AVG(confidence) WHERE source_type = 'extraction' AND status = 'active'`                                                         |
| `dedupSkipRate`        | number (0-1) | `knowledge_events`    | Aggregate from `extraction_archaeology` event metadata (JS-side): `sum(dedupMatchCount) / sum(dedupMatchCount + extractedCount)` |

### Why These Metrics

```mermaid
graph LR
    A[考古 Agent 运行] --> B[提取条目]
    B --> C{去重检查}
    C -->|重复| D[跳过 → dedupSkipRate]
    C -->|新条目| E[写入知识库]
    E --> F{30天后}
    F -->|仍活跃| G[survivalRate ↑]
    F -->|被废弃| H[survivalRate ↓]
    E --> I{被注入使用}
    I -->|是| J[citationRate ↑]
    I -->|否| K[citationRate ↓]
    E --> L{反馈循环}
    L --> M[avgCurrentConfidence 变化]
```

- **totalExtracted / sessionsProcessed / pendingSessions**: 活动量级，回答"考古做了多少事"
- **survivalRate**: 质量指标，30 天后仍活跃说明提取的知识有价值
- **citationRate**: 实用性指标，被实际注入使用说明知识有用
- **avgCurrentConfidence**: 健康度，反馈循环对提取知识的评价
- **dedupSkipRate**: 效率指标，高去重率说明考古在重复劳动

### 健康阈值

| Metric               | Green | Yellow | Red   | Direction        |
| -------------------- | ----- | ------ | ----- | ---------------- |
| survivalRate         | > 0.6 | > 0.3  | ≤ 0.3 | higher is better |
| citationRate         | > 0.5 | > 0.2  | ≤ 0.2 | higher is better |
| avgCurrentConfidence | > 0.6 | > 0.4  | ≤ 0.4 | higher is better |
| dedupSkipRate        | < 0.3 | < 0.6  | ≥ 0.6 | lower is better  |

---

## Backend Changes

### `server/repositories/knowledge.ts`

`getObservabilityStats()` return type adds:

```typescript
extraction: {
  totalExtracted: number;
  sessionsProcessed: number;
  pendingSessions: number;
  survivalRate: number;
  citationRate: number;
  avgCurrentConfidence: number;
  dedupSkipRate: number;
}
```

### SQL Queries

```sql
-- totalExtracted
SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'extraction';

-- sessionsProcessed + pendingSessions
-- Note: total_messages = 0 means session registered but not yet scanned,
-- which should count as pending (not fully processed).
SELECT
  COUNT(CASE WHEN processed_up_to > 0 THEN 1 END) as processed,
  COUNT(CASE WHEN total_messages = 0 OR processed_up_to < total_messages THEN 1 END) as pending
FROM extraction_progress;

-- survivalRate (entries older than 30 days)
SELECT
  COUNT(CASE WHEN status = 'active' THEN 1 END) as survived,
  COUNT(*) as total
FROM knowledge_entries
WHERE source_type = 'extraction'
  AND created_at < datetime('now', '-30 days');
-- JS: total > 0 ? survived / total : 0

-- avgCurrentConfidence
SELECT COALESCE(AVG(confidence), 0) as avg_conf
FROM knowledge_entries
WHERE source_type = 'extraction' AND status = 'active';
```

**citationRate** — computed in JS by cross-referencing two queries:

```typescript
// Step 1: Get all extraction entry IDs
const extractionIds = db
  .prepare(`SELECT id FROM knowledge_entries WHERE source_type = 'extraction'`)
  .all()
  .map((r) => r.id) as string[];

// Step 2: Get all injected_ids from injection events (within days window)
const injectionEvents = db
  .prepare(
    `SELECT injected_ids FROM knowledge_events
   WHERE event_type IN ('injection_fts', 'injection_fallback')
     AND created_at > datetime('now', ?)`
  )
  .all(daysStr);

// Step 3: Build set of all injected entry IDs
const injectedSet = new Set<string>();
for (const evt of injectionEvents) {
  if (evt.injected_ids) {
    const ids = JSON.parse(evt.injected_ids) as string[];
    ids.forEach((id) => injectedSet.add(id));
  }
}

// Step 4: Count extraction entries that were cited
const cited = extractionIds.filter((id) => injectedSet.has(id)).length;
const citationRate = extractionIds.length > 0 ? cited / extractionIds.length : 0;
```

> **Why not `use_count`?** The `use_count` field is incremented by `findById()` (GET `/knowledge/:id`), which tracks explicit lookups, not injection usage. The `injected_ids` column in injection events is the authoritative source for "was this entry actually injected into a session."

**dedupSkipRate** — computed in JS from event metadata:

```typescript
const archEvents = db
  .prepare(
    `SELECT metadata FROM knowledge_events
   WHERE event_type = 'extraction_archaeology'
     AND created_at > datetime('now', ?)`
  )
  .all(daysStr);

let totalDedup = 0,
  totalExtracted = 0;
for (const evt of archEvents) {
  if (evt.metadata) {
    const meta = JSON.parse(evt.metadata);
    totalDedup += meta.dedupMatchCount ?? 0;
    totalExtracted += meta.extractedCount ?? 0;
  }
}
const dedupSkipRate =
  totalDedup + totalExtracted > 0 ? totalDedup / (totalDedup + totalExtracted) : 0;
```

### 容错

- `extraction_progress` 表可能不存在（P2a 尚未部署）→ 用 try/catch 包裹，`sessionsProcessed` 和 `pendingSessions` 返回 0
- 所有 rate 计算必须显式检查分母 > 0，否则返回 0（不返回 NaN/Infinity）
- `survivalRate` 分母为 0（所有条目不到 30 天）→ 返回 0，前端显示"数据不足"（`insufficientData`）
- `dedupSkipRate` 依赖 metadata JSON 解析 → 容忍 parse 失败，跳过无效 event

---

## Frontend Changes

### `src/hooks/useObservability.ts`

`ObservabilityData` 类型扩展：

```typescript
export interface ObservabilityData {
  injection: {
    /* existing */
  };
  feedback: {
    /* existing */
  };
  thresholds: Array<{
    /* existing */
  }>;
  recentAdjustments: Array<{
    /* existing */
  }>;
  extraction?: {
    // optional — absent if P2a not deployed
    totalExtracted: number;
    sessionsProcessed: number;
    pendingSessions: number;
    survivalRate: number;
    citationRate: number;
    avgCurrentConfidence: number;
    dedupSkipRate: number;
  };
}
```

用 `?` 可选字段，确保 P3 前端代码不会因为后端未部署 P2a 而崩溃。

### `src/components/EfficiencyMonitor.tsx`

新增 `ExtractionSection` 组件，插入在 Section 4 (Recent Adjustments) 之后：

```
── Section 5: Extraction ──────────────────────────────────

  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
  │    42    │ │   85%    │ │   72%    │ │   0.61   │
  │  已提取  │ │  存活率  │ │  引用率  │ │  置信度  │
  └──────────┘ └──────────┘ └──────────┘ └──────────┘

  已处理 15 会话 · 待处理 3 会话 · 去重跳过 12%
```

**Layout**: 4 卡片 grid (grid-cols-4) + 1 行 flex 摘要，与 InjectionCards 视觉对齐。

**条件显示**: 仅在 `data.extraction && (data.extraction.totalExtracted > 0 || data.extraction.pendingSessions > 0)` 时渲染。无考古活动时不占空间。

**卡片配色**（复用 `rateColor` helper）:

| Card                 | Value      | greenBelow           | Thresholds     |
| -------------------- | ---------- | -------------------- | -------------- |
| totalExtracted       | raw number | —                    | 无色判，纯展示 |
| survivalRate         | percentage | false (higher=green) | [0.6, 0.3]     |
| citationRate         | percentage | false                | [0.5, 0.2]     |
| avgCurrentConfidence | decimal    | false                | [0.6, 0.4]     |

摘要行中 `dedupSkipRate` 配色: `rateColor(rate, true, [0.3, 0.6])`（lower is better）。

### Info Tooltip 扩展

在 `InfoTooltip` 组件中增加第 5 段：

```
Extraction Metrics
Survival rate: % of extracted entries still active after 30 days (higher is better).
Citation rate: % of extracted entries injected into sessions (higher is better).
Dedup skip rate: % of candidates that matched existing entries (lower is better).
```

### i18n Keys

```json
{
  "memory": {
    "efficiency": {
      "extraction": "Extraction",
      "totalExtracted": "Extracted",
      "survivalRate": "Survival",
      "citationRate": "Citation",
      "avgConfidence": "Confidence",
      "sessionsProcessed": "processed",
      "sessionsPending": "pending",
      "dedupSkipRate": "dedup skipped",
      "sessions": "sessions",
      "noExtractionData": "No extraction data yet",
      "insufficientData": "Not enough data",
      "guide": {
        "extraction": "Extraction Metrics",
        "extractionDesc": "Survival: % of extracted entries still active after 30 days (higher is better). Citation: % used in session injections (higher is better). Dedup skip: % of candidates matching existing entries (lower is better)."
      }
    }
  }
}
```

---

## Turn Review Signal Integration

### 设计

考古 agent 在处理会话时，可以参考该会话中的 turn review 评价数据来调整提取策略。

### 数据流

考古 API 的 `GET /archaeology/sessions/:sessionId/unprocessed` 响应中附带 turn reviews：

```typescript
// Response 扩展
{
  sessionId: string,
  projectName: string,
  processedUpTo: number,
  messages: [...],
  total: number,
  turnReviews: [    // 新增字段
    { turnIndex: number, rating: 'good' | 'poor', reason: string | null }
  ]
}
```

### Agent 使用方式

在考古 agent prompt 中补充指引：

```
### Turn Review Signals

The unprocessed messages may include turn review ratings from the user:
- `good`: This turn completed well — knowledge extracted from this turn should
  receive higher confidence (0.6-0.7)
- `poor`: This turn had issues — consider extracting as a "gotcha" with the
  lesson learned, but use moderate confidence (0.4-0.5)
- No rating: Use default confidence range (0.5-0.7)
```

### P3 vs P2 边界

Turn review 数据的传递属于 P2b（API 层），但 agent 如何利用它属于 P2d（prompt 模板）。P3 只负责**度量**提取质量，不修改提取逻辑。

这里把 turn review 信号写入 P3 设计文档是为了完整性，实际实现应在 P2 阶段完成。

---

## Implementation Tasks

### P3 Scope

| Task   | Scope                                                                           | Effort  |
| ------ | ------------------------------------------------------------------------------- | ------- |
| **T1** | 后端：`source_type` 索引迁移 + `getObservabilityStats()` 增加 `extraction` 字段 | Small   |
| **T2** | 前端：`ObservabilityData` 类型扩展（`extraction?` 可选字段）                    | Trivial |
| **T3** | 前端：`ExtractionSection` 组件                                                  | Small   |
| **T4** | 前端：InfoTooltip 增加 extraction 说明                                          | Trivial |
| **T5** | i18n：en + zh-CN extraction 相关 key                                            | Trivial |
| **T6** | 测试：observability stats extraction 字段单元测试                               | Small   |

### 相关 P2 补丁（不属于 P3 scope，需在 P2 侧完成）

| Task                                                            | Scope                                | Owner |
| --------------------------------------------------------------- | ------------------------------------ | ----- |
| 考古事件 metadata 必须包含 `extractedCount` + `dedupMatchCount` | P2d (agent prompt / event recording) |
| unprocessed API 附带 turnReviews                                | P2b (API 层)                         |
| agent prompt 增加 turn review 指引                              | P2d (prompt 模板)                    |
