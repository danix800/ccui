import { createLogger } from '@server/utils/logger';

import type { Indexer } from '@server/code-intelligence/indexer';
import type { FSWatcher } from 'chokidar';

const log = createLogger(import.meta.url);

const IGNORED_PATTERNS = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/*.min.*',
  '**/package-lock.json',
  '**/yarn.lock',
  '**/pnpm-lock.yaml',
  '**/.claude-code-ui/**',
  '**/.worktrees/**',
  '**/__pycache__/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/coverage/**',
  '**/.env*',
  // P0-3: Additional ignored directories
  '**/.history/**',
  '**/.tmp/**',
  '**/.svelte-kit/**',
  '**/.cargo/**',
  '**/target/**',
  '**/.venv/**',
  '**/venv/**',
  '**/.tox/**',
  '**/.cache/**',
  '**/vendor/**',
];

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
  IGNORED_PATTERNS,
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
   * Build glob patterns for chokidar based on supported extensions.
   * Instead of watching the entire project tree, only watch files matching
   * the supported extensions — dramatically reducing fd usage.
   *
   * Example: ['.ts', '.tsx', '.js'] => ['<root>/**\/*.ts', '<root>/**\/*.tsx', '<root>/**\/*.js']
   */
  private buildWatchGlobs(): string[] {
    return this.supportedExtensions.map((ext) => `${this.projectPath}/**/*${ext}`);
  }

  /** Start watching the project directory */
  async start(): Promise<void> {
    if (this.watcher) {
      log.warn('Watcher already running', { projectPath: this.projectPath });
      return;
    }

    const chokidar = (await import('chokidar')).default;

    // P0-1: Use glob patterns to only watch supported file types
    const globs = this.buildWatchGlobs();

    this.watcher = chokidar.watch(globs, {
      ignored: IGNORED_PATTERNS,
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
    log.info('Started file watcher (glob mode)', {
      projectPath: this.projectPath,
      extensions: this.supportedExtensions,
      globCount: globs.length,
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

  /** Transition to degraded state: close watcher, mark unavailable */
  private degrade(reason: string): void {
    this._status = 'degraded';
    this.degradedReason = reason;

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

    this.indexQueue.clear();
    this.deleteQueue.clear();
    this.errorTimestamps = [];
    this.errorLogState.clear();
  }

  /** Check if a file extension is supported */
  private isSupportedFile(filePath: string): boolean {
    const ext = filePath.substring(filePath.lastIndexOf('.'));
    return this.supportedExtensions.includes(ext.toLowerCase());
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
