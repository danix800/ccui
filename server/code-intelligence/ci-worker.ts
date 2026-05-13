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

function sendResponse(response: RPCResponse): void {
  parentPort!.postMessage(response);
}

async function handleInit(req: RPCRequest): Promise<void> {
  try {
    const { dbPath, watcherOptions } = (req.args?.[0] ?? {}) as RPCInitArgs;
    // Dynamic import to avoid loading heavy deps at module level
    const { CodeIntelligenceService: CISvc } = await import('@server/code-intelligence/index');
    service = new CISvc(dbPath, watcherOptions);
    await service.init();
    log.info('CI service initialized in worker thread');
    sendResponse({ id: req.id, result: true });
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    log.error('CI worker init failed', { error: error.message });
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
