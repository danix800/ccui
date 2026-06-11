---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-fts-injection-precision-design.md
---

# FTS Injection Precision Improvement Design

**Date**: 2026-04-11
**Branch**: feature/decentralized-memory
**Status**: Approved

## Problem

Knowledge auto-injection via FTS produces false positive matches. Chinese common words (e.g. "消息") appear in most knowledge entries, causing OR-based FTS queries to match unrelated entries. Low category thresholds (gotcha: 0.5) let these through.

**Example**: Task about "知识考古提取" injected 3 entries about OOM/recursion/performance because all contained "消息" in unrelated contexts.

## Solution: C + A Combined Pipeline

Add two new filtering layers (IDF keyword filtering + multi-keyword hit count) and tune category thresholds.

### Pipeline

```
taskContext
  → stripMetadata (existing)
  → extractKeywords (existing, top 8 by frequency)
  → [NEW] IDF filtering: remove keywords with DF > 50%
  → FTS5 OR query (existing)
  → [NEW] Multi-keyword hit filter: require ≥ N keyword hits
  → BM25 threshold filter (existing, thresholds tuned)
  → injection event (enhanced with per_entry_scores)
  → inject into system prompt
```

### Layer A: IDF-Weighted Keyword Filtering

**Location**: After `extractKeywords()`, before FTS query construction.

**Logic**:

1. For each candidate keyword, query how many active knowledge entries contain it (document frequency).
2. Compute `df_ratio = doc_count / total_active_count`.
3. Remove keywords where `df_ratio > 0.5` (appears in >50% of entries).
4. If fewer than 2 keywords remain after filtering, keep the 2 with lowest df_ratio (floor guarantee).

**Implementation**: Add `getDocFrequencies(terms: string[]): Map<string, number>` to `knowledge.ts`. Uses FTS5 per-term query to count matching documents.

### Layer C1: Multi-Keyword Hit Count Filter

**Location**: After FTS query returns candidates, before BM25 threshold filter.

**Logic**:

1. For each candidate entry, count how many distinct query keywords appear in its content (simple `content.includes(keyword)` check).
2. Determine minimum required hits (`minHits`) based on query keyword count:
   - Keywords ≤ 3: `minHits = 1`
   - Keywords 4-5: `minHits = 2`
   - Keywords ≥ 6: `minHits = 3`
3. Drop candidates with `hitCount < minHits`.

**Example**:

- Query: `["知识", "消息", "保存", "提取", "f598a1ce", "价值"]` (6 keywords → minHits=3)
- "outline-tree-builder 递归 OOM": hits=1 ("消息") → dropped
- "考古提取工作流": hits=3 ("知识","提取","保存") → kept

### Layer C2: Category-Differentiated Thresholds

| Category   | Old | New | Strategy                                                |
| ---------- | --- | --- | ------------------------------------------------------- |
| gotcha     | 0.5 | 0.5 | Recall-biased (don't miss footguns)                     |
| preference | 0.5 | 0.5 | Recall-biased (respect user prefs)                      |
| pattern    | 2.0 | 3.0 | Precision-biased (generic patterns easy to false-match) |
| fact       | 2.0 | 2.5 | Slight precision bias                                   |
| decision   | 1.5 | 2.0 | Slight precision bias                                   |

Still overridable via `KNOWLEDGE_MIN_SCORE_<CATEGORY>` env vars.

### Layer C3: Enhanced Observability

Record per-candidate scoring detail in `knowledge_events.metadata`:

```json
{
  "per_entry_scores": [
    {
      "id": "51025195",
      "category": "pattern",
      "score": 2.3,
      "keywordHits": 1,
      "kept": false,
      "reason": "keyword_hits_below_min"
    }
  ]
}
```

This enables data-driven threshold tuning without guesswork.

## Files to Modify

| File                                  | Change                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `server/database/knowledge.ts`        | Add `getDocFrequencies()` method                                               |
| `server/utils/knowledge-injection.ts` | Add IDF filter, keyword hit filter, update thresholds, enhance event recording |

## Observability Impact

The existing efficiency panel (`EfficiencyMonitor.tsx → useObservability.ts → GET /api/internal/knowledge/observability`) reads aggregate metrics from `knowledge_events`. This change does NOT require UI modifications, but one metric's semantics shifts:

| Metric     | Before                      | After                      | Impact                                                                                                                                                                           |
| ---------- | --------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FTS 命中率 | `ftsCount / total`          | Same                       | None                                                                                                                                                                             |
| 回退率     | `fallbackCount / total`     | Same                       | None                                                                                                                                                                             |
| 空注入率   | `emptyCount / total`        | Same formula, may decrease | Values change, semantics unchanged                                                                                                                                               |
| 过滤率     | `1 - filtered / candidates` | Same formula               | **Semantic shift**: previously reflected BM25-only filtering; now `candidates` is reduced by keyword hit filter first, so the rate reflects BM25 filtering on a pre-filtered set |

The `per_entry_scores` data in `metadata` is additive — existing code that reads `metadata` (e.g. extraction dedup stats) is unaffected since it accesses different keys.

**No UI changes needed.** The semantic shift in filter rate is acceptable for now. If per-layer filtering visibility is needed later, separate counters can be added to the event record as an incremental improvement.

## Testing Strategy

### Unit Tests (pre-merge gate)

Add tests in `server/__tests__/knowledge-injection.test.ts`:

1. **IDF filtering**:
   - Mock `getDocFrequencies()` returning high DF for "消息" (>50%) → verify it's removed
   - Verify floor guarantee: when all keywords exceed threshold, keep 2 lowest-DF words
   - Edge case: fewer than 2 keywords input → no filtering

2. **Multi-keyword hit count**:
   - 6 keywords → require 3 hits: entry with 1 hit dropped, entry with 3 hits kept
   - 3 keywords → require 1 hit: entry with 1 hit kept
   - Edge case: 0 keywords → no filtering applied

3. **Threshold changes**:
   - Verify new default thresholds (pattern=3.0, fact=2.5, decision=2.0)
   - Verify env var override still works

### Integration Verification (manual, pre-merge)

Reproduce the original bug scenario on the worktree dev server:

1. Start worktree dev server
2. Create a session with the same archaeology extraction prompt
3. Check injection logs — the 3 OOM/recursion/performance entries should no longer appear
4. Verify that relevant entries (extraction workflow, quality criteria) are injected instead

## Risks

- **IDF instability with small corpus**: When knowledge store has < 20 entries, DF ratios are noisy. Mitigated by the floor guarantee (keep ≥ 2 keywords).
- **`content.includes()` for CJK**: Chinese substring matching may produce false positives (e.g. "消" matching "消息"). Acceptable for a coarse pre-filter — BM25 threshold handles fine-grained scoring.
