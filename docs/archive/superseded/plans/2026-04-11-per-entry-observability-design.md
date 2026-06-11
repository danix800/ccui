---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-per-entry-observability-design.md
---

# Per-Entry Knowledge Observability Design

**Date**: 2026-04-11
**Branch**: feature/decentralized-memory
**Status**: Approved

## Problem

Knowledge entries have limited per-entry observability. The existing `use_count` tracks API reads (via `findById`), not actual injection frequency. Users cannot see how often an entry is injected into sessions, how often it's filtered out, or what feedback it has received — all of which are critical for tuning knowledge quality.

## Solution: Write-Time Counter Columns

Add 5 new columns to `knowledge_entries` and increment them at write time (during injection and feedback), eliminating the need for post-hoc aggregation from `knowledge_events`.

### New Columns

| Column              | Type     | Default | Incremented When                                                                |
| ------------------- | -------- | ------- | ------------------------------------------------------------------------------- |
| `injection_count`   | INTEGER  | 0       | Entry is included in final injection set (`buildKnowledgeBlock()`)              |
| `drop_count`        | INTEGER  | 0       | Entry is a candidate but filtered out (by score threshold or keyword hit count) |
| `last_injected_at`  | DATETIME | NULL    | Same as `injection_count` (set to `CURRENT_TIMESTAMP`)                          |
| `feedback_positive` | INTEGER  | 0       | User gives relevant/helpful feedback via feedback API                           |
| `feedback_negative` | INTEGER  | 0       | User gives irrelevant feedback via feedback API                                 |

### Write Path Changes

```
buildKnowledgeBlock() → injection event recorded
  → incrementInjectionCounts(injectedIds)    // injection_count++, last_injected_at=now
  → incrementDropCounts(droppedIds)          // drop_count++

POST /knowledge/:id/feedback → feedback event recorded
  → incrementFeedback(entryId, isPositive)   // feedback_positive++ or feedback_negative++
```

### Frontend Display

Current EntryCard meta row:

```
[tags] [used N times] [date] [contested/deprecated]
```

Updated meta row:

```
[tags] [↗ N injected] [↘ N dropped] [👍 N / 👎 N] [date] [contested/deprecated]
```

- `injection_count` and `drop_count` shown as compact icons with counts
- `feedback_positive`/`feedback_negative` shown as thumbs up/down
- `last_injected_at` displayed on hover (tooltip) of the injection count
- Remove the misleading `used N times` (`use_count` tracks API reads, not useful for observability)

## Files to Modify

| File                                  | Change                                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `server/database/connection.ts`       | Migration: ADD 5 columns to `knowledge_entries`                                                                             |
| `server/database/knowledge.ts`        | Add `incrementInjectionCounts()`, `incrementDropCounts()`, `incrementFeedback()`, update row mapping to include new columns |
| `server/utils/knowledge-injection.ts` | Call `incrementInjectionCounts()` and `incrementDropCounts()` after filtering                                               |
| `server/routes/internal/knowledge.ts` | Feedback endpoint calls `incrementFeedback()`                                                                               |
| `src/components/FloatingMemory.tsx`   | Update EntryCard meta row with new metrics, add tooltip for `last_injected_at`                                              |

## Design Decisions

### Why write-time increment instead of post-hoc aggregation?

- **Zero query overhead**: No need to scan `knowledge_events` to aggregate injection counts
- **Always consistent**: Counter is updated atomically with the injection event
- **Simpler API**: List endpoint returns new fields directly, no joins needed

### Why not reuse `use_count`?

`use_count` tracks API reads (every `findById` call), which is a different signal. An entry can have high `use_count` from being viewed in the UI without ever being injected. Keeping them separate avoids semantic confusion.

### Dropped entry tracking

`drop_count` tracks entries that passed FTS matching but were filtered by score threshold or keyword hit count. This helps identify entries that are "almost relevant" — candidates for threshold tuning. Entries that never matched FTS at all are not counted (they weren't candidates).

## Migration Strategy

All 5 columns use `ALTER TABLE ADD COLUMN` with defaults — no table rewrite, no lock contention. Safe for live migration.

```sql
ALTER TABLE knowledge_entries ADD COLUMN injection_count INTEGER DEFAULT 0;
ALTER TABLE knowledge_entries ADD COLUMN drop_count INTEGER DEFAULT 0;
ALTER TABLE knowledge_entries ADD COLUMN last_injected_at DATETIME;
ALTER TABLE knowledge_entries ADD COLUMN feedback_positive INTEGER DEFAULT 0;
ALTER TABLE knowledge_entries ADD COLUMN feedback_negative INTEGER DEFAULT 0;
```

## Backfill Consideration

Existing `knowledge_events` contain historical `injected_ids` and `dropped` data that could be used to backfill counters. However, this is optional — starting from zero with accurate future counting is acceptable. A backfill migration can be added later if needed.
