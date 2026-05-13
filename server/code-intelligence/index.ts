import fs from 'fs';
import path from 'path';

import Database from 'better-sqlite3';

import { Indexer, INDEXER_VERSION } from '@server/code-intelligence/indexer';
import { goParser } from '@server/code-intelligence/parsers/go';
import { pythonParser } from '@server/code-intelligence/parsers/python';
import { ParserRegistry } from '@server/code-intelligence/parsers/registry';
import { rustParser } from '@server/code-intelligence/parsers/rust';
import {
  typescriptParser,
  tsxParser,
  javascriptParser,
} from '@server/code-intelligence/parsers/typescript';
import { QueryEngine } from '@server/code-intelligence/query';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import {
  CodeIntelligenceWatcher,
  type WatcherStatus,
  type WatcherOptions,
} from '@server/code-intelligence/watcher';
import { WorkerPool } from '@server/code-intelligence/worker-pool';
import { detectWorktree } from '@server/code-intelligence/worktree';
import { createLogger } from '@server/utils/logger';

import type { CIProxy } from '@server/code-intelligence/ci-proxy';

const log = createLogger(import.meta.url);

export class CodeIntelligenceService {
  private store: CodeIntelligenceStore;
  private registry: ParserRegistry;
  private indexer: Indexer;
  private queryEngine: QueryEngine;
  private watchers = new Map<string, CodeIntelligenceWatcher>();
  private workerPool: WorkerPool | null = null;
  private db: Database.Database;
  private dbPath: string;
  private initialized = false;
  private watcherOptions: WatcherOptions;

  constructor(dbPath: string, watcherOptions?: WatcherOptions) {
    // Create a separate SQLite database for code intelligence
    const dbDir = path.dirname(dbPath);
    const ciDbPath = path.join(dbDir, 'code-intelligence.db');
    this.dbPath = ciDbPath;

    this.db = new Database(ciDbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('foreign_keys = ON');

    this.store = new CodeIntelligenceStore(this.db);
    this.registry = new ParserRegistry();
    this.indexer = new Indexer(this.store, this.registry);
    this.queryEngine = new QueryEngine(
      this.store,
      (projectPath) => this.getWatcherStatus(projectPath),
      (projectPath) => this.getIndexingProgress(projectPath)
    );
    this.watcherOptions = watcherOptions ?? {};
  }

  /** Initialize the service (call once at startup, non-blocking) */
  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      // 1. Initialize schema
      this.store.initSchema();

      // 1b. Migrate indexer version — reset file hashes if dep-resolution logic changed
      const storedVersion = this.store.getMetaValue('indexer_version');
      if (storedVersion !== INDEXER_VERSION) {
        log.info('Indexer version changed, resetting file hashes for full re-index', {
          from: storedVersion ?? 'none',
          to: INDEXER_VERSION,
        });
        this.store.resetAllFileHashes();
        this.store.clearSymbolCache();
        this.store.setMetaValue('indexer_version', INDEXER_VERSION);
      }

      // 2. Register language parsers
      this.registry.register(typescriptParser);
      this.registry.register(tsxParser);
      this.registry.register(javascriptParser);
      this.registry.register(goParser);
      this.registry.register(pythonParser);
      this.registry.register(rustParser);

      // 3. Initialize tree-sitter WASM runtime
      await this.registry.init();

      // 4. Initialize worker pool for parallel parsing
      try {
        this.workerPool = new WorkerPool();
        await this.workerPool.init();
        this.indexer.setWorkerPool(this.workerPool);
        log.info('Worker pool connected to indexer', { poolSize: this.workerPool.size });
      } catch (err) {
        log.warn('Failed to initialize worker pool, falling back to sequential parsing', { err });
        this.workerPool = null;
      }

      this.initialized = true;
      log.info('Code intelligence service initialized');

      // 6. Resume watching any previously registered projects (prune stale entries)
      const projects = this.store.getAllProjects();
      for (const project of projects) {
        if (!fs.existsSync(project.path)) {
          log.info('Pruning stale project from code intelligence store (path no longer exists)', {
            projectPath: project.path,
          });
          this.store.removeProject(project.path);
          continue;
        }
        this.watchProject(project.path).catch((err) => {
          log.error('Failed to resume watching project', { projectPath: project.path, err });
        });
      }
    } catch (err) {
      log.error('Failed to initialize code intelligence service', { err });
      throw err;
    }
  }

  /**
   * Ensure a project is registered and being watched.
   * Called lazily on first MCP query for a project_path that isn't watched yet.
   *
   * For git worktrees: performs copy-on-write from the main repo's index
   * (if it exists and the worktree has no files yet), then starts an
   * independent watcher. Subsequent changes are tracked independently.
   */
  async ensureProject(projectPath: string): Promise<void> {
    if (!this.initialized) return;

    const project = this.store.ensureProject(projectPath);

    // COW: if this is a worktree and the project has no indexed files,
    // try to bootstrap from the main repo's index.
    const existingFiles = this.store.getFileCount(project.id);
    if (existingFiles === 0) {
      const worktreeInfo = detectWorktree(projectPath);
      if (worktreeInfo.isWorktree && worktreeInfo.mainRepoPath) {
        const mainProject = this.store.getProject(worktreeInfo.mainRepoPath);
        if (mainProject) {
          const mainFileCount = this.store.getFileCount(mainProject.id);
          if (mainFileCount > 0) {
            log.info('COW: copying index from main repo to worktree', {
              mainRepo: worktreeInfo.mainRepoPath,
              worktree: projectPath,
              sourceFiles: mainFileCount,
            });
            this.store.copyProjectIndex(mainProject.id, project.id);
          }
        }
      }
    }

    await this.watchProject(projectPath);
  }

  /** Start watching a project for file changes */
  async watchProject(projectPath: string): Promise<void> {
    if (this.watchers.has(projectPath)) {
      log.debug('Project already being watched', { projectPath });
      return;
    }

    const watcher = new CodeIntelligenceWatcher(
      this.indexer,
      projectPath,
      this.registry.getSupportedExtensions(),
      this.watcherOptions
    );
    this.watchers.set(projectPath, watcher);
    await watcher.start();
    log.info('Started watching project', { projectPath });
  }

  /** Stop watching a project */
  async unwatchProject(projectPath: string): Promise<void> {
    const watcher = this.watchers.get(projectPath);
    if (watcher) {
      await watcher.stop();
      this.watchers.delete(projectPath);
      log.info('Stopped watching project', { projectPath });
    }
  }

  /** Remove a project entirely: stop watcher and delete from store */
  async removeProject(projectPath: string): Promise<void> {
    await this.unwatchProject(projectPath);
    this.store.removeProject(projectPath);
  }

  /** Get the query engine for direct API access */
  getQueryEngine(): QueryEngine {
    return this.queryEngine;
  }

  /** Check if the service is initialized and ready */
  isReady(): boolean {
    return this.initialized;
  }

  /** P2-5: Get the database file path for size reporting */
  getDbPath(): string {
    return this.dbPath;
  }

  /** P2-5: Get the store for stats queries */
  getStore(): CodeIntelligenceStore {
    return this.store;
  }

  /** Get aggregated stats (for routes — avoids exposing the store directly) */
  async getStats(projectPath?: string): Promise<Record<string, unknown>> {
    let dbSizeBytes: number | null = null;
    try {
      const stat = fs.statSync(this.dbPath);
      dbSizeBytes = stat.size;
    } catch {
      // DB file may not exist yet
    }

    if (projectPath) {
      const project = this.store.getProject(projectPath);
      if (!project) {
        return { dbSizeBytes, project: null, hint: `Project not indexed: ${projectPath}` };
      }
      const stats = this.store.getProjectStats(project.id);
      return { dbSizeBytes, project: { path: project.path, name: project.name, ...stats } };
    }

    const globalStats = this.store.getGlobalStats();
    return { dbSizeBytes, ...globalStats };
  }

  /** Get the watcher status for a project */
  getWatcherStatus(projectPath: string): { status: WatcherStatus; reason: string | null } {
    const watcher = this.watchers.get(projectPath);
    if (!watcher) return { status: 'idle', reason: null };
    return { status: watcher.status, reason: watcher.statusReason };
  }

  /** P2-4: Get indexing progress for a project */
  getIndexingProgress(
    projectPath: string
  ): { indexed: number; discovered: number; done: boolean } | null {
    const watcher = this.watchers.get(projectPath);
    if (!watcher) return null;
    return watcher.indexingProgress;
  }

  /** Shut down the service */
  async shutdown(): Promise<void> {
    log.info('Shutting down code intelligence service');

    // Stop all watchers
    for (const [projectPath, watcher] of this.watchers) {
      await watcher.stop();
      log.debug('Stopped watcher', { projectPath });
    }
    this.watchers.clear();

    // Clean up parser resources
    this.registry.dispose();

    // Terminate worker pool
    if (this.workerPool) {
      await this.workerPool.terminate();
      this.workerPool = null;
    }

    // Close the database
    this.db.close();

    this.initialized = false;
    log.info('Code intelligence service shut down');
  }
}

// ── Singleton management ────────────────────────────────────────────────────

// The service instance can be either the real service (in worker) or the proxy (in main thread)
type CIServiceLike = CodeIntelligenceService | CIProxy;

let serviceInstance: CIServiceLike | null = null;

export function getCodeIntelligenceService(): CIServiceLike | null {
  return serviceInstance;
}

export function setCodeIntelligenceService(service: CIServiceLike): void {
  serviceInstance = service;
}
