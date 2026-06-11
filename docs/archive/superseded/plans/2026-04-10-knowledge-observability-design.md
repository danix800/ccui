---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-knowledge-observability-design.md
---

# Knowledge System Observability & Feedback Loop Design

**Date**: 2026-04-10
**Branch**: feature/decentralized-memory
**Status**: Approved

## Overview

Build a comprehensive observability framework for the knowledge memory system, covering injection quality monitoring, dual-dimension human/agent feedback, adaptive threshold tuning, and extraction quality evaluation. This framework closes the feedback loop between knowledge injection, usage, and lifecycle management.

## Design Decisions

| Decision        | Choice                      | Rationale                                                         |
| --------------- | --------------------------- | ----------------------------------------------------------------- |
| Event storage   | SQLite table                | Queryable, consistent with existing DB, enables SQL aggregation   |
| Feedback UI     | Backend-only this iteration | Decouple data model from UI, iterate UI separately                |
| Adaptive tuning | Auto + guardrails           | Automated calibration within bounds, all adjustments auditable    |
| Dashboard       | FloatingMemory tab          | Minimal UI change, reuses existing floating window infrastructure |

---

## Module 1: Data Layer

### 1.1 knowledge_events Table

Structured event log replacing scattered debug logging. All injection, extraction, feedback, and calibration events are persisted here.

```sql
CREATE TABLE knowledge_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  -- Injection: 'injection_fts', 'injection_fallback', 'injection_empty'
  -- Extraction: 'extraction_auto', 'extraction_archaeology'
  -- Feedback:  'feedback_relevance', 'feedback_quality'
  -- Tuning:    'threshold_adjusted'

  session_id TEXT,
  project_path TEXT,

  -- Injection event fields
  keywords TEXT,            -- JSON array: extracted keywords
  fts_query TEXT,           -- raw FTS5 query sent to DB
  candidates_count INTEGER, -- before score filtering
  filtered_count INTEGER,   -- after score filtering
  injected_count INTEGER,   -- final injected count
  injected_ids TEXT,        -- JSON array of entry IDs
  dropped TEXT,             -- JSON array: [{id, category, score, threshold}]

  -- Extraction event fields
  entry_id TEXT,            -- created or matched entry
  extraction_method TEXT,   -- 'auto', 'archaeology', 'manual'
  dedup_matched_id TEXT,    -- existing entry matched during dedup (null if new)

  -- Feedback event fields
  rating_type TEXT,         -- 'relevance' | 'quality'
  rating TEXT,              -- 'positive' | 'negative'
  feedback_source TEXT,     -- 'human' | 'agent'

  -- Threshold adjustment fields
  config_key TEXT,          -- which parameter was adjusted
  old_value REAL,
  new_value REAL,

  -- Generic
  metadata TEXT,            -- JSON, extensible
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_ke_type ON knowledge_events(event_type);
CREATE INDEX idx_ke_session ON knowledge_events(session_id);
CREATE INDEX idx_ke_created ON knowledge_events(created_at);
CREATE INDEX idx_ke_entry ON knowledge_events(entry_id);
```

### 1.2 knowledge_feedback Table Extension

Add two columns to the existing append-only feedback table:

```sql
ALTER TABLE knowledge_feedback ADD COLUMN rating_type TEXT DEFAULT 'relevance';
ALTER TABLE knowledge_feedback ADD COLUMN source TEXT DEFAULT 'human';
```

- `rating_type`: `'relevance'` (was this injection appropriate in this context?) or `'quality'` (is the knowledge itself correct/useful?)
- `source`: `'human'` or `'agent'`
- Backward compatible: existing rows default to `rating_type='relevance'`, `source='human'`

### 1.3 knowledge_config Table

Runtime-tunable parameters with guardrails, replacing fixed env vars.

```sql
CREATE TABLE knowledge_config (
  key TEXT PRIMARY KEY,
  value REAL NOT NULL,
  min_bound REAL,       -- guardrail lower bound
  max_bound REAL,       -- guardrail upper bound
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT       -- 'auto' | 'human'
);
```

**Initial seed values** (from current env var defaults):

| key                          | value | min_bound | max_bound |
| ---------------------------- | ----- | --------- | --------- |
| `score_threshold_gotcha`     | 0.5   | 0.1       | 5.0       |
| `score_threshold_preference` | 0.5   | 0.1       | 5.0       |
| `score_threshold_fact`       | 2.0   | 0.5       | 10.0      |
| `score_threshold_pattern`    | 2.0   | 0.5       | 10.0      |
| `score_threshold_decision`   | 1.5   | 0.3       | 8.0       |
| `calibration_window`         | 50    | 20        | 200       |

**Read priority**: `env var > knowledge_config table > hardcoded default`

---

## Module 2: Feedback Loop — Dual-Dimension Feedback

### 2.1 Two Independent Dimensions

| Dimension     | Question                                         | Affects                     |
| ------------- | ------------------------------------------------ | --------------------------- |
| **Relevance** | Was this knowledge relevant to the current task? | Score threshold calibration |
| **Quality**   | Is this knowledge itself correct and useful?     | Entry confidence directly   |

A correct knowledge entry injected into an irrelevant context should receive relevance 👎 but quality 👍. These two signals must not be conflated.

### 2.2 Confidence Adjustment Rules

```typescript
// Only quality feedback adjusts confidence directly
const CONFIDENCE_DELTA = {
  quality: { human: 0.15, agent: 0.05 },
  // relevance does NOT adjust confidence
};
```

- **quality positive** → confidence += delta (capped at 0.95)
- **quality negative** → confidence -= delta (floor at 0.1)
- **relevance positive/negative** → no confidence change; feeds into threshold calibration

### 2.3 Modified submitFeedback API

```typescript
// POST /api/internal/knowledge/:id/feedback
interface FeedbackRequest {
  sessionId: string;
  rating: 'good' | 'poor'; // existing values, backward compatible
  refType: string; // existing field
  ratingType?: 'relevance' | 'quality'; // NEW, default 'relevance'
  source?: 'human' | 'agent'; // NEW, default 'human'
}
```

On submit:

1. Write to `knowledge_feedback` (with new columns)
2. Write `feedback_relevance` or `feedback_quality` event to `knowledge_events`
3. If `ratingType === 'quality'`: adjust confidence using delta table
4. If `ratingType === 'relevance'` && `rating === 'poor'`: record as negative signal for threshold calibration

---

## Module 3: Adaptive Threshold Tuning

### 3.1 Trigger

After each `buildKnowledgeBlock()` call, check event count since last calibration:

```typescript
const CALIBRATION_WINDOW = getConfig('calibration_window', 50);

// Count injection events since last threshold_adjusted event
const recentCount = countEventsSince(lastCalibrationTime, ['injection_fts', 'injection_fallback']);
if (recentCount >= CALIBRATION_WINDOW) {
  calibrateThresholds();
}
```

### 3.2 Per-Category Calibration Algorithm

For each category independently:

```
1. Collect last CALIBRATION_WINDOW injection events
2. For each event, compute filter_rate = dropped[category] / candidates[category]
3. Compute avg_filter_rate across window

4. If avg_filter_rate > 0.7 → threshold too high → new_threshold = current * 0.8
5. If avg_filter_rate < 0.1 → threshold too low → new_threshold = current * 1.2
6. Else → threshold appropriate → no change

7. Factor in relevance feedback:
   - Count negative relevance feedbacks on entries of this category in the window
   - If negatives > 3 → bias toward raising threshold (multiply by additional 1.1)

8. Clamp to [min_bound, max_bound]
9. Write to knowledge_config
10. Record threshold_adjusted event
```

### 3.3 Guardrails

| Guardrail                  | Value                     | Purpose                                                  |
| -------------------------- | ------------------------- | -------------------------------------------------------- |
| Min bound per category     | See §1.3                  | Prevent threshold from going to zero (inject everything) |
| Max bound per category     | See §1.3                  | Prevent threshold from blocking all entries              |
| Max adjustment per step    | ±20%                      | Prevent oscillation                                      |
| Min events for calibration | 20                        | Don't calibrate on too little data                       |
| Audit trail                | threshold_adjusted events | All adjustments are reviewable                           |

### 3.4 Config Read in buildKnowledgeBlock

Replace current env-var-only reads:

```typescript
// Current:
const threshold = parseFloat(process.env.KNOWLEDGE_MIN_SCORE_GOTCHA ?? '0.5');

// New:
const threshold = getThreshold('gotcha');

function getThreshold(category: string): number {
  // env var override (for debugging)
  const envKey = `KNOWLEDGE_MIN_SCORE_${category.toUpperCase()}`;
  if (process.env[envKey]) return parseFloat(process.env[envKey]!);

  // config table (set by auto-calibration or human)
  const config = getConfig(`score_threshold_${category}`);
  if (config != null) return config;

  // hardcoded default
  return DEFAULT_THRESHOLDS[category] ?? 1.0;
}
```

---

## Module 4: Extraction Quality Framework

### 4.1 Extraction Event Recording

Every auto-extraction or archaeology extraction writes a `knowledge_events` row:

```typescript
recordEvent({
  event_type: 'extraction_auto', // or 'extraction_archaeology'
  session_id: sourceSessionId,
  entry_id: newOrMatchedEntryId,
  extraction_method: 'auto',
  dedup_matched_id: existingEntryId ?? null,
  metadata: JSON.stringify({
    sourceContentPreview: content.slice(0, 200),
    assignedCategory: 'gotcha',
    assignedConfidence: 0.5,
  }),
});
```

### 4.2 Extraction Quality Metrics

Computed from `knowledge_events` via SQL aggregation:

| Metric                    | Computation                                                            |
| ------------------------- | ---------------------------------------------------------------------- |
| **Dedup hit rate**        | `COUNT(dedup_matched_id IS NOT NULL) / COUNT(*)` for extraction events |
| **Survival rate (30d)**   | Entries extracted > 30 days ago still with status='active'             |
| **Citation rate**         | Extracted entries appearing in injection events' `injected_ids`        |
| **Confidence trajectory** | Average confidence delta (current - initial) for extracted entries     |

### 4.3 Extraction → Injection Feedback Loop

When an extracted entry gets injected and the user gives feedback:

- quality 👍 → confidence rises → entry becomes more prominent
- quality 👎 → confidence drops → eventually deprecated
- relevance 👎 → threshold calibration → better targeting

This creates a natural quality filter: low-quality extracted knowledge gets demoted without manual intervention.

---

## Module 5: Observability API & Dashboard

### 5.1 API Endpoint

`GET /api/internal/knowledge/observability?days=7`

```typescript
interface ObservabilityResponse {
  injection: {
    totalEvents: number;
    ftsHitRate: number; // % of sessions where FTS found results
    fallbackRate: number; // % that fell back to gotcha/preference
    emptyRate: number; // % with no injection at all
    avgInjectedCount: number;
    scoreDistribution: Record<
      string,
      {
        min: number;
        max: number;
        median: number;
        p25: number;
        p75: number;
      }
    >;
    filterRate: number; // % of candidates dropped by score filter
  };
  feedback: {
    relevance: { positive: number; negative: number };
    quality: { positive: number; negative: number };
    bySource: { human: number; agent: number };
  };
  extraction: {
    totalExtracted: number;
    dedupHitRate: number;
    survivalRate30d: number;
    citationRate: number;
  };
  thresholds: Record<
    string,
    {
      value: number;
      minBound: number;
      maxBound: number;
      lastAdjusted: string;
      adjustedBy: string;
    }
  >;
  recentAdjustments: Array<{
    configKey: string;
    oldValue: number;
    newValue: number;
    timestamp: string;
  }>;
}
```

### 5.2 FloatingMemory Tab

Add a second tab to the FloatingMemory floating window:

- **Tab 1: Knowledge Base** (existing functionality — entry list, filters, add form)
- **Tab 2: Efficiency Monitor** (new — observability dashboard)

Tab 2 content (design details in implementation phase):

- **Injection metrics**: hit rate, fallback rate, avg injected count
- **Score distribution**: per-category mini sparklines or bar charts
- **Feedback summary**: relevance/quality positive/negative counts
- **Threshold config**: current values with guardrail bounds, last adjustment time
- **Extraction metrics**: dedup rate, survival rate, citation rate

---

## Knowledge Lifecycle — Complete Picture

```
                    ┌─────────────────────────────────────────┐
                    │         KNOWLEDGE LIFECYCLE              │
                    │                                          │
  ┌─────────┐      │  ┌──────────┐    ┌──────────┐           │
  │ Session  │──────┤──│ Extract  │───▶│ Validate │           │
  │ (source) │      │  │ (auto/   │    │ (dedup,  │           │
  └─────────┘      │  │  archeo) │    │  score)  │           │
                    │  └──────────┘    └────┬─────┘           │
                    │                       │                  │
                    │               ┌───────▼───────┐         │
                    │               │   Store       │         │
                    │               │ (confidence   │         │
                    │               │  0.5 initial) │         │
                    │               └───────┬───────┘         │
                    │                       │                  │
  ┌─────────┐      │  ┌──────────┐  ┌──────▼──────┐         │
  │ Session  │◀─────┤──│ Inject   │◀─│  Select     │         │
  │ (target) │      │  │ (FTS +   │  │ (score +    │         │
  └─────┬────┘      │  │  format) │  │  threshold) │         │
        │           │  └──────────┘  └─────────────┘         │
        │           │                       ▲                  │
        │           │                       │                  │
  ┌─────▼────┐      │  ┌──────────┐  ┌──────┴──────┐         │
  │ Feedback │──────┤──│ Record   │──│ Calibrate   │         │
  │ (human/  │      │  │ (events  │  │ (adaptive   │         │
  │  agent)  │      │  │  table)  │  │  thresholds)│         │
  └──────────┘      │  └──────────┘  └─────────────┘         │
                    │                                          │
                    │  quality feedback ──▶ confidence ±       │
                    │  relevance feedback ──▶ threshold cal.   │
                    └─────────────────────────────────────────┘
```

---

## Implementation Priority

| Phase  | Scope                                                           | Dependencies  |
| ------ | --------------------------------------------------------------- | ------------- |
| **P0** | knowledge_events table + event recording in buildKnowledgeBlock | None          |
| **P0** | knowledge_feedback extension (rating_type, source columns)      | None          |
| **P1** | knowledge_config table + getThreshold() replacing env vars      | P0            |
| **P1** | Observability API endpoint                                      | P0            |
| **P1** | Adaptive threshold calibration                                  | P0, P1 config |
| **P2** | Extraction event recording hooks                                | P0            |
| **P2** | FloatingMemory efficiency tab                                   | P1 API        |
| **P3** | Extraction quality metrics aggregation                          | P2            |
