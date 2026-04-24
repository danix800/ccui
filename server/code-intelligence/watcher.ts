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
];

/** Debounce interval (ms) */
const DEBOUNCE_MS = 500;

export class CodeIntelligenceWatcher {
  private watcher: FSWatcher | null = null;
  private indexQueue = new Set<string>();
  private deleteQueue = new Set<string>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;

  constructor(
    private indexer: Indexer,
    private projectPath: string,
    private supportedExtensions: string[]
  ) {}

  /** Start watching the project directory */
  async start(): Promise<void> {
    if (this.watcher) {
      log.warn('Watcher already running', { projectPath: this.projectPath });
      return;
    }

    const chokidar = (await import('chokidar')).default;

    this.watcher = chokidar.watch(this.projectPath, {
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
      .on('add', (filePath) => this.enqueueIndex(filePath))
      .on('change', (filePath) => this.enqueueIndex(filePath))
      .on('unlink', (filePath) => this.enqueueDelete(filePath))
      .on('ready', () => {
        log.info('Watcher ready (initial scan complete)', {
          projectPath: this.projectPath,
        });
      })
      .on('error', (error) => {
        log.error('Watcher error', { projectPath: this.projectPath, err: error });
      });

    log.info('Started file watcher', { projectPath: this.projectPath });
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
    log.info('Stopped file watcher', { projectPath: this.projectPath });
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
          log.debug('Batch indexed files', {
            count: indexed,
            total: indexPaths.length,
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

      // If more items accumulated during flush, flush again
      if (this.indexQueue.size > 0 || this.deleteQueue.size > 0) {
        this.scheduleFlush();
      }
    }
  }
}
