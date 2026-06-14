import fs from 'node:fs';
import path from 'path';

import ignore, { type Ignore } from 'ignore';

import { createLogger } from '@server/utils/logger';

import type { Indexer } from '@server/code-intelligence/indexer';

const log = createLogger(import.meta.url);

/**
 * Directory names to ignore during file watching.
 */
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.claude-code-ui',
  '.worktrees',
  '.subs',
  '__pycache__',
  '.next',
  '.nuxt',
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

/** Max files to process per flush batch (prevents event loop blocking) */
const FLUSH_BATCH_SIZE = 100;

/** Error threshold: max errors within the time window before auto-stopping */
const ERROR_THRESHOLD = 5;
/** Time window (ms) for error counting */
const ERROR_WINDOW_MS = 10_000;

/** Default max files to watch per project */
const DEFAULT_MAX_WATCH_FILES = 16_000;

/** Error log rate limit — minimum interval (ms) between logs per error code */
const ERROR_LOG_INTERVAL_MS = 60_000;
/** Max unique error log entries per minute across all codes */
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
  FLUSH_BATCH_SIZE,
};

export type WatcherStatus = 'idle' | 'running' | 'degraded';

export interface WatcherOptions {
  /** Max files to watch per project (default 16000). 0 = unlimited. */
  maxWatchFiles?: number;
}

/**
 * File watcher for code intelligence indexing.
 *
 * Uses `fs.watch({ recursive: true })` which on macOS leverages FSEvents (zero fd
 * consumption) and on Linux/Node 20+ uses a JS-based recursive watcher.
 * This replaces chokidar v5 which opened one kqueue fd per file on macOS, causing
 * EMFILE errors on large projects (see paulmillr/chokidar#1385).
 *
 * Architecture:
 * 1. Initial scan: readdirp-based traversal (no persistent watchers)
 * 2. Live watching: fs.watch({ recursive: true }) — 0 fd on macOS
 * 3. Event filtering: applied on incoming events before queuing
 */
export class CodeIntelligenceWatcher {
  private fsWatcher: fs.FSWatcher | null = null;
  private indexQueue = new Set<string>();
  private deleteQueue = new Set<string>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;

  // Error tracking for degradation
  private errorTimestamps: number[] = [];
  private _status: WatcherStatus = 'idle';
  private degradedReason: string | null = null;

  // File count tracking
  private watchedFileCount = 0;
  private readonly maxWatchFiles: number;
  private readonly supportedExtensionsSet: Set<string>;
  private initialScanComplete = false;

  // Indexing progress tracking
  private indexedFileCount = 0;

  // Whether initial index stats have been logged
  private initialStatsLogged = false;

  // Error log rate limiting
  private errorLogState = new Map<string, { count: number; lastLoggedAt: number }>();
  private errorLogCountThisMinute = 0;
  private errorLogMinuteStart = 0;

  // .ciignore support
  private ciIgnore: Ignore | null = null;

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

  /** Get indexing progress. Returns null if not in initial scan. */
  get indexingProgress(): { indexed: number; discovered: number; done: boolean } | null {
    if (this._status !== 'running') return null;
    return {
      indexed: this.indexedFileCount,
      discovered: this.watchedFileCount,
      done: this.initialScanComplete,
    };
  }

  /** Start watching the project directory */
  async start(): Promise<void> {
    if (this.fsWatcher) {
      log.warn('Watcher already running', { projectPath: this.projectPath });
      return;
    }

    const startedAt = Date.now();

    this._status = 'running';
    this.degradedReason = null;

    // Load .ciignore before scanning
    this.loadCiIgnore();

    log.info('Starting file watcher', {
      projectPath: this.projectPath,
      extensions: this.supportedExtensions,
    });

    // Phase 1: Initial scan via readdirp (no persistent fds)
    await this.initialScan();

    // Phase 2: Set up live watcher via fs.watch recursive
    // On macOS this uses FSEvents (0 fd), on Linux Node 20+ uses JS recursive watcher
    if (this.degradedReason) return; // scan failed

    try {
      this.fsWatcher = fs.watch(this.projectPath, { recursive: true, persistent: true });

      this.fsWatcher.on('change', (eventType, filename) => {
        if (!filename) return;
        const filePath = path.join(this.projectPath, filename.toString());
        this.handleFsEvent(eventType, filePath);
      });

      this.fsWatcher.on('error', (error: Error & { code?: string }) => {
        this.handleWatcherError(error);
      });

      log.info('Live watcher active (fs.watch recursive)', {
        projectPath: this.projectPath,
        totalStartMs: Date.now() - startedAt,
      });
    } catch (err) {
      // fs.watch recursive not supported (old Node on Linux) — degrade gracefully
      const error = err as Error & { code?: string };
      if (error.code === 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') {
        log.warn('fs.watch recursive not available — running without live watcher', {
          projectPath: this.projectPath,
        });
        // Don't degrade — initial scan already indexed everything, just no live updates
      } else {
        log.error('Failed to start live watcher', { projectPath: this.projectPath, err });
        this.degrade(`Live watcher failed: ${error.code || error.message}`);
      }
    }
  }

  /** Stop watching */
  async stop(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.fsWatcher) {
      this.fsWatcher.close();
      this.fsWatcher = null;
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
   * Handle fs.watch events.
   * fs.watch({ recursive: true }) emits (eventType, filename) where filename
   * is relative to the watched root. We filter and queue relevant files.
   */
  private handleFsEvent(eventType: string, filePath: string): void {
    // Filter by path segments (ignore events from excluded directories)
    const relativePath = path.relative(this.projectPath, filePath);
    const segments = relativePath.split(path.sep);
    if (segments.some((seg) => IGNORED_DIRS.has(seg))) return;

    // Detect .ciignore changes and reload
    if (path.basename(filePath) === '.ciignore') {
      log.info('Detected .ciignore change, reloading patterns', {
        projectPath: this.projectPath,
      });
      this.loadCiIgnore();
      return;
    }

    // Check .ciignore custom patterns
    if (this.shouldIgnore(relativePath)) return;

    // Filter by file extension and name
    if (!this.isSupportedFile(filePath)) return;

    if (eventType === 'rename') {
      // 'rename' can mean add or delete — check existence
      fs.stat(filePath, (err) => {
        if (err) {
          // File gone — it was a deletion
          this.enqueueDelete(filePath);
        } else {
          // File exists — it was added or renamed into place
          this.enqueueIndex(filePath);
        }
      });
    } else {
      // 'change' — file modified
      this.enqueueIndex(filePath);
    }
  }

  /**
   * Initial scan using readdirp. No persistent watchers — only readdir/stat.
   * This replaces chokidar's ignoreInitial:false behavior.
   */
  private async initialScan(): Promise<void> {
    const scanStart = Date.now();
    let batchCount = 0;
    let cumIndexFilesMs = 0;

    try {
      const { readdirp } = await import('readdirp');
      const exts = this.supportedExtensionsSet;

      const filePaths: string[] = [];
      const stream = readdirp(this.projectPath, {
        fileFilter: (entry) => {
          const basename = entry.basename;
          if (IGNORED_FILES.has(basename)) return false;
          if (IGNORED_PREFIXES.some((prefix) => basename.startsWith(prefix))) return false;
          if (basename.includes('.min.')) return false;
          if (!exts.has(path.extname(basename).toLowerCase())) return false;
          // Apply .ciignore patterns
          if (entry.path && this.shouldIgnore(entry.path)) return false;
          return true;
        },
        directoryFilter: (entry) => {
          if (IGNORED_DIRS.has(entry.basename)) return false;
          // Apply .ciignore patterns to directories
          if (entry.path && this.shouldIgnore(entry.path + '/')) return false;
          return true;
        },
        type: 'files',
      });

      for await (const entry of stream) {
        filePaths.push(entry.fullPath);
        this.watchedFileCount++;

        // Check file count limit
        if (this.maxWatchFiles > 0 && this.watchedFileCount > this.maxWatchFiles) {
          log.warn('File count limit exceeded during initial scan — truncating', {
            projectPath: this.projectPath,
            fileCount: this.watchedFileCount,
            limit: this.maxWatchFiles,
          });
          break;
        }

        // Flush in batches of 500 to avoid holding too many paths in memory
        if (filePaths.length >= 500) {
          const batch = filePaths.splice(0, filePaths.length);
          const batchStart = Date.now();
          const indexed = await this.indexer.indexFiles(this.projectPath, batch);
          const batchMs = Date.now() - batchStart;
          batchCount++;
          cumIndexFilesMs += batchMs;
          if (batchMs > 1000) {
            log.warn('Slow initial-scan batch', {
              projectPath: this.projectPath,
              batchNo: batchCount,
              batchSize: batch.length,
              elapsedMs: batchMs,
              filesSoFar: this.watchedFileCount,
            });
          }
          this.indexedFileCount += indexed;
        }
      }

      // Flush remaining
      if (filePaths.length > 0) {
        const finalStart = Date.now();
        const indexed = await this.indexer.indexFiles(this.projectPath, filePaths);
        cumIndexFilesMs += Date.now() - finalStart;
        batchCount++;
        this.indexedFileCount += indexed;
      }

      this.initialScanComplete = true;
      this.indexer.invalidateSkeleton(this.projectPath);
      log.info('Initial scan complete', {
        projectPath: this.projectPath,
        totalScanMs: Date.now() - scanStart,
        cumIndexFilesMs,
        batchCount,
        totalFiles: this.watchedFileCount,
        indexedFiles: this.indexedFileCount,
      });
    } catch (err) {
      log.error('Initial scan failed', { projectPath: this.projectPath, err });
      this.degrade('Initial scan failed: ' + String(err));
    }
  }

  /**
   * Handle watcher errors with rate-based degradation.
   * Tracks errors within a sliding window. If errors exceed the threshold,
   * auto-closes the watcher and marks status as 'degraded'.
   */
  private handleWatcherError(error: Error & { code?: string }): void {
    const now = Date.now();
    this.errorTimestamps.push(now);

    // Prune timestamps outside the window
    const windowStart = now - ERROR_WINDOW_MS;
    this.errorTimestamps = this.errorTimestamps.filter((t) => t >= windowStart);

    const errorCode = error.code ?? 'UNKNOWN';

    // Rate-limited error logging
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
   * Log watcher errors with rate limiting.
   * Same error code is logged at most once per ERROR_LOG_INTERVAL_MS.
   * Total log entries across all codes capped at ERROR_LOG_MAX_PER_MINUTE per minute.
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

  /** Transition to degraded state */
  private degrade(reason: string): void {
    if (this.fsWatcher) {
      this.fsWatcher.close();
      this.fsWatcher = null;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.errorTimestamps = [];
    this.errorLogState.clear();
    this._status = 'degraded';
    this.degradedReason = reason;
    this.indexQueue.clear();
    this.deleteQueue.clear();
  }

  /** Check if a file extension is supported */
  private isSupportedFile(filePath: string): boolean {
    const basename = path.basename(filePath);
    if (IGNORED_FILES.has(basename)) return false;
    if (IGNORED_PREFIXES.some((prefix) => basename.startsWith(prefix))) return false;
    if (basename.includes('.min.')) return false;
    const ext = path.extname(filePath).toLowerCase();
    return this.supportedExtensionsSet.has(ext);
  }

  /**
   * Load or reload .ciignore patterns from the project root.
   * Patterns are merged with (additive to) the default ignore patterns.
   * If .ciignore does not exist, behavior is unchanged.
   */
  private loadCiIgnore(): void {
    const ciIgnorePath = path.join(this.projectPath, '.ciignore');
    try {
      const content = fs.readFileSync(ciIgnorePath, 'utf-8');
      this.ciIgnore = ignore().add(content);
      log.info('Loaded .ciignore patterns', { projectPath: this.projectPath });
    } catch {
      // File doesn't exist or isn't readable — no custom patterns
      this.ciIgnore = null;
    }
  }

  /**
   * Check if a relative path should be ignored by .ciignore patterns.
   * Default patterns (IGNORED_DIRS, IGNORED_FILES, etc.) are checked separately;
   * this only checks the custom .ciignore patterns.
   */
  shouldIgnore(relativePath: string): boolean {
    if (!this.ciIgnore) return false;
    return this.ciIgnore.ignores(relativePath);
  }

  /** Enqueue a file for indexing */
  private enqueueIndex(filePath: string): void {
    this.deleteQueue.delete(filePath);
    this.indexQueue.add(filePath);
    this.scheduleFlush();
  }

  /** Enqueue a file for deletion */
  private enqueueDelete(filePath: string): void {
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

      // Process index queue in batches to avoid blocking the event loop
      const indexPaths = [...this.indexQueue];
      this.indexQueue.clear();

      if (indexPaths.length > 0) {
        let totalIndexed = 0;
        for (let i = 0; i < indexPaths.length; i += FLUSH_BATCH_SIZE) {
          const batch = indexPaths.slice(i, i + FLUSH_BATCH_SIZE);
          const indexed = await this.indexer.indexFiles(this.projectPath, batch);
          totalIndexed += indexed;

          // Yield to the event loop between batches so other I/O can proceed
          if (i + FLUSH_BATCH_SIZE < indexPaths.length) {
            await new Promise<void>((resolve) => setImmediate(resolve));
          }
        }

        if (totalIndexed > 0) {
          this.indexedFileCount += totalIndexed;
          log.debug('Batch indexed files', {
            count: totalIndexed,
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

      // Log stats once after initial indexing completes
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

/**
 * Create a standalone shouldIgnore function that checks both default
 * patterns (IGNORED_DIRS, IGNORED_FILES, IGNORED_PREFIXES, .min. files)
 * and custom .ciignore patterns from a project root.
 *
 * @param projectPath - Project root directory (reads .ciignore from here)
 * @returns A function that takes a relative file path and returns true if it should be ignored
 */
export function createShouldIgnore(projectPath: string): (filePath: string) => boolean {
  let ciIgnore: Ignore | null = null;

  const ciIgnorePath = path.join(projectPath, '.ciignore');
  try {
    const content = fs.readFileSync(ciIgnorePath, 'utf-8');
    ciIgnore = ignore().add(content);
  } catch {
    // No .ciignore — only default patterns apply
  }

  return function shouldIgnore(filePath: string): boolean {
    // Check default directory patterns
    const segments = filePath.split(path.sep);
    if (segments.some((seg) => IGNORED_DIRS.has(seg))) return true;

    // Check default file patterns
    const basename = path.basename(filePath);
    if (IGNORED_FILES.has(basename)) return true;
    if (IGNORED_PREFIXES.some((prefix) => basename.startsWith(prefix))) return true;
    if (basename.includes('.min.')) return true;

    // Check .ciignore patterns
    if (ciIgnore && ciIgnore.ignores(filePath)) return true;

    return false;
  };
}
