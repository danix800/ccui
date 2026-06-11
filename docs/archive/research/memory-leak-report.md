---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-13
updated: 2026-03-13
archived_from: memory-leak-report.md
---

# Memory Leak Detection Report

**Date**: 2026-03-13
**Branch**: `feature/memory-leak-detection`
**Scope**: Full frontend (React) and backend (Node.js/Express) analysis

---

## Executive Summary

Analysis of the Claude Code UI codebase identified **13 memory leak risks** across frontend and backend:

| Severity | Count | Category                                        |
| -------- | ----- | ----------------------------------------------- |
| Critical | 1     | Session lifecycle                               |
| High     | 3     | Maps growth, process cleanup, orphaned sessions |
| Medium   | 5     | GC pressure, closures, timers, connections      |
| Low      | 4     | Counters, buffers, minor accumulation           |

The most impactful finding is that **completed SDK sessions are never removed from the in-memory `activeSessions` Map** when `scheduleSessionRemoval` is called with the default `delayMs=0`, causing indefinite memory growth proportional to session count.

---

## Critical

### C-1: Completed sessions leak in `activeSessions` Map

**File**: `server/claude-sdk/session-management.ts:104-128`
**Impact**: Memory grows proportionally to total sessions created; never reclaimed

**Problem**: `scheduleSessionRemoval()` is called with `delayMs=0` (default) from `handleQueryCompletion()` in `message-loop.ts:432-434`. When `delayMs` is 0, the function updates the session status but **never schedules removal**:

```typescript
// session-management.ts:117-126
if (delayMs > 0) {
  setTimeout(() => {
    const currentSession = activeSessions.get(sessionId);
    if (currentSession && currentSession.status === finalStatus) {
      removeSession(sessionId);
    }
  }, delayMs);
}
// When delayMs === 0: nothing happens, session stays in map forever
```

The only other removal path is `acknowledgeSessionCompletion()`, but this requires the frontend to explicitly call an acknowledgment endpoint. If the frontend never does (e.g., user closes tab, navigates away, or the UI simply doesn't implement this flow), the `SessionData` object — including the `QueryInstance` reference and all associated closures — remains in memory indefinitely.

**Call path**:

1. `runRegularMessageLoop()` completes → `handleQueryCompletion()` called
2. `handleQueryCompletion()` calls `scheduleSessionRemoval(capturedSessionId, 'completed')` — no delay
3. Session status set to `'completed'`, `completedAt` set, but **no removal timer created**
4. Session stays in `activeSessions` Map forever

**Fix**:

```typescript
function scheduleSessionRemoval(
  sessionId: string,
  finalStatus: 'completed' | 'failed',
  delayMs: number = 30000, // Default to 30 seconds instead of 0
  summary: string | null = null
): void {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = finalStatus;
    session.completedAt = Date.now();
    if (summary) {
      session.summary = summary;
    }
    // Always schedule removal - use delayMs to allow frontend to read final status
    setTimeout(
      () => {
        const currentSession = activeSessions.get(sessionId);
        if (currentSession && currentSession.status === finalStatus) {
          removeSession(sessionId);
        }
      },
      Math.max(delayMs, 5000)
    ); // Minimum 5s to ensure frontend sees final status
  }
}
```

---

## High

### H-1: `AppSessionService` in-memory maps grow unboundedly

**File**: `server/services/app-session-service.ts:48-54`
**Impact**: Maps grow by 2 entries per session, never shrunk

**Problem**: `providerToApp` and `appToProvider` Maps accumulate entries for every session ever created or looked up, but entries are **never removed**:

```typescript
class AppSessionService {
  private providerToApp: Map<string, string>; // grows forever
  private appToProvider: Map<string, string>; // grows forever
}
```

Every call to `bindProviderSession()`, `ensureAppSessionForProviderSession()`, `getAppSessionIdByProviderSession()`, or `resolveProviderSessionIdByAppSession()` adds entries. With heavy session creation (e.g., AI Master orchestrating many sessions), this grows indefinitely.

**Fix**: Add a bounded LRU-like eviction or periodic cleanup:

```typescript
class AppSessionService {
  private providerToApp: Map<string, string>;
  private appToProvider: Map<string, string>;
  private static MAX_CACHE_SIZE = 1000;

  private evictOldEntries(): void {
    if (this.providerToApp.size > AppSessionService.MAX_CACHE_SIZE) {
      // Map iterates in insertion order; delete oldest entries
      const excess = this.providerToApp.size - AppSessionService.MAX_CACHE_SIZE;
      let removed = 0;
      for (const [key] of this.providerToApp) {
        if (removed >= excess) break;
        const appId = this.providerToApp.get(key);
        this.providerToApp.delete(key);
        if (appId) this.appToProvider.delete(appId);
        removed++;
      }
    }
  }
}
```

### H-2: Server shutdown doesn't clean active child processes

**File**: `server/index/server-lifecycle.ts:91-106`
**Impact**: Orphaned child processes on server restart/shutdown

**Problem**: The shutdown handlers only close persistent queries and the indexer:

```typescript
process.on('SIGINT', async () => {
  indexer.stop();
  await closeAllPersistentQueries();
  process.exit(0);
});
```

Missing cleanup:

- Active Claude SDK sessions (`activeSessions` Map with `QueryInstance.close()`)
- Active Cursor processes (`activeCursorProcesses` Map with `process.kill()`)
- Active Codex sessions (`activeCodexSessions` Map)
- Chokidar file watcher (`projectsWatcher.close()`)
- PTY sessions (`ptySessionsMap` — kill PTY processes)
- WebSocket server (`wss.close()`)
- HTTP server (`server.close()`)

**Fix**:

```typescript
async function gracefulShutdown(): Promise<void> {
  // 1. Stop indexer
  indexer.stop();

  // 2. Close persistent queries
  await closeAllPersistentQueries();

  // 3. Abort all active SDK sessions
  for (const sessionId of getAllSessions()) {
    await abortClaudeSDKSession(sessionId);
  }

  // 4. Kill cursor processes
  for (const [id, proc] of activeCursorProcesses) {
    proc.kill('SIGTERM');
    activeCursorProcesses.delete(id);
  }

  // 5. Close chokidar watcher
  const watcher = getProjectsWatcher();
  if (watcher) await watcher.close();

  // 6. Kill PTY sessions
  for (const [key, session] of ptySessionsMap) {
    if (session.pty) session.pty.kill();
    if (session.timeoutId) clearTimeout(session.timeoutId);
    ptySessionsMap.delete(key);
  }

  // 7. Close WebSocket server
  const wss = getWss();
  if (wss) wss.close();

  // 8. Close HTTP server
  const server = getServer();
  if (server) server.close();
}
```

### H-3: Sessions orphaned on WebSocket disconnect during processing

**File**: `server/index/ws-chat-handler.ts:160-164`
**Impact**: Sessions continue running with no client to receive results

**Problem**: When a WebSocket client disconnects (`ws.on('close')`), the handler only removes the client from `connectedClients`. It does **not** abort or clean up any sessions that were started by that client:

```typescript
ws.on('close', () => {
  console.log('Chat client disconnected');
  connectedClients.delete(ws);
  // No session cleanup!
});
```

If a Claude SDK session is in progress when the WebSocket closes:

1. The message loop continues running, consuming CPU and memory
2. `WebSocketWriter.send()` silently drops messages (checks `readyState === WebSocket.OPEN`)
3. The session completes normally but the `scheduleSessionRemoval` bug (C-1) means it stays in memory
4. The child process may also remain alive

**Fix**: Track which sessions belong to which WebSocket connections, and consider aborting orphaned sessions after a grace period (to allow reconnection from another tab).

---

## Medium

### M-1: Frontend `messages` array creates O(n) copies per WebSocket event

**File**: `src/utils/websocket.ts:271`
**Impact**: Excessive GC pressure during streaming; temporary memory spikes

**Problem**: Each incoming WebSocket message triggers:

```typescript
setMessages((prev) => cullMessages([...prev, data]));
```

The spread `[...prev, data]` creates a full copy of the entire messages array (up to 2000 items) for every single WebSocket event. During streaming responses with high-frequency `chat.delta` events (potentially 10-50 per second), this creates significant GC pressure.

**Fix**: Use a ref-based circular buffer and only update React state on a throttled basis:

```typescript
const messagesBufferRef = useRef<InboundWsEventWithMeta[]>([]);
const flushTimerRef = useRef<NodeJS.Timeout | null>(null);

// In onmessage handler:
messagesBufferRef.current.push(data);
if (!flushTimerRef.current) {
  flushTimerRef.current = setTimeout(() => {
    setMessages(cullMessages([...messagesBufferRef.current]));
    flushTimerRef.current = null;
  }, 50); // 50ms batching
}
```

### M-2: `useAppWebSocket` recreates message handler on every message batch

**File**: `src/features/chat/hooks/useAppWebSocket.ts:41`
**Impact**: Unnecessary allocations; GC pressure on high-frequency updates

**Problem**: The `useEffect` runs whenever `messages` changes, and creates a brand new `createMessageHandler({...})` closure with all deps each time. During streaming, this can fire dozens of times per second.

**Fix**: Memoize the handler creation with `useMemo` or move it outside the effect:

```typescript
const handler = useMemo(
  () =>
    createMessageHandler({
      // ... deps
    }),
  [selectedSession?.id, selectedProject, activeSessions /* stable deps only */]
);

useEffect(() => {
  // ... use memoized handler
  for (const msg of newMessages) {
    handler(msg);
  }
}, [messages, handler]);
```

### M-3: Chokidar watcher debounce timer survives watcher replacement

**File**: `server/index/projects-watcher.ts:98-101`
**Impact**: Stale timer from old watcher could fire after replacement

**Problem**: When `setupProjectsWatcher()` is called again, the old watcher is closed but the `debounceTimer` from the old watcher's closure scope may still be pending:

```typescript
let debounceTimer: NodeJS.Timeout; // local to setupProjectsWatcher scope
const debouncedUpdate = async (...) => {
  clearTimeout(debounceTimer);  // only clears THIS scope's timer
  debounceTimer = setTimeout(...);
};
```

If the watcher is replaced mid-debounce, the old timer fires with stale state.

**Fix**: Store the debounce timer in module scope and clear it when replacing the watcher:

```typescript
let activeDebounceTimer: NodeJS.Timeout | null = null;

export async function setupProjectsWatcher(): Promise<void> {
  // Clear any pending debounce from old watcher
  if (activeDebounceTimer) {
    clearTimeout(activeDebounceTimer);
    activeDebounceTimer = null;
  }
  // ...
}
```

### M-4: `useTerminal` WebSocket connection not cleaned up in effect

**File**: `src/hooks/terminal/useTerminal.ts:281-385`
**Impact**: Potential duplicate WebSocket connections on rapid re-renders

**Problem**: The `connectWebSocket` callback creates a new WebSocket connection and assigns it to `ws.current`, but there's no `useEffect` cleanup that closes the WebSocket when the component unmounts. While the terminal initialization effect (line 238-248) disposes the terminal and ResizeObserver, it doesn't close the WebSocket.

The `disconnect` function exists but must be manually called. If the component unmounts without calling `disconnect()`, the WebSocket stays open.

**Fix**: Add a cleanup effect:

```typescript
useEffect(() => {
  return () => {
    if (ws.current) {
      ws.current.close();
      ws.current = null;
    }
  };
}, []);
```

### M-5: PTY session timeout leak on reconnect

**File**: `server/index/ws-shell-handler.ts:257-261`
**Impact**: Multiple timeout timers for the same session

**Problem**: When a WebSocket disconnects, a 30-minute timeout is set. If the client reconnects, the old timeout is cleared (line 361-363). However, if the PTY process exits during the disconnect (before reconnect), the `onExit` handler (ws-shell-utils.ts:240-266) deletes the session from the map but doesn't clear the timeout timer:

```typescript
// onExit handler
shellProcess.onExit((exitCode) => {
  if (session.timeoutId) {
    clearTimeout(session.timeoutId); // ✓ clears timeout
  }
  // ...
  ptySessionsMap.delete(ptySessionKey); // ✓ removes from map
});
```

Wait — this is actually handled correctly. The `onExit` handler does clear the timeout. But there's a race condition: if `ptySessionsMap.delete(ptySessionKey)` runs from `onExit`, but then the timeout fires and tries `ptySessionsMap.delete(ptySessionKey!)` again, the second delete is a no-op (Map.delete on missing key returns false). So this is safe.

**Revised assessment**: This is actually a **non-issue** after closer inspection. The exit handler properly clears the timeout.

---

## Low

### L-1: `WebSocketWriter.nextConnectionId` monotonic counter

**File**: `server/index/ws-connection-manager.ts:325`
**Impact**: Negligible; bounded by JS `Number.MAX_SAFE_INTEGER`

The static counter increments per WebSocket connection but is bounded by JavaScript's safe integer range (~9 quadrillion). Not a practical concern.

### L-2: `wsEventSequence` monotonic counter

**File**: `src/utils/websocket.ts:22`
**Impact**: Negligible; same as L-1

### L-3: `wsDebugBuffer` not cleared on WebSocket reconnect

**File**: `src/utils/websocket.ts:46-47`
**Impact**: Debug buffer retains entries from previous connections

The debug buffer is capped at 500 entries (`WS_DEBUG_MAX`), and only active when `localStorage.ccui-ws-debug === '1'`. Not a concern in normal usage.

### L-4: `connectedClients` Set could retain stale references momentarily

**File**: `server/index/shared-state.ts:42`
**Impact**: Negligible; cleaned up on close event

WebSocket clients are added on connection and removed on close. Between close and the event handler firing, the reference exists but this is standard and short-lived.

---

## Architecture Observations (Not Bugs)

### A-1: Multiple session tracking systems

The codebase has several independent session tracking Maps:

- `activeSessions` (session-management.ts) — Claude SDK sessions
- `activeCursorProcesses` (cursor-cli.ts) — Cursor CLI processes
- `activeCodexSessions` (openai-codex.ts) — Codex sessions
- `ptySessionsMap` (shared-state.ts) — PTY/terminal sessions
- `persistentQueries` (persistent-queries.ts) — Browser MCP queries
- `providerToApp`/`appToProvider` (app-session-service.ts) — ID mapping cache

These are all independent with no unified lifecycle management. A centralized session registry with automatic cleanup would reduce leak risk.

### A-2: Message culling is effective but reactive

The frontend `cullMessages()` function (`websocket.ts:109-151`) is well-implemented with both per-session (500) and total (2000) limits. However, it only triggers after exceeding the total limit, meaning the array can hold 2000+ items before culling kicks in.

### A-3: Persistent query timeout is well-managed

The `persistent-queries.ts` module correctly implements timeout-based cleanup with `BROWSER_KEEP_ALIVE_MS` (5 minutes), and `closeAllPersistentQueries()` is called on shutdown. This is one of the better-managed resources in the codebase.

---

## Recommended Priority

| Priority | Finding                                        | Effort | Impact |
| -------- | ---------------------------------------------- | ------ | ------ |
| 1        | C-1: Fix `scheduleSessionRemoval` default      | Low    | High   |
| 2        | H-2: Add graceful shutdown cleanup             | Medium | High   |
| 3        | H-1: Add eviction to AppSessionService maps    | Low    | Medium |
| 4        | H-3: Handle orphaned sessions on WS disconnect | Medium | Medium |
| 5        | M-1: Batch frontend message state updates      | Medium | Medium |
| 6        | M-4: Add terminal WS cleanup effect            | Low    | Low    |
| 7        | M-2: Memoize message handler creation          | Low    | Low    |
| 8        | M-3: Fix chokidar debounce timer scope         | Low    | Low    |
