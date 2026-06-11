---
kind: plan
status: done
owner: dingfei
created: 2026-04-12
updated: 2026-04-30
archived_from: docs/plans/2026-04-12-knowledge-title-display.md
---

# Knowledge Entry Title Display — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Surface `title` as the primary preview label for knowledge entries across all display contexts, minimize MCP tool result verbosity, and make query tools return structured JSON.

**Architecture:** DB + server already have `title`. Changes flow in three layers: (1) MCP server Python — tool result format, (2) frontend TypeScript — types and parsing, (3) display components — swap `content` preview for `title || content`. All TypeScript changes are validated with `npm run check`.

**Tech Stack:** Python (FastMCP/httpx), TypeScript/React, TailwindCSS

**Design doc:** `docs/plans/2026-04-12-knowledge-title-display-design.md`

---

## Task 1: Add `title` to seed knowledge JSON

**Files:**

- Modify: `server/data/seed-knowledge.json`
- Modify: `server/repositories/knowledge.ts:647-656` (`importSeeds` method)

### Step 1: Add `title` field to each seed entry

Edit `server/data/seed-knowledge.json`. The three entries need these titles (derived from the first line of their `content`, trimmed of trailing `：`):

- Entry 1 (fact): `"title": "知识注入诊断方法"`
- Entry 2 (pattern): `"title": "Archaeology Extraction Workflow"`
- Entry 3 (preference): `"title": "知识提取质量标准（Knowledge Extraction Quality Criteria）"`

### Step 2: Pass `title` in `importSeeds`

In `server/repositories/knowledge.ts`, update the `importSeeds` call at line ~648:

```typescript
knowledgeDb.create(seed.content, seed.category, {
  title: typeof seed.title === 'string' ? seed.title : undefined, // ADD
  scope: seed.scope,
  tags: seed.tags ?? [],
  confidence: seed.confidence ?? 0.7,
  sourceType: seed.source_type ?? 'human',
  sourceTool: seed.source_tool ?? 'manual',
  projectId: seed.project_id ?? null,
  evidence: seed.evidence ?? [],
});
```

### Step 3: Verify with typecheck

```bash
npm run typecheck
```

Expected: zero new errors.

### Step 4: Commit

```bash
git add server/data/seed-knowledge.json server/repositories/knowledge.ts
git commit -m "feat: add title to seed knowledge entries"
```

---

## Task 2: `save_knowledge` MCP tool — minimize result to JSON `{"id"}`

**Files:**

- Modify: `mcp-server/server.py:1826-1845` (`save_knowledge` result block)

### Step 1: Understand the current result format

Lines 1826–1845 of `mcp-server/server.py`:

```python
if response.status_code in (200, 201):
    data = response.json()
    entry = data.get("entry", {})
    created = data.get("created", True)
    action = "Created" if created else "Updated (dedup)"
    result = (
        f"{action} knowledge entry:\n"
        f"  ID: {entry.get('id')}\n"
        f"  Category: {entry.get('category')}\n"
        f"  Scope: {entry.get('scope')}\n"
        f"  Confidence: {entry.get('confidence')}\n"
        f"  Content: {entry.get('content', '')[:120]}"
    )
    conflicts = data.get("conflicts", [])
    if conflicts:
        result += "\n\n⚠️ Potential conflicts detected:\n"
        for c in conflicts:
            result += f"  - [{c.get('id', '?')}] {c.get('content', '?')[:80]} (now contested)\n"
        result += "\nReview these entries and use link_knowledge to resolve conflicts."
    return result
```

### Step 2: Replace with minimal JSON return

```python
if response.status_code in (200, 201):
    data = response.json()
    entry = data.get("entry", {})
    payload: dict = {"id": entry.get("id")}
    conflicts = data.get("conflicts", [])
    if conflicts:
        payload["conflicts"] = [
            {"id": c.get("id"), "content": c.get("content", "")[:80]}
            for c in conflicts
        ]
        payload["conflict_note"] = "Review conflicts with link_knowledge to resolve."
    return json.dumps(payload)
```

`json` is already imported at the top of `server.py`.

### Step 3: Verify Python syntax

```bash
cd mcp-server && python3 -c "import server" 2>&1 | head -20
```

Expected: no output (no import errors).

### Step 4: Commit

```bash
git add mcp-server/server.py
git commit -m "feat: save_knowledge returns minimal JSON {id}"
```

---

## Task 3: `query_knowledge` MCP tool — return JSON array of entries

**Files:**

- Modify: `mcp-server/server.py:1909-1936` (`query_knowledge` result block)

### Step 1: Replace text output with JSON

Current code (lines ~1909–1936) builds a `lines` list with text. Replace the entire success branch:

```python
if response.status_code == 200:
    data = response.json()
    entries = data.get("entries", [])
    if not entries:
        return json.dumps({"count": 0, "entries": []})

    # Track refs (best-effort)
    entry_ids = [e.get("id") for e in entries if e.get("id")]
    if entry_ids:
        session_id = os.environ.get("APP_SESSION_ID", "")
        await _write_session_refs(session_id, entry_ids, "tool_query")

    def _fmt_entry(e: dict) -> dict:
        return {
            "id": e.get("id", ""),
            "title": e.get("title") or "",
            "content": e.get("content", ""),
            "category": e.get("category", ""),
            "confidence": e.get("confidence", 0),
            "scope": e.get("scope", ""),
            "tags": e.get("tags", []),
            "status": e.get("status", ""),
            "updatedAt": e.get("updatedAt", "")[:10],
            "useCount": e.get("useCount", 0),
            "evidence": e.get("evidence", []),
        }

    return json.dumps({"count": len(entries), "entries": [_fmt_entry(e) for e in entries]})
else:
    return f"Error querying knowledge: HTTP {response.status_code} — {response.text[:200]}"
```

### Step 2: Verify

```bash
cd mcp-server && python3 -c "import server" 2>&1 | head -20
```

Expected: no output.

### Step 3: Commit

```bash
git add mcp-server/server.py
git commit -m "feat: query_knowledge returns structured JSON entries"
```

---

## Task 4: `get_knowledge` MCP tool — return JSON array of entries

**Files:**

- Modify: `mcp-server/server.py:1972-1995` (`get_knowledge` success block)

### Step 1: Replace text output with JSON

Current code (lines ~1972–1995) builds a `lines` list. Replace the success block (after ref tracking):

```python
if not entries:
    return json.dumps({"count": 0, "entries": []})

# Track refs (best-effort)
found_ids = [e.get("id") for e in entries if e.get("id")]
if found_ids:
    session_id = os.environ.get("APP_SESSION_ID", "")
    await _write_session_refs(session_id, found_ids, "tool_query")

def _fmt_entry(e: dict) -> dict:
    return {
        "id": e.get("id", ""),
        "title": e.get("title") or "",
        "content": e.get("content", ""),
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "status": e.get("status", ""),
        "updatedAt": e.get("updatedAt", "")[:10],
        "useCount": e.get("useCount", 0),
        "evidence": e.get("evidence", []),
    }

return json.dumps({"count": len(entries), "entries": [_fmt_entry(e) for e in entries]})
```

Note: `_fmt_entry` is the same helper used in query_knowledge — extract it to a module-level helper to avoid duplication (add it once near the top of the knowledge tool section).

### Step 2: Verify

```bash
cd mcp-server && python3 -c "import server" 2>&1 | head -20
```

### Step 3: Commit

```bash
git add mcp-server/server.py
git commit -m "feat: get_knowledge returns structured JSON entries"
```

---

## Task 5: `list_knowledge` MCP tool — return JSON array of entries

**Files:**

- Modify: `mcp-server/server.py:2040-2057` (`list_knowledge` success block)

### Step 1: Replace text output with JSON

Replace the success block (lines ~2040–2057):

```python
if response.status_code == 200:
    data = response.json()
    entries = data.get("entries", [])
    total = data.get("totalCount", len(entries))
    if not entries:
        return json.dumps({"count": 0, "total": total, "entries": []})
    return json.dumps({
        "count": len(entries),
        "total": total,
        "offset": offset,
        "entries": [_fmt_entry(e) for e in entries],
    })
else:
    return f"Error listing knowledge: HTTP {response.status_code} — {response.text[:200]}"
```

(Uses the shared `_fmt_entry` helper extracted in Task 4.)

### Step 2: Verify

```bash
cd mcp-server && python3 -c "import server" 2>&1 | head -20
```

### Step 3: Commit

```bash
git add mcp-server/server.py
git commit -m "feat: list_knowledge returns structured JSON entries"
```

---

## Task 6: Extract shared `_fmt_entry` helper in `server.py`

**Files:**

- Modify: `mcp-server/server.py` (add module-level helper before `save_knowledge`)

### Step 1: Add helper function

Find the line just before `async def save_knowledge` (~line 1753) and insert:

```python
def _fmt_knowledge_entry(e: dict) -> dict:
    """Format a knowledge entry dict for structured JSON tool responses."""
    return {
        "id": e.get("id", ""),
        "title": e.get("title") or "",
        "content": e.get("content", ""),
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "status": e.get("status", ""),
        "updatedAt": (e.get("updatedAt") or "")[:10],
        "useCount": e.get("useCount", 0),
        "evidence": e.get("evidence", []),
    }
```

### Step 2: Replace all inline `_fmt_entry` lambdas/defs with `_fmt_knowledge_entry`

In tasks 3/4/5, replace `_fmt_entry` with `_fmt_knowledge_entry`.

### Step 3: Verify

```bash
cd mcp-server && python3 -c "import server" 2>&1 | head -20
```

### Step 4: Commit

```bash
git add mcp-server/server.py
git commit -m "refactor: extract _fmt_knowledge_entry helper in server.py"
```

---

## Task 7: Add `title` to frontend `KnowledgeEntry` type

**Files:**

- Modify: `src/hooks/useKnowledge.ts:13-35`

### Step 1: Add `title: string` to `KnowledgeEntry` interface

```typescript
export interface KnowledgeEntry {
  id: string;
  content: string;
  title: string; // ADD — empty string if not set
  category: KnowledgeCategory;
  // ... rest unchanged
}
```

### Step 2: Run typecheck — expect errors where `title` is now required

```bash
npm run typecheck 2>&1 | grep -c "error TS"
```

Note the count — these are existing places that construct `KnowledgeEntry` objects from API data. TypeScript will flag places where `title` is not destructured/mapped. Fix each one by adding `title: entry.title ?? ''`.

### Step 3: Fix type errors

The main place is in `useKnowledge.ts` where API responses are mapped. Look for any `as KnowledgeEntry` casts or spread mappings, and add `title`.

In `src/hooks/useKnowledge.ts`, inside `fetchEntries`:

```typescript
// The API already returns title in the entry object (server DB returns it).
// Just ensure the mapped object includes it:
const mapped: KnowledgeEntry = {
  ...rawEntry,
  title: rawEntry.title ?? '',
  // ... other camelCase conversions
};
```

### Step 4: Run typecheck until clean

```bash
npm run typecheck
```

Expected: zero new type errors from this change.

### Step 5: Commit

```bash
git add src/hooks/useKnowledge.ts
git commit -m "feat: add title field to frontend KnowledgeEntry type"
```

---

## Task 8: Add `title` to `KnowledgeToolEntry` and update `ContentPopover`

**Files:**

- Modify: `src/features/chat/components/KnowledgeRefBadge.tsx:14-19` (types)
- Modify: `src/features/chat/components/KnowledgeRefBadge.tsx:58-127` (`ContentPopover`)

### Step 1: Add `title` to `KnowledgeToolEntry`

```typescript
export interface KnowledgeToolEntry {
  id: string;
  title: string; // ADD — empty string if no title
  content: string;
  category: string;
  confidence: number;
}
```

### Step 2: Add `alwaysShow` prop to `ContentPopover`

Current `ContentPopover` skips the popover when `content.length <= 60`. When a title is shown as the preview but content is detailed, we need the popover even for short content.

```typescript
export const ContentPopover: React.FC<{
  content: string;
  alwaysShow?: boolean;    // ADD
  children: React.ReactNode
}> = ({ content, alwaysShow = false, children }) => {
  // ...
  const isShort = !alwaysShow && content.length <= 60;  // MODIFY
  // rest unchanged
```

### Step 3: Update entry row in `KnowledgeRefBadge`

In the `entries.map(...)` block (lines ~190–225), update the `ContentPopover` + preview span:

```tsx
<ContentPopover content={entry.content} alwaysShow={!!entry.title}>
  <span className="block truncate text-gray-700 dark:text-gray-300 cursor-default">
    {entry.title || entry.content}
  </span>
</ContentPopover>
```

### Step 4: Run typecheck

```bash
npm run typecheck
```

### Step 5: Commit

```bash
git add src/features/chat/components/KnowledgeRefBadge.tsx
git commit -m "feat: show title in KnowledgeRefBadge, add alwaysShow to ContentPopover"
```

---

## Task 9: Update `parseSaveKnowledgeResult` — read from `toolInput`

**Files:**

- Modify: `src/features/chat/components/MessageComponent.tsx:265-310` (`parseSaveKnowledgeResult`)
- Modify: `src/features/chat/components/MessageComponent.tsx:~1237` (call site)

### Step 1: Update function signature and logic

Replace the function (lines ~265–310):

```typescript
/**
 * Parse a single knowledge entry from save_knowledge result.
 * Result is now {"id": "..."} (minimal). Display info comes from toolInput.
 */
function parseSaveKnowledgeResult(
  toolResult: unknown,
  toolInput: unknown // ADD: parsed tool call input params
): KnowledgeToolEntry[] {
  // Extract id from result
  let id = '';
  let resultStr = '';
  if (typeof toolResult === 'string') {
    resultStr = toolResult;
  } else if (isRecord(toolResult)) {
    const r = toolResult as Record<string, unknown>;
    resultStr =
      typeof r.content === 'string' ? r.content : typeof r.result === 'string' ? r.result : '';
  }
  // Handle JSON wrapper
  if (resultStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(resultStr) as Record<string, unknown>;
      if (typeof parsed.result === 'string') resultStr = parsed.result;
    } catch {
      /* not JSON wrapper */
    }
  }
  resultStr = resultStr.replace(/\\n/g, '\n');
  // Try to extract id from JSON (new format: {"id": "..."})
  if (resultStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(resultStr) as Record<string, unknown>;
      if (typeof parsed.id === 'string') id = parsed.id;
    } catch {
      /* old text format */
    }
  }
  // Fallback: old text format had "ID: <uuid>"
  if (!id) {
    const idMatch = resultStr.match(/ID:\s*([a-f0-9-]+)/);
    if (idMatch) id = idMatch[1];
  }
  if (!id) return [];

  // Extract display fields from toolInput (the call parameters)
  const inp = isRecord(toolInput) ? (toolInput as Record<string, unknown>) : {};
  const title = typeof inp.title === 'string' ? inp.title : '';
  const content = typeof inp.content === 'string' ? inp.content : '';
  const category = typeof inp.category === 'string' ? inp.category : 'fact';
  const confidence = typeof inp.confidence === 'number' ? inp.confidence : 0.7;

  return [{ id, title, content, category, confidence }];
}
```

### Step 2: Update call site

At line ~1237:

```typescript
// Before:
entries = parseSaveKnowledgeResult(toolResultObj);

// After:
entries = parseSaveKnowledgeResult(toolResultObj, input);
// `input` is already parsed above at line ~815 (JSON.parse(toolInputStr) or toolInputStr)
```

### Step 3: Run typecheck

```bash
npm run typecheck
```

### Step 4: Commit

```bash
git add src/features/chat/components/MessageComponent.tsx
git commit -m "feat: parseSaveKnowledgeResult reads from toolInput, id from JSON result"
```

---

## Task 10: Update `parseKnowledgeToolResult` — JSON first, text fallback

**Files:**

- Modify: `src/features/chat/components/MessageComponent.tsx:207-258` (`parseKnowledgeToolResult`)

### Step 1: Replace parsing logic

Prepend JSON parsing before the existing regex logic:

```typescript
function parseKnowledgeToolResult(toolResult: unknown): KnowledgeToolEntry[] {
  // Extract content string (unchanged from current)
  let content = '';
  if (typeof toolResult === 'string') {
    content = toolResult;
  } else if (isRecord(toolResult)) {
    const record = toolResult as Record<string, unknown>;
    content =
      typeof record.content === 'string'
        ? record.content
        : typeof record.result === 'string'
          ? record.result
          : '';
  }
  if (!content) return [];

  // Unwrap JSON wrapper if present
  let inner = content;
  if (inner.startsWith('{')) {
    try {
      const parsed = JSON.parse(inner) as Record<string, unknown>;
      if (typeof parsed.result === 'string') inner = parsed.result;
    } catch {
      /* not wrapped */
    }
  }
  inner = inner.replace(/\\n/g, '\n');

  // ── NEW: Try structured JSON format {"count": N, "entries": [...]} ──
  if (inner.trimStart().startsWith('{')) {
    try {
      const json = JSON.parse(inner) as Record<string, unknown>;
      const entries = Array.isArray(json.entries) ? json.entries : [];
      if (entries.length > 0) {
        return entries
          .filter((e): e is Record<string, unknown> => isRecord(e) && typeof e.id === 'string')
          .map((e) => ({
            id: e.id as string,
            title: typeof e.title === 'string' ? e.title : '',
            content: typeof e.content === 'string' ? e.content : '',
            category: typeof e.category === 'string' ? e.category : 'fact',
            confidence: typeof e.confidence === 'number' ? e.confidence : 0,
          }));
      }
    } catch {
      /* not valid JSON — fall through to text parsing */
    }
  }

  // ── FALLBACK: Existing regex/text parsing (backward compat) ──
  const entries: KnowledgeToolEntry[] = [];
  const entryRegex = /\*\*\[([a-f0-9-]+)\]\*\*\s*\[(\w+)\]\s*\(confidence:\s*([\d.]+)[^)]*\)/g;
  let match;
  while ((match = entryRegex.exec(inner)) !== null) {
    const id = match[1];
    const category = match[2];
    const confidence = parseFloat(match[3]);
    const afterClose = inner.slice(match.index + match[0].length);
    const endMarker = afterClose.search(/\n\s*Tags:|(?=\*\*\[)/);
    const contentBlock =
      endMarker > 0 ? afterClose.slice(0, endMarker) : (afterClose.split('\n')[1] ?? '');
    const entryContent = contentBlock.replace(/\n/g, ' ').trim();
    entries.push({ id, title: '', content: entryContent, category, confidence });
  }
  return entries;
}
```

### Step 2: Run typecheck

```bash
npm run typecheck
```

### Step 3: Commit

```bash
git add src/features/chat/components/MessageComponent.tsx
git commit -m "feat: parseKnowledgeToolResult handles JSON format, text fallback"
```

---

## Task 11: Update `KnowledgeInjectionCard` — show `title || content`

**Files:**

- Modify: `src/features/chat/components/KnowledgeInjectionCard.tsx:102-106` (`InjectionEntryRow`)

### Step 1: Update `InjectionEntryRow`

Lines ~102–106:

```tsx
// Before:
<ContentPopover content={entry.content}>
  <span className="block truncate text-gray-700 dark:text-gray-300 cursor-default">
    {entry.content}
  </span>
</ContentPopover>

// After:
<ContentPopover content={entry.content} alwaysShow={!!entry.title}>
  <span className="block truncate text-gray-700 dark:text-gray-300 cursor-default">
    {entry.title || entry.content}
  </span>
</ContentPopover>
```

`entry` is `KnowledgeEntry` which now has `title: string`. The import of `ContentPopover` is already at line 5.

### Step 2: Run typecheck

```bash
npm run typecheck
```

### Step 3: Commit

```bash
git add src/features/chat/components/KnowledgeInjectionCard.tsx
git commit -m "feat: KnowledgeInjectionCard shows title, content on hover"
```

---

## Task 12: Update `FloatingMemory` EntryCard — show `title || content`

**Files:**

- Modify: `src/components/FloatingMemory.tsx:164-167` (preview section in `EntryCard`)

### Step 1: Update the collapsed preview span

Lines ~164–167 (inside `<button onClick={onToggle}>` header):

```tsx
// Before:
<span className="flex-1 text-sm text-gray-800 dark:text-gray-200 line-clamp-2 min-w-0">
  {entry.content}
</span>

// After:
<span className="flex-1 text-sm text-gray-800 dark:text-gray-200 line-clamp-2 min-w-0">
  {entry.title || entry.content}
</span>
```

The expanded section (`{entry.content}` at line ~238) stays unchanged — it always shows full content.

### Step 2: Run full check

```bash
npm run check
```

Expected: zero errors.

### Step 3: Commit

```bash
git add src/components/FloatingMemory.tsx
git commit -m "feat: FloatingMemory EntryCard shows title in preview"
```

---

## Task 13: Final integration verification

### Step 1: Run full quality check

```bash
npm run check
```

Expected output pattern:

```
> typecheck — ✓
> lint      — ✓
> format:check — ✓
```

### Step 2: Manual smoke test (optional, if dev server is running)

Check `.claude-code-ui/dev-server.json` for port, open UI, navigate to a session that has:

1. A `save_knowledge` tool call → badge shows title from input params
2. A `query_knowledge` tool call → badge shows title (if entry has one)
3. Knowledge injection card at top of session → shows title

In FloatingMemory window, verify entries show title in the collapsed row.

### Step 3: Final commit (if any cleanup needed)

```bash
git add -p   # review changes
git commit -m "feat: knowledge title display — complete"
```

---

## Commit Order Summary

1. `feat: add title to seed knowledge entries`
2. `feat: save_knowledge returns minimal JSON {id}`
3. `feat: query_knowledge returns structured JSON entries`
4. `feat: get_knowledge returns structured JSON entries`
5. `feat: list_knowledge returns structured JSON entries`
6. `refactor: extract _fmt_knowledge_entry helper in server.py`
7. `feat: add title field to frontend KnowledgeEntry type`
8. `feat: show title in KnowledgeRefBadge, add alwaysShow to ContentPopover`
9. `feat: parseSaveKnowledgeResult reads from toolInput, id from JSON result`
10. `feat: parseKnowledgeToolResult handles JSON format, text fallback`
11. `feat: KnowledgeInjectionCard shows title, content on hover`
12. `feat: FloatingMemory EntryCard shows title in preview`
