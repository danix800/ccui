import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { Indexer } from '@server/code-intelligence/indexer';
import type { FSWatcher } from 'chokidar';

const log = createLogger(import.meta.url);

/**
 * Directory names to ignore during file watching.
 * chokidar v5 no longer supports glob patterns — we use a callback-based
 * `ignored` function that checks path segments against this set.
 */
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.claude-code-ui',
  '.worktrees',
  '__pycache__',
  '.next',
  '.nuxt',
  // P0-3: Additional ignored directories
  '.history',
  '.tmp',
  '.svelte-kit',
  '.cargo',
  'target',
  '.venv',
  'venv',
  '.tox',
  '.cache',
  'vendor',
]);

/** File names to always ignore */
const IGNORED_FILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);

/** File name prefixes to ignore */
const IGNORED_PREFIXES = ['.env'];

/** Debounce interval (ms) */
const DEBOUNCE_MS = 500;

/** Error threshold: max errors within the time window before auto-stopping */
const ERROR_THRESHOLD = 5;
/** Time window (ms) for error counting */
const ERROR_WINDOW_MS = 10_000;

/** P2-1: Default max files to watch per project */
const DEFAULT_MAX_WATCH_FILES = 10_000;

/** P2-2: Error log rate limit — minimum interval (ms) between logs per error code */
const ERROR_LOG_INTERVAL_MS = 60_000;
/** P2-2: Max unique error log entries per minute across all codes */
const ERROR_LOG_MAX_PER_MINUTE = 10;

export {
  IGNORED_DIRS,
  IGNORED_FILES,
  IGNORED_PREFIXES,
  ERROR_THRESHOLD,
  ERROR_WINDOW_MS,
  DEFAULT_MAX_WATCH_FILES,
  ERROR_LOG_INTERVAL_MS,
  ERROR_LOG_MAX_PER_MINUTE,
};

export type WatcherStatus = 'idle' | 'running' | 'degraded';

export interface WatcherOptions {
  /** P2-1: Max files to watch per project (default 10000). 0 = unlimited. */
  maxWatchFiles?: number;
}

export class CodeIntelligenceWatcher {
  private watcher: FSWatcher | null = null;
  private indexQueue = new Set<string>();
  private deleteQueue = new Set<string>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;

  // P0-2: Error tracking for degradation
  private errorTimestamps: number[] = [];
  private _status: WatcherStatus = 'idle';
  private degradedReason: string | null = null;

  // P2-1: File count tracking
  private watchedFileCount = 0;
  private readonly maxWatchFiles: number;
  private readonly supportedExtensionsSet: Set<string>;
  private initialScanComplete = false;

  // P2-4: Indexing progress tracking
  private indexedFileCount = 0;

  // P2-5: Whether initial index stats have been logged
  private initialStatsLogged = false;

  // P2-2: Error log rate limiting
  private errorLogState = new Map<string, { count: number; lastLoggedAt: number }>();
  private errorLogCountThisMinute = 0;
  private errorLogMinuteStart = 0;

  constructor(
    private indexer: Indexer,
    private projectPath: string,
    private supportedExtensions: string[],
    options?: WatcherOptions
  ) {
    this.maxWatchFiles = options?.maxWatchFiles ?? DEFAULT_MAX_WATCH_FILES;
    this.supportedExtensionsSet = new Set(supportedExtensions.map((e) => e.toLowerCase()));
  }

  /** Current watcher status */
  get status(): WatcherStatus {
    return this._status;
  }

  /** Reason for degraded status, if any */
  get statusReason(): string | null {
    return this.degradedReason;
  }

  /** P2-4: Get indexing progress. Returns null if not in initial scan. */
  get indexingProgress(): { indexed: number; discovered: number; done: boolean } | null {
    if (this._status !== 'running') return null;
    return {
      indexed: this.indexedFileCount,
      discovered: this.watchedFileCount,
      done: this.initialScanComplete,
    };
  }

  /**
   * Build the chokidar `ignored` callback for filtering.
   *
   * chokidar v5 removed glob support. Instead, we watch the project root
   * directory and filter via this callback:
   * - Directories in IGNORED_DIRS are pruned (stops recursion)
   * - Files not matching supported extensions are skipped
   * - Specific file names and prefixes are ignored
   */
  private buildIgnored(): (
    filePath: string,
    stats?: { isFile(): boolean; isDirectory(): boolean }
  ) => boolean {
    return (filePath: string, stats?: { isFile(): boolean; isDirectory(): boolean }): boolean => {
      const basename = path.basename(filePath);

      // Directory filtering — prune entire subtrees
      if (stats?.isDirectory()) {
        return IGNORED_DIRS.has(basename);
      }

      // File filtering
      if (stats?.isFile()) {
        // Skip explicitly ignored file names
        if (IGNORED_FILES.has(basename)) return true;

        // Skip files matching ignored prefixes (e.g. .env, .env.local)
        if (IGNORED_PREFIXES.some((prefix) => basename.startsWith(prefix))) return true;

        // Skip minified files
        if (basename.includes('.min.')) return true;

        // Only watch files with supported extensions
        const ext = path.extname(filePath).toLowerCase();
        return !this.supportedExtensionsSet.has(ext);
      }

      // No stats yet (initial path check) — still check directory names to prevent
      // chokidar from recursing into known-excluded directories during initial scan.
      // This is critical for large monorepos where recursing into node_modules/target/
      // etc. triggers EMFILE before the stat-based check has a chance to run.
      return IGNORED_DIRS.has(basename);
    };
  }

  /** Start watching the project directory */
  async start(): Promise<void> {
    if (this.watcher) {
      log.warn('Watcher already running', { projectPath: this.projectPath });
      return;
    }

    const chokidar = (await import('chokidar')).default;

    // chokidar v5: watch directory with callback-based filtering
    this.watcher = chokidar.watch(this.projectPath, {
      ignored: this.buildIgnored(),
      persistent: true,
      ignoreInitial: false, // Trigger for existing files on first scan
      followSymlinks: false,
      depth: 20,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 50,
      },
    });

    this.watcher
      .on('add', (filePath) => {
        // P2-1: Track file count during initial scan
        if (!this.initialScanComplete) {
          this.watchedFileCount++;
          if (this.maxWatchFiles > 0 && this.watchedFileCount > this.maxWatchFiles) {
            log.warn('File count limit exceeded during initial scan — degrading', {
              projectPath: this.projectPath,
              fileCount: this.watchedFileCount,
              limit: this.maxWatchFiles,
            });
            this.degrade(`File count ${this.watchedFileCount} exceeds limit ${this.maxWatchFiles}`);
            return;
          }
        }
        this.enqueueIndex(filePath);
      })
      .on('change', (filePath) => this.enqueueIndex(filePath))
      .on('unlink', (filePath) => this.enqueueDelete(filePath))
      .on('ready', () => {
        this.initialScanComplete = true;
        log.info('Watcher ready (initial scan complete)', {
          projectPath: this.projectPath,
          watchedFiles: this.watchedFileCount,
          limit: this.maxWatchFiles > 0 ? this.maxWatchFiles : 'unlimited',
        });
      })
      .on('error', (error: unknown) => {
        const err =
          error instanceof Error
            ? (error as Error & { code?: string })
            : Object.assign(new Error(String(error)), { code: 'UNKNOWN' });
        this.handleWatcherError(err);
      });

    this._status = 'running';
    this.degradedReason = null;
    log.info('Started file watcher', {
      projectPath: this.projectPath,
      extensions: this.supportedExtensions,
    });
  }

  /** Stop watching */
  async stop(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }

    this.indexQueue.clear();
    this.deleteQueue.clear();
    this._status = 'idle';
    this.errorTimestamps = [];
    this.watchedFileCount = 0;
    this.indexedFileCount = 0;
    this.initialScanComplete = false;
    this.errorLogState.clear();
    log.info('Stopped file watcher', { projectPath: this.projectPath });
  }

  /**
   * P0-2: Handle watcher errors with rate-based degradation.
   * Tracks errors within a sliding window. If errors exceed the threshold,
   * auto-closes the watcher and marks status as 'degraded'.
   * P2-2: Error logging is rate-limited per error code.
   */
  private handleWatcherError(error: Error & { code?: string }): void {
    const now = Date.now();
    this.errorTimestamps.push(now);

    // Prune timestamps outside the window
    const windowStart = now - ERROR_WINDOW_MS;
    this.errorTimestamps = this.errorTimestamps.filter((t) => t >= windowStart);

    const errorCode = error.code ?? 'UNKNOWN';

    // P2-2: Rate-limited error logging
    this.logErrorRateLimited(errorCode, error);

    if (this.errorTimestamps.length >= ERROR_THRESHOLD) {
      log.warn('Watcher error threshold exceeded — degrading', {
        projectPath: this.projectPath,
        errorCount: this.errorTimestamps.length,
        windowMs: ERROR_WINDOW_MS,
        lastErrorCode: errorCode,
      });
      this.degrade(
        `Too many errors (${this.errorTimestamps.length} in ${ERROR_WINDOW_MS / 1000}s, last: ${errorCode})`
      );
    }
  }

  /**
   * P2-2: Log watcher errors with rate limiting.
   * Same error code is logged at most once per ERROR_LOG_INTERVAL_MS.
   * Total log entries across all codes capped at ERROR_LOG_MAX_PER_MINUTE per minute.
   * Suppressed errors are summarized when logging resumes.
   */
  private logErrorRateLimited(errorCode: string, error: Error): void {
    const now = Date.now();

    // Reset per-minute counter if a new minute window started
    if (now - this.errorLogMinuteStart >= ERROR_LOG_INTERVAL_MS) {
      this.errorLogCountThisMinute = 0;
      this.errorLogMinuteStart = now;
    }

    const state = this.errorLogState.get(errorCode);

    if (!state) {
      // First occurrence of this error code
      if (this.errorLogCountThisMinute < ERROR_LOG_MAX_PER_MINUTE) {
        this.errorLogCountThisMinute++;
        this.errorLogState.set(errorCode, { count: 0, lastLoggedAt: now });
        log.error('Watcher error', {
          projectPath: this.projectPath,
          err: error,
          code: errorCode,
          recentErrors: this.errorTimestamps.length,
        });
      } else {
        this.errorLogState.set(errorCode, { count: 1, lastLoggedAt: 0 });
      }
      return;
    }

    state.count++;

    if (now - state.lastLoggedAt < ERROR_LOG_INTERVAL_MS) {
      // Within rate limit window — suppress
      return;
    }

    // Rate limit window elapsed — emit summary
    if (this.errorLogCountThisMinute < ERROR_LOG_MAX_PER_MINUTE) {
      this.errorLogCountThisMinute++;
      const suppressed = state.count;
      state.count = 0;
      state.lastLoggedAt = now;

      if (suppressed > 0) {
        log.error(`Watcher error ${errorCode} occurred ${suppressed} more time(s)`, {
          projectPath: this.projectPath,
          code: errorCode,
          suppressedCount: suppressed,
          recentErrors: this.errorTimestamps.length,
        });
      } else {
        log.error('Watcher error', {
          projectPath: this.projectPath,
          err: error,
          code: errorCode,
          recentErrors: this.errorTimestamps.length,
        });
      }
    }
  }

  /** Transition to degraded state: close watcher, attempt no-watch fallback scan */
  private degrade(reason: string): void {
    // Fire-and-forget close to stop the error cascade
    if (this.watcher) {
      const w = this.watcher;
      this.watcher = null;
      w.close().catch((err) => {
        log.error('Error closing degraded watcher', { err });
      });
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.errorTimestamps = [];
    this.errorLogState.clear();

    // During initial scan, fall back to no-watch readdirp scan instead of degrading.
    // Covers: EMFILE (kqueue exhaustion), file count limit exceeded, etc.
    // readdirp uses readdir/stat only (no persistent watchers), so these limits don't apply.
    if (!this.initialScanComplete) {
      log.info('Watcher issue during initial scan — falling back to no-watch scan', {
        projectPath: this.projectPath,
        reason,
        filesIndexedBeforeError: this.indexedFileCount,
      });
      this._status = 'running';
      this.degradedReason = null;
      void this.fallbackScan();
      return;
    }

    this._status = 'degraded';
    this.degradedReason = reason;
    this.indexQueue.clear();
    this.deleteQueue.clear();
  }

  /**
   * Fallback: use readdirp to scan all source files without fs.watch handles.
   * This avoids EMFILE on large repos by only doing readdir/stat (no persistent watchers).
   * After scan, status becomes 'running' with initialScanComplete=true but no live watcher.
   */
  private async fallbackScan(): Promise<void> {
    try {
      const { readdirp } = await import('readdirp');
      const ignored = IGNORED_DIRS;
      const exts = this.supportedExtensionsSet;

      const filePaths: string[] = [];
      const stream = readdirp(this.projectPath, {
        fileFilter: (entry) => exts.has(path.extname(entry.basename).toLowerCase()),
        directoryFilter: (entry) => !ignored.has(entry.basename),
        type: 'files',
      });

      for await (const entry of stream) {
        filePaths.push(entry.fullPath);
        this.watchedFileCount++;

        // Flush in batches of 500 to avoid holding too many paths in memory
        if (filePaths.length >= 500) {
          const batch = filePaths.splice(0, filePaths.length);
          const indexed = await this.indexer.indexFiles(this.projectPath, batch);
          this.indexedFileCount += indexed;
        }
      }

      // Flush remaining
      if (filePaths.length > 0) {
        const indexed = await this.indexer.indexFiles(this.projectPath, filePaths);
        this.indexedFileCount += indexed;
      }

      this.initialScanComplete = true;
      this.indexer.invalidateSkeleton(this.projectPath);
      log.info('Fallback scan complete (no-watch mode)', {
        projectPath: this.projectPath,
        totalFiles: this.watchedFileCount,
        indexedFiles: this.indexedFileCount,
      });
    } catch (err) {
      log.error('Fallback scan failed', { projectPath: this.projectPath, err });
      this._status = 'degraded';
      this.degradedReason = 'Fallback scan failed: ' + String(err);
    }
  }

  /** Check if a file extension is supported */
  private isSupportedFile(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return this.supportedExtensionsSet.has(ext);
  }

  /** Enqueue a file for indexing */
  private enqueueIndex(filePath: string): void {
    if (!this.isSupportedFile(filePath)) return;
    this.deleteQueue.delete(filePath);
    this.indexQueue.add(filePath);
    this.scheduleFlush();
  }

  /** Enqueue a file for deletion */
  private enqueueDelete(filePath: string): void {
    if (!this.isSupportedFile(filePath)) return;
    this.indexQueue.delete(filePath);
    this.deleteQueue.add(filePath);
    this.scheduleFlush();
  }

  /** Schedule a debounced flush */
  private scheduleFlush(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      void this.flush();
    }, DEBOUNCE_MS);
  }

  /** Process all queued operations */
  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;

    try {
      // Process deletions
      const deletePaths = [...this.deleteQueue];
      this.deleteQueue.clear();
      for (const filePath of deletePaths) {
        this.indexer.deleteFile(this.projectPath, filePath);
      }

      // Process index queue
      const indexPaths = [...this.indexQueue];
      this.indexQueue.clear();

      if (indexPaths.length > 0) {
        const indexed = await this.indexer.indexFiles(this.projectPath, indexPaths);
        if (indexed > 0) {
          // P2-4: Track indexing progress
          this.indexedFileCount += indexed;
          log.debug('Batch indexed files', {
            count: indexed,
            total: indexPaths.length,
            indexedSoFar: this.indexedFileCount,
          });
          // Invalidate skeleton on any change
          this.indexer.invalidateSkeleton(this.projectPath);
        }
      }

      if (deletePaths.length > 0) {
        this.indexer.invalidateSkeleton(this.projectPath);
      }
    } catch (err) {
      log.error('Error during flush', { err });
    } finally {
      this.flushing = false;

      // P2-5: Log stats once after initial indexing completes
      if (
        this.initialScanComplete &&
        !this.initialStatsLogged &&
        this.indexQueue.size === 0 &&
        this.deleteQueue.size === 0
      ) {
        this.initialStatsLogged = true;
        log.info('Initial indexing complete', {
          projectPath: this.projectPath,
          discoveredFiles: this.watchedFileCount,
          indexedFiles: this.indexedFileCount,
        });
      }

      // If more items accumulated during flush, flush again
      if (this.indexQueue.size > 0 || this.deleteQueue.size > 0) {
        this.scheduleFlush();
      }
    }
  }
}
