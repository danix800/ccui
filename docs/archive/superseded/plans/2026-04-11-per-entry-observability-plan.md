---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-per-entry-observability-plan.md
---

# Per-Entry Knowledge Observability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add per-entry injection/drop/feedback counters to knowledge entries and display them in the EntryCard UI.

**Architecture:** Add 5 new columns to `knowledge_entries` via migration, increment them at write time (injection pipeline and feedback API), update the frontend `KnowledgeEntry` type and `EntryCard` meta row to display the new metrics. No new API endpoints needed — existing list API returns all entry fields.

**Tech Stack:** SQLite (better-sqlite3), TypeScript, React, TailwindCSS, i18next

---

### Task 1: Add migration for 5 new columns

**Files:**

- Modify: `server/database/connection.ts:922-923` (after `knowledge_events` migration block)

**Step 1: Add migration block**

Insert after the `knowledge_events` migration closing brace (line 922) and before the `knowledge_config` migration (line 925):

```typescript
// Migration: Add per-entry observability columns to knowledge_entries
{
  const cols = db.prepare("PRAGMA table_info('knowledge_entries')").all() as Array<{
    name: string;
  }>;
  const colNames = cols.map((c) => c.name);
  if (!colNames.includes('injection_count')) {
    log.info('Running migration: Adding per-entry observability columns');
    db.exec(`
          ALTER TABLE knowledge_entries ADD COLUMN injection_count INTEGER DEFAULT 0;
          ALTER TABLE knowledge_entries ADD COLUMN drop_count INTEGER DEFAULT 0;
          ALTER TABLE knowledge_entries ADD COLUMN last_injected_at DATETIME;
          ALTER TABLE knowledge_entries ADD COLUMN feedback_positive INTEGER DEFAULT 0;
          ALTER TABLE knowledge_entries ADD COLUMN feedback_negative INTEGER DEFAULT 0;
        `);
  }
}
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat: add per-entry observability columns migration"
```

---

### Task 2: Update `KnowledgeEntryRow`, `KnowledgeEntry` interface, and `rowToEntry()`

**Files:**

- Modify: `server/database/knowledge.ts:20-33` (KnowledgeEntryRow)
- Modify: `server/database/knowledge.ts:45-64` (KnowledgeEntry)
- Modify: `server/database/knowledge.ts:160-186` (rowToEntry)

**Step 1: Add columns to `KnowledgeEntryRow`**

After `status: string;` (line 32), add:

```typescript
injection_count: number;
drop_count: number;
last_injected_at: string | null;
feedback_positive: number;
feedback_negative: number;
```

**Step 2: Add fields to `KnowledgeEntry`**

After `score?: number;` (line 64), add:

```typescript
injectionCount: number;
dropCount: number;
lastInjectedAt: string | null;
feedbackPositive: number;
feedbackNegative: number;
```

**Step 3: Update `rowToEntry()`**

After `status: row.status as KnowledgeStatus,` (line 179), add:

```typescript
    injectionCount: row.injection_count ?? 0,
    dropCount: row.drop_count ?? 0,
    lastInjectedAt: row.last_injected_at ?? null,
    feedbackPositive: row.feedback_positive ?? 0,
    feedbackNegative: row.feedback_negative ?? 0,
```

**Step 4: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 5: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add per-entry observability fields to knowledge types"
```

---

### Task 3: Add increment methods to knowledge DB

**Files:**

- Modify: `server/database/knowledge.ts:384-394` (after incrementUseCount)

**Step 1: Add three methods**

After the `incrementUseCount` method (line 394), add:

```typescript
  /**
   * Increment injection_count and set last_injected_at for multiple entries.
   */
  incrementInjectionCounts: (ids: string[]): void => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(
      `UPDATE knowledge_entries
       SET injection_count = injection_count + 1, last_injected_at = CURRENT_TIMESTAMP
       WHERE id IN (${placeholders})`
    ).run(...ids);
  },

  /**
   * Increment drop_count for multiple entries.
   */
  incrementDropCounts: (ids: string[]): void => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(
      `UPDATE knowledge_entries
       SET drop_count = drop_count + 1
       WHERE id IN (${placeholders})`
    ).run(...ids);
  },

  /**
   * Increment feedback_positive or feedback_negative for an entry.
   */
  incrementFeedback: (id: string, isPositive: boolean): void => {
    const col = isPositive ? 'feedback_positive' : 'feedback_negative';
    db.prepare(
      `UPDATE knowledge_entries SET ${col} = ${col} + 1 WHERE id = ?`
    ).run(id);
  },
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add incrementInjectionCounts/DropCounts/Feedback methods"
```

---

### Task 4: Call increment methods in injection pipeline

**Files:**

- Modify: `server/utils/knowledge-injection.ts:520-540` (after injection event recording)

**Step 1: Add injection count increment**

After the `recordEvent` try-catch block (line 540), add:

```typescript
// Increment per-entry counters
try {
  knowledgeDb.incrementInjectionCounts(limited.map((e) => e.id));
  const droppedIds = droppedEntries.map((d) => d.id);
  // droppedEntries stores truncated IDs (8 chars) — need full IDs
  // Use perEntryScores which also has truncated IDs, so use the full dropped list from filtering
} catch (e) {
  log.warn('Failed to increment per-entry counters', { err: e });
}
```

Wait — `droppedEntries` stores truncated IDs (`entry.id.slice(0, 8)`). We need full IDs for the DB update. Let me check and collect full dropped IDs properly.

**Revised Step 1: Collect full dropped IDs and increment**

In the score filtering block (around line 415-460), the `droppedEntries` array uses `entry.id.slice(0, 8)`. We need to also collect full IDs. Add a `droppedFullIds` array alongside:

Before the score filtering block (line 405), add:

```typescript
const droppedFullIds: string[] = [];
```

Inside the `else` branch of the score filter (line 434), after `droppedEntries.push(...)`, add:

```typescript
droppedFullIds.push(entry.id);
```

Then after the injection event `recordEvent` try-catch (line 540), add:

```typescript
// Increment per-entry observability counters
try {
  knowledgeDb.incrementInjectionCounts(limited.map((e) => e.id));
  if (droppedFullIds.length > 0) {
    knowledgeDb.incrementDropCounts(droppedFullIds);
  }
} catch (e) {
  log.warn('Failed to increment per-entry counters', { err: e });
}
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat: increment injection/drop counters in buildKnowledgeBlock"
```

---

### Task 5: Call incrementFeedback in feedback API

**Files:**

- Modify: `server/routes/internal/knowledge.ts:436-457` (feedback endpoint)

**Step 1: Add feedback counter increment**

After `const result = knowledgeRepo.submitFeedback(...)` call (line 436-445) and before the `if (!result.success)` check (line 447), add:

```typescript
// Increment per-entry feedback counter
knowledgeDb.incrementFeedback(req.params.id, rating === 'good');
```

Also add the import at the top of the file. Check if `knowledgeDb` is already imported:

```typescript
import { knowledgeDb } from '@server/database/knowledge';
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/routes/internal/knowledge.ts
git commit -m "feat: increment feedback counters in feedback API"
```

---

### Task 6: Update frontend `KnowledgeEntry` type

**Files:**

- Modify: `src/hooks/useKnowledge.ts:13-30`

**Step 1: Add new fields to the interface**

After `lastUsedAt: string | null;` (line 29), add:

```typescript
injectionCount: number;
dropCount: number;
lastInjectedAt: string | null;
feedbackPositive: number;
feedbackNegative: number;
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS (may have warnings about unused fields, that's fine)

**Step 3: Commit**

```bash
git add src/hooks/useKnowledge.ts
git commit -m "feat: add per-entry observability fields to frontend KnowledgeEntry type"
```

---

### Task 7: Update EntryCard meta row in FloatingMemory

**Files:**

- Modify: `src/components/FloatingMemory.tsx:169-191` (meta row)
- Modify: `src/i18n/locales/en/chat.json:416` (i18n key)
- Modify: `src/i18n/locales/zh-CN/chat.json` (i18n key)

**Step 1: Add i18n keys**

In `src/i18n/locales/en/chat.json`, after `"used": "used {{count}}x",` (line 416), add:

```json
      "injected": "↗{{count}}",
      "dropped": "↘{{count}}",
      "lastInjected": "Last injected: {{date}}",
```

In `src/i18n/locales/zh-CN/chat.json`, add corresponding keys in the same location:

```json
      "injected": "↗{{count}}",
      "dropped": "↘{{count}}",
      "lastInjected": "最后注入: {{date}}",
```

**Step 2: Update the meta row JSX**

Replace the meta row content (lines 170-191) with:

```tsx
{
  /* Meta row */
}
<div className="px-2.5 pb-1.5 flex items-center gap-2 text-[10px] text-gray-500 dark:text-gray-400 flex-wrap">
  {entry.tags.length > 0 && (
    <span>
      {entry.tags.map((tag) => (
        <span
          key={tag}
          className="inline-block bg-gray-100 dark:bg-gray-800 rounded px-1 py-0.5 mr-0.5"
        >
          {tag}
        </span>
      ))}
    </span>
  )}
  <span
    className="text-green-600 dark:text-green-400"
    title={
      entry.lastInjectedAt
        ? t('memory.entries.lastInjected', { date: formatDate(entry.lastInjectedAt) })
        : undefined
    }
  >
    {t('memory.entries.injected', { count: entry.injectionCount })}
  </span>
  {entry.dropCount > 0 && (
    <span className="text-orange-500 dark:text-orange-400">
      {t('memory.entries.dropped', { count: entry.dropCount })}
    </span>
  )}
  {(entry.feedbackPositive > 0 || entry.feedbackNegative > 0) && (
    <span>
      {entry.feedbackPositive > 0 && (
        <span className="text-green-600 dark:text-green-400">👍{entry.feedbackPositive}</span>
      )}
      {entry.feedbackNegative > 0 && (
        <span className="ml-0.5 text-red-500 dark:text-red-400">👎{entry.feedbackNegative}</span>
      )}
    </span>
  )}
  <span>{formatDate(entry.updatedAt)}</span>
  {isContested && <span className="text-amber-600 dark:text-amber-400 font-medium">contested</span>}
  {isDeprecated && <span className="text-gray-400 dark:text-gray-500 font-medium">deprecated</span>}
</div>;
```

Note: This removes the old `used N times` line and replaces it with the new injection/drop/feedback metrics.

**Step 3: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 4: Commit**

```bash
git add src/components/FloatingMemory.tsx src/hooks/useKnowledge.ts src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: display per-entry injection/drop/feedback metrics in EntryCard"
```

---

### Task 8: Merge to main

**Step 1: Merge**

```bash
cd /Users/dingfei/Sources/claudecodeui && git merge --ff-only feature/decentralized-memory
```

**Step 2: Restart and verify**

Restart the main server, open the knowledge panel in the UI, and verify:

1. New columns exist in the database (`PRAGMA table_info('knowledge_entries')` shows 5 new cols)
2. EntryCard shows `↗0` for injection count (all zero initially — correct)
3. Create a test session → injection happens → refresh knowledge panel → injection count increments
4. Drop count increments for entries that were candidates but filtered out
