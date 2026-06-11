---
kind: plan
status: done
owner: dingfei
created: 2026-04-15
updated: 2026-04-15
archived_from: docs/plans/2026-04-15-knowledge-catalog-injection-design.md
---

# Knowledge Catalog Injection — Progressive Disclosure Unification

**Date**: 2026-04-15
**Status**: Implemented
**Branch**: `feature/knowledge-catalog-injection`

## Problem

The knowledge injection system has two inconsistencies:

1. **`query_knowledge` returns full content** — Initial injection already uses catalog format (title + 8-char ID), but `query_knowledge` MCP tool returns complete `content` field. This violates the progressive disclosure design where the model should decide what to read in full.

2. **Injection is one-shot** — Knowledge is only injected at session creation (`!sessionId` condition in `core.ts:292`). In long sessions with hundreds of user messages, topic drift makes the initial injection irrelevant.

## Design Decisions

| Decision                 | Choice                                                           | Rationale                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `query_knowledge` format | Catalog only (no `detail` param)                                 | Clean separation: `query_knowledge` = browse, `get_knowledge` = read. YAGNI.                                                                       |
| Per-message FTS input    | Current message only                                             | Simple, direct. Each turn does fresh FTS matching against the current message.                                                                     |
| Dedup strategy           | `excludeEntryIds` from session refs                              | Prevents the same entry from being re-injected on subsequent turns. Refs are queried before `buildKnowledgeBlock` and passed as `excludeEntryIds`. |
| Injection mechanism      | Embed in user message text as `<system-reminder>` block          | `systemPrompt.append` only takes effect on the SDK's first turn; persistent sessions reuse the Query object and ignore it.                         |
| Message ID tracking      | `<!-- ccui-mid:UUID -->` marker inside `<system-reminder>` block | All CCUI metadata lives in a single `<system-reminder>` block in `core.ts`. SDK preserves content text verbatim in JSONL.                          |
| Per-message injection UI | `clientMessageId` maps knowledge refs to specific user messages  | Enables injection cards to appear next to the correct user message, not just the first one.                                                        |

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

### Injection Mechanism

The SDK's `QueryEngine` builds `systemPrompt` once at initialization (line 321). Persistent sessions reuse the Query via `input.push()` — subsequent `sdkOptions.systemPrompt.append` modifications are silently ignored. To solve this:

- Knowledge catalog is embedded directly in the **user message text** wrapped in `<system-reminder>` tags
- The SDK preserves message content text verbatim in JSONL, so the catalog survives serialization
- Claude treats `<system-reminder>` content as authoritative system-level instructions

### Message ID Tracking (`ccui-mid`)

The SDK strips unknown custom fields from message objects but preserves content text. To correlate knowledge injection refs with specific messages after session reload:

- Frontend generates `clientMessageId` (UUID) **before** adding the optimistic message to React state
- Backend embeds `<!-- ccui-mid:UUID -->` inside the `<system-reminder>` block in `core.ts`
- Frontend extracts `clientMessageId` from `<system-reminder>` block during `messageConverter.ts` processing (with legacy fallback for standalone marker format)
- Session knowledge refs store `clientMessageId` for per-message injection card matching

### Dedup Across Turns

Same knowledge entry should not be re-injected on subsequent turns within the same session:

- Before calling `buildKnowledgeBlock()`, query `knowledgeRepo.getSessionRefEntryIds(sessionId)` to get all previously injected entry IDs
- Pass them as `excludeEntryIds` to `buildKnowledgeBlock()`, which filters them out before formatting
- This ensures the injection UI correctly shows each entry only on the message where it was first matched

### Changes

**File: `server/claude-sdk/core.ts`**

- Remove `!sessionId` condition, so injection runs on every `queryClaudeSDK()` call
- Query session refs for `excludeEntryIds` dedup before calling `buildKnowledgeBlock()`
- Build `<system-reminder>` block containing both `<!-- ccui-mid:UUID -->` and knowledge catalog
- Track refs with `clientMessageId` via `knowledgeRepo.addSessionRefs()`

**File: `server/claude-sdk/message-handling.ts`**

- `textToSDKUserMessage()` — no longer handles `ccui-mid` (moved to `core.ts`)

**File: `server/claude-sdk/stream-handler.ts`**

- No longer passes `clientMessageId` to `textToSDKUserMessage()`

**File: `server/utils/knowledge-injection.ts`**

- `excludeEntryIds?: string[]` in `BuildKnowledgeBlockOptions` — actively used for dedup

**File: `server/utils/message-metadata.ts`**

- Strip `<system-reminder>` blocks containing knowledge catalog (includes ccui-mid inside)
- Legacy standalone `<!-- ccui-mid:UUID -->` marker also stripped for backward compat

**File: `server/database/connection.ts`**

- Migration: add `client_message_id` column to `session_knowledge_refs`

**File: `server/database/knowledge.ts`**

- `addSessionRef()` and `getSessionRefs()` support `clientMessageId` field

**File: `server/repositories/knowledge.ts`**

- `addSessionRefs()` passes `clientMessageId` to DB layer
- `getSessionRefsWithEntries()` returns `clientMessageId` and `createdAt`
- `getSessionRefEntryIds()` — returns list of entry IDs for dedup

### Frontend Changes

**File: `src/features/chat/components/ChatInput/useMessageSubmit.ts`**

- `createClientMessageId()` moved **before** `setChatMessages()` so React state includes it immediately
- Added `onRefreshKnowledgeRefs` callback — dual fetch at 800ms + 3s after submit

**File: `src/features/chat/components/ChatInterface.tsx`**

- `injectionById`: `Map<clientMessageId, KnowledgeEntry[]>` for per-message injection card matching
- Injection card rendered next to each matching user message (not just the first)

**File: `src/utils/messageConverter.ts`**

- Extracts `clientMessageId` from inside `<system-reminder>` block (new format) or standalone marker (legacy)
- Strips `<system-reminder>` knowledge catalog blocks from display content
- `ConvertedMessage` interface includes `clientMessageId`

**File: `src/features/chat/components/MessageComponent.tsx`**

- `query_knowledge` / `list_knowledge` tool results render as `KnowledgeInjectionCard` (catalog view)
- `get_knowledge` / `reinforce_knowledge` render as `KnowledgeRefBadge` (detail view)
- `toKnowledgeEntry()` factory converts tool result entries to full KnowledgeEntry shape

### Data Flow

```
User message (turn N)
  → Frontend: createClientMessageId() → included in optimistic React state
  → Backend core.ts:
    → getSessionRefEntryIds(sessionId) → excludeEntryIds (dedup)
    → extractKeywords(currentMessage) → FTS query → candidate entries (minus excluded)
    → formatKnowledgeCatalog() → knowledgeBlock
    → Build <system-reminder> block: ccui-mid + knowledgeBlock
    → Append to command text
    → addSessionRefs(sessionId, entryIds, 'injection', clientMessageId)
  → Frontend: 800ms + 3s → fetchSessionRefs() → injectionById map → render cards

JSONL reload:
  → messageConverter extracts ccui-mid from <system-reminder> block → clientMessageId
  → strips <system-reminder> catalog from display
  → ChatInterface matches clientMessageId → renders injection cards
```

## Files Modified

| File                                                         | Change                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `mcp-server/server.py`                                       | New `_fmt_knowledge_catalog_entry`, update `query_knowledge` handler           |
| `server/claude-sdk/core.ts`                                  | Remove `!sessionId` gate, embed catalog + ccui-mid in `<system-reminder>`      |
| `server/claude-sdk/message-handling.ts`                      | Simplified — ccui-mid moved to core.ts                                         |
| `server/claude-sdk/stream-handler.ts`                        | Simplified — no longer passes clientMessageId                                  |
| `server/utils/knowledge-injection.ts`                        | `excludeEntryIds` option (actively used for dedup)                             |
| `server/utils/message-metadata.ts`                           | Strip `<system-reminder>` blocks (includes ccui-mid), legacy standalone strip  |
| `server/database/connection.ts`                              | Migration: `client_message_id` column                                          |
| `server/database/knowledge.ts`                               | `addSessionRef` / `getSessionRefs` support `clientMessageId`                   |
| `server/repositories/knowledge.ts`                           | `addSessionRefs` passes `clientMessageId`, `getSessionRefEntryIds()` for dedup |
| `shared/models/api/messages.ts`                              | `clientMessageId` field in `SessionMessageDtoSchema`                           |
| `src/features/chat/components/ChatInput/index.tsx`           | Pass `onRefreshKnowledgeRefs` prop                                             |
| `src/features/chat/components/ChatInput/useMessageSubmit.ts` | `clientMessageId` timing fix, dual-fetch refresh callback                      |
| `src/features/chat/components/ChatInterface.tsx`             | Per-message `injectionById` map, injection card rendering                      |
| `src/features/chat/components/KnowledgeInjectionCard.tsx`    | Configurable `i18nPrefix` prop                                                 |
| `src/features/chat/components/MessageComponent.tsx`          | Catalog view for tool results, `toKnowledgeEntry()` factory                    |
| `src/hooks/useKnowledgeFeedback.ts`                          | `clientMessageId`, `createdAt` in `SessionKnowledgeRef`                        |
| `src/i18n/locales/en/chat.json`                              | i18n keys for `memory.queryCatalog`                                            |
| `src/i18n/locales/zh-CN/chat.json`                           | i18n keys for `memory.queryCatalog`                                            |
| `src/utils/messageConverter.ts`                              | Extract ccui-mid from `<system-reminder>`, strip catalog, `clientMessageId`    |

## What's NOT Changing

- `get_knowledge` MCP tool — still returns full content
- Initial injection format — still catalog via `formatKnowledgeCatalog()`
- `buildKnowledgeBlock()` Layer A/B/C pipeline — reused as-is
- Non-Claude provider injection (`buildKnowledgeInjectionForMessage`) — not in scope

## Verified Behaviors

1. **`<system-reminder>` survives JSONL serialization** — confirmed: content embedded before SDK processing is preserved in JSONL transcript
2. **SDK does NOT stream initial user message** — only `tool_use_result` type user messages are streamed back, so `ccui-mid` must be extracted from JSONL, not from streaming events
3. **FTS keyword hit count filter** — can aggressively filter entries when user messages contain many non-relevant words (e.g., "国歌" in a long sentence). This is a known filter policy limitation, not a bug.
4. **Dedup works correctly** — same entry ID is not re-injected on subsequent turns; injection card only shows on the first matching message
