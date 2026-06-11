---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-extraction-quality-metrics-plan.md
---

# P3: Extraction Quality Metrics — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add extraction quality metrics to the existing observability API and efficiency monitor tab, showing how well the archaeology agent's knowledge extraction is performing.

**Architecture:** Extend `getObservabilityStats()` in the repository layer with an `extraction` field (7 metrics computed from `knowledge_entries`, `knowledge_events`, and `extraction_progress` tables). Frontend extends `ObservabilityData` type and adds an `ExtractionSection` component to `EfficiencyMonitor`. No new API endpoints — everything goes through the existing `/api/internal/knowledge/observability` route.

**Tech Stack:** SQLite (better-sqlite3), React, TypeScript, i18next

**Design Doc:** `docs/plans/2026-04-10-extraction-quality-metrics-design.md`

---

## Task 1: Backend — Index Migration + Extraction Stats

**Files:**

- Modify: `server/database/connection.ts` (add `source_type` index in `runMigrations()`)
- Modify: `server/repositories/knowledge.ts:357-474` (extend `getObservabilityStats()`)

**Step 1: Add `source_type` index to `connection.ts`**

In `server/database/connection.ts`, find the block that creates indexes on `knowledge_entries` (around line 776-781). After the last existing index (`idx_knowledge_updated`), add:

```typescript
          CREATE INDEX IF NOT EXISTS idx_knowledge_source_type ON knowledge_entries(source_type);
```

**Step 2: Extend `getObservabilityStats()` return type in `server/repositories/knowledge.ts`**

The method starts at line 357. Add `extraction` to the return type (after `recentAdjustments`):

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

**Step 3: Add extraction stats computation**

Before the `return {` statement (line 456), add this block:

```typescript
// ── Extraction (Archaeology) stats ──────────────────────────────────

let extraction = {
  totalExtracted: 0,
  sessionsProcessed: 0,
  pendingSessions: 0,
  survivalRate: 0,
  citationRate: 0,
  avgCurrentConfidence: 0,
  dedupSkipRate: 0,
};

try {
  // totalExtracted
  const extractedRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'extraction'`)
    .get() as { cnt: number };
  extraction.totalExtracted = extractedRow.cnt;

  // sessionsProcessed + pendingSessions
  const progressRow = db
    .prepare(
      `SELECT
             COUNT(CASE WHEN processed_up_to > 0 THEN 1 END) as processed,
             COUNT(CASE WHEN total_messages = 0 OR processed_up_to < total_messages THEN 1 END) as pending
           FROM extraction_progress`
    )
    .get() as { processed: number; pending: number };
  extraction.sessionsProcessed = progressRow.processed;
  extraction.pendingSessions = progressRow.pending;

  // survivalRate (entries older than 30 days)
  const survivalRow = db
    .prepare(
      `SELECT
             COUNT(CASE WHEN status = 'active' THEN 1 END) as survived,
             COUNT(*) as total
           FROM knowledge_entries
           WHERE source_type = 'extraction'
             AND created_at < datetime('now', '-30 days')`
    )
    .get() as { survived: number; total: number };
  extraction.survivalRate = survivalRow.total > 0 ? survivalRow.survived / survivalRow.total : 0;

  // avgCurrentConfidence
  const confRow = db
    .prepare(
      `SELECT COALESCE(AVG(confidence), 0) as avg_conf
           FROM knowledge_entries
           WHERE source_type = 'extraction' AND status = 'active'`
    )
    .get() as { avg_conf: number };
  extraction.avgCurrentConfidence = confRow.avg_conf;

  // citationRate — cross-reference extraction entry IDs with injection events
  const extractionIds = db
    .prepare(`SELECT id FROM knowledge_entries WHERE source_type = 'extraction'`)
    .all() as Array<{ id: string }>;

  if (extractionIds.length > 0) {
    const injectionRows = db
      .prepare(
        `SELECT injected_ids FROM knowledge_events
             WHERE event_type IN ('injection_fts', 'injection_fallback')
               AND injected_ids IS NOT NULL
               AND created_at > datetime('now', ?)`
      )
      .all(daysStr) as Array<{ injected_ids: string }>;

    const injectedSet = new Set<string>();
    for (const row of injectionRows) {
      try {
        const ids = JSON.parse(row.injected_ids) as string[];
        for (const id of ids) injectedSet.add(id);
      } catch {
        // skip malformed JSON
      }
    }

    const cited = extractionIds.filter((r) => injectedSet.has(r.id)).length;
    extraction.citationRate = cited / extractionIds.length;
  }

  // dedupSkipRate — from extraction_archaeology event metadata
  const archEvents = db
    .prepare(
      `SELECT metadata FROM knowledge_events
           WHERE event_type = 'extraction_archaeology'
             AND metadata IS NOT NULL
             AND created_at > datetime('now', ?)`
    )
    .all(daysStr) as Array<{ metadata: string }>;

  let totalDedup = 0;
  let totalExtractedFromEvents = 0;
  for (const evt of archEvents) {
    try {
      const meta = JSON.parse(evt.metadata) as {
        dedupMatchCount?: number;
        extractedCount?: number;
      };
      totalDedup += meta.dedupMatchCount ?? 0;
      totalExtractedFromEvents += meta.extractedCount ?? 0;
    } catch {
      // skip malformed JSON
    }
  }
  const dedupTotal = totalDedup + totalExtractedFromEvents;
  extraction.dedupSkipRate = dedupTotal > 0 ? totalDedup / dedupTotal : 0;
} catch {
  // extraction_progress table may not exist yet — return zeros
}
```

**Step 4: Add `extraction` to return object**

In the return statement (around line 456), add `extraction`:

```typescript
    return {
      injection: { /* existing */ },
      feedback,
      thresholds,
      recentAdjustments: /* existing */,
      extraction,  // ← add this
    };
```

**Step 5: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 6: Commit**

```bash
git add server/database/connection.ts server/repositories/knowledge.ts
git commit -m "feat: add extraction quality metrics to observability stats"
```

---

## Task 2: Frontend — Type Extension

**Files:**

- Modify: `src/hooks/useObservability.ts:10-39` (extend `ObservabilityData`)

**Step 1: Add `extraction` to `ObservabilityData` interface**

In `src/hooks/useObservability.ts`, after the `recentAdjustments` array in the `ObservabilityData` interface (line 38), add:

```typescript
  extraction?: {
    totalExtracted: number;
    sessionsProcessed: number;
    pendingSessions: number;
    survivalRate: number;
    citationRate: number;
    avgCurrentConfidence: number;
    dedupSkipRate: number;
  };
```

Note the `?` — the field is optional so the frontend doesn't break if the backend hasn't been updated yet.

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/hooks/useObservability.ts
git commit -m "feat: extend ObservabilityData type with extraction metrics"
```

---

## Task 3: Frontend — ExtractionSection Component

**Files:**

- Modify: `src/components/EfficiencyMonitor.tsx` (add `ExtractionSection` component + render it)

**Step 1: Add `ExtractionSection` component**

In `src/components/EfficiencyMonitor.tsx`, after the `AdjustmentsList` component (ends around line 202), add:

```typescript
function ExtractionSection({
  data,
  t,
}: {
  data: NonNullable<ObservabilityData['extraction']>;
  t: (k: string) => string;
}) {
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-gray-700 dark:text-gray-200">
            {data.totalExtracted}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.totalExtracted')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.survivalRate, false, [0.6, 0.3])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? `${(data.survivalRate * 100).toFixed(0)}%`
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.survivalRate')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.citationRate, false, [0.5, 0.2])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? `${(data.citationRate * 100).toFixed(0)}%`
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.citationRate')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.avgCurrentConfidence, false, [0.6, 0.4])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? data.avgCurrentConfidence.toFixed(2)
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.avgConfidence')}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-gray-600 dark:text-gray-400 mt-1">
        <span>
          {t('memory.efficiency.sessionsProcessed')} {data.sessionsProcessed}{' '}
          {t('memory.efficiency.sessions')}
        </span>
        <span className="text-gray-300 dark:text-gray-600">·</span>
        <span>
          {t('memory.efficiency.sessionsPending')} {data.pendingSessions}{' '}
          {t('memory.efficiency.sessions')}
        </span>
        <span className="text-gray-300 dark:text-gray-600">·</span>
        <span>
          {t('memory.efficiency.dedupSkipRate')}{' '}
          <span className={rateColor(data.dedupSkipRate, true, [0.3, 0.6])}>
            {(data.dedupSkipRate * 100).toFixed(0)}%
          </span>
        </span>
      </div>
    </>
  );
}
```

**Step 2: Render `ExtractionSection` in the main component**

In the `EfficiencyMonitor` component's JSX (around line 420, after the Section 4 "Recent Adjustments" div), add:

```typescript
      {/* Section 5: Extraction (conditional) */}
      {data.extraction &&
        (data.extraction.totalExtracted > 0 || data.extraction.pendingSessions > 0) && (
          <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
            <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
              {t('memory.efficiency.extraction')}
            </h4>
            <ExtractionSection data={data.extraction} t={t} />
          </div>
        )}
```

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/components/EfficiencyMonitor.tsx
git commit -m "feat: add ExtractionSection to efficiency monitor tab"
```

---

## Task 4: Frontend — InfoTooltip Extension

**Files:**

- Modify: `src/components/EfficiencyMonitor.tsx` (the `InfoTooltip` component, around line 206-313)

**Step 1: Add extraction guide section to InfoTooltip**

In the `InfoTooltip` component's portal content, after the "adjustments" section (around line 300) and before the "colors" footer (around line 303), add:

```typescript
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.extraction')}
              </h5>
              <p>{t('memory.efficiency.guide.extractionDesc')}</p>
            </div>
```

**Step 2: Commit**

```bash
git add src/components/EfficiencyMonitor.tsx
git commit -m "feat: add extraction metrics to info tooltip"
```

---

## Task 5: i18n Keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json` (add keys inside `memory.efficiency`)
- Modify: `src/i18n/locales/zh-CN/chat.json` (same keys, Chinese translations)

**Step 1: Add English keys**

In `src/i18n/locales/en/chat.json`, inside the `"efficiency"` object (after `"noData": "No data"` around line 363), add these keys:

```json
      "extraction": "Extraction",
      "totalExtracted": "Extracted",
      "survivalRate": "Survival",
      "citationRate": "Citation",
      "avgConfidence": "Confidence",
      "sessionsProcessed": "Processed",
      "sessionsPending": "Pending",
      "dedupSkipRate": "dedup skipped",
      "sessions": "sessions",
      "noExtractionData": "No extraction data yet",
      "insufficientData": "Not enough data",
```

In the `"guide"` object (after `"adjustmentsDesc"` around line 379), add:

```json
        "extraction": "Extraction Metrics",
        "extractionDesc": "Survival: % of extracted entries still active after 30 days. Citation: % used in session injections. Dedup skip: % matching existing entries. Confidence: average confidence of active extracted entries.",
```

**Step 2: Add Chinese keys**

In `src/i18n/locales/zh-CN/chat.json`, inside the `"efficiency"` object (after `"noData"` around line 363), add:

```json
      "extraction": "知识提取",
      "totalExtracted": "已提取",
      "survivalRate": "存活率",
      "citationRate": "引用率",
      "avgConfidence": "置信度",
      "sessionsProcessed": "已处理",
      "sessionsPending": "待处理",
      "dedupSkipRate": "去重跳过",
      "sessions": "会话",
      "noExtractionData": "暂无提取数据",
      "insufficientData": "数据不足",
```

In the `"guide"` object (after `"adjustmentsDesc"` around line 379), add:

```json
        "extraction": "提取指标",
        "extractionDesc": "存活率: 提取的知识条目在 30 天后仍然活跃的比例。引用率: 被注入到会话中使用过的比例。去重跳过: 与已有条目重复而跳过的比例。置信度: 活跃提取条目的平均置信度。",
```

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: add i18n keys for extraction quality metrics"
```

---

## Task 6: Tests — Observability Extraction Stats

**Files:**

- Modify: `server/__tests__/knowledge.test.ts` (add tests in the observability describe block)

**Step 1: Add extraction observability tests**

At the end of the `'Layer 1.7 — Observability'` describe block (before its closing `});` around line 1235), add:

```typescript
describe('Extraction metrics in getObservabilityStats', () => {
  test('OBS-EXT-01: returns zero extraction stats when no extraction data exists', () => {
    const stats = kRepo.getObservabilityStats(7);
    expect(stats.extraction).toBeDefined();
    expect(stats.extraction.totalExtracted).toBe(0);
    expect(stats.extraction.sessionsProcessed).toBe(0);
    expect(stats.extraction.pendingSessions).toBe(0);
    expect(stats.extraction.survivalRate).toBe(0);
    expect(stats.extraction.citationRate).toBe(0);
    expect(stats.extraction.avgCurrentConfidence).toBe(0);
    expect(stats.extraction.dedupSkipRate).toBe(0);
  });

  test('OBS-EXT-02: totalExtracted counts entries with source_type extraction', () => {
    kDb.create('extracted fact 1', 'fact', { sourceType: 'extraction', confidence: 0.6 });
    kDb.create('extracted fact 2', 'fact', { sourceType: 'extraction', confidence: 0.7 });
    kDb.create('normal fact', 'fact', { sourceType: 'session', confidence: 0.8 });

    const stats = kRepo.getObservabilityStats(7);
    expect(stats.extraction.totalExtracted).toBe(2);
  });

  test('OBS-EXT-03: avgCurrentConfidence averages active extraction entries', () => {
    kDb.create('e1', 'fact', { sourceType: 'extraction', confidence: 0.6 });
    kDb.create('e2', 'fact', { sourceType: 'extraction', confidence: 0.8 });

    const stats = kRepo.getObservabilityStats(7);
    expect(stats.extraction.avgCurrentConfidence).toBeCloseTo(0.7, 2);
  });

  test('OBS-EXT-04: sessionsProcessed and pendingSessions from extraction_progress', () => {
    epDb.registerSession('s1', 'proj', 50);
    epDb.registerSession('s2', 'proj', 30);
    epDb.upsertProgress('s1', 'proj', 50, 50, 5, 10); // fully processed

    const stats = kRepo.getObservabilityStats(7);
    expect(stats.extraction.sessionsProcessed).toBe(1);
    expect(stats.extraction.pendingSessions).toBe(1); // s2 unprocessed
  });

  test('OBS-EXT-05: citationRate from injection event injected_ids', () => {
    const e1 = kDb.create('cited', 'fact', { sourceType: 'extraction', confidence: 0.6 });
    const e2 = kDb.create('uncited', 'fact', { sourceType: 'extraction', confidence: 0.6 });

    // Record injection event that includes e1 but not e2
    kDb.recordEvent({
      eventType: 'injection_fts',
      injectedCount: 1,
      injectedIds: [e1.id],
    });

    const stats = kRepo.getObservabilityStats(30);
    expect(stats.extraction.citationRate).toBeCloseTo(0.5, 2); // 1 of 2 cited
    // Verify e2 is used to suppress unused variable warning
    expect(e2.id).toBeDefined();
  });

  test('OBS-EXT-06: dedupSkipRate from extraction_archaeology event metadata', () => {
    kDb.recordEvent({
      eventType: 'extraction_archaeology',
      metadata: { extractedCount: 3, dedupMatchCount: 2 },
    });
    kDb.recordEvent({
      eventType: 'extraction_archaeology',
      metadata: { extractedCount: 5, dedupMatchCount: 0 },
    });

    const stats = kRepo.getObservabilityStats(30);
    // total dedup = 2, total extracted = 8, denominator = 10
    expect(stats.extraction.dedupSkipRate).toBeCloseTo(0.2, 2);
  });
});
```

**Step 2: Run tests**

Run: `npm test -- --testPathPattern=knowledge`
Expected: All OBS-EXT-xx tests PASS

**Step 3: Commit**

```bash
git add server/__tests__/knowledge.test.ts
git commit -m "test: add extraction quality metrics unit tests"
```

---

## Task 7: Quality Check

**Step 1: Run full quality checks**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

**Step 2: Fix any issues**

If lint/format issues in new code:

```bash
npm run lint:fix
npm run format
```

**Step 3: Commit fixes if needed**

```bash
git add -A
git commit -m "fix: address lint and format issues in extraction metrics"
```

---

## Summary

| Task | Scope                  | Key Files                                                           |
| ---- | ---------------------- | ------------------------------------------------------------------- |
| 1    | Backend: index + stats | `server/database/connection.ts`, `server/repositories/knowledge.ts` |
| 2    | Frontend: type         | `src/hooks/useObservability.ts`                                     |
| 3    | Frontend: component    | `src/components/EfficiencyMonitor.tsx`                              |
| 4    | Frontend: tooltip      | `src/components/EfficiencyMonitor.tsx`                              |
| 5    | i18n keys              | `src/i18n/locales/{en,zh-CN}/chat.json`                             |
| 6    | Tests                  | `server/__tests__/knowledge.test.ts`                                |
| 7    | Quality check          | Full `npm run check`                                                |
