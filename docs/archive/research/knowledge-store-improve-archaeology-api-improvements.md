---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/knowledge-store/improve/archaeology-api-improvements.md
---

# Archaeology API Improvements

## Background

During real archaeology extraction on session `7f9d30e8` (1507 messages), several inefficiencies were discovered in the current API:

1. **~60% of returned messages have empty content** — tool calls, system messages, and other non-textual entries pass through as `{ role, content: "" }`, wasting bandwidth and forcing agents to filter client-side.
2. **No pagination on `unprocessed_messages`** — large sessions return all remaining messages in a single response (93KB+ for one session), risking timeouts and excessive memory usage.
3. **Pending sessions list lacks topic context** — agents see only `sessionId` and message counts, with no way to prioritize which sessions to extract from without fetching all messages.
4. **No message statistics** — agents can't estimate extraction value without downloading the full message set.

## Improvements

### 1. Filter Empty-Content Messages Server-Side

**Endpoint**: `GET /knowledge/archaeology/sessions/:sessionId/unprocessed`

**Change**: After flattening messages, filter out entries where `content.trim() === ''`.

**Rationale**: Empty messages provide zero extraction value. Filtering server-side reduces response size by ~60% and eliminates client-side post-processing.

**Implementation**:

```typescript
// Add after the .map() step in flatMessages construction:
.filter((m) => m.content.trim() !== '')
```

### 2. Add Pagination to Unprocessed Messages

**Endpoint**: `GET /knowledge/archaeology/sessions/:sessionId/unprocessed`

**New Query Parameters**:

- `limit` (number, default: all) — max messages to return
- `offset` (number, default: 0) — additional offset from `processedUpTo`

**Change**: Apply `limit` and `offset` on top of the base `processedUpTo` offset. Return pagination metadata.

**Response additions**:

```json
{
  "hasMore": true,
  "returnedCount": 50,
  "filteredTotal": 120
}
```

**Note**: The `offset` here is relative to the already-filtered (non-empty, conversation-only) messages, not to the raw JSONL lines. Since filtering happens post-fetch, we fetch all remaining then paginate the filtered result. Future optimization could push filtering into the message service layer.

### 3. Add Session Topic to Pending Sessions

**Endpoint**: `GET /knowledge/archaeology/pending`

**Change**: For each pending session, extract a topic hint from the first user message(s).

**Implementation**: Use `messageService.getMessages()` with `limit: 3` to read the first few messages, extract the first user message content, and truncate to ~100 chars as `topic`.

**Response addition per session**:

```json
{
  "topic": "Help me implement user authentication with JWT..."
}
```

**Trade-off**: Adds N message reads (one per pending session) to the pending endpoint. Acceptable because `limit` caps the number of sessions returned (default 20).

### 4. Add Message Statistics Metadata

**Endpoint**: `GET /knowledge/archaeology/sessions/:sessionId/unprocessed`

**Change**: After filtering, compute and return statistics about the message set.

**Response additions**:

```json
{
  "stats": {
    "userCount": 45,
    "assistantCount": 48,
    "totalChars": 125000,
    "avgLength": 1344
  }
}
```

**Rationale**: Lets agents estimate extraction value and complexity before processing.

## Implementation Order

1. Empty-content filter (smallest change, biggest impact)
2. Pagination (structural change to response)
3. Message statistics (depends on filtered message set)
4. Session topic in pending list (independent, but lowest priority)
