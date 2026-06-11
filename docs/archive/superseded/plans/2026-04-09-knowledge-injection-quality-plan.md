---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-09-knowledge-injection-quality-plan.md
---

# Knowledge Injection Quality Optimization Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make knowledge injection precise — inject only relevant entries, support Chinese text via jieba word segmentation, and eliminate wasteful fallback queries.

**Architecture:** Four changes: (1) export `tokenizeWithJieba()` helper from `connection.ts` (jieba_dict init already done in fccae0e1), (2) rewrite `extractKeywords()` to use jieba for word-level CJK segmentation with CJK stopword-based fallback, (3) fix FTS query to use raw FTS5 OR syntax (not jieba_query/simple_query which don't support OR), add score filtering + gotcha-only fallback, (4) refactor scope queries into single `WHERE scope IN (...)`.

**Tech Stack:** TypeScript, better-sqlite3, FTS5 simple extension (wangfenjin/simple with jieba)

---

## Context for the Implementer

### Current Flow (after fccae0e1)

```
taskContext → extractKeywords() [broken: \W+ split] → keywords.join(' OR ')
  → FTS MATCH jieba_query(?) [broken: jieba doesn't understand OR, treats it as AND + literal "or"]
  → no score filter → sort → slice(0,15) → format(≤4000 chars) → inject
                                   ↓ (no results)
                            Fallback: list-by-scope, no relevance filter
```

### Target Flow

```
taskContext → extractKeywords() [jieba tokenization] → keywords
  → raw FTS5 MATCH '修复 OR 知识 OR websocket' [native OR syntax, no wrapper fn]
  → score filter (category-aware) → sort → slice(0,10) → format → inject
                                   ↓ (no results)
                            Fallback: gotcha/preference only, confidence ≥ 0.8
```

### Key Files

| File                                  | Role                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `server/utils/knowledge-injection.ts` | Main injection pipeline: `extractKeywords()`, `buildKnowledgeBlock()`        |
| `server/database/connection.ts`       | DB instance (`db`), `getFtsTokenizer()`, jieba_dict init (L66-83)            |
| `server/database/knowledge.ts`        | `query()` method, `buildFtsQuery()` (L140-170), `KnowledgeEntry.score` (L54) |
| `server/repositories/knowledge.ts`    | Thin wrapper around `knowledge.ts`                                           |

### Critical Bug: OR Never Worked

**Neither `simple_query()` nor `jieba_query()` recognize FTS5 `OR` syntax.** They treat "OR" as a literal word:

```
jieba_query('优化 OR 重连') → "优化" AND ( or* ) AND "重连"  ← AND, not OR!
```

Only raw FTS5 MATCH supports OR: `MATCH '优化 OR 重连'` → correct OR semantics.

This means `extractKeywords().join(' OR ')` via `jieba_query()` has never produced correct OR behavior. The fix: for knowledge injection, bypass `jieba_query()` and use raw FTS5 syntax.

**Important:** The `jieba_query()` change in fccae0e1 is correct for interactive search (single user query → single-term match). This plan only changes the knowledge injection path, not the interactive search path.

---

## Task 1: Export tokenizeWithJieba Helper

`jieba_dict()` init is already done (fccae0e1). We just need to export a helper and a readiness check.

**Files:**

- Modify: `server/database/connection.ts`

### Step 1: Add jiebaReady flag and exports

In `server/database/connection.ts`, the jieba_dict init is inside `detectFtsTokenizer()` (lines 71-82). We need to track whether it succeeded.

Add a module-level flag before `detectFtsTokenizer`:

```typescript
let jiebaReady = false;
```

Inside `detectFtsTokenizer()`, after the successful `jieba_dict()` call (line 79), set:

```typescript
jiebaReady = true;
```

Then add these exports after the `detectFtsTokenizer(db)` call (after line 95):

```typescript
/**
 * Check if jieba_query() is available (simple extension loaded + dict initialized).
 */
export function isJiebaAvailable(): boolean {
  return jiebaReady;
}

/**
 * Tokenize text using jieba_query() and parse the output into word-level tokens.
 *
 * jieba_query() returns FTS5 match syntax like:
 *   "修复" AND "知识" AND "注入" AND "的" AND "中文" AND "分词" AND "问题"
 *
 * This function extracts the meaningful tokens:
 * - Quoted CJK tokens: "修复", "知识", etc.
 * - English words from OR groups: websocket, react, etc.
 * - Filters out punctuation-only tokens
 *
 * Returns null if jieba is not available.
 */
export function tokenizeWithJieba(text: string): string[] | null {
  if (!jiebaReady) return null;

  try {
    const row = db.prepare('SELECT jieba_query(?) as q').get(text) as { q: string };
    const tokens: string[] = [];

    // Extract quoted tokens: "修复", "知识", etc.
    for (const m of row.q.matchAll(/"([^"]+)"/g)) {
      const t = m[1];
      // Skip punctuation-only tokens (e.g., "，", "？")
      if (!/^[\p{P}\p{S}]+$/u.test(t)) {
        tokens.push(t);
      }
    }

    // Extract English words: the last alternative in each OR group is the raw word
    // Pattern: ( w+e+b+s+o+c+k+e+t* OR websocket* ) → extract "websocket"
    for (const m of row.q.matchAll(/\b([a-z][a-z0-9]+)\*\s*\)/g)) {
      if (!tokens.includes(m[1])) {
        tokens.push(m[1]);
      }
    }

    log.debug('tokenizeWithJieba', { input: text.slice(0, 60), tokens });
    return tokens;
  } catch (e) {
    log.warn('tokenizeWithJieba failed', { err: e });
    return null;
  }
}
```

### Step 2: Verify typecheck

Run: `npm run typecheck`

### Step 3: Commit

```bash
git add server/database/connection.ts
git commit -m "feat: export tokenizeWithJieba helper and isJiebaAvailable check"
```

---

## Task 2: Add CJK Segmentation Fallback Utility

Fallback for when simple extension (and thus jieba) is NOT available.

**Files:**

- Create: `server/utils/cjk-segmentation.ts`

### Step 1: Create the module

Create `server/utils/cjk-segmentation.ts`:

```typescript
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * Chinese stopwords — high-frequency function words that add no search value.
 * Used by both jieba tokenization path (to filter jieba tokens) and
 * the CJK segmentation fallback path (to split runs at stopwords).
 */
export const CJK_STOPWORDS = new Set([
  '的',
  '是',
  '了',
  '在',
  '有',
  '和',
  '就',
  '不',
  '也',
  '都',
  '而',
  '及',
  '与',
  '或',
  '但',
  '把',
  '被',
  '从',
  '到',
  '对',
  '为',
  '这',
  '那',
  '他',
  '她',
  '它',
  '我',
  '你',
  '们',
  '着',
  '过',
  '吗',
  '呢',
  '吧',
  '啊',
  '呀',
  '个',
  '么',
  '之',
  '去',
]);

/** Unicode range check for CJK Unified Ideographs (basic + ext A) */
function isCJK(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf);
}

/**
 * Check whether a string contains any CJK characters.
 */
export function containsCJK(text: string): boolean {
  for (const ch of text) {
    if (isCJK(ch)) return true;
  }
  return false;
}

/**
 * Segment mixed CJK/Latin text into tokens (fallback when jieba is unavailable).
 *
 * Strategy:
 * 1. Split by punctuation (Chinese + English) and whitespace
 * 2. Within each segment, separate CJK runs from Latin runs
 * 3. CJK runs are split at stopword characters, keeping sub-runs of length >= 2
 * 4. Latin runs are lowercased and split by \W+
 *
 * Example: "帮我优化 WebSocket 重连逻辑" →
 *   ["帮我优化", "websocket", "重连逻辑"]
 *
 * Example: "修复知识注入的中文分词问题" →
 *   ["修复", "知识注入", "中文分词", "问题"]  (的 is a stopword, splits the run)
 */
export function segmentCJKText(text: string): string[] {
  const segments = text.split(/[，。！？；：、,.!?;:\n\r\t\s]+/).filter(Boolean);
  const tokens: string[] = [];

  for (const segment of segments) {
    let currentRun = '';
    let currentIsCJK = false;

    for (const ch of segment) {
      const charIsCJK = isCJK(ch);

      if (currentRun === '') {
        currentRun = ch;
        currentIsCJK = charIsCJK;
        continue;
      }

      if (charIsCJK === currentIsCJK) {
        currentRun += ch;
      } else {
        flushRun(currentRun, currentIsCJK, tokens);
        currentRun = ch;
        currentIsCJK = charIsCJK;
      }
    }

    if (currentRun) {
      flushRun(currentRun, currentIsCJK, tokens);
    }
  }

  log.debug('CJK segmentation fallback', { input: text.slice(0, 80), tokens });
  return tokens;
}

function flushRun(run: string, isCJKRun: boolean, tokens: string[]): void {
  if (isCJKRun) {
    let subRun = '';
    for (const ch of run) {
      if (CJK_STOPWORDS.has(ch)) {
        if (subRun.length >= 2) tokens.push(subRun);
        subRun = '';
      } else {
        subRun += ch;
      }
    }
    if (subRun.length >= 2) tokens.push(subRun);
  } else {
    const words = run.toLowerCase().split(/\W+/).filter(Boolean);
    tokens.push(...words);
  }
}
```

### Step 2: Verify typecheck

Run: `npm run typecheck`

### Step 3: Commit

```bash
git add server/utils/cjk-segmentation.ts
git commit -m "feat: add CJK segmentation fallback for when jieba is unavailable"
```

---

## Task 3: Rewrite extractKeywords() with Jieba + CJK Fallback

**Files:**

- Modify: `server/utils/knowledge-injection.ts:1-179`

### Step 1: Update imports and rewrite extractKeywords

Add new imports at top:

```typescript
import { tokenizeWithJieba } from '@server/database/connection';
import { containsCJK, segmentCJKText, CJK_STOPWORDS } from '@server/utils/cjk-segmentation';
```

Replace `extractKeywords()` (lines 166-179) with:

```typescript
/**
 * Extract search keywords from a task description.
 *
 * For text containing CJK characters:
 * - Primary: uses jieba_query() for word-level segmentation (when simple extension is loaded)
 * - Fallback: uses punctuation-based CJK segmentation
 *
 * For pure Latin text: uses existing \W+ tokenization with English stopwords.
 *
 * Returns top N keywords sorted by frequency.
 */
export function extractKeywords(text: string, maxKeywords: number = 8): string[] {
  let tokens: string[];
  let method: string;

  if (containsCJK(text)) {
    const jiebaTokens = tokenizeWithJieba(text);
    if (jiebaTokens) {
      tokens = jiebaTokens;
      method = 'jieba';
    } else {
      tokens = segmentCJKText(text);
      method = 'cjk-fallback';
    }
    // Filter both Chinese and English stopwords
    tokens = tokens.filter((t) => !CJK_STOPWORDS.has(t) && !STOPWORDS.has(t) && t.length >= 2);
  } else {
    tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
    tokens = tokens.filter((w) => !STOPWORDS.has(w) && w.length >= 2);
    method = 'latin';
  }

  const freq = new Map<string, number>();
  for (const w of tokens) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  const keywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);

  log.debug('extractKeywords', { method, inputLen: text.length, keywords });
  return keywords;
}
```

### Step 2: Verify typecheck

Run: `npm run typecheck`

### Step 3: Commit

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat: rewrite extractKeywords with jieba word segmentation + CJK fallback"
```

---

## Task 4: Refactor Scope Queries + Fix FTS OR + Gotcha-Only Fallback

This is the largest task. Three related changes:

1. Add `scopes`/`categories` to `QueryKnowledgeOptions`
2. Add a new query mode that uses raw FTS5 syntax (bypasses jieba_query)
3. Rewrite `buildKnowledgeBlock()` to use single-query + gotcha-only fallback

**Files:**

- Modify: `server/database/knowledge.ts:83-430`
- Modify: `server/utils/knowledge-injection.ts:209-318`

### Step 1: Add scopes/categories to QueryKnowledgeOptions

In `server/database/knowledge.ts`, update the interface (line 83-92):

```typescript
export interface QueryKnowledgeOptions {
  query?: string;
  /** Raw FTS5 query — bypasses jieba_query/simple_query, supports native OR syntax.
   *  Use for keyword-based searches where OR semantics are needed. */
  rawFtsQuery?: string;
  scope?: string | null;
  scopes?: string[];
  projectId?: string | null;
  category?: KnowledgeCategory | null;
  categories?: KnowledgeCategory[];
  minConfidence?: number;
  limit?: number;
  includeDeprecated?: boolean;
}
```

### Step 2: Add scope/category clause builder helpers

Add before the query method (around line 315):

```typescript
function buildScopeClause(
  scope: string | null | undefined,
  scopes: string[] | undefined,
  alias: string = 'ke'
): { sql: string; params: string[] } {
  if (scopes && scopes.length > 0) {
    const placeholders = scopes.map(() => '?').join(', ');
    return { sql: ` AND ${alias}.scope IN (${placeholders})`, params: [...scopes] };
  }
  if (scope) {
    if (scope === 'global') {
      return { sql: ` AND ${alias}.scope = 'global'`, params: [] };
    }
    return { sql: ` AND (${alias}.scope = ? OR ${alias}.scope = 'global')`, params: [scope] };
  }
  return { sql: '', params: [] };
}

function buildCategoryClause(
  category: KnowledgeCategory | null | undefined,
  categories: KnowledgeCategory[] | undefined,
  alias: string = 'ke'
): { sql: string; params: string[] } {
  if (categories && categories.length > 0) {
    const placeholders = categories.map(() => '?').join(', ');
    return { sql: ` AND ${alias}.category IN (${placeholders})`, params: [...categories] };
  }
  if (category) {
    return { sql: ` AND ${alias}.category = ?`, params: [category] };
  }
  return { sql: '', params: [] };
}
```

### Step 3: Update query() method

In the `query()` method, update destructuring to include new fields:

```typescript
const {
  query: queryText,
  rawFtsQuery,
  scope = null,
  scopes,
  projectId = null,
  category = null,
  categories,
  minConfidence = 0.5,
  limit = 20,
  includeDeprecated = false,
} = options;
```

Add a new code path for `rawFtsQuery` BEFORE the existing `queryText` handling. After the early return for empty query, add:

```typescript
// Raw FTS5 query — supports native OR syntax, bypasses jieba_query/simple_query
if (rawFtsQuery) {
  let sql = `
    SELECT ke.*, knowledge_fts.rank AS fts_rank FROM knowledge_entries ke
    JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
    WHERE knowledge_fts MATCH ?
      AND ke.confidence >= ?
  `;
  const params: (string | number)[] = [rawFtsQuery, minConfidence];

  if (!includeDeprecated) {
    sql += " AND ke.status != 'deprecated'";
  }

  const scopeClause = buildScopeClause(scope, scopes, 'ke');
  sql += scopeClause.sql;
  params.push(...scopeClause.params);

  if (projectId) {
    sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
    params.push(projectId);
  }

  const catClause = buildCategoryClause(category, categories, 'ke');
  sql += catClause.sql;
  params.push(...catClause.params);

  sql += ` ORDER BY knowledge_fts.rank, ke.confidence DESC, ke.updated_at DESC LIMIT ?`;
  params.push(limit);

  try {
    const rows = db.prepare(sql).all(...params) as (KnowledgeEntryRow & { fts_rank: number })[];
    return rows.map(rowToEntry);
  } catch {
    return [];
  }
}
```

Also update the existing LIKE and FTS paths to use the new helpers. Replace the scope/category blocks in both paths:

**LIKE path** (find scope block around lines 355-370):

```typescript
// Replace scope + category blocks with:
const likeScopeClause = buildScopeClause(scope, scopes, 'ke');
sql += likeScopeClause.sql;
likeParams.push(...likeScopeClause.params);

if (projectId) {
  sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
  likeParams.push(projectId);
}

const likeCatClause = buildCategoryClause(category, categories, 'ke');
sql += likeCatClause.sql;
likeParams.push(...likeCatClause.params);
```

**FTS path** (find scope block around lines 396-412):

```typescript
// Replace scope + category blocks with:
const ftsScopeClause = buildScopeClause(scope, scopes, 'ke');
sql += ftsScopeClause.sql;
ftsParams.push(...ftsScopeClause.params);

if (projectId) {
  sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
  ftsParams.push(projectId);
}

const ftsCatClause = buildCategoryClause(category, categories, 'ke');
sql += ftsCatClause.sql;
ftsParams.push(...ftsCatClause.params);
```

### Step 4: Rewrite buildKnowledgeBlock() in knowledge-injection.ts

Replace lines 218-300 (from scope construction through LLM selection) with:

```typescript
// Query across all relevant scopes in a single query
const scopes: string[] = ['global', `project:${projectId}`];
if (branch) {
  scopes.push(`branch:${branch}`);
}

let allEntries: KnowledgeEntry[] = [];

// Layer A: FTS keyword matching when taskContext is available
if (taskContext) {
  const keywords = extractKeywords(taskContext);

  if (keywords.length > 0) {
    // Use raw FTS5 OR syntax — jieba_query/simple_query don't support OR
    const rawFtsQuery = keywords.join(' OR ');
    allEntries = knowledgeRepo.query({
      rawFtsQuery,
      scopes,
      minConfidence: 0.5,
      limit: 20,
      includeDeprecated: false,
    });

    log.debug('Knowledge injection: FTS keyword matching', {
      keywords,
      rawFtsQuery,
      ftsHits: allEntries.length,
    });
  }
}

// Fallback: only gotcha/preference, only when FTS produced nothing
if (allEntries.length === 0) {
  allEntries = knowledgeRepo.query({
    scopes,
    categories: ['gotcha', 'preference'],
    minConfidence: 0.8,
    limit: 6,
    includeDeprecated: false,
  });

  log.debug('Knowledge injection: fallback (gotcha/preference only)', {
    fallbackHits: allEntries.length,
  });
}

// Score-based filtering: category-aware thresholds
// BM25 score (positive, higher = more relevant). Initial values — tune via env vars + logs.
const SCORE_THRESHOLDS: Record<string, number> = {
  gotcha: parseFloat(process.env.KNOWLEDGE_MIN_SCORE_GOTCHA ?? '0.5'),
  preference: parseFloat(process.env.KNOWLEDGE_MIN_SCORE_PREFERENCE ?? '0.5'),
  fact: parseFloat(process.env.KNOWLEDGE_MIN_SCORE_FACT ?? '2.0'),
  pattern: parseFloat(process.env.KNOWLEDGE_MIN_SCORE_PATTERN ?? '2.0'),
  decision: parseFloat(process.env.KNOWLEDGE_MIN_SCORE_DECISION ?? '1.5'),
};

if (allEntries.length > 0 && taskContext) {
  const beforeCount = allEntries.length;
  const filtered: KnowledgeEntry[] = [];
  const dropped: Array<{
    id: string;
    category: string;
    score: number | undefined;
    threshold: number;
  }> = [];

  for (const entry of allEntries) {
    const threshold = SCORE_THRESHOLDS[entry.category] ?? 1.0;
    if (entry.score == null || entry.score >= threshold) {
      filtered.push(entry);
    } else {
      dropped.push({
        id: entry.id.slice(0, 8),
        category: entry.category,
        score: entry.score,
        threshold,
      });
    }
  }

  allEntries = filtered;

  log.debug('Knowledge injection: score filtering', {
    before: beforeCount,
    after: allEntries.length,
    dropped,
    thresholds: SCORE_THRESHOLDS,
  });
}

// Sort by use_count DESC, then updated_at DESC
allEntries.sort((a, b) => {
  if (b.useCount !== a.useCount) return b.useCount - a.useCount;
  return b.updatedAt.localeCompare(a.updatedAt);
});

// Layer B: LLM-assisted selection (optional)
let selected = allEntries;
const llmThreshold = parseInt(process.env.KNOWLEDGE_LLM_THRESHOLD ?? '3', 10);
if (options?.useLLMSelection && taskContext && allEntries.length > llmThreshold) {
  try {
    const selectedIds = await llmSelectRelevant(taskContext, allEntries, 10);
    const idOrder = new Map(selectedIds.map((id, i) => [id, i]));
    selected = allEntries
      .filter((e) => idOrder.has(e.id))
      .sort((a, b) => (idOrder.get(a.id) ?? 99) - (idOrder.get(b.id) ?? 99));
    log.debug('Knowledge injection: LLM selection applied', {
      candidates: allEntries.length,
      selected: selected.length,
    });
  } catch (err) {
    log.warn('Knowledge injection: LLM selection failed, using FTS results', { err });
  }
}

// Limit to 10 entries total (down from 15)
const limited = selected.slice(0, 10);

if (limited.length === 0) return { block: '', injectedEntryIds: [] };

const totalCount = getTotalActiveCount();

log.debug('Knowledge injection: final selection', {
  count: limited.length,
  entries: limited.map((e) => ({
    id: e.id.slice(0, 8),
    category: e.category,
    score: e.score?.toFixed(2) ?? 'n/a',
    confidence: e.confidence,
    contentPreview: e.content.slice(0, 40),
  })),
});

return {
  block: formatKnowledgeForContext(limited, agentType, undefined, totalCount),
  injectedEntryIds: limited.map((e) => e.id),
};
```

### Step 5: Update repository wrapper

Check if `server/repositories/knowledge.ts` passes through the `query()` options correctly. It should forward `rawFtsQuery`, `scopes`, and `categories` without filtering. Read it and verify — if it destructures specific fields, add the new ones.

### Step 6: Verify typecheck

Run: `npm run typecheck`

### Step 7: Commit

```bash
git add server/database/knowledge.ts server/utils/knowledge-injection.ts server/repositories/knowledge.ts
git commit -m "refactor: raw FTS5 OR queries, single-scope lookup, score filtering, gotcha-only fallback"
```

---

## Task 5: Full Integration Check

**Files:** None (verification only)

### Step 1: Run full quality check

Run: `npm run check`
Expected: all checks pass (typecheck + lint + format)

### Step 2: Fix any issues

```bash
npm run lint:fix
npm run format
```

### Step 3: Start dev server and test

```bash
LOG_LEVEL=debug npm run dev
```

Check server logs for:

- `jieba dict loaded` — confirms jieba ready at startup
- `tokenizeWithJieba` — shows word-level tokens for CJK input
- `extractKeywords` — shows `method: 'jieba'` with meaningful keywords
- `Knowledge injection: FTS keyword matching` — shows `rawFtsQuery` with OR syntax
- `Knowledge injection: score filtering` — shows entries being dropped
- `Knowledge injection: fallback (gotcha/preference only)` — only when FTS finds nothing
- `Knowledge injection: final selection` — score distribution

### Step 4: Commit any remaining fixes

```bash
git add -A
git commit -m "fix: resolve lint/format issues from knowledge injection quality changes"
```

---

## Summary of Behavioral Changes

| Before                                                          | After                                                                  |
| --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `\W+` split — CJK becomes one giant token                       | jieba word segmentation (primary) or CJK segmentation (fallback)       |
| No Chinese stopwords                                            | 40 CJK stopwords filtered                                              |
| `keywords.join(' OR ')` via `jieba_query()` — OR treated as AND | Raw FTS5 `MATCH 'kw1 OR kw2 OR kw3'` — correct OR semantics            |
| 3 separate scope queries with redundant global overlap          | Single `WHERE scope IN (...)` query                                    |
| FTS results accepted regardless of score                        | Category-aware BM25 thresholds: gotcha/pref 0.5, fact/pattern 2.0      |
| Fallback: all categories, confidence 0.5, limit 5-10 per scope  | Fallback: gotcha/preference only, confidence 0.8, limit 6 total        |
| Hard limit: 15 entries                                          | Hard limit: 10 entries                                                 |
| Minimal logging                                                 | Jieba tokens + score filtering + final selection logged at debug level |

## Tuning Guide

After deployment, use `LOG_LEVEL=debug` to observe score distributions. Adjust thresholds via env vars:

```bash
KNOWLEDGE_MIN_SCORE_FACT=3.0 KNOWLEDGE_MIN_SCORE_GOTCHA=0.3 npm run dev
```

If too many relevant entries are dropped → lower thresholds.
If too much noise remains → raise thresholds.
