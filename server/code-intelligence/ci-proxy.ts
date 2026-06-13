import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';

import { createLogger } from '@server/utils/logger';

import type { RPCInitArgs, RPCRequest, RPCResponse } from '@server/code-intelligence/ci-rpc-types';
import type { WatcherOptions, WatcherStatus } from '@server/code-intelligence/watcher';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RPC_TIMEOUT_MS = 30_000;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
  // Wall-clock send time; used by the timeout snapshot below to report
  // how long each still-pending RPC has been waiting.
  sentAt: number;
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
    const initStart = Date.now();
    const workerPath = path.join(__dirname, 'ci-worker.ts');
    const registerPath = path.join(__dirname, 'worker-loader-register.ts');

    log.debug('doInit: spawning Worker', { workerPath });
    const ctorStart = Date.now();
    this.worker = new Worker(workerPath, {
      execArgv: ['--experimental-transform-types', '--import', registerPath],
    });
    log.debug('doInit: Worker constructor returned', {
      elapsedMs: Date.now() - ctorStart,
    });

    // Wait for 'ready' signal from worker
    const readyStart = Date.now();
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
    log.debug('doInit: worker ready signal received', {
      elapsedMs: Date.now() - readyStart,
    });

    // Set up permanent message handler for RPC responses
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
    log.debug('doInit: sending __init__ RPC');
    const rpcStart = Date.now();
    await this.call('__init__', { id: this.nextId(), type: 'init', args: [initArgs] });
    log.debug('doInit: __init__ RPC returned', {
      elapsedMs: Date.now() - rpcStart,
      totalMs: Date.now() - initStart,
    });

    this.initialized = true;
    log.info('CI proxy initialized (worker ready)', { totalMs: Date.now() - initStart });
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
    // Return locally computed value (no RPC needed — same logic as the real service constructor)
    const dbDir = path.dirname(this.dbPath);
    return path.join(dbDir, 'code-intelligence.db');
  }

  getWatcherStatus(_projectPath: string): { status: WatcherStatus; reason: string | null } {
    // Watcher status is consumed inside the worker by QueryEngine.
    // From the main thread we don't have the watcher — return a safe default.
    return { status: 'idle', reason: null };
  }

  getIndexingProgress(
    _projectPath: string
  ): { indexed: number; discovered: number; done: boolean } | null {
    // Indexing progress is consumed inside the worker.
    return null;
  }

  /** Get aggregated stats (replaces getStore() for the stats endpoint) */
  async getStats(projectPath?: string): Promise<Record<string, unknown>> {
    return (await this.rpc('getStats', [projectPath])) as Record<string, unknown>;
  }

  /**
   * Get a query proxy that mirrors QueryEngine's API.
   * Methods return Promises (calls go through RPC).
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
      const sentAt = Date.now();
      const timer = setTimeout(() => {
        this.pending.delete(req.id);
        // On timeout, snapshot every still-pending RPC so we can tell whether
        // the worker is wedged behind one slow call or starved by a flood.
        const now = Date.now();
        const stillPending: Array<{ method: string; waitedMs: number }> = [];
        for (const p of this.pending.values()) {
          stillPending.push({ method: p.method, waitedMs: now - p.sentAt });
        }
        log.warn('CI RPC timeout — pending queue snapshot', {
          timedOutMethod: method,
          timedOutWaitedMs: now - sentAt,
          pendingCount: stillPending.length,
          pending: stillPending.slice(0, 20),
        });
        reject(new Error(`CI RPC timeout (${method}, ${RPC_TIMEOUT_MS}ms)`));
      }, RPC_TIMEOUT_MS);

      this.pending.set(req.id, { resolve, reject, timer, method, sentAt });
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
 * Route handlers that previously called queryEngine methods synchronously
 * must now await the result.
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
