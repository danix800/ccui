# Knowledge Catalog Injection — Progressive Disclosure Unification

**Date**: 2026-04-15
**Status**: Approved
**Branch**: `feature/knowledge-catalog-injection`

## Problem

The knowledge injection system has two inconsistencies:

1. **`query_knowledge` returns full content** — Initial injection already uses catalog format (title + 8-char ID), but `query_knowledge` MCP tool returns complete `content` field. This violates the progressive disclosure design where the model should decide what to read in full.

2. **Injection is one-shot** — Knowledge is only injected at session creation (`!sessionId` condition in `core.ts:292`). In long sessions with hundreds of user messages, topic drift makes the initial injection irrelevant.

## Design Decisions

| Decision                 | Choice                                                     | Rationale                                                                    |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `query_knowledge` format | Catalog only (no `detail` param)                           | Clean separation: `query_knowledge` = browse, `get_knowledge` = read. YAGNI. |
| Per-message FTS input    | Current message only                                       | Simple, direct. Combined with dedup, avoids noise from stale context.        |
| Dedup strategy           | Exclude already-injected entry IDs via session refs        | Prevents repeated catalog entries across turns.                              |
| Implementation approach  | Reuse `buildKnowledgeBlock()` with `excludeEntryIds` param | Minimal change, leverages existing Layer A/B/C pipeline.                     |

## Feature 1: query_knowledge → Catalog Format

### Changes

**File: `mcp-server/server.py`**

- Add `_fmt_knowledge_catalog_entry(e)` returning:
  ```python
  {
    "id": e.get("id", "")[:8],
    "title": e.get("title") or "",
    "category": e.get("category", ""),
    "confidence": e.get("confidence", 0),
    "scope": e.get("scope", ""),
    "tags": e.get("tags", []),
    "updatedAt": (e.get("updatedAt") or "")[:10],
  }
  ```
- `query_knowledge` handler: replace `_fmt_knowledge_entry` with `_fmt_knowledge_catalog_entry`
- Add `hint` field to response JSON: `"Use get_knowledge(entry_ids=[...]) to read full content"`
- `get_knowledge`: **no changes** — continues returning full content via `_fmt_knowledge_entry`

## Feature 2: Per-Message Knowledge Catalog Injection

### Changes

**File: `server/claude-sdk/core.ts`**

- Remove `!sessionId` condition (line ~292), so injection runs on every `queryClaudeSDK()` call
- Before calling `buildKnowledgeBlock()`, query already-injected entry IDs for this session via `knowledgeRepo.getSessionRefIds(sessionId)`
- Pass `excludeEntryIds` to `buildKnowledgeBlock()`
- If result block is empty (no new entries), skip injection

**File: `server/utils/knowledge-injection.ts`**

- Add `excludeEntryIds?: string[]` to `BuildKnowledgeBlockOptions`
- In `buildKnowledgeBlock()`, after Layer A FTS query, filter out entries whose IDs are in `excludeEntryIds`
- If no candidates remain after filtering, return empty block early

### Data Flow

```
User message (turn N)
  → extractKeywords(currentMessage)
  → FTS query → candidate entries
  → filter out excludeEntryIds (from session refs)
  → if new entries exist:
      → formatKnowledgeCatalog() → append to systemPrompt.append
      → addSessionRefs(sessionId, newEntryIds)
  → if no new entries: skip injection
```

## Files Modified

| File                                  | Change                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| `mcp-server/server.py`                | New `_fmt_knowledge_catalog_entry`, update `query_knowledge` handler             |
| `server/claude-sdk/core.ts`           | Remove `!sessionId` gate, add dedup via `excludeEntryIds`                        |
| `server/utils/knowledge-injection.ts` | Add `excludeEntryIds` option to `BuildKnowledgeBlockOptions` and filtering logic |

## What's NOT Changing

- `get_knowledge` MCP tool — still returns full content
- Initial injection format — still catalog via `formatKnowledgeCatalog()`
- `buildKnowledgeBlock()` Layer A/B/C pipeline — reused as-is
- Non-Claude provider injection (`buildKnowledgeInjectionForMessage`) — not in scope
