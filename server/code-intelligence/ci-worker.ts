import fs from 'fs';
import { parentPort } from 'worker_threads';

import { createLogger } from '@server/utils/logger';

import type { RPCInitArgs, RPCRequest, RPCResponse } from '@server/code-intelligence/ci-rpc-types';
import type { CodeIntelligenceService } from '@server/code-intelligence/index';

const log = createLogger('ci-worker');

if (!parentPort) {
  throw new Error('ci-worker.ts must be run as a Worker Thread');
}

let service: CodeIntelligenceService | null = null;

// ── Observability: track in-flight RPCs + event-loop lag ────────────────────
// Added 2026-06-12 after a production incident where the CI worker pegged a
// core at 100% with no log output. These three signals let us tell whether the
// worker is wedged on a single slow RPC, blocked on the event loop, or simply
// idle.
interface InflightRpc {
  method: string;
  startedAt: number;
  argsPreview: string;
}
const inflightRpcs = new Map<string | number, InflightRpc>();

function previewArgs(args: unknown[]): string {
  try {
    const s = JSON.stringify(args);
    return s.length > 200 ? s.slice(0, 200) + '…' : s;
  } catch {
    return '<unstringifiable>';
  }
}

// Heartbeat (5s): proves the worker event loop is alive and surfaces any RPC
// that has been in flight longer than a heartbeat interval.
setInterval(() => {
  if (inflightRpcs.size === 0) {
    log.debug('Worker heartbeat: 0 inflight RPCs');
    return;
  }
  const now = Date.now();
  const entries: string[] = [];
  for (const [id, info] of inflightRpcs.entries()) {
    entries.push(`#${id} ${info.method} (${now - info.startedAt}ms) args=${info.argsPreview}`);
  }
  log.warn('Worker heartbeat: inflight RPCs', {
    count: inflightRpcs.size,
    entries,
  });
}, 5000).unref();

// Event-loop lag monitor (1s sample): if the next tick is > 1.5s late the
// worker was blocked on synchronous CPU work for ~elapsed-1000 ms.
let lagLastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const elapsed = now - lagLastTick;
  lagLastTick = now;
  if (elapsed > 1500) {
    log.warn('Worker event loop blocked', {
      blockedMs: elapsed - 1000,
      sampleInterval: 1000,
      inflightCount: inflightRpcs.size,
      currentMethods: [...inflightRpcs.values()].map((r) => r.method),
    });
  }
}, 1000).unref();

function sendResponse(response: RPCResponse): void {
  parentPort!.postMessage(response);
}

async function handleInit(req: RPCRequest): Promise<void> {
  const initStart = Date.now();
  log.debug('handleInit: start');
  try {
    const { dbPath, watcherOptions } = (req.args?.[0] ?? {}) as RPCInitArgs;
    // Dynamic import to avoid loading heavy deps at module level
    const importStart = Date.now();
    const { CodeIntelligenceService: CISvc } = await import('@server/code-intelligence/index');
    log.debug('handleInit: dynamic import done', { elapsedMs: Date.now() - importStart });

    const ctorStart = Date.now();
    service = new CISvc(dbPath, watcherOptions);
    log.debug('handleInit: CISvc constructor done', { elapsedMs: Date.now() - ctorStart });

    const svcInitStart = Date.now();
    await service.init();
    log.debug('handleInit: service.init() done', { elapsedMs: Date.now() - svcInitStart });

    log.info('CI service initialized in worker thread', {
      totalMs: Date.now() - initStart,
    });
    sendResponse({ id: req.id, result: true });
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    log.error('CI worker init failed', {
      error: error.message,
      elapsedMs: Date.now() - initStart,
    });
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

  const startedAt = Date.now();
  inflightRpcs.set(req.id, {
    method,
    startedAt,
    argsPreview: previewArgs(args),
  });

  try {
    let result: unknown;

    if (method.startsWith('query.')) {
      // QueryEngine method dispatch
      const queryMethod = method.slice('query.'.length);
      const queryEngine = service.getQueryEngine();
      const fn = (queryEngine as unknown as Record<string, unknown>)[queryMethod];
      if (typeof fn !== 'function') {
        sendResponse({ id: req.id, error: { message: `Unknown query method: ${queryMethod}` } });
        return;
      }
      result = (fn as (...a: unknown[]) => unknown).apply(queryEngine, args);
    } else if (method === 'getStats') {
      // Special: aggregate stats in worker (store is not serializable)
      result = getStats(args[0] as string | undefined);
    } else {
      // Direct service method dispatch
      const fn = (service as unknown as Record<string, unknown>)[method];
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
  } finally {
    inflightRpcs.delete(req.id);
    const elapsed = Date.now() - startedAt;
    if (elapsed > 1000) {
      log.warn('Slow RPC', { method, elapsedMs: elapsed, id: req.id });
    }
  }
}

/** Aggregate stats without exposing the store object */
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

parentPort.on('message', (req: RPCRequest) => {
  if (req.type === 'init') {
    handleInit(req);
  } else if (req.type === 'method') {
    handleMethod(req);
  }
});

// Signal ready — worker module is loaded and listening
parentPort.postMessage({ type: 'ready' });
