---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-knowledge-observability-plan.md
---

# Knowledge System Observability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a complete observability framework for the knowledge memory system — structured event logging, dual-dimension feedback, adaptive threshold tuning, extraction quality tracking, and an observability API.

**Architecture:** Three new SQLite tables (`knowledge_events`, `knowledge_config` + 2 columns on `knowledge_feedback`). Event recording hooks in `buildKnowledgeBlock()`. Config-driven thresholds with auto-calibration. New `/observability` API endpoint. FloatingMemory tab (UI) deferred to separate plan.

**Tech Stack:** TypeScript, better-sqlite3, Express

---

## Context for the Implementer

### Design Document

Full design rationale: `docs/plans/2026-04-10-knowledge-observability-design.md`

### Key Files

| File                                  | Role                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `server/database/connection.ts`       | DB migrations — add tables + columns (line 845 = last feedback migration)             |
| `server/database/knowledge.ts`        | DB operations — add event recording + config methods (knowledgeDb ends at ~line 1003) |
| `server/repositories/knowledge.ts`    | Repository wrapper — modify `submitFeedback()` (lines 300-322)                        |
| `server/utils/knowledge-injection.ts` | Injection pipeline — replace env var reads, add event recording (lines 238-384)       |
| `server/routes/internal/knowledge.ts` | API routes — modify feedback endpoint, add observability endpoint                     |

### Current Feedback Flow

```
UI thumbs up/down → POST /knowledge/:id/feedback
  → knowledgeRepo.submitFeedback(entryId, sessionId, rating, refType)
    → knowledgeDb.reinforceConfidence(entryId, ±0.05)
    → knowledgeDb.insertFeedback(entryId, sessionId, rating, refType)
```

---

## Task 1: Database Migrations — New Tables + Columns

**Files:**

- Modify: `server/database/connection.ts` (insert after line 845, before the closing `}` of the knowledge migration block at line 846)

### Step 1: Add knowledge_events table migration

Insert a new migration block after line 845 (after the `knowledge_feedback` UNIQUE constraint migration):

```typescript
// Migration: Create knowledge_events table for observability
{
  const eventsTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_events'")
    .all() as TableInfo[];
  if (eventsTables.length === 0) {
    log.info('Running migration: Creating knowledge_events table');
    db.exec(`
          CREATE TABLE IF NOT EXISTS knowledge_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            session_id TEXT,
            project_path TEXT,
            keywords TEXT,
            fts_query TEXT,
            candidates_count INTEGER,
            filtered_count INTEGER,
            injected_count INTEGER,
            injected_ids TEXT,
            dropped TEXT,
            entry_id TEXT,
            extraction_method TEXT,
            dedup_matched_id TEXT,
            rating_type TEXT,
            rating TEXT,
            feedback_source TEXT,
            config_key TEXT,
            old_value REAL,
            new_value REAL,
            metadata TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_ke_type ON knowledge_events(event_type);
          CREATE INDEX IF NOT EXISTS idx_ke_session ON knowledge_events(session_id);
          CREATE INDEX IF NOT EXISTS idx_ke_created ON knowledge_events(created_at);
          CREATE INDEX IF NOT EXISTS idx_ke_entry ON knowledge_events(entry_id);
        `);
  }
}
```

### Step 2: Add knowledge_config table migration

Immediately after the above block:

```typescript
// Migration: Create knowledge_config table for tunable parameters
{
  const configTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_config'")
    .all() as TableInfo[];
  if (configTables.length === 0) {
    log.info('Running migration: Creating knowledge_config table');
    db.exec(`
          CREATE TABLE IF NOT EXISTS knowledge_config (
            key TEXT PRIMARY KEY,
            value REAL NOT NULL,
            min_bound REAL,
            max_bound REAL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_by TEXT
          );
        `);
    // Seed default threshold values
    const seeds = [
      ['score_threshold_gotcha', 0.5, 0.1, 5.0],
      ['score_threshold_preference', 0.5, 0.1, 5.0],
      ['score_threshold_fact', 2.0, 0.5, 10.0],
      ['score_threshold_pattern', 2.0, 0.5, 10.0],
      ['score_threshold_decision', 1.5, 0.3, 8.0],
      ['calibration_window', 50, 20, 200],
    ] as const;
    const insert = db.prepare(
      `INSERT OR IGNORE INTO knowledge_config (key, value, min_bound, max_bound, updated_by)
           VALUES (?, ?, ?, ?, 'system')`
    );
    for (const [key, value, min, max] of seeds) {
      insert.run(key, value, min, max);
    }
  }
}
```

### Step 3: Add rating_type and source columns to knowledge_feedback

Immediately after:

```typescript
// Migration: Add rating_type and source columns to knowledge_feedback
{
  const kfCols = db.pragma('table_info(knowledge_feedback)') as ColumnInfo[];
  const kfColNames = kfCols.map((col) => col.name);
  if (!kfColNames.includes('rating_type')) {
    log.info('Running migration: Adding rating_type and source to knowledge_feedback');
    db.exec(`
          ALTER TABLE knowledge_feedback ADD COLUMN rating_type TEXT DEFAULT 'relevance';
          ALTER TABLE knowledge_feedback ADD COLUMN source TEXT DEFAULT 'human';
        `);
  }
}
```

### Step 4: Verify typecheck

Run: `npm run typecheck`

### Step 5: Commit

```bash
git add server/database/connection.ts
git commit -m "feat: add knowledge_events, knowledge_config tables and feedback columns"
```

---

## Task 2: Database Operations — Event Recording + Config Methods

**Files:**

- Modify: `server/database/knowledge.ts` (add methods before `knowledgeDb` closing brace)

### Step 1: Add event types and interfaces

Add after the existing `ListKnowledgeOptions` interface (around line 102):

```typescript
export type KnowledgeEventType =
  | 'injection_fts'
  | 'injection_fallback'
  | 'injection_empty'
  | 'extraction_auto'
  | 'extraction_archaeology'
  | 'feedback_relevance'
  | 'feedback_quality'
  | 'threshold_adjusted';

export interface RecordEventOptions {
  eventType: KnowledgeEventType;
  sessionId?: string;
  projectPath?: string;
  // Injection fields
  keywords?: string[];
  ftsQuery?: string;
  candidatesCount?: number;
  filteredCount?: number;
  injectedCount?: number;
  injectedIds?: string[];
  dropped?: Array<{ id: string; category: string; score?: number; threshold: number }>;
  // Extraction fields
  entryId?: string;
  extractionMethod?: string;
  dedupMatchedId?: string;
  // Feedback fields
  ratingType?: 'relevance' | 'quality';
  rating?: 'positive' | 'negative';
  feedbackSource?: 'human' | 'agent';
  // Threshold fields
  configKey?: string;
  oldValue?: number;
  newValue?: number;
  // Generic
  metadata?: Record<string, unknown>;
}
```

### Step 2: Add database methods to knowledgeDb

Add these methods inside the `knowledgeDb` object, before the closing `};` (before the `getFeedbacksForSession` method's closing, add after it):

```typescript
  // ── Knowledge Events (Observability) ────────────────────────────────

  recordEvent: (options: RecordEventOptions): void => {
    db.prepare(
      `INSERT INTO knowledge_events (
        event_type, session_id, project_path,
        keywords, fts_query, candidates_count, filtered_count,
        injected_count, injected_ids, dropped,
        entry_id, extraction_method, dedup_matched_id,
        rating_type, rating, feedback_source,
        config_key, old_value, new_value,
        metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      options.eventType,
      options.sessionId ?? null,
      options.projectPath ?? null,
      options.keywords ? JSON.stringify(options.keywords) : null,
      options.ftsQuery ?? null,
      options.candidatesCount ?? null,
      options.filteredCount ?? null,
      options.injectedCount ?? null,
      options.injectedIds ? JSON.stringify(options.injectedIds) : null,
      options.dropped ? JSON.stringify(options.dropped) : null,
      options.entryId ?? null,
      options.extractionMethod ?? null,
      options.dedupMatchedId ?? null,
      options.ratingType ?? null,
      options.rating ?? null,
      options.feedbackSource ?? null,
      options.configKey ?? null,
      options.oldValue ?? null,
      options.newValue ?? null,
      options.metadata ? JSON.stringify(options.metadata) : null
    );
  },

  countEventsSince: (since: string, eventTypes: KnowledgeEventType[]): number => {
    const placeholders = eventTypes.map(() => '?').join(', ');
    const row = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM knowledge_events
         WHERE event_type IN (${placeholders}) AND created_at > ?`
      )
      .get(...eventTypes, since) as { cnt: number };
    return row.cnt;
  },

  getRecentEvents: (
    eventTypes: KnowledgeEventType[],
    limit: number = 50
  ): Array<{ event_type: string; [key: string]: unknown }> => {
    const placeholders = eventTypes.map(() => '?').join(', ');
    return db
      .prepare(
        `SELECT * FROM knowledge_events
         WHERE event_type IN (${placeholders})
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(...eventTypes, limit) as Array<{ event_type: string; [key: string]: unknown }>;
  },

  // ── Knowledge Config ────────────────────────────────────────────────

  getConfig: (key: string): { value: number; minBound: number | null; maxBound: number | null } | null => {
    const row = db
      .prepare('SELECT value, min_bound, max_bound FROM knowledge_config WHERE key = ?')
      .get(key) as { value: number; min_bound: number | null; max_bound: number | null } | undefined;
    if (!row) return null;
    return { value: row.value, minBound: row.min_bound, maxBound: row.max_bound };
  },

  setConfig: (key: string, value: number, updatedBy: 'auto' | 'human' = 'auto'): void => {
    db.prepare(
      `INSERT INTO knowledge_config (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP`
    ).run(key, value, updatedBy, value, updatedBy);
  },

  getAllConfig: (): Array<{
    key: string;
    value: number;
    minBound: number | null;
    maxBound: number | null;
    updatedAt: string;
    updatedBy: string | null;
  }> => {
    return db
      .prepare(
        `SELECT key, value, min_bound as minBound, max_bound as maxBound,
                updated_at as updatedAt, updated_by as updatedBy
         FROM knowledge_config ORDER BY key`
      )
      .all() as Array<{
        key: string;
        value: number;
        minBound: number | null;
        maxBound: number | null;
        updatedAt: string;
        updatedBy: string | null;
      }>;
  },

  // ── Extended Feedback (with rating_type and source) ─────────────────

  insertFeedbackExtended: (
    entryId: string,
    sessionId: string,
    rating: string,
    refType: string,
    ratingType: 'relevance' | 'quality' = 'relevance',
    source: 'human' | 'agent' = 'human'
  ): void => {
    db.prepare(
      `INSERT INTO knowledge_feedback (entry_id, session_id, rating, ref_type, rating_type, source)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(entryId, sessionId, rating, refType, ratingType, source);
  },
```

### Step 3: Export new types

Update the existing export at the bottom of the file. The `RecordEventOptions` and `KnowledgeEventType` types are already exported via `export type` / `export interface` declarations.

### Step 4: Verify typecheck

Run: `npm run typecheck`

### Step 5: Commit

```bash
git add server/database/knowledge.ts
git commit -m "feat: add knowledge event recording, config, and extended feedback DB operations"
```

---

## Task 3: Repository Layer — Dual-Dimension Feedback

**Files:**

- Modify: `server/repositories/knowledge.ts` (lines 296-322)

### Step 1: Update submitFeedback method

Replace the existing `submitFeedback` method (lines 300-322) with:

```typescript
  submitFeedback(
    entryId: string,
    sessionId: string,
    rating: 'good' | 'poor',
    refType: string,
    ratingType: 'relevance' | 'quality' = 'relevance',
    source: 'human' | 'agent' = 'human'
  ): { success: boolean; confidence: number } {
    // Only quality feedback adjusts confidence directly
    if (ratingType === 'quality') {
      const delta = rating === 'good'
        ? (source === 'human' ? 0.15 : 0.05)
        : (source === 'human' ? -0.15 : -0.05);

      knowledgeDb.reinforceConfidence(entryId, delta, 0.95);

      // Clamp confidence to floor 0.1
      const entry = knowledgeDb.getById(entryId);
      if (entry && entry.confidence < 0.1) {
        knowledgeDb.update(entryId, { confidence: 0.1 });
      }
    }

    // Append feedback log with extended fields
    knowledgeDb.insertFeedbackExtended(entryId, sessionId, rating, refType, ratingType, source);

    // Record event for observability
    knowledgeDb.recordEvent({
      eventType: ratingType === 'quality' ? 'feedback_quality' : 'feedback_relevance',
      sessionId,
      entryId,
      ratingType,
      rating: rating === 'good' ? 'positive' : 'negative',
      feedbackSource: source,
    });

    const updated = knowledgeDb.getById(entryId);
    return { success: !!updated, confidence: updated?.confidence ?? 0 };
  }
```

### Step 2: Add imports for new types

At the top of the file, ensure `RecordEventOptions` and `KnowledgeEventType` are available (they should be if exported from `knowledge.ts`). Check the existing import from `@server/database/knowledge` and add any missing types.

### Step 3: Verify typecheck

Run: `npm run typecheck`

### Step 4: Commit

```bash
git add server/repositories/knowledge.ts
git commit -m "feat: dual-dimension feedback with quality/relevance separation"
```

---

## Task 4: API Route — Update Feedback Endpoint

**Files:**

- Modify: `server/routes/internal/knowledge.ts` (lines 395-435)

### Step 1: Update the POST feedback route handler

Replace the handler body (lines 399-434) with:

```typescript
(req: Request, res: Response): void => {
  try {
    const { sessionId, rating, refType, ratingType, source } = req.body as {
      sessionId?: string;
      rating?: string;
      refType?: string;
      ratingType?: string;
      source?: string;
    };

    if (!sessionId || !rating || !refType) {
      res.status(400).json({ error: 'sessionId, rating, and refType are required' });
      return;
    }

    if (!['good', 'poor'].includes(rating)) {
      res.status(400).json({ error: 'rating must be good or poor' });
      return;
    }

    const validRatingTypes = ['relevance', 'quality'];
    const validSources = ['human', 'agent'];

    const result = knowledgeRepo.submitFeedback(
      req.params.id,
      sessionId,
      rating as 'good' | 'poor',
      refType,
      validRatingTypes.includes(ratingType ?? '')
        ? (ratingType as 'relevance' | 'quality')
        : 'relevance',
      validSources.includes(source ?? '') ? (source as 'human' | 'agent') : 'human'
    );

    if (!result.success) {
      res.status(404).json({ error: 'Entry not found' });
      return;
    }

    res.json({
      success: true,
      confidence: result.confidence,
      rating,
      ratingType: ratingType ?? 'relevance',
    });
  } catch (error) {
    log.error('Knowledge: feedback error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
};
```

### Step 2: Verify typecheck

Run: `npm run typecheck`

### Step 3: Commit

```bash
git add server/routes/internal/knowledge.ts
git commit -m "feat: extend feedback API with ratingType and source parameters"
```

---

## Task 5: Event Recording in buildKnowledgeBlock

**Files:**

- Modify: `server/utils/knowledge-injection.ts` (lines 238-384)

### Step 1: Add import for knowledgeDb

Add to existing imports:

```typescript
import { knowledgeDb } from '@server/database/knowledge';
```

### Step 2: Create getThreshold helper function

Add before `buildKnowledgeBlock()` (around line 235):

```typescript
const DEFAULT_THRESHOLDS: Record<string, number> = {
  gotcha: 0.5,
  preference: 0.5,
  fact: 2.0,
  pattern: 2.0,
  decision: 1.5,
};

function getThreshold(category: string): number {
  // Priority: env var > config table > hardcoded default
  const envKey = `KNOWLEDGE_MIN_SCORE_${category.toUpperCase()}`;
  if (process.env[envKey]) return parseFloat(process.env[envKey]!);

  const config = knowledgeDb.getConfig(`score_threshold_${category}`);
  if (config) return config.value;

  return DEFAULT_THRESHOLDS[category] ?? 1.0;
}
```

### Step 3: Replace SCORE_THRESHOLDS block

Replace lines 295-301 (the `const SCORE_THRESHOLDS` block) with:

```typescript
const SCORE_THRESHOLDS: Record<string, number> = {
  gotcha: getThreshold('gotcha'),
  preference: getThreshold('preference'),
  fact: getThreshold('fact'),
  pattern: getThreshold('pattern'),
  decision: getThreshold('decision'),
};
```

### Step 4: Add event recording before final return

Insert event recording after the final debug log (after line 378, before line 380 `return`):

```typescript
// Record injection event for observability
const wasFallback = taskContext && allEntries.length > 0 && !rawFtsQuery;
// Determine event type based on which path was taken
let injectionEventType: 'injection_fts' | 'injection_fallback' | 'injection_empty';
if (limited.length === 0) {
  injectionEventType = 'injection_empty';
} else if (taskContext && keywords && keywords.length > 0 && ftsHitCount > 0) {
  injectionEventType = 'injection_fts';
} else {
  injectionEventType = 'injection_fallback';
}
```

But wait — this needs access to variables from earlier in the function. Let me restructure. Instead, we should record the event by tracking state through the function.

**Revised approach:** Add tracking variables at the top of the function, populate them through the flow, and record the event before returning.

Add after line 252 (`scopes.push...`):

```typescript
// Track injection path for event recording
let injectionPath: 'fts' | 'fallback' | 'empty' = 'empty';
let ftsKeywords: string[] = [];
let ftsQuery = '';
let candidatesBeforeFilter = 0;
```

After line 261 (`rawFtsQuery = keywords.join(' OR ')`), add:

```typescript
ftsKeywords = keywords;
ftsQuery = rawFtsQuery;
```

After line 268 (`allEntries = knowledgeRepo.query(...)`), update:

```typescript
if (allEntries.length > 0) {
  injectionPath = 'fts';
}
```

After line 286 (`allEntries = knowledgeRepo.query(...)` in fallback), update:

```typescript
if (allEntries.length > 0) {
  injectionPath = 'fallback';
}
```

Before the score filtering (before line 303), add:

```typescript
candidatesBeforeFilter = allEntries.length;
```

Then, right before the final `return` (line 380), insert:

```typescript
// Record injection event
try {
  knowledgeDb.recordEvent({
    eventType: `injection_${injectionPath}` as
      | 'injection_fts'
      | 'injection_fallback'
      | 'injection_empty',
    sessionId: undefined, // session ID not available here; caller records via addSessionRefs
    projectPath: projectPath,
    keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
    ftsQuery: ftsQuery || undefined,
    candidatesCount: candidatesBeforeFilter,
    filteredCount: allEntries.length,
    injectedCount: limited.length,
    injectedIds: limited.map((e) => e.id),
    dropped: dropped.length > 0 ? dropped : undefined,
    metadata: { thresholds: SCORE_THRESHOLDS },
  });
} catch (e) {
  log.warn('Failed to record injection event', { err: e });
}
```

Note: the `dropped` variable is scoped inside the `if (allEntries.length > 0 && taskContext)` block. Hoist the declaration to function scope — change line 306 from `const dropped` inside the if block to a function-scope variable initialized before the if:

Add after `candidatesBeforeFilter`:

```typescript
let droppedEntries: Array<{
  id: string;
  category: string;
  score: number | undefined;
  threshold: number;
}> = [];
```

Then inside the if block, change from `const dropped: Array<...> = []` to just using `droppedEntries` directly, and rename all references from `dropped` to `droppedEntries`.

Also record the empty case. After line 365 (`if (limited.length === 0) return ...`), change to:

```typescript
if (limited.length === 0) {
  try {
    knowledgeDb.recordEvent({
      eventType: 'injection_empty',
      projectPath: projectPath,
      keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
      ftsQuery: ftsQuery || undefined,
      candidatesCount: candidatesBeforeFilter,
      filteredCount: 0,
      injectedCount: 0,
    });
  } catch (e) {
    log.warn('Failed to record injection event', { err: e });
  }
  return { block: '', injectedEntryIds: [] };
}
```

### Step 5: Verify typecheck

Run: `npm run typecheck`

### Step 6: Commit

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat: record injection events to knowledge_events table with config-driven thresholds"
```

---

## Task 6: Adaptive Threshold Calibration

**Files:**

- Create: `server/utils/knowledge-calibration.ts`

### Step 1: Create the calibration module

```typescript
import { createLogger } from '@server/utils/logger';
import { knowledgeDb } from '@server/database/knowledge';

import type { KnowledgeEventType } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

const DEFAULT_CATEGORIES = ['gotcha', 'preference', 'fact', 'pattern', 'decision'] as const;

/**
 * Check if enough events have accumulated to trigger a calibration cycle.
 * Called after each buildKnowledgeBlock() invocation.
 */
export function maybeCalibrate(): void {
  const windowConfig = knowledgeDb.getConfig('calibration_window');
  const windowSize = windowConfig?.value ?? 50;

  // Find last calibration timestamp
  const lastAdjustment = knowledgeDb.getRecentEvents(['threshold_adjusted'], 1);
  const since =
    lastAdjustment.length > 0 ? (lastAdjustment[0].created_at as string) : '1970-01-01T00:00:00Z';

  const injectionTypes: KnowledgeEventType[] = [
    'injection_fts',
    'injection_fallback',
    'injection_empty',
  ];
  const count = knowledgeDb.countEventsSince(since, injectionTypes);

  if (count < windowSize) return;

  log.info('Knowledge calibration: threshold adjustment triggered', {
    eventsSinceLastCal: count,
    window: windowSize,
  });
  calibrateAllCategories(since);
}

function calibrateAllCategories(since: string): void {
  const injectionTypes: KnowledgeEventType[] = ['injection_fts', 'injection_fallback'];
  const events = knowledgeDb.getRecentEvents(injectionTypes, 200);

  // Filter to events since last calibration
  const relevant = events.filter((e) => (e.created_at as string) > since);
  if (relevant.length < 20) return; // Not enough data

  for (const category of DEFAULT_CATEGORIES) {
    calibrateCategory(category, relevant);
  }
}

function calibrateCategory(
  category: string,
  events: Array<{ event_type: string; [key: string]: unknown }>
): void {
  const configKey = `score_threshold_${category}`;
  const config = knowledgeDb.getConfig(configKey);
  if (!config) return;

  const currentThreshold = config.value;
  const minBound = config.minBound ?? 0.1;
  const maxBound = config.maxBound ?? 10.0;

  // Calculate filter rate for this category from dropped entries
  let totalCandidates = 0;
  let totalDropped = 0;

  for (const event of events) {
    if (!event.dropped) continue;
    try {
      const dropped = JSON.parse(event.dropped as string) as Array<{ category: string }>;
      const catDropped = dropped.filter((d) => d.category === category).length;
      if (catDropped > 0 || (event.candidates_count as number) > 0) {
        totalDropped += catDropped;
        // Estimate candidates for this category (rough — we don't store per-category candidates)
        totalCandidates += catDropped + 1; // At least the dropped ones + assume 1 passed
      }
    } catch {
      // Skip malformed events
    }
  }

  if (totalCandidates < 5) return; // Not enough category-specific data

  const filterRate = totalDropped / totalCandidates;

  // Check for negative relevance feedback signals
  const feedbackEvents = knowledgeDb.getRecentEvents(['feedback_relevance'], 50);
  const negativeRelevance = feedbackEvents.filter((e) => e.rating === 'negative').length;

  let newThreshold = currentThreshold;
  let reason = '';

  if (filterRate > 0.7) {
    // Too aggressive — dropping too many, lower threshold
    newThreshold = currentThreshold * 0.8;
    reason = `filter_rate=${filterRate.toFixed(2)} > 0.7, lowering`;
  } else if (filterRate < 0.1) {
    // Too permissive — letting too much through, raise threshold
    newThreshold = currentThreshold * 1.2;
    reason = `filter_rate=${filterRate.toFixed(2)} < 0.1, raising`;
  }

  // Factor in negative relevance feedback
  if (negativeRelevance > 3) {
    newThreshold *= 1.1;
    reason += (reason ? '; ' : '') + `negative_relevance=${negativeRelevance} > 3, biasing up`;
  }

  // Clamp to guardrails
  newThreshold = Math.max(minBound, Math.min(maxBound, newThreshold));

  // Only update if meaningful change (>1%)
  if (Math.abs(newThreshold - currentThreshold) / currentThreshold < 0.01) return;

  knowledgeDb.setConfig(configKey, newThreshold, 'auto');

  // Record adjustment event
  knowledgeDb.recordEvent({
    eventType: 'threshold_adjusted',
    configKey,
    oldValue: currentThreshold,
    newValue: newThreshold,
    metadata: { reason, filterRate, negativeRelevance, totalCandidates, totalDropped },
  });

  log.info('Knowledge calibration: threshold adjusted', {
    category,
    oldThreshold: currentThreshold.toFixed(3),
    newThreshold: newThreshold.toFixed(3),
    reason,
  });
}
```

### Step 2: Hook calibration into buildKnowledgeBlock

In `server/utils/knowledge-injection.ts`, add import:

```typescript
import { maybeCalibrate } from '@server/utils/knowledge-calibration';
```

Add at the very end of `buildKnowledgeBlock()`, right before the final `return` statement:

```typescript
// Trigger threshold auto-calibration check (runs async, non-blocking)
try {
  maybeCalibrate();
} catch (e) {
  log.warn('Knowledge calibration check failed', { err: e });
}
```

### Step 3: Verify typecheck

Run: `npm run typecheck`

### Step 4: Commit

```bash
git add server/utils/knowledge-calibration.ts server/utils/knowledge-injection.ts
git commit -m "feat: adaptive threshold calibration with guardrails and audit trail"
```

---

## Task 7: Observability API Endpoint

**Files:**

- Modify: `server/routes/internal/knowledge.ts`
- Modify: `server/repositories/knowledge.ts` (add observability aggregation method)

### Step 1: Add observability method to repository

In `server/repositories/knowledge.ts`, add a new method before the closing `}` of the class:

```typescript
  getObservabilityStats(days: number = 7): {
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
      configKey: string | null;
      oldValue: number | null;
      newValue: number | null;
      createdAt: string;
    }>;
  } {
    const since = `datetime('now', '-${days} days')`;

    // Injection stats
    const injectionEvents = db
      .prepare(
        `SELECT event_type, injected_count, candidates_count, filtered_count
         FROM knowledge_events
         WHERE event_type IN ('injection_fts', 'injection_fallback', 'injection_empty')
           AND created_at > ${since}`
      )
      .all() as Array<{
        event_type: string;
        injected_count: number | null;
        candidates_count: number | null;
        filtered_count: number | null;
      }>;

    const total = injectionEvents.length;
    const ftsCount = injectionEvents.filter((e) => e.event_type === 'injection_fts').length;
    const fallbackCount = injectionEvents.filter((e) => e.event_type === 'injection_fallback').length;
    const emptyCount = injectionEvents.filter((e) => e.event_type === 'injection_empty').length;
    const totalInjected = injectionEvents.reduce((sum, e) => sum + (e.injected_count ?? 0), 0);
    const totalCandidates = injectionEvents.reduce((sum, e) => sum + (e.candidates_count ?? 0), 0);
    const totalFiltered = injectionEvents.reduce((sum, e) => sum + (e.filtered_count ?? 0), 0);

    // Feedback stats
    const feedbackRows = db
      .prepare(
        `SELECT rating_type, rating, source, COUNT(*) as cnt
         FROM knowledge_feedback
         WHERE created_at > ${since}
         GROUP BY rating_type, rating, source`
      )
      .all() as Array<{ rating_type: string; rating: string; source: string; cnt: number }>;

    const feedback = {
      relevance: { positive: 0, negative: 0 },
      quality: { positive: 0, negative: 0 },
      bySource: { human: 0, agent: 0 },
    };
    for (const row of feedbackRows) {
      const dim = row.rating_type === 'quality' ? 'quality' : 'relevance';
      const pol = row.rating === 'good' ? 'positive' : 'negative';
      feedback[dim][pol] += row.cnt;
      const src = row.source === 'agent' ? 'agent' : 'human';
      feedback.bySource[src] += row.cnt;
    }

    // Thresholds
    const thresholds = knowledgeDb.getAllConfig();

    // Recent adjustments
    const adjustments = db
      .prepare(
        `SELECT config_key, old_value, new_value, created_at
         FROM knowledge_events
         WHERE event_type = 'threshold_adjusted'
         ORDER BY created_at DESC LIMIT 20`
      )
      .all() as Array<{
        config_key: string | null;
        old_value: number | null;
        new_value: number | null;
        created_at: string;
      }>;

    return {
      injection: {
        totalEvents: total,
        ftsHitRate: total > 0 ? ftsCount / total : 0,
        fallbackRate: total > 0 ? fallbackCount / total : 0,
        emptyRate: total > 0 ? emptyCount / total : 0,
        avgInjectedCount: total > 0 ? totalInjected / total : 0,
        filterRate: totalCandidates > 0 ? 1 - (totalFiltered / totalCandidates) : 0,
      },
      feedback,
      thresholds,
      recentAdjustments: adjustments.map((a) => ({
        configKey: a.config_key,
        oldValue: a.old_value,
        newValue: a.new_value,
        createdAt: a.created_at,
      })),
    };
  }
```

**Note:** This method needs direct `db` access. Add the import at the top of the file:

```typescript
import { db } from '@server/database/connection';
```

### Step 2: Add observability route

In `server/routes/internal/knowledge.ts`, add a new route after the existing metrics endpoint:

```typescript
// ============================================================================
// GET /api/internal/knowledge/observability — injection/feedback/threshold stats
// ============================================================================
router.get('/knowledge/observability', localhostOnly, (req: Request, res: Response): void => {
  try {
    const days = parseInt(req.query.days as string, 10) || 7;
    const stats = knowledgeRepo.getObservabilityStats(days);
    res.json(stats);
  } catch (error) {
    log.error('Knowledge: observability error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

### Step 3: Verify typecheck

Run: `npm run typecheck`

### Step 4: Commit

```bash
git add server/repositories/knowledge.ts server/routes/internal/knowledge.ts
git commit -m "feat: observability API endpoint for injection/feedback/threshold stats"
```

---

## Task 8: Full Integration Check

**Files:** None (verification only)

### Step 1: Run full quality check

Run: `npm run check`
Expected: all checks pass (typecheck + lint + format)

### Step 2: Fix any lint/format issues

```bash
npm run lint:fix
npm run format
```

### Step 3: Commit any fixes

```bash
git add -A
git commit -m "fix: lint and format issues from observability implementation"
```

### Step 4: Start dev server and verify

```bash
LOG_LEVEL=debug npm run dev
```

Check server logs for:

- Migration logs: `Creating knowledge_events table`, `Creating knowledge_config table`, `Adding rating_type and source to knowledge_feedback`
- Injection events: `injection_fts` or `injection_fallback` events recorded (visible via debug log)

### Step 5: Test observability API

```bash
curl http://localhost:3001/api/internal/knowledge/observability?days=7
```

Expected: JSON response with injection, feedback, thresholds, and recentAdjustments fields.

---

## Summary of Changes

| File                                    | Change                                                                                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/database/connection.ts`         | 3 new migration blocks (events table, config table, feedback columns)                                                                         |
| `server/database/knowledge.ts`          | New types + 7 new knowledgeDb methods (recordEvent, countEvents, getRecentEvents, getConfig, setConfig, getAllConfig, insertFeedbackExtended) |
| `server/repositories/knowledge.ts`      | Modified submitFeedback (dual-dimension), new getObservabilityStats                                                                           |
| `server/routes/internal/knowledge.ts`   | Modified feedback endpoint, new observability endpoint                                                                                        |
| `server/utils/knowledge-injection.ts`   | Config-driven thresholds via getThreshold(), event recording in buildKnowledgeBlock                                                           |
| `server/utils/knowledge-calibration.ts` | New module: adaptive threshold calibration with guardrails                                                                                    |
