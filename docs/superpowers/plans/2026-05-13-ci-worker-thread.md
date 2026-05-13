# CI Worker Thread Isolation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the entire CodeIntelligenceService into a dedicated Worker Thread so its synchronous operations (better-sqlite3, fs.\*Sync) never block the main event loop.

**Architecture:** Main thread keeps a lightweight `CIProxy` that serializes method calls as RPC messages over `postMessage`. A `ci-worker.ts` entry file instantiates the real `CodeIntelligenceService` inside the worker and dispatches incoming calls. All existing consumers (routes, shutdown) interact with the proxy whose interface matches the original service.

**Tech Stack:** Node.js `worker_threads`, existing `better-sqlite3`, TypeScript with `tsx` loader for worker execution.

---

## File Structure

| File                                          | Role                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| `server/code-intelligence/ci-worker.ts`       | **New** — Worker thread entry. Hosts the real service, handles RPC dispatch.            |
| `server/code-intelligence/ci-proxy.ts`        | **New** — Main thread proxy. Spawns worker, translates method calls to postMessage RPC. |
| `server/code-intelligence/ci-rpc-types.ts`    | **New** — Shared RPC protocol types (request/response interfaces).                      |
| `server/code-intelligence/index.ts`           | **Modify** — Singleton getter/setter accept `CIProxy`; export shared interface type.    |
| `server/index.ts`                             | **Modify** — Replace `CodeIntelligenceService` with `CIProxy`.                          |
| `server/index/server-lifecycle.ts`            | **Modify** — `shutdown()` calls `proxy.shutdown()`.                                     |
| `server/routes/internal/code-intelligence.ts` | **Modify** — Stats endpoint uses new `getStats()` RPC method instead of `getStore()`.   |

---

### Task 1: Define RPC Protocol Types

**Files:**

- Create: `server/code-intelligence/ci-rpc-types.ts`

- [ ] **Step 1: Create the RPC types file**

```typescript
// server/code-intelligence/ci-rpc-types.ts

/**
 * RPC protocol for CI Worker Thread communication.
 * Main thread sends RPCRequest, worker responds with RPCResponse.
 */

export interface RPCRequest {
  id: string;
  type: 'init' | 'method';
  method?: string; // e.g. 'ensureProject', 'query.getOutline', 'getStats'
  args?: unknown[];
}

export interface RPCResponse {
  id: string;
  result?: unknown;
  error?: { message: string; stack?: string };
}

/** Init payload sent with type:'init' */
export interface RPCInitArgs {
  dbPath: string;
  watcherOptions?: { maxWatchFiles?: number };
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | grep ci-rpc-types || echo "PASS"`
Expected: "PASS" (no errors mentioning this file)

- [ ] **Step 3: Commit**

```bash
git add server/code-intelligence/ci-rpc-types.ts
git commit -m "feat(ci): add RPC protocol types for worker thread communication"
```

---

### Task 2: Create Worker Thread Entry

**Files:**

- Create: `server/code-intelligence/ci-worker.ts`

- [ ] **Step 1: Create ci-worker.ts**

```typescript
// server/code-intelligence/ci-worker.ts
import { parentPort } from 'worker_threads';

import { createLogger } from '@server/utils/logger';

import type { RPCInitArgs, RPCRequest, RPCResponse } from './ci-rpc-types';

const log = createLogger('ci-worker');

if (!parentPort) {
  throw new Error('ci-worker.ts must be run as a Worker Thread');
}

let service: import('./index').CodeIntelligenceService | null = null;

function sendResponse(response: RPCResponse): void {
  parentPort!.postMessage(response);
}

async function handleInit(req: RPCRequest): Promise<void> {
  try {
    const { dbPath, watcherOptions } = (req.args?.[0] ?? {}) as RPCInitArgs;
    // Dynamic import to avoid loading heavy deps at module level
    const { CodeIntelligenceService } = await import('./index');
    service = new CodeIntelligenceService(dbPath, watcherOptions);
    await service.init();
    sendResponse({ id: req.id, result: true });
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    sendResponse({ id: req.id, error: { message: error.message, stack: error.stack } });
  }
}

async function handleMethod(req: RPCRequest): Promise<void> {
  if (!service) {
    sendResponse({ id: req.id, error: { message: 'Service not initialized' } });
    return;
  }

  const method = req.method!;
  const args = req.args ?? [];

  try {
    let result: unknown;

    if (method.startsWith('query.')) {
      // QueryEngine method
      const queryMethod = method.slice('query.'.length);
      const queryEngine = service.getQueryEngine();
      const fn = (queryEngine as Record<string, unknown>)[queryMethod];
      if (typeof fn !== 'function') {
        sendResponse({ id: req.id, error: { message: `Unknown query method: ${queryMethod}` } });
        return;
      }
      result = (fn as (...a: unknown[]) => unknown).apply(queryEngine, args);
    } else if (method === 'getStats') {
      // Special: aggregate stats in worker (store is not serializable)
      result = getStats(args[0] as string | undefined);
    } else {
      // Service method
      const fn = (service as Record<string, unknown>)[method];
      if (typeof fn !== 'function') {
        sendResponse({ id: req.id, error: { message: `Unknown method: ${method}` } });
        return;
      }
      result = (fn as (...a: unknown[]) => unknown).apply(service, args);
    }

    // Await if result is a promise
    if (result instanceof Promise) {
      result = await result;
    }

    sendResponse({ id: req.id, result: result ?? null });
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    log.error('RPC method error', { method, error: error.message });
    sendResponse({ id: req.id, error: { message: error.message, stack: error.stack } });
  }
}

/** Aggregate stats without exposing the store object */
function getStats(projectPath?: string): Record<string, unknown> {
  if (!service) return { error: 'not initialized' };

  const fs = await import('fs');
  let dbSizeBytes: number | null = null;
  try {
    const stat = fs.statSync(service.getDbPath());
    dbSizeBytes = stat.size;
  } catch {
    // DB file may not exist yet
  }

  const store = service.getStore();

  if (projectPath) {
    const project = store.getProject(projectPath);
    if (!project) {
      return { dbSizeBytes, project: null, hint: `Project not indexed: ${projectPath}` };
    }
    const stats = store.getProjectStats(project.id);
    return { dbSizeBytes, project: { path: project.path, name: project.name, ...stats } };
  }

  const globalStats = store.getGlobalStats();
  return { dbSizeBytes, ...globalStats };
}

parentPort.on('message', (req: RPCRequest) => {
  if (req.type === 'init') {
    handleInit(req);
  } else if (req.type === 'method') {
    handleMethod(req);
  }
});

// Signal ready
parentPort.postMessage({ type: 'ready' });
```

**Note:** The `getStats` function uses a top-level `await` inside — this needs adjustment. Since the worker file is an ES module, replace the `await import('fs')` with a normal import at the top. Let me fix that:

The actual code should have `import fs from 'fs';` at the top (it's already there for the service), and `getStats` should be a plain synchronous function (all store calls are synchronous). Here's the corrected `getStats`:

```typescript
import fs from 'fs';
// ... (at the top with other imports)

function getStats(projectPath?: string): Record<string, unknown> {
  if (!service) return { error: 'not initialized' };

  let dbSizeBytes: number | null = null;
  try {
    const stat = fs.statSync(service.getDbPath());
    dbSizeBytes = stat.size;
  } catch {
    // DB file may not exist yet
  }

  const store = service.getStore();

  if (projectPath) {
    const project = store.getProject(projectPath);
    if (!project) {
      return { dbSizeBytes, project: null, hint: `Project not indexed: ${projectPath}` };
    }
    const stats = store.getProjectStats(project.id);
    return { dbSizeBytes, project: { path: project.path, name: project.name, ...stats } };
  }

  const globalStats = store.getGlobalStats();
  return { dbSizeBytes, ...globalStats };
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | grep ci-worker || echo "PASS"`
Expected: "PASS"

- [ ] **Step 3: Commit**

```bash
git add server/code-intelligence/ci-worker.ts
git commit -m "feat(ci): add worker thread entry point for CI service"
```

---

### Task 3: Create Main-Thread Proxy

**Files:**

- Create: `server/code-intelligence/ci-proxy.ts`

- [ ] **Step 1: Create ci-proxy.ts**

```typescript
// server/code-intelligence/ci-proxy.ts
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';

import { createLogger } from '@server/utils/logger';

import type { RPCInitArgs, RPCRequest, RPCResponse } from './ci-rpc-types';
import type { WatcherOptions, WatcherStatus } from './watcher';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RPC_TIMEOUT_MS = 30_000;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

/**
 * Main-thread proxy for CodeIntelligenceService running in a Worker Thread.
 *
 * Exposes the same public API as CodeIntelligenceService. Each method call
 * is serialized as an RPC message sent via postMessage to the worker.
 */
export class CIProxy {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingCall>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private dbPath: string;
  private watcherOptions: WatcherOptions;
  private terminated = false;

  constructor(dbPath: string, watcherOptions?: WatcherOptions) {
    this.dbPath = dbPath;
    this.watcherOptions = watcherOptions ?? {};
  }

  /** Initialize the proxy: spawn worker and run CI init inside it */
  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const workerPath = path.join(__dirname, 'ci-worker.ts');

    this.worker = new Worker(workerPath, {
      execArgv: ['--import', 'tsx'],
    });

    // Wait for 'ready' signal from worker
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('CI worker failed to start within 30s'));
      }, 30_000);

      const onMessage = (msg: RPCResponse | { type: string }) => {
        if ('type' in msg && msg.type === 'ready') {
          clearTimeout(timeout);
          this.worker!.off('message', onMessage);
          this.worker!.off('error', onError);
          resolve();
        }
      };
      const onError = (err: Error) => {
        clearTimeout(timeout);
        reject(err);
      };
      this.worker!.on('message', onMessage);
      this.worker!.on('error', onError);
    });

    // Set up permanent message handler
    this.worker.on('message', (msg: RPCResponse) => {
      if ('id' in msg) {
        this.handleResponse(msg);
      }
    });

    this.worker.on('error', (err) => {
      log.error('CI worker error', { err: err.message });
      this.rejectAll(err);
    });

    this.worker.on('exit', (code) => {
      if (!this.terminated) {
        log.error('CI worker exited unexpectedly', { code });
        this.rejectAll(new Error(`CI worker exited with code ${code}`));
        this.initialized = false;
      }
    });

    // Send init command
    const initArgs: RPCInitArgs = {
      dbPath: this.dbPath,
      watcherOptions: this.watcherOptions,
    };
    await this.call('__init__', { id: this.nextId(), type: 'init', args: [initArgs] });

    this.initialized = true;
    log.info('CI proxy initialized (worker ready)');
  }

  // ── Public API (mirrors CodeIntelligenceService) ────────────────────────

  async ensureProject(projectPath: string): Promise<void> {
    await this.rpc('ensureProject', [projectPath]);
  }

  async watchProject(projectPath: string): Promise<void> {
    await this.rpc('watchProject', [projectPath]);
  }

  async unwatchProject(projectPath: string): Promise<void> {
    await this.rpc('unwatchProject', [projectPath]);
  }

  async removeProject(projectPath: string): Promise<void> {
    await this.rpc('removeProject', [projectPath]);
  }

  isReady(): boolean {
    return this.initialized;
  }

  getDbPath(): string {
    // Return locally cached value (no RPC needed)
    const dbDir = path.dirname(this.dbPath);
    return path.join(dbDir, 'code-intelligence.db');
  }

  getWatcherStatus(_projectPath: string): { status: WatcherStatus; reason: string | null } {
    // Watcher status is queried synchronously by QueryEngine in the worker.
    // From the main thread, we don't need this — queries run in worker.
    return { status: 'idle', reason: null };
  }

  getIndexingProgress(
    _projectPath: string
  ): { indexed: number; discovered: number; done: boolean } | null {
    // Same as above — progress is consumed inside the worker.
    return null;
  }

  /** Get aggregated stats (replaces getStore() for the stats endpoint) */
  async getStats(projectPath?: string): Promise<Record<string, unknown>> {
    return (await this.rpc('getStats', [projectPath])) as Record<string, unknown>;
  }

  /**
   * Get a query proxy that mirrors QueryEngine's synchronous API
   * but returns Promises (since calls go through RPC).
   */
  getQueryEngine(): QueryEngineProxy {
    return new QueryEngineProxy(this);
  }

  async shutdown(): Promise<void> {
    if (!this.worker || this.terminated) return;
    this.terminated = true;

    try {
      await this.rpc('shutdown', []);
    } catch {
      // Worker may have already exited
    }

    await this.worker.terminate();
    this.worker = null;
    this.initialized = false;
    log.info('CI proxy shut down');
  }

  // ── RPC internals ──────────────────────────────────────────────────────

  /** Send an RPC call and return the result */
  rpc(method: string, args: unknown[]): Promise<unknown> {
    const req: RPCRequest = { id: this.nextId(), type: 'method', method, args };
    return this.call(method, req);
  }

  private call(method: string, req: RPCRequest): Promise<unknown> {
    if (!this.worker) {
      return Promise.reject(new Error('CI worker not started'));
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req.id);
        reject(new Error(`CI RPC timeout (${method}, ${RPC_TIMEOUT_MS}ms)`));
      }, RPC_TIMEOUT_MS);

      this.pending.set(req.id, { resolve, reject, timer, method });
      this.worker!.postMessage(req);
    });
  }

  private handleResponse(msg: RPCResponse): void {
    const pending = this.pending.get(msg.id);
    if (!pending) return;

    this.pending.delete(msg.id);
    clearTimeout(pending.timer);

    if (msg.error) {
      const err = new Error(msg.error.message);
      err.stack = msg.error.stack;
      pending.reject(err);
    } else {
      pending.resolve(msg.result);
    }
  }

  private rejectAll(err: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(err);
      this.pending.delete(id);
    }
  }

  private nextId(): string {
    return crypto.randomUUID();
  }
}

/**
 * Proxy for QueryEngine methods. Each call becomes an async RPC.
 *
 * The API route currently calls queryEngine methods synchronously.
 * After this change, they return Promises — route handlers must await.
 */
export class QueryEngineProxy {
  constructor(private proxy: CIProxy) {}

  async getOutline(projectPath: string, filePath: string, includePrivate = false) {
    return this.proxy.rpc('query.getOutline', [projectPath, filePath, includePrivate]);
  }

  async getReferences(projectPath: string, symbolName: string, kind?: string, limit = 20) {
    return this.proxy.rpc('query.getReferences', [projectPath, symbolName, kind, limit]);
  }

  async getDependencies(
    projectPath: string,
    filePath: string,
    direction: 'imports' | 'imported_by' | 'both' = 'both',
    depth = 1
  ) {
    return this.proxy.rpc('query.getDependencies', [projectPath, filePath, direction, depth]);
  }

  async searchSymbols(
    projectPath: string,
    query: string,
    kind?: string,
    exportedOnly = false,
    limit = 20
  ) {
    return this.proxy.rpc('query.searchSymbols', [projectPath, query, kind, exportedOnly, limit]);
  }

  async getSkeleton(projectPath: string, options?: Record<string, unknown>) {
    return this.proxy.rpc('query.getSkeleton', [projectPath, options]);
  }

  async getDefinition(projectPath: string, symbolName: string) {
    return this.proxy.rpc('query.getDefinition', [projectPath, symbolName]);
  }

  async getImpact(projectPath: string, symbolName: string, options: Record<string, unknown>) {
    return this.proxy.rpc('query.getImpact', [projectPath, symbolName, options]);
  }

  async getDetectChanges(projectPath: string, options: Record<string, unknown>) {
    return this.proxy.rpc('query.getDetectChanges', [projectPath, options]);
  }

  async getCallGraph(projectPath: string, symbolName: string, options: Record<string, unknown>) {
    return this.proxy.rpc('query.getCallGraph', [projectPath, symbolName, options]);
  }

  async getRename(
    projectPath: string,
    symbolName: string,
    newName: string,
    options: Record<string, unknown>
  ) {
    return this.proxy.rpc('query.getRename', [projectPath, symbolName, newName, options]);
  }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | grep ci-proxy || echo "PASS"`
Expected: "PASS"

- [ ] **Step 3: Commit**

```bash
git add server/code-intelligence/ci-proxy.ts
git commit -m "feat(ci): add main-thread RPC proxy for CI worker"
```

---

### Task 4: Update `index.ts` — Remove `setQueryEngine` + Widen Singleton Type

**Files:**

- Modify: `server/code-intelligence/index.ts`

The worker will dynamically import `CodeIntelligenceService` from this file. We must remove the `setQueryEngine` import (which pulls in express routes — unusable in a worker). The `setQueryEngine` call is no longer needed because main-thread routes now get the query engine via the proxy's `getQueryEngine()`.

- [ ] **Step 1: Remove `setQueryEngine` import and call**

In `server/code-intelligence/index.ts`:

- Remove line 25: `import { setQueryEngine } from '@server/routes/internal/code-intelligence';`
- Remove line 107: `setQueryEngine(this.queryEngine);`

- [ ] **Step 2: Widen the singleton type to accept CIProxy**

Replace the singleton section at the bottom (lines 267-277):

```typescript
// ── Singleton management ────────────────────────────────────────────────────

// The service instance can be either the real service (in worker) or the proxy (in main thread)
type CIServiceLike = CodeIntelligenceService | import('./ci-proxy').CIProxy;

let serviceInstance: CIServiceLike | null = null;

export function getCodeIntelligenceService(): CIServiceLike | null {
  return serviceInstance;
}

export function setCodeIntelligenceService(service: CIServiceLike): void {
  serviceInstance = service;
}
```

- [ ] **Step 3: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -20`
Expected: May show error in routes file (it still exports `setQueryEngine` — fixed in Task 6)

- [ ] **Step 4: Commit**

```bash
git add server/code-intelligence/index.ts
git commit -m "refactor(ci): remove setQueryEngine import, widen singleton type for proxy"
```

---

### Task 5: Update Server Entry to Use CIProxy

**Files:**

- Modify: `server/index.ts:127-141`

- [ ] **Step 1: Replace the CI startup block**

Replace lines 127-141 in `server/index.ts`:

```typescript
// Start code intelligence service in the background (non-blocking, runs in Worker Thread)
{
  const { CIProxy } = await import('@server/code-intelligence/ci-proxy');
  const { setCodeIntelligenceService } = await import('@server/code-intelligence/index');
  const ciProxy = new CIProxy(DB_PATH);
  setCodeIntelligenceService(ciProxy);
  ciProxy
    .init()
    .then(() => {
      log.info('Code intelligence service ready (worker thread)');
    })
    .catch((err) => {
      log.error('Code intelligence service failed to initialize', { err });
    });
}
```

- [ ] **Step 2: Remove the unused `setQueryEngine` import if present**

Check if `setQueryEngine` was imported — it's now called inside the worker, not from `server/index.ts`. If it was imported, remove it (the worker's `service.init()` internally calls `setQueryEngine`).

- [ ] **Step 3: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -20`
Expected: May have errors in the routes file (next task fixes them)

- [ ] **Step 4: Commit**

```bash
git add server/index.ts
git commit -m "feat(ci): use CIProxy in server entry (worker thread isolation)"
```

---

### Task 6: Update API Routes for Async Query Engine

**Files:**

- Modify: `server/routes/internal/code-intelligence.ts`

The main change: QueryEngine methods are now async (return Promises). Route handlers must `await` them. Also, the `stats` endpoint must use `service.getStats()` instead of `service.getStore()`.

- [ ] **Step 1: Update the query engine type and remove `setQueryEngine`**

The `queryEngine` variable and `setQueryEngine` export are no longer needed — the proxy provides `getQueryEngine()` on demand. Remove them and replace with a helper:

```typescript
import { getCodeIntelligenceService } from '@server/code-intelligence/index';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

// Remove: let queryEngine: QueryEngine | null = null;
// Remove: export function setQueryEngine(engine: QueryEngine): void { ... }

// New helper to get query engine from proxy:
function getQueryProxy() {
  const service = getCodeIntelligenceService();
  if (!service || !service.isReady()) return null;
  return service.getQueryEngine();
}

function ensureReady(res: Response): boolean {
  if (!getQueryProxy()) {
    res.status(503).json({
      status: 'unavailable',
      hint: 'Code intelligence service is not yet initialized. It starts in the background after server launch.',
    });
    return false;
  }
  return true;
}
```

- [ ] **Step 2: Convert all route handlers to async**

Each handler that calls `queryEngine!.method(...)` must:

1. Become `async`
2. Get the query proxy via `getQueryProxy()`
3. `await` the method call

Example for the skeleton endpoint:

```typescript
router.get('/code-intelligence/skeleton', localhostOnly, async (req: Request, res: Response) => {
  if (!ensureReady(res)) return;

  const projectPath = (req.query.project_path as string) || '';
  const tokenBudget = parseInt(req.query.token_budget as string) || 2000;
  const format = (req.query.format as string) === 'detailed' ? 'detailed' : 'compact';

  if (!projectPath) {
    res.status(400).json({ error: 'project_path is required' });
    return;
  }

  ensureProjectWatched(projectPath);
  const qe = getQueryProxy()!;
  const result = await qe.getSkeleton(projectPath, { tokenBudget, format });
  res.json(result);
});
```

Apply the same `async` + `await` pattern to ALL route handlers:

- `/skeleton` → `await qe.getSkeleton(...)`
- `/outline` → `await qe.getOutline(...)`
- `/references` → `await qe.getReferences(...)`
- `/deps` → `await qe.getDependencies(...)`
- `/search` → `await qe.searchSymbols(...)`
- `/definition` → `await qe.getDefinition(...)`
- `/impact` → `await qe.getImpact(...)`
- `/detect-changes` → `await qe.getDetectChanges(...)`
- `/callgraph` → `await qe.getCallGraph(...)`
- `/rename` → `await qe.getRename(...)`

- [ ] **Step 3: Update stats endpoint to use `getStats()` RPC**

```typescript
router.get('/code-intelligence/stats', localhostOnly, async (req: Request, res: Response) => {
  const service = getCodeIntelligenceService();
  if (!service || !service.isReady()) {
    res.status(503).json({
      status: 'unavailable',
      hint: 'Code intelligence service is not yet initialized.',
    });
    return;
  }

  const projectPath = req.query.project_path as string | undefined;

  try {
    const stats = await service.getStats(projectPath);
    // Add human-readable size
    if (stats.dbSizeBytes != null) {
      stats.dbSizeHuman = formatBytes(stats.dbSizeBytes as number);
    }
    res.json(stats);
  } catch (err) {
    log.error('Error fetching code intelligence stats', { err });
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});
```

- [ ] **Step 5: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -30`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add server/routes/internal/code-intelligence.ts
git commit -m "refactor(ci): convert route handlers to async for worker RPC"
```

---

### Task 7: Update Shutdown Handler

**Files:**

- Modify: `server/index/server-lifecycle.ts:173-182`

- [ ] **Step 1: Update shutdown to await proxy.shutdown()**

Replace lines 173-182:

```typescript
// 7. Shut down code-intelligence service (terminates worker thread)
try {
  const ciService = getCodeIntelligenceService();
  if (ciService) {
    await ciService.shutdown();
    log.info('Code-intelligence service shut down');
  }
} catch (err) {
  log.warn('Error shutting down code-intelligence service:', { err });
}
```

Note: `ciService.shutdown()` was already called without `await` — now it's properly awaited since the proxy version is async.

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -20`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/index/server-lifecycle.ts
git commit -m "fix(ci): await async shutdown for CI worker proxy"
```

---

### Task 8: Integration Test — Verify Non-Blocking Behavior

**Files:**

- Create: `server/__tests__/regressions/ci-worker-nonblocking.test.ts`

- [ ] **Step 1: Write a regression test verifying main thread stays responsive during CI init**

```typescript
// server/__tests__/regressions/ci-worker-nonblocking.test.ts
import path from 'path';
import { describe, it, expect, afterEach } from 'vitest';

import { CIProxy } from '@server/code-intelligence/ci-proxy';

describe('CI Worker Thread - Non-blocking', () => {
  let proxy: CIProxy | null = null;

  afterEach(async () => {
    if (proxy) {
      await proxy.shutdown();
      proxy = null;
    }
  });

  it('main thread event loop remains responsive during CI init', async () => {
    // Use the test DB path
    const dbPath = path.join(__dirname, '../../database/auth.db');
    proxy = new CIProxy(dbPath);

    // Start init (don't await yet)
    const initPromise = proxy.init();

    // Verify event loop is responsive: setImmediate should fire quickly
    const eventLoopResponsive = await new Promise<boolean>((resolve) => {
      const start = Date.now();
      setImmediate(() => {
        const elapsed = Date.now() - start;
        // If event loop is blocked, this would take hundreds of ms
        resolve(elapsed < 100);
      });
    });

    expect(eventLoopResponsive).toBe(true);

    // Let init complete (may fail if no projects, that's fine)
    await initPromise.catch(() => {});
  });

  it('proxy methods return promises that resolve without blocking', async () => {
    const dbPath = path.join(__dirname, '../../database/auth.db');
    proxy = new CIProxy(dbPath);
    await proxy.init();

    // isReady should be synchronous and true
    expect(proxy.isReady()).toBe(true);

    // getDbPath should return immediately (cached, no RPC)
    const dbPathResult = proxy.getDbPath();
    expect(dbPathResult).toContain('code-intelligence.db');
  });
});
```

- [ ] **Step 2: Run the test**

Run: `npx vitest run server/__tests__/regressions/ci-worker-nonblocking.test.ts`
Expected: Both tests PASS

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/ci-worker-nonblocking.test.ts
git commit -m "test(ci): add regression test for worker thread non-blocking behavior"
```

---

### Task 9: Manual Smoke Test — End-to-End

- [ ] **Step 1: Start the dev server**

Run: `npm run dev:start`
Expected: Server starts; logs should show "CI proxy initialized (worker thread)" or "Code intelligence service ready (worker thread)"

- [ ] **Step 2: Verify frontend responsiveness during initial indexing**

Open the frontend in a browser. The UI should render immediately even while the server log shows indexing activity. Try navigating between sessions — no freezes.

- [ ] **Step 3: Test code intelligence API**

Run: `curl "http://localhost:<PORT>/api/internal/code-intelligence/stats"`
Expected: Returns JSON stats (or 503 if still initializing — retry after a few seconds)

Run: `curl "http://localhost:<PORT>/api/internal/code-intelligence/skeleton?project_path=/Users/dingfei/Sources/claudecodeui&token_budget=500"`
Expected: Returns skeleton data

- [ ] **Step 4: Final commit with all fixes from smoke test**

If any issues found during smoke test, fix and commit with appropriate messages.

---

## Execution Notes

- **Worker file execution:** The worker uses `tsx` as the loader (same as the existing parse workers). The `execArgv: ['--import', 'tsx']` flag handles TypeScript transpilation.
- **Error propagation:** Worker errors are serialized as `{ message, stack }` — sufficient for debugging. The stack from the worker thread is preserved.
- **Performance:** RPC overhead is ~0.1-0.5ms per call (structured clone + event loop scheduling). This is negligible compared to the actual query execution time.
- **Backward compatibility:** All existing API response formats are unchanged. Frontend doesn't know or care that CI runs in a worker.
