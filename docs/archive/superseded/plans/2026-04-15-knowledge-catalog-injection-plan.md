---
kind: plan
status: done
owner: dingfei
created: 2026-04-15
updated: 2026-04-15
archived_from: docs/plans/2026-04-15-knowledge-catalog-injection-plan.md
---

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
- **Commit:** `93910a46 feat(knowledge): add _fmt_knowledge_catalog_entry formatter`

---

## Task 2: Update `query_knowledge` to use catalog format

**Files:** `mcp-server/server.py`

- `query_knowledge` handler: replaced `_fmt_knowledge_entry` with `_fmt_knowledge_catalog_entry`
- Added `hint` field to response JSON
- Updated docstring to indicate catalog-only output
- **Commit:** `7e795f1f feat(knowledge): query_knowledge returns catalog format only`

---

## Task 3: Add `excludeEntryIds` to `BuildKnowledgeBlockOptions`

**Files:** `server/utils/knowledge-injection.ts`

- Added `excludeEntryIds?: string[]` option and dedup filter logic.
- **Actively used**: `core.ts` queries `getSessionRefEntryIds()` before calling `buildKnowledgeBlock()` and passes the result as `excludeEntryIds` to prevent re-injection of previously seen entries.
- **Commit:** `e2cee538 feat(knowledge): add excludeEntryIds dedup to buildKnowledgeBlock`

---

## Task 4: Enable per-message knowledge injection in core.ts

**Files:** `server/claude-sdk/core.ts`

**Original plan:** Remove `!sessionId` gate, use `systemPrompt.append` with dedup.

**Actual implementation (evolved during debugging):**

- Removed `!sessionId` condition — injection runs on every `queryClaudeSDK()` call
- Changed injection from `systemPrompt.append` to embedding catalog in user message text wrapped in `<system-reminder>` tags (because `systemPrompt.append` only takes effect on the SDK's first turn — persistent sessions reuse the Query object)
- Queries `getSessionRefEntryIds()` for dedup before building the catalog
- Builds a single `<system-reminder>` block containing both `<!-- ccui-mid:UUID -->` and knowledge catalog
- Track refs with `clientMessageId` for per-message injection card matching
- **Commits:** `230943c7 feat(knowledge): inject knowledge catalog on every user message turn` → `a0429469 fix(knowledge): move ccui-mid into system-reminder, wire dedup, cleanup`

---

## Task 5: Per-message injection cards (frontend + backend)

**Not in original plan** — added during implementation to support per-message injection UI.

### 5a: `clientMessageId` timing fix + refresh callback

**Files:** `src/features/chat/components/ChatInput/useMessageSubmit.ts`, `ChatInput/index.tsx`

- Moved `createClientMessageId()` **before** `setChatMessages` so React state has clientMessageId immediately
- Added `onRefreshKnowledgeRefs` callback — dual fetch at 800ms + 3s after submit
- **Commit (part of):** `1fa59772 fix(knowledge): resolve issues 1, 2a, 3 for catalog injection`

### 5b: `ccui-mid` marker embedding

**Files:** `server/claude-sdk/core.ts` (final location)

- `ccui-mid` marker is embedded inside the `<system-reminder>` block in `core.ts`, alongside the knowledge catalog
- Previously was in `message-handling.ts` as a standalone marker — moved into the unified block so all CCUI metadata lives in one place
- **Commits:** `1fa59772` → `a0429469 fix(knowledge): move ccui-mid into system-reminder, wire dedup, cleanup`

### 5c: Per-message injection card matching

**Files:** `src/features/chat/components/ChatInterface.tsx`, `messageConverter.ts`

- `messageConverter` extracts `clientMessageId` from inside `<system-reminder>` block (new) or standalone marker (legacy fallback)
- `ChatInterface` builds `Map<clientMessageId, KnowledgeEntry[]>` for per-message card rendering
- **Commits:** `8dacafd7 feat(knowledge): per-message injection cards with user_turn tracking` → `068615b5 fix(knowledge): use clientMessageId instead of user_turn`

### 5d: Server-side stripping

**Files:** `server/utils/message-metadata.ts`

- Strips `<system-reminder>` blocks containing knowledge catalog (ccui-mid is inside the block)
- Also strips standalone `<!-- ccui-mid:UUID -->` for legacy format backward compat
- **Commit (part of):** `1fa59772` → `a0429469`

### 5e: Database support

**Files:** `server/database/connection.ts`, `knowledge.ts`, `server/repositories/knowledge.ts`

- Migration: `client_message_id` column on `session_knowledge_refs`
- `addSessionRef()` / `getSessionRefs()` support `clientMessageId`
- `getSessionRefEntryIds()` — returns entry IDs for dedup across turns

---

## Task 6: `<system-reminder>` injection mechanism

**Not in original plan** — added after discovering `systemPrompt.append` is ineffective on subsequent turns.

**Files:** `server/claude-sdk/core.ts`

- Build single `<system-reminder>` block containing optional `<!-- ccui-mid:UUID -->` + knowledge catalog
- Frontend and server both strip the catalog block before display
- **Commits:** `041ad49c fix(knowledge): embed catalog in message text via <system-reminder>` → `a0429469`

---

## Task 7: Catalog view for knowledge tool results

**Files:** `src/features/chat/components/MessageComponent.tsx`, `KnowledgeInjectionCard.tsx`

- `query_knowledge` / `list_knowledge` tool results render as `KnowledgeInjectionCard` (catalog view)
- `get_knowledge` / `reinforce_knowledge` still render as `KnowledgeRefBadge` (detail view)
- Added `i18nPrefix` prop for card title customization
- `toKnowledgeEntry()` factory converts tool result entries to full KnowledgeEntry shape
- **Commit (part of):** `d0394e5c fix(knowledge): fix per-message injection refresh`

---

## Commit History

```
93910a46 feat(knowledge): add _fmt_knowledge_catalog_entry formatter
7e795f1f feat(knowledge): query_knowledge returns catalog format only
e2cee538 feat(knowledge): add excludeEntryIds dedup to buildKnowledgeBlock
230943c7 feat(knowledge): inject knowledge catalog on every user message turn
1fa59772 fix(knowledge): resolve issues 1, 2a, 3 for catalog injection
d0394e5c fix(knowledge): fix per-message injection refresh — use correct submit path
8dacafd7 feat(knowledge): per-message injection cards with user_turn tracking
068615b5 fix(knowledge): use clientMessageId instead of user_turn for injection card matching
041ad49c fix(knowledge): embed catalog in message text via <system-reminder>
425ab61f docs: update design and plan docs to match actual implementation
a0429469 fix(knowledge): move ccui-mid into system-reminder, wire dedup, cleanup
```
