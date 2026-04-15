# Knowledge Catalog Injection — Progressive Disclosure Unification

**Date**: 2026-04-15
**Status**: Implemented
**Branch**: `feature/knowledge-catalog-injection`

## Problem

The knowledge injection system has two inconsistencies:

1. **`query_knowledge` returns full content** — Initial injection already uses catalog format (title + 8-char ID), but `query_knowledge` MCP tool returns complete `content` field. This violates the progressive disclosure design where the model should decide what to read in full.

2. **Injection is one-shot** — Knowledge is only injected at session creation (`!sessionId` condition in `core.ts:292`). In long sessions with hundreds of user messages, topic drift makes the initial injection irrelevant.

## Design Decisions

| Decision                 | Choice                                                          | Rationale                                                                                                                          |
| ------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `query_knowledge` format | Catalog only (no `detail` param)                                | Clean separation: `query_knowledge` = browse, `get_knowledge` = read. YAGNI.                                                       |
| Per-message FTS input    | Current message only                                            | Simple, direct. Each turn does fresh FTS matching against the current message.                                                     |
| Dedup strategy           | None (fresh match per turn)                                     | Originally planned `excludeEntryIds`, but dropped because `<system-reminder>` embed makes each turn independent — no dedup needed. |
| Injection mechanism      | Embed in user message text as `<system-reminder>` block         | `systemPrompt.append` only takes effect on the SDK's first turn; persistent sessions reuse the Query object and ignore it.         |
| Message ID tracking      | `<!-- ccui-mid:UUID -->` marker embedded in message content     | SDK strips custom fields from message objects but preserves content text verbatim. Needed for per-message injection card matching. |
| Per-message injection UI | `clientMessageId` maps knowledge refs to specific user messages | Enables injection cards to appear next to the correct user message, not just the first one.                                        |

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
- Backend embeds `<!-- ccui-mid:UUID -->` as a prefix in message text content (`message-handling.ts`)
- Frontend extracts `clientMessageId` from JSONL content during `messageConverter.ts` processing
- Session knowledge refs store `clientMessageId` for per-message injection card matching

### Changes

**File: `server/claude-sdk/core.ts`**

- Remove `!sessionId` condition, so injection runs on every `queryClaudeSDK()` call
- Embed catalog in user message text: `command = command + '\n<system-reminder>\n' + knowledgeBlock + '\n</system-reminder>'`
- Track refs with `clientMessageId` via `knowledgeRepo.addSessionRefs()`

**File: `server/claude-sdk/message-handling.ts`**

- `textToSDKUserMessage()` accepts optional `clientMessageId` parameter
- Embeds `<!-- ccui-mid:UUID -->` as prefix in text content

**File: `server/claude-sdk/stream-handler.ts`**

- Both reuse path and new-session path pass `options.clientMessageId` to `textToSDKUserMessage()`

**File: `server/utils/knowledge-injection.ts`**

- Add `excludeEntryIds?: string[]` to `BuildKnowledgeBlockOptions` (infrastructure for future dedup, not currently used)

**File: `server/utils/message-metadata.ts`**

- Strip `<!-- ccui-mid:UUID -->` markers and `<system-reminder>` knowledge catalog blocks from display text

**File: `server/database/connection.ts`**

- Migration: add `user_turn` and `client_message_id` columns to `session_knowledge_refs`

**File: `server/database/knowledge.ts`**

- `addSessionRef()` and `getSessionRefs()` support `clientMessageId` field

**File: `server/repositories/knowledge.ts`**

- `addSessionRefs()` passes `clientMessageId` to DB layer
- `getSessionRefsWithEntries()` returns `clientMessageId` and `createdAt`
- New `getSessionRefEntryIds()` helper

### Frontend Changes

**File: `src/features/chat/components/ChatInput/useMessageSubmit.ts`**

- `createClientMessageId()` moved **before** `setChatMessages()` so React state includes it immediately
- Added `onRefreshKnowledgeRefs` callback — refreshes knowledge refs 2s after submit

**File: `src/features/chat/components/ChatInterface.tsx`**

- `injectionById`: `Map<clientMessageId, KnowledgeEntry[]>` for per-message injection card matching
- Injection card rendered next to each matching user message (not just the first)

**File: `src/utils/messageConverter.ts`**

- Extracts `clientMessageId` from `<!-- ccui-mid:UUID -->` marker in JSONL content
- Strips `<system-reminder>` knowledge catalog blocks from display content
- `ConvertedMessage` interface includes `clientMessageId`

**File: `src/features/chat/components/MessageComponent.tsx`**

- `query_knowledge` / `list_knowledge` tool results render as `KnowledgeInjectionCard` (catalog view)
- `get_knowledge` / `reinforce_knowledge` render as `KnowledgeRefBadge` (detail view)

### Data Flow

```
User message (turn N)
  → Frontend: createClientMessageId() → included in optimistic React state
  → Backend: extractKeywords(currentMessage)
  → FTS query → candidate entries
  → formatKnowledgeCatalog() → embed in user message text as <system-reminder>
  → textToSDKUserMessage() → embed <!-- ccui-mid:UUID --> in content
  → addSessionRefs(sessionId, entryIds, 'injection', clientMessageId)
  → Frontend: 2s delay → fetchSessionRefs() → injectionById map → render cards

JSONL reload:
  → messageConverter extracts ccui-mid from content → clientMessageId
  → strips <system-reminder> catalog from display
  → ChatInterface matches clientMessageId → renders injection cards
```

## Files Modified

| File                                                         | Change                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `mcp-server/server.py`                                       | New `_fmt_knowledge_catalog_entry`, update `query_knowledge` handler           |
| `server/claude-sdk/core.ts`                                  | Remove `!sessionId` gate, embed catalog in message text as `<system-reminder>` |
| `server/claude-sdk/message-handling.ts`                      | `textToSDKUserMessage()` embeds `<!-- ccui-mid:UUID -->`                       |
| `server/claude-sdk/stream-handler.ts`                        | Pass `clientMessageId` to `textToSDKUserMessage()`                             |
| `server/utils/knowledge-injection.ts`                        | Add `excludeEntryIds` option (infrastructure)                                  |
| `server/utils/message-metadata.ts`                           | Strip `ccui-mid` markers and `<system-reminder>` catalog blocks                |
| `server/database/connection.ts`                              | Migration: `user_turn`, `client_message_id` columns                            |
| `server/database/knowledge.ts`                               | `addSessionRef` / `getSessionRefs` support `clientMessageId`                   |
| `server/repositories/knowledge.ts`                           | `addSessionRefs` passes `clientMessageId`, new `getSessionRefEntryIds()`       |
| `shared/models/api/messages.ts`                              | `clientMessageId` field in `SessionMessageDtoSchema`                           |
| `src/features/chat/components/ChatInput/index.tsx`           | Pass `onRefreshKnowledgeRefs` prop                                             |
| `src/features/chat/components/ChatInput/useMessageSubmit.ts` | `clientMessageId` timing fix, refresh callback                                 |
| `src/features/chat/components/ChatInterface.tsx`             | Per-message `injectionById` map, injection card rendering                      |
| `src/features/chat/components/KnowledgeInjectionCard.tsx`    | Configurable `i18nPrefix` prop                                                 |
| `src/features/chat/components/MessageComponent.tsx`          | Catalog view for `query_knowledge` / `list_knowledge` tool results             |
| `src/hooks/useKnowledgeFeedback.ts`                          | `clientMessageId`, `createdAt` in `SessionKnowledgeRef`                        |
| `src/i18n/locales/en/chat.json`                              | i18n keys for `memory.queryCatalog`                                            |
| `src/i18n/locales/zh-CN/chat.json`                           | i18n keys for `memory.queryCatalog`                                            |
| `src/utils/messageConverter.ts`                              | Extract `ccui-mid`, strip `<system-reminder>`, `clientMessageId` field         |

## What's NOT Changing

- `get_knowledge` MCP tool — still returns full content
- Initial injection format — still catalog via `formatKnowledgeCatalog()`
- `buildKnowledgeBlock()` Layer A/B/C pipeline — reused as-is
- Non-Claude provider injection (`buildKnowledgeInjectionForMessage`) — not in scope

## Verified Behaviors

1. **`<system-reminder>` survives JSONL serialization** — confirmed: content embedded before SDK processing is preserved in JSONL transcript
2. **SDK does NOT stream initial user message** — only `tool_use_result` type user messages are streamed back, so `ccui-mid` must be extracted from JSONL, not from streaming events
3. **FTS keyword hit count filter** — can aggressively filter entries when user messages contain many non-relevant words (e.g., "国歌" in a long sentence). This is a known filter policy limitation, not a bug.
