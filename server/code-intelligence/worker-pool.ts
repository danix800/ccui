/**
 * Worker Pool for parallel file parsing.
 *
 * Manages a fixed-size pool of worker threads that perform tree-sitter parsing.
 * Distributes parse tasks across workers and collects results.
 */
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';

import { createLogger } from '@server/utils/logger';

import type { ParseRequest, ParseResponse } from '@server/code-intelligence/parse-worker';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface WorkerPoolOptions {
  /** Number of worker threads. Defaults to Math.max(1, os.cpus().length - 1) */
  poolSize?: number;
  /** Timeout (ms) for worker initialization. Default: 30000 */
  initTimeout?: number;
}

export interface ParseResult {
  filePath: string;
  success: boolean;
  languageId?: string;
  symbols?: ExtractedSymbol[];
  references?: ExtractedReference[];
  imports?: ExtractedImport[];
  error?: string;
}

interface PendingTask {
  resolve: (result: ParseResponse) => void;
  reject: (error: Error) => void;
}

interface WorkerEntry {
  worker: Worker;
  busy: boolean;
  pendingTasks: Map<number, PendingTask>;
}

export class WorkerPool {
  private workers: WorkerEntry[] = [];
  private readonly poolSize: number;
  private readonly initTimeout: number;
  private nextTaskId = 0;
  private taskQueue: Array<{
    request: ParseRequest;
    resolve: (r: ParseResponse) => void;
    reject: (e: Error) => void;
  }> = [];
  private initialized = false;
  private terminated = false;

  constructor(options?: WorkerPoolOptions) {
    this.poolSize = options?.poolSize ?? Math.max(1, os.cpus().length - 1);
    this.initTimeout = options?.initTimeout ?? 30_000;
  }

  /** Initialize the worker pool. Must be called before dispatching tasks. */
  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.terminated) throw new Error('WorkerPool has been terminated');

    const workerPath = path.join(__dirname, 'parse-worker.ts');
    const registerPath = path.join(__dirname, 'worker-loader-register.ts');

    const initPromises: Promise<void>[] = [];

    for (let i = 0; i < this.poolSize; i++) {
      const worker = new Worker(workerPath, {
        execArgv: ['--import', 'tsx', '--import', registerPath],
      });

      const entry: WorkerEntry = {
        worker,
        busy: false,
        pendingTasks: new Map(),
      };

      const initPromise = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error(`Worker ${i} failed to initialize within ${this.initTimeout}ms`));
        }, this.initTimeout);

        const onMessage = (msg: ParseResponse | { type: string; error?: string }) => {
          if ('type' in msg) {
            if (msg.type === 'ready') {
              clearTimeout(timeout);
              worker.off('message', onMessage);
              worker.off('error', onError);

              // Set up permanent message handler
              worker.on('message', (response: ParseResponse) => {
                this.handleResponse(entry, response);
              });

              worker.on('error', (err) => {
                log.error('Worker thread error', { workerIndex: i, err });
                this.handleWorkerCrash(entry);
              });

              worker.on('exit', (code) => {
                if (!this.terminated && code !== 0) {
                  log.warn('Worker exited unexpectedly', { workerIndex: i, code });
                  this.handleWorkerCrash(entry);
                }
              });

              resolve();
            } else if (msg.type === 'error') {
              clearTimeout(timeout);
              reject(new Error(`Worker ${i} init error: ${msg.error}`));
            }
          }
        };

        const onError = (err: Error) => {
          clearTimeout(timeout);
          reject(err);
        };

        worker.on('message', onMessage);
        worker.on('error', onError);
      });

      this.workers.push(entry);
      initPromises.push(initPromise);
    }

    await Promise.all(initPromises);
    this.initialized = true;
    log.info('Worker pool initialized', { poolSize: this.poolSize });
  }

  /**
   * Parse multiple files in parallel across the worker pool.
   * Returns results in the same order as the input.
   */
  async parseFiles(files: Array<{ filePath: string; content: string }>): Promise<ParseResult[]> {
    if (!this.initialized) {
      throw new Error('WorkerPool not initialized — call init() first');
    }
    if (this.terminated) {
      throw new Error('WorkerPool has been terminated');
    }

    if (files.length === 0) return [];

    const results = new Array<ParseResult>(files.length);

    const promises = files.map((file, index) => {
      return new Promise<void>((resolve) => {
        const request: ParseRequest = {
          id: this.nextTaskId++,
          content: file.content,
          filePath: file.filePath,
        };

        const taskPromise = this.dispatch(request);
        taskPromise
          .then((response) => {
            if (response.success) {
              results[index] = {
                filePath: file.filePath,
                success: true,
                languageId: response.languageId,
                symbols: response.symbols,
                references: response.references,
                imports: response.imports,
              };
            } else {
              results[index] = {
                filePath: file.filePath,
                success: false,
                error: response.error,
              };
            }
            resolve();
          })
          .catch((err) => {
            results[index] = {
              filePath: file.filePath,
              success: false,
              error: err instanceof Error ? err.message : String(err),
            };
            resolve();
          });
      });
    });

    await Promise.all(promises);
    return results;
  }

  /** Gracefully shut down all workers. */
  async terminate(): Promise<void> {
    if (this.terminated) return;
    this.terminated = true;

    // Reject any pending tasks in the queue
    for (const task of this.taskQueue) {
      task.reject(new Error('WorkerPool terminated'));
    }
    this.taskQueue = [];

    // Send shutdown to each worker and wait for exit
    const exitPromises = this.workers.map((entry) => {
      // Reject pending tasks
      for (const [, pending] of entry.pendingTasks) {
        pending.reject(new Error('WorkerPool terminated'));
      }
      entry.pendingTasks.clear();

      return new Promise<void>((resolve) => {
        const forceKillTimer = setTimeout(() => {
          void entry.worker.terminate().then(() => resolve());
        }, 5000);

        entry.worker.once('exit', () => {
          clearTimeout(forceKillTimer);
          resolve();
        });
        entry.worker.postMessage({ type: 'shutdown' });
      });
    });

    await Promise.all(exitPromises);
    this.workers = [];
    log.info('Worker pool terminated');
  }

  get size(): number {
    return this.poolSize;
  }

  get isInitialized(): boolean {
    return this.initialized;
  }

  get isTerminated(): boolean {
    return this.terminated;
  }

  // ── Private ─────────────────────────────────────────────────────────────────

  private dispatch(request: ParseRequest): Promise<ParseResponse> {
    return new Promise<ParseResponse>((resolve, reject) => {
      // Find an idle worker
      const idleWorker = this.workers.find((w) => !w.busy);
      if (idleWorker) {
        this.sendToWorker(idleWorker, request, resolve, reject);
      } else {
        // Queue the task
        this.taskQueue.push({ request, resolve, reject });
      }
    });
  }

  private sendToWorker(
    entry: WorkerEntry,
    request: ParseRequest,
    resolve: (r: ParseResponse) => void,
    reject: (e: Error) => void
  ): void {
    entry.busy = true;
    entry.pendingTasks.set(request.id, { resolve, reject });
    entry.worker.postMessage(request);
  }

  private handleResponse(entry: WorkerEntry, response: ParseResponse): void {
    const pending = entry.pendingTasks.get(response.id);
    if (pending) {
      entry.pendingTasks.delete(response.id);
      pending.resolve(response);
    }

    entry.busy = entry.pendingTasks.size > 0;

    // Process queued tasks
    if (!entry.busy && this.taskQueue.length > 0) {
      const next = this.taskQueue.shift()!;
      this.sendToWorker(entry, next.request, next.resolve, next.reject);
    }
  }

  private handleWorkerCrash(entry: WorkerEntry): void {
    // Reject all pending tasks for this worker
    for (const [, pending] of entry.pendingTasks) {
      pending.reject(new Error('Worker crashed'));
    }
    entry.pendingTasks.clear();
    entry.busy = false;

    // Remove from pool
    const index = this.workers.indexOf(entry);
    if (index >= 0) {
      this.workers.splice(index, 1);
    }
  }
}
