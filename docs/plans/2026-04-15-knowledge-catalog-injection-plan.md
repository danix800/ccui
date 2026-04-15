# Knowledge Catalog Injection Implementation Plan

> **Status**: Implemented (see design doc for full details)

**Goal:** Unify progressive disclosure across the knowledge system — `query_knowledge` returns catalog format only, and knowledge injection runs on every user message turn via `<system-reminder>` embedding.

**Architecture:** Two independent changes: (1) MCP tool output format change in Python, (2) per-message injection in TypeScript server with `<system-reminder>` message embedding + `ccui-mid` tracking for per-message UI cards.

**Tech Stack:** Python (FastMCP server), TypeScript (Express + Claude Agent SDK)

**Design doc:** `docs/plans/2026-04-15-knowledge-catalog-injection-design.md`

---

## Task 1: Add `_fmt_knowledge_catalog_entry` formatter

**Files:** `mcp-server/server.py`

- Added `_fmt_knowledge_catalog_entry(e)` after `_fmt_knowledge_entry` — returns title + 8-char ID, no content.
- **Commit:** `61dbf95d feat(knowledge): add _fmt_knowledge_catalog_entry formatter`

---

## Task 2: Update `query_knowledge` to use catalog format

**Files:** `mcp-server/server.py`

- `query_knowledge` handler: replaced `_fmt_knowledge_entry` with `_fmt_knowledge_catalog_entry`
- Added `hint` field to response JSON
- Updated docstring to indicate catalog-only output
- **Commit:** `591ab0ea feat(knowledge): query_knowledge returns catalog format only`

---

## Task 3: Add `excludeEntryIds` to `BuildKnowledgeBlockOptions`

**Files:** `server/utils/knowledge-injection.ts`

- Added `excludeEntryIds?: string[]` option and dedup filter logic.
- Note: This infrastructure is in place but **not actively used** in the final implementation. The `<system-reminder>` embed approach makes each turn independent — dedup was dropped as unnecessary.
- **Commit:** `e69a9a0a feat(knowledge): add excludeEntryIds dedup to buildKnowledgeBlock`

---

## Task 4: Enable per-message knowledge injection in core.ts

**Files:** `server/claude-sdk/core.ts`

**Original plan:** Remove `!sessionId` gate, use `systemPrompt.append` with dedup.

**Actual implementation (evolved during debugging):**

- Removed `!sessionId` condition — injection runs on every `queryClaudeSDK()` call
- Changed injection from `systemPrompt.append` to embedding catalog in user message text wrapped in `<system-reminder>` tags (because `systemPrompt.append` only takes effect on the SDK's first turn — persistent sessions reuse the Query object)
- Track refs with `clientMessageId` for per-message injection card matching
- **Commit:** `b0fb5f1d feat(knowledge): inject knowledge catalog on every user message turn`

---

## Task 5: Per-message injection cards (frontend + backend)

**Not in original plan** — added during implementation to support per-message injection UI.

### 5a: `clientMessageId` timing fix + refresh callback

**Files:** `src/features/chat/components/ChatInput/useMessageSubmit.ts`, `ChatInput/index.tsx`

- Moved `createClientMessageId()` **before** `setChatMessages` so React state has clientMessageId immediately
- Added `onRefreshKnowledgeRefs` callback to refresh knowledge refs 2s after submit
- **Commit (part of):** `57b67e8c fix(knowledge): resolve issues 1, 2a, 3 for catalog injection`

### 5b: `ccui-mid` marker embedding

**Files:** `server/claude-sdk/message-handling.ts`, `stream-handler.ts`

- `textToSDKUserMessage()` embeds `<!-- ccui-mid:UUID -->` in message text content
- Both persistent session (reuse) and new-session paths pass `clientMessageId`
- **Commit (part of):** `57b67e8c fix(knowledge): resolve issues 1, 2a, 3 for catalog injection`

### 5c: Per-message injection card matching

**Files:** `src/features/chat/components/ChatInterface.tsx`, `messageConverter.ts`

- `messageConverter` extracts `clientMessageId` from `<!-- ccui-mid:UUID -->` in JSONL content
- `ChatInterface` builds `Map<clientMessageId, KnowledgeEntry[]>` for per-message card rendering
- **Commits:** `421c365f feat(knowledge): per-message injection cards with user_turn tracking` → `3283cd4e fix(knowledge): use clientMessageId instead of user_turn`

### 5d: Server-side stripping

**Files:** `server/utils/message-metadata.ts`

- Strips `ccui-mid` markers and `<system-reminder>` knowledge catalog blocks from display text
- **Commit (part of):** `57b67e8c fix(knowledge): resolve issues 1, 2a, 3 for catalog injection`

### 5e: Database support

**Files:** `server/database/connection.ts`, `knowledge.ts`, `server/repositories/knowledge.ts`

- Migration: `user_turn` and `client_message_id` columns on `session_knowledge_refs`
- `addSessionRef()` / `getSessionRefs()` support `clientMessageId`
- New `getSessionRefEntryIds()` helper

---

## Task 6: `<system-reminder>` injection mechanism

**Not in original plan** — added after discovering `systemPrompt.append` is ineffective on subsequent turns.

**Files:** `server/claude-sdk/core.ts`

- Embed catalog in user message text: `command += '\n<system-reminder>\n' + knowledgeBlock + '\n</system-reminder>'`
- Frontend and server both strip the catalog block before display
- **Commit:** `cd0f15ac fix(knowledge): embed catalog in message text via <system-reminder>`

---

## Task 7: Catalog view for knowledge tool results

**Files:** `src/features/chat/components/MessageComponent.tsx`, `KnowledgeInjectionCard.tsx`

- `query_knowledge` / `list_knowledge` tool results render as `KnowledgeInjectionCard` (catalog view)
- `get_knowledge` / `reinforce_knowledge` still render as `KnowledgeRefBadge` (detail view)
- Added `i18nPrefix` prop for card title customization
- **Commit (part of):** `44b889c9 fix(knowledge): fix per-message injection refresh`

---

## Commit History

```
61dbf95d feat(knowledge): add _fmt_knowledge_catalog_entry formatter
591ab0ea feat(knowledge): query_knowledge returns catalog format only
e69a9a0a feat(knowledge): add excludeEntryIds dedup to buildKnowledgeBlock
b0fb5f1d feat(knowledge): inject knowledge catalog on every user message turn
57b67e8c fix(knowledge): resolve issues 1, 2a, 3 for catalog injection
44b889c9 fix(knowledge): fix per-message injection refresh — use correct submit path
421c365f feat(knowledge): per-message injection cards with user_turn tracking
3283cd4e fix(knowledge): use clientMessageId instead of user_turn for injection card matching
cd0f15ac fix(knowledge): embed catalog in message text via <system-reminder>
```
