---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-31
updated: 2026-03-31
archived_from: docs/review-persistent-query.md
---

# Code Review: `feature/persistent-query-for-all`

**Reviewer**: Claude Opus 4.6
**Date**: 2026-03-31
**Branch**: `feature/persistent-query-for-all`
**Base**: `main`
**Files changed**: 8 files, +157 / -72 lines

---

## Executive Summary

This branch makes all Claude SDK sessions use persistent (Pushable-based) queries, not just browser-MCP sessions. The goal is to allow `send_message` to inject messages via `input.push()` without creating a new `Query` instance, which previously caused JSONL forking.

The core design is sound and solves a real problem. However, there are several issues ranging from potential duplicate events to race conditions and dead code that should be addressed before merging.

---

## Commit-by-Commit Analysis

### 1. `7ceafcda` — Core: use persistent query for all sessions

**Changes**:

- Removes `createRegularQuery` import and usage from `core.ts`
- All sessions now go through `createPersistentQuerySession()` instead of branching on `browserMCP`
- Removes `runRegularMessageLoop` import; all sessions use `runPersistentMessageLoop`
- Simplifies the control flow by removing the if/else branch

**Assessment**: Clean refactor. The core change is well-motivated — unified path reduces complexity and enables `send_message` for all sessions.

---

### 2. `3a4a23fd` — Fix send_message lookup

**Changes** (`server/routes/internal/sessions.ts`):

- Adds lookup by both `rawSessionId` (app ID) and `sessionId` (provider ID) when checking for a pushable input stream
- If found, pushes message directly to the input stream instead of creating a new query

**Assessment**: Correct approach to bridge the app-ID / provider-ID gap. The dual lookup handles both timing cases.

---

### 3. `b51aa441` — Keep persistent loop alive between turns

**Changes** (`server/claude-sdk/message-loop.ts`):

- Removes the `shouldBreak = true` assignment for persistent queries on `result` messages
- The loop no longer exits on `result` — it stays alive waiting for the next pushed message

**Assessment**: This is the key behavioral change. The loop's lifetime is now tied to the Pushable/Query lifetime, not to individual turns. This is correct for the feature but introduces a dependency on the timeout mechanism in `persistent-queries.ts` for cleanup.

---

### 4. `c83f0183` — Carry over Pushable input on session re-registration

**Changes** (`server/claude-sdk/message-loop.ts`):

- In `handleSessionCapture()`, retrieves the `input` from the early-registered app-session entry before removing it
- Passes the input to `addSession()` for the new provider-session entry

**Changes** (`server/claude-sdk/session-management.ts`):

- Adds `input?: Pushable<SDKUserMessage>` to `SessionData`
- Adds `input` parameter to `addSession()`
- Exports `getSessionInput()`

**Assessment**: Necessary plumbing. Without this, the input reference would be lost when the session is re-registered under its provider ID.

---

### 5. `2e43772b` — Clean up diagnostic logs, add WS broadcast

**Changes**: Removes noisy `console.log` statements, adds WebSocket broadcast for pushed messages.

**Assessment**: Cleanup commit. The WS broadcast was later reverted (see next commit).

---

### 6. `8dc749be` — Remove WebSocket broadcast for pushed messages

**Changes**: Reverts the WS broadcast added in the previous commit.

**Rationale** (from comment in code): The SDK does NOT write pushed user messages to JSONL or emit them over WebSocket. Showing a message that disappears on refresh is worse than not showing it at all.

**Assessment**: Correct decision. Consistency between WS events and JSONL persistence is important.

---

### 7. `59088390` & `a0888c72` — Update session status on turn completion

**Changes** (`server/claude-sdk/message-loop.ts`):

- On `result` message for persistent queries, sets status to `completed` and sends `claude-complete` WS event

**Assessment**: Necessary for the sidebar to correctly show session status between turns. Two commits with identical messages suggest an iterative approach.

---

### 8. `f2ff8fca` — Use idle status, detect end_turn early

**Changes**:

- Adds `'idle'` to the session status union type
- Adds early completion detection: when an `assistant` message has `stop_reason === 'end_turn'`, immediately sets status and sends `claude-complete`
- Changes `isClaudeSDKSessionActive()` to only return `true` for `'running'` status

**Assessment**: The early detection is a latency optimization — the frontend learns about completion before the `result` summary message arrives. The `idle` status was added but later superseded by `completed` (see next commit).

---

### 9. `6b50dd28` — Use completed status for finished persistent turns

**Changes**: Reverts from `idle` back to `completed` for finished persistent turns.

**Assessment**: Final decision on status naming. The `idle` value remains in the type union as dead code.

---

### 10. `59e62db7` — Skip duplicate message loop when persistent query is reused

**Changes** (`server/claude-sdk/core.ts`):

- When `createPersistentQuerySession` returns `reused: true`, the function returns early
- Avoids creating a second consumer on the same async iterator

**Changes** (`server/claude-sdk/stream-handler.ts`):

- Adds `reused: boolean` to `PersistentQueryResult`
- Sets `reused = true` when an existing persistent query is reused

**Assessment**: Critical fix. Two consumers on the same async iterator would cause messages to be split randomly between them. The early return is the correct solution.

---

## Issues Found

### CRITICAL

#### C1. Loop lifetime depends entirely on external timeout mechanism

**Location**: `message-loop.ts:472-508` (the `while(true)` loop in `runPersistentMessageLoop`)

**Description**: The persistent message loop now never exits on its own (except when the async iterator yields `done: true` or the session is aborted). The loop's lifetime is controlled by the 5-minute timeout in `persistent-queries.ts` which closes the Pushable, causing the iterator to end.

**Risk**: If the timeout mechanism has a bug, or if `resetQueryTimeout` is called repeatedly without bound, sessions will leak indefinitely. Each leaked session holds:

- An open async iterator
- A WebSocket writer reference
- An API connection to Claude
- Memory for the full conversation context

**Recommendation**:

1. Add a maximum absolute lifetime (e.g., 30 minutes) as a safety net, independent of the activity-based timeout
2. Add monitoring/logging when a session exceeds a reasonable age
3. Document this design decision explicitly

---

### MAJOR

#### M1. Duplicate `claude-complete` events sent to frontend

**Location**: `message-loop.ts:399-411` and `message-loop.ts:422-435`

**Description**: Two separate code paths can send `claude-complete` to the frontend:

1. **Path A** (line 399-409): When an `assistant` message has `stop_reason === 'end_turn'`, immediately sends `claude-complete` and sets status to `completed`
2. **Path B** (line 422-435): When a `result` message arrives and status is still `running`, sends `claude-complete` and sets status to `completed`

In the normal happy path, Path A fires first (setting status to `completed`), then Path B's guard `session?.status === 'running'` prevents the second send. However:

- If `updateSessionStatus()` at line 402 fails silently, Path B will also fire
- If an `assistant` message with `end_turn` arrives after a `result` (unusual but possible with async iteration), both paths fire
- The `getSession()` call in Path B is a separate lookup that could see stale data in theory

**Suggested fix**: Use a local `turnCompleteSent` boolean within the loop iteration:

```typescript
let turnCompleteSent = false;
// In both paths, check and set this flag
if (!turnCompleteSent) {
  turnCompleteSent = true;
  // send claude-complete...
}
```

---

#### M2. `end_turn` detection reliability

**Location**: `message-loop.ts:399-411`

**Description**: The early completion detection checks `msg.type === 'assistant'` and `assistantMsg.message?.stop_reason === 'end_turn'`. This relies on the Claude SDK contract that:

1. `stop_reason === 'end_turn'` is only set when the LLM genuinely finishes (not during tool-use turns where `stop_reason === 'tool_use'`)
2. The `message` field always exists on assistant-type messages
3. No intermediate `end_turn` is sent before all tool results are processed

This is likely correct based on the Anthropic API spec, but:

- The code uses `as { message?: { stop_reason?: string } }` type cast which bypasses type safety
- If the SDK changes its message format, this will silently break

**Recommendation**: Add a type guard function for assistant messages rather than casting:

```typescript
function isEndTurnMessage(msg: SDKMessage): boolean {
  return (
    msg.type === 'assistant' &&
    typeof (msg as Record<string, unknown>).message === 'object' &&
    (msg as { message: { stop_reason?: string } }).message?.stop_reason === 'end_turn'
  );
}
```

---

#### M3. Race condition: `removeSession(appSessionId)` before provider ID is available

**Location**: `message-loop.ts:297-303`

**Description**: In `handleSessionCapture()`:

1. Line 283-284: Retrieves `previousInput` from the app-session entry
2. Line 286-294: Creates a new session entry under the provider session ID, carrying over `previousInput`
3. Line 301-303: Removes the app-session entry

The `send_message` route (`sessions.ts:655-657`) looks up sessions by both the app ID and provider ID. After step 3, lookups by app ID will fail. The provider ID is only available after the first SDK message with `session_id` arrives.

**Race window**: Between `queryClaudeSDK` being called and the first SDK message arriving (could be hundreds of milliseconds), `send_message` can only find the session by app ID. After `handleSessionCapture` runs, it can only be found by provider ID. If `send_message` is called in the transition window and the provider ID hasn't been stored in the database yet, the push path fails and falls through to creating a new query — exactly the forking behavior this branch aims to prevent.

**Recommendation**: Don't remove the app-session entry. Instead, update it to point to the same input stream, or add a mapping from app ID to provider ID in `handleSessionCapture`.

---

#### M4. `deleteSession` change is overly broad

**Location**: `server/providers/claude/index.ts:290-292`

**Description**: The condition was changed from:

```typescript
if (session && (session.status === 'running' || session.status === 'waiting_input'))
```

to:

```typescript
if (session)
```

This means `completed` and `failed` sessions will also be aborted when deleted. While functionally harmless (aborting a completed session is a no-op in most implementations), it's semantically incorrect and could trigger unnecessary cleanup logic.

**Recommendation**: Restore the status check, adding the new statuses:

```typescript
if (session && session.status !== 'completed' && session.status !== 'failed')
```

---

### MINOR

#### m1. Dead code: `runRegularMessageLoop` still exported

**Location**: `message-loop.ts:521-566`

**Description**: `runRegularMessageLoop` is still defined and exported but no longer imported in `core.ts`. If no other file imports it, this is dead code.

**Recommendation**: Remove if unused, or mark with `@deprecated` if kept for backwards compatibility.

---

#### m2. Dead code: `createRegularQuery` still exported from `stream-handler.ts`

**Location**: `stream-handler.ts` (not in diff but import was removed from `core.ts`)

**Description**: The import of `createRegularQuery` was removed from `core.ts`. If no other consumer exists, this function is dead code.

**Recommendation**: Remove or deprecate.

---

#### m3. `_input` variable naming is misleading

**Location**: `core.ts:321`

**Description**: `let _input: unknown = null;` — the underscore prefix convention means "intentionally unused", but this variable is actively used at line 371 when passed to `addSession`.

**Recommendation**: Rename to `input`.

---

#### m4. `idle` status in type union but never set

**Location**: `session-management.ts:26`

**Description**: The status union type includes `'idle'` (added in commit `f2ff8fca`), but the final code only ever sets `'running'` or `'completed'`. The `idle` status is dead after the revert in `6b50dd28`.

**Recommendation**: Remove `'idle'` from the union type.

---

#### m5. Stale "browser MCP" references in comments and logs

**Location**: Multiple files

**Description**: Several comments and log messages still reference "browser MCP" as if persistent queries are browser-MCP-specific:

- `stream-handler.ts:134` — comment references "browser MCP session"
- `stream-handler.ts:146` — "Reuse existing Query instance"
- `stream-handler.ts:165` — "Create new persistent Query for browser MCP session"
- `message-loop.ts:584` — `console.log('🔒 Keeping persistent Query alive for browser MCP')`

**Recommendation**: Update comments to reflect that persistent queries are now universal, e.g., "Keeping persistent Query alive for session reuse".

---

### NITS

#### N1. `priority` field on `SDKUserMessage` is never read

**Location**: `message-handling.ts:16`

**Description**: `priority?: 'now' | 'next' | 'later'` is added and set to `'next'` in `sessions.ts:661`, but nothing in the codebase reads this field. If the SDK reads it internally, that should be documented. If it's for future use, add a comment.

---

#### N2. Non-null assertion `persistentWrapper!`

**Location**: `core.ts:393`

**Description**: `persistentWrapper: persistentWrapper!` uses a non-null assertion. This is safe because the block that assigns `persistentWrapper` always executes (the `if/else` was replaced with a bare block `{}`), but it would be cleaner to restructure the code so the type narrows naturally.

---

#### N3. Log message inconsistency

**Location**: `core.ts:382`

**Description**: `console.log('📌 Is browser MCP: ${browserMCP}, persistent query: active')` — the `browserMCP` variable is still checked and logged but is no longer relevant to the persistent query decision. The log creates a false implication that `browserMCP` affects query persistence.

**Recommendation**: Remove the `browserMCP` reference from this log, or remove the log entirely.

---

## Architecture Observations

### Positive

1. **Unified code path**: Removing the persistent/regular branching simplifies the codebase significantly
2. **Correct reuse detection**: The `reused` flag properly prevents dual-consumer bugs on async iterators
3. **Input stream carry-over**: Properly maintaining the Pushable reference across session re-registration is crucial and correctly implemented
4. **Intentional WS broadcast decision**: Not broadcasting pushed messages when they aren't persisted to JSONL is the right consistency trade-off

### Concerns

1. **Session lifecycle complexity**: The status transitions are now: `running → completed → running → completed → ...` (for multi-turn persistent sessions). This oscillating pattern is non-obvious and should be documented.

2. **No persistence for injected messages**: The comment at `sessions.ts:666-670` acknowledges that pushed messages are not persisted to JSONL. This means conversation history will have gaps — Claude's responses will reference messages that aren't in the JSONL log. This is acceptable as a trade-off but should be tracked as known technical debt.

3. **Test coverage**: No test files were added or modified in this branch. The session lifecycle changes (especially the reuse path, status transitions, and race conditions) are complex enough to warrant integration tests.

---

## Recommended Actions Before Merge

| Priority | Action                                                                          |
| -------- | ------------------------------------------------------------------------------- |
| Critical | Add absolute maximum lifetime for persistent sessions as safety net             |
| Major    | Fix duplicate `claude-complete` with a guard flag                               |
| Major    | Address the `removeSession(appSessionId)` race condition                        |
| Major    | Narrow the `deleteSession` abort condition                                      |
| Minor    | Remove dead code (`runRegularMessageLoop`, `createRegularQuery`, `idle` status) |
| Minor    | Update stale "browser MCP" comments and logs                                    |
| Minor    | Rename `_input` to `input`                                                      |
| Nit      | Add comment explaining `priority` field purpose                                 |
| Nit      | Remove `browserMCP` from unrelated log message                                  |
