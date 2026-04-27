/**
 * Code Intelligence — Fail-Safe Module
 *
 * Encapsulates all fail-safe checks (freshness, watcher degradation, indexing progress)
 * and wraps query results with appropriate status metadata.
 *
 * Status flow:
 *   fresh       — data is up-to-date
 *   stale       — data exists but may be outdated (file modified after indexing)
 *   unavailable — data cannot be served (watcher degraded, project not indexed)
 */

import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { CiProject, IndexStatus, QueryResult } from '@server/code-intelligence/types';
import type { WatcherStatus } from '@server/code-intelligence/watcher';

const log = createLogger(import.meta.url);

// ── External function signatures ──────────────────────────────────────────────

export type WatcherStatusFn = (projectPath: string) => {
  status: WatcherStatus;
  reason: string | null;
};

export type IndexingProgressFn = (
  projectPath: string
) => { indexed: number; discovered: number; done: boolean } | null;

// ── FailSafeWrapper ───────────────────────────────────────────────────────────

export class FailSafeWrapper {
  private store: CodeIntelligenceStore;
  private getWatcherStatus: WatcherStatusFn | null;
  private getIndexingProgress: IndexingProgressFn | null;

  constructor(
    store: CodeIntelligenceStore,
    getWatcherStatus?: WatcherStatusFn,
    getIndexingProgress?: IndexingProgressFn
  ) {
    this.store = store;
    this.getWatcherStatus = getWatcherStatus ?? null;
    this.getIndexingProgress = getIndexingProgress ?? null;
  }

  /**
   * Check if a specific file is stale (disk mtime > indexed_at).
   * Returns 'stale' if the file was modified after indexing, 'fresh' otherwise.
   */
  checkFileFreshness(project: CiProject, relPath: string): IndexStatus {
    const indexedAt = this.store.getFileIndexedAt(project.id, relPath);
    if (!indexedAt) return 'fresh'; // not indexed yet — don't mark stale, just fresh from query
    try {
      const absPath = path.join(project.path, relPath);
      const stat = fs.statSync(absPath);
      const indexedTime = new Date(indexedAt + 'Z').getTime(); // SQLite datetime is UTC
      if (stat.mtimeMs > indexedTime) {
        return 'stale';
      }
    } catch {
      // File may have been deleted — still return what we have
    }
    return 'fresh';
  }

  /**
   * Check if the watcher for a project is degraded.
   * Returns an 'unavailable' QueryResult if so, otherwise null.
   */
  checkWatcherDegraded(projectPath: string): QueryResult<never> | null {
    if (!this.getWatcherStatus) return null;
    const ws = this.getWatcherStatus(projectPath);
    if (ws.status === 'degraded') {
      return {
        status: 'unavailable',
        hint: `Watcher degraded for ${projectPath}: ${ws.reason ?? 'unknown reason'}. Existing index data may be stale.`,
      };
    }
    return null;
  }

  /**
   * Check if a project is indexed.
   * Returns the CiProject if found, or an 'unavailable' QueryResult with progress hint.
   */
  checkProjectIndexed(projectPath: string): CiProject | QueryResult<never> {
    const project = this.store.getProject(projectPath);
    if (project) return project;

    const progressHint = this.buildProgressHint(projectPath);
    return {
      status: 'unavailable',
      hint:
        progressHint ??
        `Project not indexed: ${projectPath}. Code intelligence will index it on the next file change.`,
    };
  }

  /**
   * Build a hint string with indexing progress if available.
   * Returns null if no progress info or indexing is complete.
   */
  buildProgressHint(projectPath: string): string | null {
    if (!this.getIndexingProgress) return null;
    const progress = this.getIndexingProgress(projectPath);
    if (!progress || progress.done) return null;

    const pct =
      progress.discovered > 0 ? Math.round((progress.indexed / progress.discovered) * 100) : 0;
    return `Indexing in progress: ${progress.indexed}/${progress.discovered} files (${pct}%). Results will be available shortly.`;
  }

  /**
   * Build a stale hint for a file.
   */
  buildStaleHint(filePath: string): string {
    return `Index for ${filePath} may be outdated. Re-indexing in background.`;
  }

  /**
   * Wrap a query result with freshness status for a specific file.
   * Attaches stale hint if the file has been modified since indexing.
   */
  wrapWithFreshness<T>(project: CiProject, filePath: string, data: T): QueryResult<T> {
    const status = this.checkFileFreshness(project, filePath);
    return {
      status,
      data,
      ...(status === 'stale' ? { hint: this.buildStaleHint(filePath) } : {}),
    };
  }

  /**
   * Run standard pre-query checks (watcher degraded + project indexed).
   * Returns a CiProject on success, or an unavailable QueryResult on failure.
   */
  preQueryCheck(projectPath: string): CiProject | QueryResult<never> {
    const degraded = this.checkWatcherDegraded(projectPath);
    if (degraded) return degraded;

    return this.checkProjectIndexed(projectPath);
  }

  /**
   * Type guard: checks if the result of preQueryCheck is a QueryResult (failure).
   */
  isFailure<T>(result: CiProject | QueryResult<T>): result is QueryResult<T> {
    return 'status' in result && !('id' in result);
  }

  /**
   * Log a query error and return an unavailable result with a fallback hint.
   */
  handleQueryError(
    method: string,
    context: Record<string, unknown>,
    fallbackHint: string
  ): QueryResult<never> {
    log.error(`Query error: ${method}`, context);
    return {
      status: 'unavailable',
      hint: fallbackHint,
    };
  }
}
