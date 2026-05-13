# Code Intelligence Worker Thread Isolation

**Date:** 2026-05-13  
**Status:** Approved  
**Problem:** CI module's synchronous operations (better-sqlite3 + fs.\*Sync) block the Node.js event loop during startup indexing and COW copy, making the frontend unresponsive for seconds.

## Solution

Move the entire `CodeIntelligenceService` (Store + Indexer + Watcher + WorkerPool) into a dedicated Worker Thread. The main thread retains only a lightweight RPC proxy.

## Architecture

```
Main Thread                          Worker Thread
┌──────────────────────┐            ┌──────────────────────────────┐
│ Express Routes       │            │ CodeIntelligenceService       │
│         │            │            │   ├── Store (better-sqlite3)  │
│         ▼            │            │   ├── Indexer + WorkerPool    │
│ CIProxy              │◄─ RPC ───►│   ├── Watcher (fs.watch)     │
│   (postMessage)      │            │   └── QueryEngine            │
└──────────────────────┘            └──────────────────────────────┘
```

## Components

### 1. `server/code-intelligence/ci-worker.ts` — Worker Entry

- Receives `parentPort` messages in RPC format
- Instantiates `CodeIntelligenceService` on first `init` message
- Dispatches method calls and returns results/errors
- Handles both service methods and query engine methods (prefixed `query.`)

### 2. `server/code-intelligence/ci-proxy.ts` — Main Thread Proxy

- Exports same public API as `CodeIntelligenceService` + `QueryEngine`
- Each method call generates a unique request ID, sends via `postMessage`
- Maintains `Map<id, { resolve, reject }>` for pending responses
- Timeout: 30s per request (configurable)
- Exposes `getQueryEngine()` returning a query proxy object

### 3. Singleton management unchanged

- `setCodeIntelligenceService()` / `getCodeIntelligenceService()` continue to work
- The proxy object satisfies the same interface; consumers don't change

## RPC Protocol

```typescript
// Main → Worker
interface RPCRequest {
  id: string;
  type: 'init' | 'method';
  method?: string; // e.g. 'ensureProject', 'query.getOutline'
  args?: unknown[];
}

// Worker → Main
interface RPCResponse {
  id: string;
  result?: unknown;
  error?: { message: string; stack?: string };
}
```

### Method routing in worker:

- `method` without prefix → `CodeIntelligenceService` method
- `method` with `query.` prefix → `QueryEngine` method (strip prefix)

## Lifecycle

1. **Startup** (`server/index.ts`): Create `CIProxy` → spawns worker
2. **Init**: Proxy sends `{ type: 'init', args: [dbPath, watcherOptions] }` → worker instantiates service, calls `init()`, returns success
3. **Ready**: Proxy sets `initialized = true`; routes can now query
4. **Runtime**: Route → `proxy.method()` → `postMessage` → worker executes → `postMessage` back → resolve Promise
5. **Shutdown**: `proxy.shutdown()` → worker calls `service.shutdown()` → `worker.terminate()`

## Error Handling

| Scenario                      | Behavior                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| Worker crashes                | Proxy catches `worker.on('error')` / `worker.on('exit')`, rejects all pending, optionally auto-restart |
| Init failure                  | Proxy rejects init promise; service marked not ready                                                   |
| Request timeout (30s)         | Proxy rejects with TimeoutError; does NOT kill worker                                                  |
| Queries before init completes | Return `{ status: 'unavailable', hint: 'Code intelligence initializing...' }`                          |

## Files Changed

| File                                          | Change                                                                        |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `server/code-intelligence/ci-worker.ts`       | **New** — Worker entry point                                                  |
| `server/code-intelligence/ci-proxy.ts`        | **New** — Main-thread proxy                                                   |
| `server/code-intelligence/index.ts`           | Export proxy-compatible interface; `setCodeIntelligenceService` accepts proxy |
| `server/index.ts`                             | Replace direct `CodeIntelligenceService` instantiation with `CIProxy`         |
| `server/index/server-lifecycle.ts`            | Shutdown calls `proxy.shutdown()` (terminates worker)                         |
| `server/routes/internal/code-intelligence.ts` | No change (already uses `getCodeIntelligenceService()`)                       |
| `server/projects/management.ts`               | No change (already uses `removeProject()`)                                    |

## Constraints

- All RPC args and results must be structured-cloneable (no functions, no class instances). Current API already satisfies this — all params are strings/numbers/plain objects, all results are plain objects.
- The existing inner `WorkerPool` (for tree-sitter parsing) runs inside the CI worker thread — workers spawning workers is supported in Node.js.
- `better-sqlite3` native addon loads fine in worker threads.

## Success Criteria

- Frontend remains responsive during initial project indexing (500+ files)
- Frontend remains responsive during COW copy (worktree first open)
- No change to API route behavior or response format
- CI query latency increase < 5ms (RPC overhead)
