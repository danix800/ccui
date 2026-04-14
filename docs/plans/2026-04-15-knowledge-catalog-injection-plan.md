# Knowledge Catalog Injection Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Unify progressive disclosure across the knowledge system — `query_knowledge` returns catalog format only, and knowledge injection runs on every user message turn with dedup.

**Architecture:** Two independent changes: (1) MCP tool output format change in Python, (2) per-message injection in TypeScript server. Both share the same progressive disclosure principle — catalog summaries injected automatically, full content on-demand via `get_knowledge`.

**Tech Stack:** Python (FastMCP server), TypeScript (Express + Claude Agent SDK)

**Design doc:** `docs/plans/2026-04-15-knowledge-catalog-injection-design.md`

---

## Task 1: Add `_fmt_knowledge_catalog_entry` formatter

**Files:**

- Modify: `mcp-server/server.py:1753-1767`

**Step 1: Add the new catalog formatter**

Insert after `_fmt_knowledge_entry` (after line 1767):

```python
def _fmt_knowledge_catalog_entry(e: dict) -> dict:
    """Format a knowledge entry as catalog summary (title + ID only, no content)."""
    return {
        "id": e.get("id", "")[:8],
        "title": e.get("title") or "",
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "updatedAt": (e.get("updatedAt") or "")[:10],
    }
```

**Step 2: Verify no syntax errors**

Run: `cd mcp-server && uv run python -c "import server; print('OK')"`
Expected: `OK`

**Step 3: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat(knowledge): add _fmt_knowledge_catalog_entry formatter"
```

---

## Task 2: Update `query_knowledge` to use catalog format

**Files:**

- Modify: `mcp-server/server.py:1909-1982`

**Step 1: Update the handler**

In `query_knowledge` function, change line 1978 from:

```python
return json.dumps({"count": len(entries), "entries": [_fmt_knowledge_entry(e) for e in entries]})
```

to:

```python
return json.dumps({
    "count": len(entries),
    "entries": [_fmt_knowledge_catalog_entry(e) for e in entries],
    "hint": "Use get_knowledge(entry_ids=[...]) to read full content of entries above.",
})
```

**Step 2: Update the docstring**

Replace the `query_knowledge` docstring (lines 1920-1938) with:

```python
    """
    Query the shared CCUI knowledge store for relevant entries.

    Returns catalog summaries (title, category, tags) — NOT full content.
    To read full content of specific entries, use get_knowledge(entry_ids=[...]).

    Supports full-text search (when query is provided) and structured filtering.
    Use this to retrieve cross-session, cross-project knowledge accumulated by
    any agent (Claude Code, Codex, OpenCode, or human-entered).

    When retrieving knowledge, increment use_count is applied automatically.
    Prefer project-scoped queries when working in a known project.

    Args:
        query: Full-text search query (leave empty to list all matching filters)
        scope: Filter by scope: 'global', 'project:<id>', or 'branch:<name>'
        project_id: Filter by project identifier (e.g. "github.com/user/repo")
        category: Filter: pattern | decision | gotcha | preference | fact
        tags: Filter entries that have any of these tags
        min_confidence: Minimum confidence threshold (default 0.3)
        limit: Maximum entries to return (default 20)
        include_deprecated: Include deprecated entries (default False)
    """
```

**Step 3: Verify**

Run: `cd mcp-server && uv run python -c "import server; print('OK')"`
Expected: `OK`

**Step 4: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat(knowledge): query_knowledge returns catalog format only

Progressive disclosure: query_knowledge now returns title + 8-char ID
summaries instead of full content. Use get_knowledge for full entries."
```

---

## Task 3: Add `excludeEntryIds` to `BuildKnowledgeBlockOptions`

**Files:**

- Modify: `server/utils/knowledge-injection.ts:220-225`

**Step 1: Add the new option**

Change `BuildKnowledgeBlockOptions` interface (line 220-225) from:

```typescript
export interface BuildKnowledgeBlockOptions {
  /** Enable LLM-assisted selection (Layer B). Default: false. */
  useLLMSelection?: boolean;
  /** App session ID for event tracking. */
  sessionId?: string;
}
```

to:

```typescript
export interface BuildKnowledgeBlockOptions {
  /** Enable LLM-assisted selection (Layer B). Default: false. */
  useLLMSelection?: boolean;
  /** App session ID for event tracking. */
  sessionId?: string;
  /** Entry IDs to exclude from results (for dedup across turns). */
  excludeEntryIds?: string[];
}
```

**Step 2: Add filtering logic in `buildKnowledgeBlock`**

After the multi-keyword hit count filter block (after line 379, before the per-entry scoring block at line 381), insert:

```typescript
// Dedup filter: exclude entries already injected in previous turns
if (options?.excludeEntryIds && options.excludeEntryIds.length > 0) {
  const excludeSet = new Set(options.excludeEntryIds);
  const beforeDedup = allEntries.length;
  allEntries = allEntries.filter((entry) => !excludeSet.has(entry.id));
  if (allEntries.length < beforeDedup) {
    log.info('Knowledge injection: dedup filter removed already-injected entries', {
      before: beforeDedup,
      after: allEntries.length,
      excludedCount: beforeDedup - allEntries.length,
    });
  }
}
```

**Step 3: Verify build**

Run: `npm run typecheck`
Expected: Pass (no new errors)

**Step 4: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "feat(knowledge): add excludeEntryIds dedup to buildKnowledgeBlock"
```

---

## Task 4: Enable per-message knowledge injection in core.ts

**Files:**

- Modify: `server/claude-sdk/core.ts:291-326`

**Step 1: Refactor injection to run on every call**

Replace lines 291-326 with:

```typescript
// Inject knowledge store entries into session context (every turn, with dedup)
if (options.cwd) {
  try {
    const useLLMSelection = process.env.KNOWLEDGE_LLM_SELECTION === 'true';
    const effectiveSessionId = options.appSessionId || sessionId;

    // For resumed sessions, query already-injected entry IDs to avoid duplicates
    let excludeEntryIds: string[] = [];
    if (sessionId && effectiveSessionId) {
      try {
        const refs = knowledgeDb.getSessionRefs(effectiveSessionId);
        excludeEntryIds = refs.map((r) => r.entryId);
      } catch (refErr) {
        log.warn('Failed to query session refs for dedup', { err: refErr });
      }
    }

    const { block: knowledgeBlock, injectedEntryIds } = await buildKnowledgeBlock(
      options.cwd,
      'claude',
      command,
      {
        useLLMSelection,
        sessionId: effectiveSessionId,
        excludeEntryIds,
      }
    );
    if (knowledgeBlock) {
      const existingAppend =
        (sdkOptions.systemPrompt as { append?: string } | undefined)?.append ?? '';
      (sdkOptions.systemPrompt as { append?: string }).append = existingAppend + knowledgeBlock;
      log.info('Knowledge injection: appended shared knowledge to system prompt', {
        entryCount: injectedEntryIds.length,
        isResume: !!sessionId,
      });

      // Track which entries were injected into this session
      if (injectedEntryIds.length > 0 && effectiveSessionId) {
        try {
          knowledgeRepo.addSessionRefs(effectiveSessionId, injectedEntryIds, 'injection');
        } catch (refErr) {
          log.warn('Failed to track injection refs', { err: refErr });
        }
      }
    }
  } catch (err) {
    // Knowledge injection is best-effort — never block session
    log.warn('Knowledge injection failed, continuing without', { err });
  }
}
```

**Key changes from original:**

- Removed `!sessionId` condition — now runs for both new and resumed sessions
- Added `excludeEntryIds` dedup: queries `knowledgeDb.getSessionRefs()` for resumed sessions
- Added `isResume` field to log for observability
- Used `effectiveSessionId` to handle both new and resumed session ID sources

**Step 2: Verify import**

Ensure `knowledgeDb` is imported in `core.ts`. Check if it's already imported; if not, add:

```typescript
import { knowledgeDb } from '@server/database/knowledge';
```

Check existing imports at the top of `core.ts` first — it may already import `knowledgeRepo` from repositories. The `knowledgeDb` is the low-level database layer. If `knowledgeDb` is not imported, use the repository layer instead:

```typescript
const refs = knowledgeRepo.getSessionRefsWithEntries(effectiveSessionId);
excludeEntryIds = refs.map((r) => r.entry.id);
```

Choose whichever is already available in the imports — avoid adding new imports if unnecessary.

**Step 3: Verify build**

Run: `npm run typecheck`
Expected: Pass

**Step 4: Commit**

```bash
git add server/claude-sdk/core.ts
git commit -m "feat(knowledge): inject knowledge catalog on every user message turn

Removes the !sessionId gate so knowledge injection runs for both new
and resumed sessions. Deduplicates via session refs to avoid repeating
entries already injected in previous turns."
```

---

## Task 5: Full verification

**Step 1: Run all checks**

Run: `npm run check`
Expected: Pass with zero new errors

**Step 2: If lint/format issues, fix them**

Run: `npm run lint:fix && npm run format`
Then re-run: `npm run check`

**Step 3: Final commit (if any formatting changes)**

```bash
git add -A
git commit -m "style: fix lint/format after knowledge catalog injection changes"
```
