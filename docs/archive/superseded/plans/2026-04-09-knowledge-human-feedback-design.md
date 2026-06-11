---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-knowledge-human-feedback-design.md
---

# Knowledge Human Feedback & Citation Design

> Date: 2026-04-09
> Status: Approved
> Branch: feature/decentralized-memory

## 1. Problem Statement

The CKS (Claude Knowledge Store) uses a confidence score (0.0–1.0) to decide which knowledge entries are injected into sessions. Currently:

- **Initial injection** selects top entries with `minConfidence >= 0.5`, but the injected entry IDs are not tracked — users cannot see what was injected.
- **Agent tool calls** (`query_knowledge`, `reinforce_knowledge`) are visible in the message stream but lack human feedback UI.
- **Confidence adjustments** rely entirely on agent self-reporting (`reinforce_knowledge` MCP tool), which is unreliable.
- **No human feedback loop** — users have no way to say "this knowledge helped" or "this was wrong", so the confidence system has no human calibration signal.

## 2. Goals

1. **Make injected knowledge visible** — users see which knowledge entries were injected into their session.
2. **Enable human feedback** — good/neutral/poor ratings on any referenced knowledge entry (injected or tool-queried).
3. **Record feedback history** — persist every rating for audit, analysis, and confidence adjustment.
4. **`#` knowledge mentions** — users can reference specific knowledge entries in the input box via `#keyword` autocomplete.
5. **Close the feedback loop** — human ratings directly adjust confidence, which influences future injection selection.

## 3. Architecture Overview

```
┌─────────────────── Backend ────────────────────┐
│                                                │
│  buildKnowledgeBlock()                         │
│    └─ returns { block, entryIds }              │
│         └─ core.ts writes session_knowledge_refs│
│                                                │
│  MCP query_knowledge / reinforce_knowledge     │
│    └─ writes session_knowledge_refs on call     │
│                                                │
│  POST /knowledge/:id/feedback                  │
│    └─ writes knowledge_feedback table           │
│    └─ adjusts confidence on knowledge_entries   │
│                                                │
│  GET /knowledge/session-refs/:sessionId        │
│    └─ returns entries + existing feedbacks      │
│                                                │
└────────────────────────────────────────────────┘
         │                    ▲
         ▼                    │
┌─────────────────── Frontend ───────────────────┐
│                                                │
│  ChatInterface                                 │
│    ├─ KnowledgeInjectionCard (session top)      │
│    │    └─ 👍👎 per entry → POST /feedback      │
│    ├─ MessageComponent                         │
│    │    └─ KnowledgeRefBadge (tool results)     │
│    │         └─ 👍👎 per entry → POST /feedback │
│    └─ ChatInput                                │
│         └─ # mention → useKnowledgeMentions    │
│              └─ on submit: reinforce + refs     │
│                                                │
└────────────────────────────────────────────────┘
```

## 4. Data Model

### 4.1 New Table: `session_knowledge_refs`

Tracks which knowledge entries are associated with a session, and how.

```sql
CREATE TABLE IF NOT EXISTS session_knowledge_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  ref_type TEXT NOT NULL,  -- 'injection' | 'tool_query' | 'tool_reinforce' | 'mention'
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(session_id, entry_id, ref_type)
);

CREATE INDEX idx_skr_session ON session_knowledge_refs(session_id);
CREATE INDEX idx_skr_entry ON session_knowledge_refs(entry_id);
```

**Why a separate table (not a JSON field on session_metadata):**

- A session may reference dozens of entries — relational queries are more efficient.
- Mid-session tool calls need append-style writes.
- Supports reverse lookup: "which sessions referenced entry X?"

### 4.2 New Table: `knowledge_feedback`

Records every human rating on a knowledge entry within a session context.

```sql
CREATE TABLE IF NOT EXISTS knowledge_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  rating TEXT NOT NULL,          -- 'good' | 'neutral' | 'poor'
  ref_type TEXT NOT NULL,        -- 'injection' | 'tool_query' | 'tool_reinforce' | 'mention'
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(entry_id, session_id)   -- one rating per entry per session (UPSERT)
);

CREATE INDEX idx_kf_entry ON knowledge_feedback(entry_id);
```

**Design decisions:**

| Decision                      | Choice                | Rationale                                                                     |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| Ratings per session per entry | 1 (UPSERT)            | Prevents vote-stuffing; one session's judgment on an entry is singular        |
| Rating levels                 | 3 (good/neutral/poor) | neutral = "saw it, neither helped nor hurt", distinct from "not rated"        |
| Who computes confidence delta | Backend API           | Frontend sends rating only; backend maps to confidence adjustment — decoupled |

### 4.3 Confidence Adjustment Mapping

```
good    → confidence += 0.1   (cap 0.95)
neutral → confidence unchanged
poor    → confidence -= 0.15  (floor 0.1)
```

When a rating is **changed** (e.g. good → poor), the backend reverses the old delta before applying the new one.

## 5. API Changes

### 5.1 Modified: `buildKnowledgeBlock()` Return Type

**File:** `server/utils/knowledge-injection.ts`

```typescript
// Before
export async function buildKnowledgeBlock(...): Promise<string>

// After
export interface KnowledgeBlockResult {
  block: string;
  injectedEntryIds: string[];
}
export async function buildKnowledgeBlock(...): Promise<KnowledgeBlockResult>
```

### 5.2 Modified: `core.ts` Session Creation

After `buildKnowledgeBlock()` returns, write `injectedEntryIds` to `session_knowledge_refs` with `ref_type = 'injection'`.

### 5.3 New Route: `POST /api/internal/knowledge/:entryId/feedback`

```typescript
// Request
{ sessionId: string, rating: 'good' | 'neutral' | 'poor', refType: string }

// Response
{ success: true, confidence: number, rating: string }
```

Internal logic:

1. Check if existing feedback exists for (entry_id, session_id).
2. If exists, reverse the old confidence delta.
3. Apply new confidence delta based on rating.
4. UPSERT the `knowledge_feedback` row.
5. Return updated confidence.

### 5.4 New Route: `GET /api/internal/knowledge/:entryId/feedback`

```typescript
// Response
{
  feedbacks: Array<{ sessionId, rating, refType, createdAt }>,
  summary: { good: number, neutral: number, poor: number }
}
```

### 5.5 New Route: `GET /api/internal/knowledge/session-refs/:sessionId`

```typescript
// Response
{
  refs: Array<{
    entry: KnowledgeEntry; // full entry data
    refType: string;
    feedback: 'good' | 'neutral' | 'poor' | null; // existing feedback if any
  }>;
}
```

### 5.6 Modified: MCP Tools (`mcp-server/server.py`)

`query_knowledge` and `reinforce_knowledge` handlers write to `session_knowledge_refs` after executing. Session ID is obtained from MCP context.

## 6. Frontend Components

### 6.1 `KnowledgeInjectionCard` (New)

**File:** `src/features/chat/components/KnowledgeInjectionCard.tsx`

**Position:** Rendered at the top of the message list in `ChatInterface.tsx`, before the first real message (when `index === 0`).

**Props:**

```typescript
interface KnowledgeInjectionCardProps {
  sessionId: string;
  entries: KnowledgeEntry[];
  feedbacks: Record<string, 'good' | 'poor'>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}
```

**Layout:**

```
┌─ 📚 本次会话注入了 N 条知识 ─────────── ▾ ──┐
│                                              │
│  🔵 pattern   内容摘要...         0.85 👍 👎 │
│  🟣 decision  内容摘要...         0.72 👍 👎 │
│  🟡 gotcha    内容摘要...         0.90 👍 👎 │
│  ── ── ── ── ── ── ── ── ── ── ── ── ── ── │
│  展开更多 (N 条)                              │
└──────────────────────────────────────────────┘
```

**Behavior:**

- Default: show first 3 entries, fold the rest.
- Collapsible to single line: `📚 N 条知识 · 已评价 M 条`.
- 👍/👎 are toggle buttons — click to select, click again to cancel.
- No explicit "neutral" button — not clicking = neutral.
- Confidence value updates in-place after feedback.

### 6.2 `KnowledgeRefBadge` (New)

**File:** `src/features/chat/components/KnowledgeRefBadge.tsx`

**Position:** Appended inside `MessageComponent.tsx`'s `renderToolContent()` when the tool is a knowledge MCP tool.

**Trigger:** `toolName` matches:

- `mcp__claude-code-ui__query_knowledge`
- `mcp__claude-code-ui__reinforce_knowledge`
- `mcp__claude-code-ui__list_knowledge`

**Layout:** Below the tool result, one row per returned entry:

```
  [category] 内容摘要...    confidence  👍 👎
```

**Data source:** Parse `toolResult` JSON to extract entry list.

### 6.3 `useKnowledgeFeedback` Hook (New)

**File:** `src/hooks/useKnowledgeFeedback.ts`

```typescript
interface UseKnowledgeFeedbackReturn {
  feedbacks: Record<string, 'good' | 'poor'>; // entryId → rating
  submitFeedback: (
    entryId: string,
    rating: 'good' | 'poor' | null,
    refType: string
  ) => Promise<void>;
  loading: Record<string, boolean>;
}
```

Manages optimistic UI updates and API calls for feedback submission.

### 6.4 `useKnowledgeMentions` Hook (New)

**File:** `src/hooks/useKnowledgeMentions.ts`

**Trigger:** `#` character in input, followed by non-space text.

```typescript
interface UseKnowledgeMentionsReturn {
  showKnowledgeDropdown: boolean;
  filteredEntries: KnowledgeEntry[];
  selectedIndex: number;
  hashPosition: number; // position of # in input
  knowledgeMentions: string[]; // array of entry IDs referenced
  knowledgeMentionRegex: RegExp | null;
  knowledgeMentionSet: Set<string>;
  // setters...
}
```

**Detection logic:**

1. Find last `#` before cursor.
2. If text after `#` has no spaces → treat as search query.
3. Call `GET /knowledge?query=<text>` (debounced 300ms).
4. Show dropdown with results.

**On select:** Insert `#[内容摘要前20字](entry-id)` at cursor position.

**Highlight:** Green background in `TextareaWithHighlight.tsx` (vs blue for file mentions).

**On submit (`handleSubmit` in ChatInput):**

1. Extract all `#[...](entry-id)` patterns from input.
2. Fetch full entry content for each ID.
3. Append to message as `<referenced-knowledge>` block.
4. Write to `session_knowledge_refs` with `ref_type = 'mention'`.
5. Auto-reinforce +0.05 (user explicitly referencing = useful).

### 6.5 Modified: `ChatInput/index.tsx`

- Integrate `useKnowledgeMentions` alongside existing `useFileMentions`.
- Add knowledge dropdown component (similar to `FileDropdown` but renders knowledge entries with category badges).
- `onKeyDown`: handle ArrowUp/ArrowDown/Enter for knowledge dropdown when active.

### 6.6 Modified: `TextareaWithHighlight.tsx`

- `renderInputWithMentions()` extended to handle both file mentions (blue) and knowledge mentions (green).
- Knowledge mention regex: `#\[.*?\]\([a-f0-9-]+\)`.

## 7. Data Flow Scenarios

### 7.1 Session Start — Injection Tracking

```
1. User creates session
2. core.ts calls buildKnowledgeBlock()
3. buildKnowledgeBlock() returns { block, injectedEntryIds: ["abc", "def", ...] }
4. core.ts appends block to system prompt
5. core.ts writes injectedEntryIds to session_knowledge_refs (ref_type = 'injection')
6. Frontend loads session → calls GET /session-refs/:sessionId
7. KnowledgeInjectionCard renders with entries and any existing feedbacks
```

### 7.2 User Gives Feedback — Injection Card

```
1. User clicks 👍 on entry "abc"
2. useKnowledgeFeedback.submitFeedback("abc", "good", "injection")
3. Optimistic UI: button highlights, confidence shows +0.1 preview
4. POST /knowledge/abc/feedback { sessionId, rating: "good", refType: "injection" }
5. Backend: UPSERT feedback, adjust confidence += 0.1
6. Response: { confidence: 0.95 }
7. UI updates confidence display
```

### 7.3 Agent Calls query_knowledge

```
1. Agent calls mcp__claude-code-ui__query_knowledge
2. MCP handler queries knowledge store, gets entries
3. MCP handler writes session_knowledge_refs for each returned entry (ref_type = 'tool_query')
4. Tool result rendered in MessageComponent
5. renderToolContent() detects knowledge tool → renders KnowledgeRefBadge
6. User can 👍👎 each returned entry
```

### 7.4 User Types `#SQL` in Input

```
1. useKnowledgeMentions detects # at cursor
2. Debounced API call: GET /knowledge?query=SQL
3. Dropdown shows matching entries
4. User selects "SQLite WAL 模式注意事项"
5. Input becomes: "... #[SQLite WAL 模式注意事项](abc-123)"
6. Green highlight applied in overlay
7. On submit:
   a. Extract entry-id "abc-123"
   b. Fetch full content
   c. Append <referenced-knowledge> block to message
   d. Write session_knowledge_refs (ref_type = 'mention')
   e. Auto reinforce +0.05
```

## 8. Files Changed

| File                                                               | Change  | Description                                    |
| ------------------------------------------------------------------ | ------- | ---------------------------------------------- |
| `server/database/knowledge-feedback.ts`                            | **New** | feedback table schema + CRUD                   |
| `server/database/knowledge.ts`                                     | Modify  | Add session_knowledge_refs table creation      |
| `server/routes/internal/knowledge.ts`                              | Modify  | Add feedback + session-refs routes             |
| `server/repositories/knowledge.ts`                                 | Modify  | Add feedback + refs repository methods         |
| `server/utils/knowledge-injection.ts`                              | Modify  | Return `{ block, injectedEntryIds }`           |
| `server/claude-sdk/core.ts`                                        | Modify  | Write injection refs after buildKnowledgeBlock |
| `mcp-server/server.py`                                             | Modify  | Write refs on query/reinforce calls            |
| `src/features/chat/components/KnowledgeInjectionCard.tsx`          | **New** | Session top injection card                     |
| `src/features/chat/components/KnowledgeRefBadge.tsx`               | **New** | Tool result inline feedback                    |
| `src/features/chat/components/ChatInterface.tsx`                   | Modify  | Insert injection card at top                   |
| `src/features/chat/components/MessageComponent.tsx`                | Modify  | Add knowledge tool rendering                   |
| `src/hooks/useKnowledgeFeedback.ts`                                | **New** | Feedback state management                      |
| `src/hooks/useKnowledgeMentions.ts`                                | **New** | `#` mention detection + search                 |
| `src/features/chat/components/ChatInput/index.tsx`                 | Modify  | Integrate knowledge mentions                   |
| `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx` | Modify  | Knowledge mention highlighting                 |
| `src/i18n/locales/en/chat.json`                                    | Modify  | New i18n keys                                  |
| `src/i18n/locales/zh-CN/chat.json`                                 | Modify  | New i18n keys                                  |

## 9. Out of Scope (YAGNI)

- Batch feedback (e.g. "rate all as good")
- Feedback confirmation dialog
- Confidence change animation/notification
- Feedback analytics dashboard
- `#` fuzzy matching algorithm optimization (use existing FTS)
- Feedback-driven auto-deprecation (poor count > threshold → contested)
- Feedback export/reporting
