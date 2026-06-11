---
kind: plan
status: done
owner: dingfei
created: 2026-04-12
updated: 2026-04-12
archived_from: docs/plans/2026-04-12-knowledge-title-display-design.md
---

# Design: Knowledge Entry Title Display

**Date**: 2026-04-12
**Branch**: feature/catalog-injection
**Status**: Approved, ready for implementation

## Problem

Knowledge entries have a `title` field in the DB and server layer, but:

1. The frontend `KnowledgeEntry` type is missing `title`
2. All display components show `content` as preview text (even when `title` is available)
3. `save_knowledge` MCP tool returns verbose text including full content — redundant context injection
4. `query/list/get_knowledge` tools return human-readable text strings — not machine-parseable JSON, bad for agent use
5. Seed entries in `seed-knowledge.json` have no `title` field

## Goals

1. Display `title` (when present) as the preview label; show full `content` only on hover or expand
2. Minimize `save_knowledge` tool result to just `{"id": "..."}` — avoid repeating content in context
3. Make `query/list/get_knowledge` return structured JSON — better for agent consumption
4. Add `title` to seed knowledge entries

## Design

### 1. Seed Data (`server/data/seed-knowledge.json`)

Add a `title` field to each seed entry. Titles are derived from the first meaningful line of `content` (first heading or leading text before `\n` or `：`):

| Entry                                     | Derived Title                                                 |
| ----------------------------------------- | ------------------------------------------------------------- |
| fact (知识注入诊断方法)                   | `"知识注入诊断方法"`                                          |
| pattern (Archaeology Extraction Workflow) | `"Archaeology Extraction Workflow"`                           |
| preference (知识提取质量标准)             | `"知识提取质量标准（Knowledge Extraction Quality Criteria）"` |

### 2. MCP Server (`mcp-server/server.py`)

#### `save_knowledge` — Minimize result

```python
# Before
return f"Created knowledge entry:\n  ID: {entry.get('id')}\n  Category: ..."

# After
return json.dumps({"id": entry.get("id")})
```

Rationale: The agent already knows what it saved (it provided the input). Repeating content wastes context tokens. The frontend extracts display info from `toolInput` instead.

#### `query_knowledge` — Structured JSON output

```python
# Before: formatted text string with **[id]** ... markdown
lines = [f"Found {len(entries)} knowledge entries:\n"]
for e in entries: lines.append(f"**[{e.get('id')}]** ...")
return "\n\n".join(lines)

# After: JSON string
return json.dumps({
    "count": len(entries),
    "entries": [
        {
            "id": e.get("id"),
            "title": e.get("title") or "",
            "content": e.get("content", ""),
            "category": e.get("category"),
            "confidence": e.get("confidence"),
            "scope": e.get("scope"),
            "tags": e.get("tags", []),
            "status": e.get("status"),
            "updatedAt": e.get("updatedAt", ""),
            "useCount": e.get("useCount", 0),
            "evidence": e.get("evidence", []),
        }
        for e in entries
    ]
})
```

Apply same JSON format to `list_knowledge` and `get_knowledge`.

### 3. Frontend Types

#### `useKnowledge.ts` — `KnowledgeEntry`

```typescript
export interface KnowledgeEntry {
  // ... existing fields
  title: string; // ADD: may be empty string if not set
}
```

#### `KnowledgeRefBadge.tsx` — `KnowledgeToolEntry`

```typescript
export interface KnowledgeToolEntry {
  id: string;
  title: string; // ADD: may be empty string
  content: string;
  category: string;
  confidence: number;
}
```

### 4. Parsing Layer (`MessageComponent.tsx`)

#### `parseSaveKnowledgeResult` — Extract from `toolInput`

The function signature changes to also accept `toolInput`:

```typescript
function parseSaveKnowledgeResult(
  toolResult: unknown,
  toolInput: unknown // ADD: parsed tool input params
): KnowledgeToolEntry[];
```

Logic:

- Parse `toolResult` as JSON to get `id`
- Extract `title`, `content`, `category`, `confidence` from `toolInput` (the call params)
- Return one entry combining both

Call site passes `input` (already parsed at line ~815):

```typescript
entries = parseSaveKnowledgeResult(toolResultObj, input);
```

#### `parseKnowledgeToolResult` — JSON parsing with text fallback

```typescript
function parseKnowledgeToolResult(toolResult: unknown): KnowledgeToolEntry[] {
  // 1. Extract content string (same as before)
  // 2. Try JSON parse first: look for {"entries": [...]} or {"count": N, "entries": [...]}
  // 3. If JSON with entries array → map to KnowledgeToolEntry[]
  // 4. Fallback: existing regex/text parsing for backward compat
}
```

### 5. Display Components

#### Shared rule: `title || content` as preview

All three components apply the same logic:

- **Preview text**: `entry.title || entry.content` (truncated)
- **Hover / expanded content**: always full `entry.content`

The `ContentPopover` wrapper already shows `children` as the trigger text and `content` prop on hover. When `title` is set, we pass `title` as children and `content` to the popover.

**Special case**: If `entry.title` is non-empty but equals the start of `entry.content`, the hover popover shows the full content (no change needed — popover handles this naturally).

#### `KnowledgeRefBadge.tsx` — `ContentPopover` usage

```tsx
// Before
<ContentPopover content={entry.content}>
  <span className="block truncate ...">{entry.content}</span>
</ContentPopover>

// After
<ContentPopover content={entry.content}>
  <span className="block truncate ...">{entry.title || entry.content}</span>
</ContentPopover>
```

The `ContentPopover` already uses `content.length <= 60` to decide whether to show popup. When a `title` is set, the popover should always be available (since there's more content to show). Update `ContentPopover` to accept an optional `forcePopover` prop, or check if `title` differs from `content`.

Simpler approach: just always allow popover when title differs from content:

```tsx
const isShort = !title && content.length <= 60;
// where title is passed as additional prop
```

Or even simpler: always show popover when there is a title (caller decides):

```tsx
// ContentPopover: show popover if content.length > 60 OR title is provided
```

**Recommended**: Add optional `alwaysShow?: boolean` prop to `ContentPopover` so callers can force the popover when title ≠ content.

#### `KnowledgeInjectionCard.tsx` — `InjectionEntryRow`

```tsx
// Before: entry.content in both places
// After:
<ContentPopover content={entry.content} alwaysShow={!!entry.title}>
  <span className="block truncate ...">{entry.title || entry.content}</span>
</ContentPopover>
```

#### `FloatingMemory.tsx` — `EntryCard`

```tsx
// Preview (collapsed row header):
<span className="flex-1 text-sm ... line-clamp-2">
  {entry.title || entry.content}
</span>

// Expanded section: full content always shown (unchanged)
<div className="text-sm ... whitespace-pre-wrap">{entry.content}</div>
```

### 6. API Response (`useKnowledge.ts`)

The `fetchEntries()` function calls `GET /api/internal/knowledge` which already returns `title` from the DB (server `KnowledgeEntry` type has it). But the frontend `KnowledgeEntry` type is missing it. Adding `title: string` to the frontend type is sufficient — no API change needed.

## File Change Summary

| File                                                      | Change                                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `server/data/seed-knowledge.json`                         | Add `title` field to each entry                                                                                |
| `mcp-server/server.py`                                    | `save_knowledge` → JSON `{"id"}`, `query/list/get_knowledge` → JSON entries                                    |
| `src/hooks/useKnowledge.ts`                               | Add `title: string` to `KnowledgeEntry`                                                                        |
| `src/features/chat/components/KnowledgeRefBadge.tsx`      | Add `title` to `KnowledgeToolEntry`; add `alwaysShow` to `ContentPopover`; use `title \|\| content` in display |
| `src/features/chat/components/MessageComponent.tsx`       | `parseSaveKnowledgeResult` reads from `toolInput`; `parseKnowledgeToolResult` handles JSON first               |
| `src/features/chat/components/KnowledgeInjectionCard.tsx` | Use `title \|\| content` in `InjectionEntryRow`                                                                |
| `src/components/FloatingMemory.tsx`                       | Use `title \|\| content` in `EntryCard` preview                                                                |

## Non-Goals

- No schema migration needed (`title` column already exists in DB)
- No i18n changes
- No changes to `reinforce_knowledge` or `cleanup_knowledge` or `link_knowledge` tool result format (they don't return entry content)
- No changes to `delete_knowledge` tool
