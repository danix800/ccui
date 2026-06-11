---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-fts-injection-precision-plan.md
---

# FTS Injection Precision Improvement Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Reduce false positive knowledge injection by adding IDF keyword filtering and multi-keyword hit count filtering.

**Architecture:** Two new filtering layers in `buildKnowledgeBlock()`: (1) IDF-based keyword pruning removes high-document-frequency terms before FTS query, (2) multi-keyword hit count filter drops candidates matching too few distinct keywords. Category thresholds are also tuned. All changes are in 2 files.

**Tech Stack:** SQLite FTS5, TypeScript, better-sqlite3

---

### Task 1: Add `getDocFrequencies()` to knowledge DB

**Files:**

- Modify: `server/database/knowledge.ts`

**Step 1: Add the method**

Add after the `search()` method (around line 463). This queries FTS5 per-term to count how many documents match each term.

```typescript
  /**
   * Get document frequencies for a list of terms.
   * Returns how many active entries contain each term (via FTS match).
   */
  getDocFrequencies: (terms: string[]): Map<string, number> => {
    const result = new Map<string, number>();
    const stmt = db.prepare(`
      SELECT COUNT(*) as cnt FROM knowledge_entries ke
      JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
      WHERE knowledge_fts MATCH ?
        AND ke.status != 'deprecated'
    `);
    for (const term of terms) {
      try {
        const row = stmt.get(term) as { cnt: number } | undefined;
        result.set(term, row?.cnt ?? 0);
      } catch {
        // FTS match can fail on special characters — treat as 0
        result.set(term, 0);
      }
    }
    return result;
  },
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS (no type errors, no lint issues)

**Step 3: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add getDocFrequencies() for IDF-based keyword filtering"
```

---

### Task 2: Add IDF keyword filtering in `buildKnowledgeBlock()`

**Files:**

- Modify: `server/utils/knowledge-injection.ts:290-316`

**Step 1: Add IDF filtering after keyword extraction**

In `buildKnowledgeBlock()`, after `const keywords = extractKeywords(cleanedTaskContext)` (line 291) and before the FTS query construction (line 295), insert IDF filtering:

```typescript
    const keywords = extractKeywords(cleanedTaskContext);

    if (keywords.length > 0) {
      // IDF filtering: remove keywords that appear in >50% of entries
      const totalActive = getTotalActiveCount();
      let filteredKeywords = keywords;
      if (totalActive >= 4) {
        // Only apply when corpus is large enough for DF to be meaningful
        const docFreqs = knowledgeDb.getDocFrequencies(keywords);
        const dfThreshold = totalActive * 0.5;
        filteredKeywords = keywords.filter((kw) => (docFreqs.get(kw) ?? 0) <= dfThreshold);

        // Floor guarantee: keep at least 2 keywords (lowest DF)
        if (filteredKeywords.length < 2) {
          filteredKeywords = [...keywords]
            .sort((a, b) => (docFreqs.get(a) ?? 0) - (docFreqs.get(b) ?? 0))
            .slice(0, 2);
        }

        if (filteredKeywords.length < keywords.length) {
          log.info('Knowledge injection: IDF keyword filtering', {
            before: keywords,
            after: filteredKeywords,
            docFreqs: Object.fromEntries(docFreqs),
            totalActive,
          });
        }
      }

      const rawFtsQuery = filteredKeywords.join(' OR ');
      ftsKeywords = filteredKeywords;
      ftsQuery = rawFtsQuery;
      // ... rest of FTS query unchanged
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat: add IDF keyword filtering to reduce false positive injection"
```

---

### Task 3: Add multi-keyword hit count filter

**Files:**

- Modify: `server/utils/knowledge-injection.ts`

**Step 1: Add keyword hit count filter after FTS query, before score filtering**

Insert between the FTS query result (around line 314) and the score-based filtering block (line 355). This goes right after `candidatesBeforeFilter = allEntries.length;` (line 347):

```typescript
candidatesBeforeFilter = allEntries.length;

// Multi-keyword hit count filter: require entries to match multiple query keywords
if (allEntries.length > 0 && ftsKeywords.length > 1) {
  const minHits = ftsKeywords.length <= 3 ? 1 : ftsKeywords.length <= 5 ? 2 : 3;
  const beforeHitFilter = allEntries.length;
  allEntries = allEntries.filter((entry) => {
    const content = entry.content.toLowerCase();
    const hitCount = ftsKeywords.filter((kw) => content.includes(kw.toLowerCase())).length;
    return hitCount >= minHits;
  });

  if (allEntries.length < beforeHitFilter) {
    log.info('Knowledge injection: keyword hit count filter', {
      minHits,
      keywordCount: ftsKeywords.length,
      before: beforeHitFilter,
      after: allEntries.length,
    });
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
git add server/utils/knowledge-injection.ts
git commit -m "feat: add multi-keyword hit count filter for injection precision"
```

---

### Task 4: Update category thresholds

**Files:**

- Modify: `server/utils/knowledge-injection.ts:242-248`

**Step 1: Update DEFAULT_THRESHOLDS**

```typescript
const DEFAULT_THRESHOLDS: Record<string, number> = {
  gotcha: 0.5,
  preference: 0.5,
  fact: 2.5,
  pattern: 3.0,
  decision: 2.0,
};
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "chore: tune category thresholds for injection precision"
```

---

### Task 5: Enhance injection event observability

**Files:**

- Modify: `server/utils/knowledge-injection.ts`

**Step 1: Record per-entry scoring in event metadata**

In the score filtering block (around line 355-381), build a `perEntryScores` array tracking every candidate's fate. Then include it in both the `injection_fts` and `injection_empty` event recordings.

Replace the existing score filtering block with one that tracks per-entry detail:

```typescript
// Build per-entry scoring detail for observability
const perEntryScores: Array<{
  id: string;
  category: string;
  score: number | undefined;
  keywordHits: number;
  kept: boolean;
  reason?: string;
}> = [];

if (allEntries.length > 0 && cleanedTaskContext) {
  const beforeCount = allEntries.length;
  const filtered: KnowledgeEntry[] = [];

  for (const entry of allEntries) {
    const threshold = SCORE_THRESHOLDS[entry.category] ?? 1.0;
    const hitCount = ftsKeywords.filter((kw) =>
      entry.content.toLowerCase().includes(kw.toLowerCase())
    ).length;

    if (entry.score == null || entry.score >= threshold) {
      filtered.push(entry);
      perEntryScores.push({
        id: entry.id.slice(0, 8),
        category: entry.category,
        score: entry.score,
        keywordHits: hitCount,
        kept: true,
      });
    } else {
      droppedEntries.push({
        id: entry.id.slice(0, 8),
        category: entry.category,
        score: entry.score,
        threshold,
      });
      perEntryScores.push({
        id: entry.id.slice(0, 8),
        category: entry.category,
        score: entry.score,
        keywordHits: hitCount,
        kept: false,
        reason: `score_below_threshold(${threshold})`,
      });
    }
  }

  allEntries = filtered;

  log.info('Knowledge injection: score filtering', {
    before: beforeCount,
    after: allEntries.length,
    dropped: droppedEntries,
    thresholds: SCORE_THRESHOLDS,
  });
}
```

Then in the event recording blocks, include `perEntryScores` in metadata:

```typescript
  // In the injection_empty event (around line 413):
  metadata: { perEntryScores },

  // In the injection_fts/fallback event (around line 447):
  metadata: { thresholds: SCORE_THRESHOLDS, candidatesByCategory, perEntryScores },
```

**Step 2: Run checks**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat: add per-entry scoring to injection events for observability"
```

---

### Task 6: Merge to main

**Step 1: Merge**

```bash
cd /Users/dingfei/Sources/claudecodeui && git merge --ff-only feature/decentralized-memory
```

**Step 2: Restart main server and verify**

Restart the main project server, then create a test child session to verify that:

1. Injection logs show IDF filtering and keyword hit count filtering
2. Unrelated entries (like OOM/recursion) are no longer injected for archaeology tasks
3. `knowledge_events` include `perEntryScores` in metadata
