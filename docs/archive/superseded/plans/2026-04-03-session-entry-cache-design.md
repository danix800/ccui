---
kind: plan
status: done
owner: dingfei
created: 2026-04-04
updated: 2026-04-04
archived_from: docs/plans/2026-04-03-session-entry-cache-design.md
---

# Session Entry Cache — Design Document

**Date**: 2026-04-03
**Status**: Approved
**Scope**: Backend caching layer for JSONL session data + outline polling removal

## Problem

The backend reads and parses JSONL files from scratch on every API request. Seven independent call sites each do full file I/O + JSON.parse for the same data. With outline polling (every 3 seconds), this becomes especially wasteful for active sessions.

### Current JSONL Read Points

| #   | Function                  | File                      | Trigger                 |
| --- | ------------------------- | ------------------------- | ----------------------- |
| 1   | `getSessionMessages()`    | `claude-sessions.ts:447`  | Chat panel open         |
| 2   | `getSessionOutline()`     | `claude-sessions.ts:893`  | Outline panel (polling) |
| 3   | `getSessionOutlineTree()` | `claude-sessions.ts:1099` | Tree outline (polling)  |
| 4   | `getSessionRawEntries()`  | `claude-sessions.ts:1214` | Raw debug panel         |
| 5   | `parseJsonlSessions()`    | `claude-sessions.ts:279`  | Session discovery       |
| 6   | `extractProjectPath()`    | `discovery.ts:374`        | Project path extraction |
| 7   | `indexer.readJSONLFile()` | `indexer.ts:225`          | Search indexing         |

**This design covers #1–#4** (per-session read hot paths). #5–#7 are cross-session scans with low frequency — deferred to future optimization.

## Design Decisions

| Decision               | Choice                                       | Rationale                                                                     |
| ---------------------- | -------------------------------------------- | ----------------------------------------------------------------------------- |
| Cache granularity      | Raw entries (unparsed fields preserved)      | Minimal cache responsibility; consumers do their own filtering/transformation |
| Active session updates | WebSocket stream appends directly to cache   | Zero JSONL I/O for active sessions                                            |
| Agent sidechain files  | Separate cache keys per agentId              | Consumers decide whether/how to merge main + agent entries                    |
| Eviction strategy      | 5-minute idle TTL                            | Simple, effective for session browsing patterns                               |
| Outline polling        | Removed; driven by convertedMessages changes | Cache makes API calls cheap (ms-level), no need for polling                   |
| API interface          | Unchanged                                    | All transformation logic stays in existing consumer functions                 |

## Architecture

### Data Flow

```
Active session:
  SDK Stream → message-loop → WebSocket → Frontend
                            ↘ cache.appendFromStream()
                                    ↓
                              SessionEntryCache ← All getSession*() consumers read from here
                                    ↑
  Inactive session:           cache.getEntries() → lazy load from JSONL (byte offset incremental)
```

### SessionEntryCache (server singleton)

```typescript
interface CachedSession {
  entries: RawEntry[]; // Raw JSON.parse'd objects, all fields preserved
  mainFileOffset: number; // Bytes read from main JSONL (for incremental read)
  agentFileOffsets: Map<string, number>; // Per-agent JSONL byte offsets
  lastAccess: number; // Date.now(), for TTL eviction
  source: 'jsonl' | 'stream'; // How data was loaded
  refreshPromise: Promise<void> | null; // Dedup concurrent refreshFromDisk calls
}

// Cache keys:
//   Main entries: `${projectName}::${sessionId}`
//   Agent entries: `${projectName}::${sessionId}::${agentId}`
```

### Public API

```typescript
class SessionEntryCache {
  // Get all entries for a session (lazy-loads from JSONL if not cached)
  getEntries(projectName: string, sessionId: string): Promise<RawEntry[]>;

  // Get agent sidechain entries (lazy-loads from agent-*.jsonl if not cached)
  getAgentEntries(projectName: string, sessionId: string, agentId: string): Promise<RawEntry[]>;

  // Append from WebSocket stream (active sessions, no JSONL read)
  appendFromStream(projectName: string, sessionId: string, entry: RawEntry): void;

  // Append agent entry from sidechain-poller stream
  appendAgentFromStream(
    projectName: string,
    sessionId: string,
    agentId: string,
    entry: RawEntry
  ): void;

  // Check for new data on disk and append (for sessions that may have been updated externally)
  refreshFromDisk(projectName: string, sessionId: string): Promise<void>;

  // Evict sessions idle longer than TTL
  evictStale(): void;
}
```

### Incremental Disk Read

```
First access:  byteOffset=0 → read entire file → byteOffset=fileSize
Next access:   fs.stat → fileSize > byteOffset? → read [byteOffset, fileSize) → parse new lines → append
No change:     fs.stat → fileSize === byteOffset → return cached entries immediately
```

Uses `fs.createReadStream({ start: byteOffset })` to skip already-read bytes. Only new lines are JSON.parse'd and appended.

## Consumer Changes

All `getSession*` functions follow the same pattern:

```typescript
// Before: read JSONL from disk every time
async function getSessionOutline(projectName, sessionId, detail) {
  const allEntries = await readEntireJsonl(projectName, sessionId); // expensive
  // ... filtering, truncation, etc.
}

// After: read from cache (ms-level)
async function getSessionOutline(projectName, sessionId, detail) {
  const allEntries = await cache.getEntries(projectName, sessionId); // instant
  // ... filtering, truncation, etc. — UNCHANGED
}
```

**No API interface changes.** All transformation logic (detail filtering, truncation, tree building) remains in existing functions.

## Outline Update Mechanism

### Active Sessions (WebSocket connected)

```
SDK message arrives
  → WebSocket → frontend useMessageProcessor → convertedMessages updates
  → cache.appendFromStream() (server side)

convertedMessages.length changes
  → useEffect triggers outline API call
  → backend reads from cache (instant)
  → frontend updates outline entries
```

No polling needed. Outline updates are naturally driven by message arrival.

### Inactive Sessions (history browsing)

Single API call on first open. No refresh needed (no new messages arriving).

### What Gets Deleted

- `useSessionOutline`: All `setInterval` / `pollingIntervalRef` / `lastIndexRef` / `sinceIndex` logic
- `getSessionOutline`: `sinceIndex` parameter
- `OutlineResponseDto`: `lastIndex` field
- `api.sessionOutline`: `sinceIndex` parameter
- Route handler: `sinceIndex` query param parsing

## Integration Points

### message-loop.ts

Near `sendTransformedMessage()`, add:

```typescript
cache.appendFromStream(projectName, sessionId, rawEntry);
```

### sidechain-poller.ts

Near the synthetic `claude-response` send, add:

```typescript
cache.appendAgentFromStream(projectName, sessionId, agentId, rawEntry);
```

### useSessionOutline.ts

Add a `useEffect` that triggers outline re-fetch when `convertedMessages.length` changes (not just re-remap, but actual API call to get new entries from cache).

## Edge Cases

### Cold Start / Page Refresh

Cache may be empty after server restart. First API call triggers JSONL load (one-time cost). If session is still running, message-loop reconnects and resumes appending.

### External Updates

User continues a session in CLI terminal while UI is open on another tab. On next outline/message API call, `refreshFromDisk()` detects file size change via `fs.stat` and loads only new bytes.

### Concurrency

Node.js single-threaded — no locks needed. `refreshFromDisk` uses a `refreshPromise` field to dedup concurrent calls to the same session.

### Memory Estimate

- Average entry: 2–5 KB (with message content)
- 1000-message session: 2–5 MB
- 10 cached sessions: 20–50 MB
- Acceptable for a local development tool

## New Files

```
server/services/session-entry-cache.ts   # SessionEntryCache singleton
```

## Modified Files

```
server/claude-sdk/message-loop.ts        # Append to cache on stream message
server/claude-sdk/sidechain-poller.ts     # Append agent entries to cache
server/projects/claude-sessions.ts        # 4 functions: data source → cache
server/routes/internal/projects.ts        # Remove sinceIndex param
src/features/chat/hooks/useSessionOutline.ts  # Remove polling, add convertedMessages-driven refresh
src/utils/api.ts                          # Remove sinceIndex param
shared/models/api/messages.ts            # Remove lastIndex field
```

## Future Optimization (Out of Scope)

| Item                              | Why Deferred                                              | Priority |
| --------------------------------- | --------------------------------------------------------- | -------- |
| `parseJsonlSessions` optimization | Cross-session scan, doesn't fit per-sessionId cache model | Low      |
| `extractProjectPath` optimization | Same as above, very low call frequency                    | Low      |
| `indexer` optimization            | Has its own indexing mechanism, low frequency             | Low      |
| LRU capacity limit                | TTL sufficient for now, monitor for very large sessions   | Medium   |
