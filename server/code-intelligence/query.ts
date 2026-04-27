import fs from 'fs';
import path from 'path';

import { generateSkeleton } from '@server/code-intelligence/skeleton';
import { createLogger } from '@server/utils/logger';

import type { SkeletonOptions } from '@server/code-intelligence/skeleton';
import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type {
  CallerInfo,
  CiProject,
  DefinitionInfo,
  IndexStatus,
  QueryResult,
  SymbolOutline,
} from '@server/code-intelligence/types';
import type { WatcherStatus } from '@server/code-intelligence/watcher';

const log = createLogger(import.meta.url);

export type WatcherStatusFn = (projectPath: string) => {
  status: WatcherStatus;
  reason: string | null;
};

export type IndexingProgressFn = (
  projectPath: string
) => { indexed: number; discovered: number; done: boolean } | null;

export class QueryEngine {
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
  private checkFileFreshness(project: CiProject, relPath: string): IndexStatus {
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
  private checkWatcherDegraded(projectPath: string): QueryResult<never> | null {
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
   * P2-4: Build a hint string with indexing progress if available.
   * Returns null if no progress info or indexing is complete.
   */
  private buildProgressHint(projectPath: string): string | null {
    if (!this.getIndexingProgress) return null;
    const progress = this.getIndexingProgress(projectPath);
    if (!progress || progress.done) return null;

    const pct =
      progress.discovered > 0 ? Math.round((progress.indexed / progress.discovered) * 100) : 0;
    return `Indexing in progress: ${progress.indexed}/${progress.discovered} files (${pct}%). Results will be available shortly.`;
  }

  /** Get file outline (Layer 1) */
  getOutline(
    projectPath: string,
    filePath: string,
    includePrivate = false
  ): QueryResult<SymbolOutline[]> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint:
            progressHint ??
            `Project not indexed: ${projectPath}. Code intelligence will index it on the next file change.`,
        };
      }

      const symbols = this.store.getFileOutline(project.id, filePath);
      if (symbols.length === 0) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint:
            progressHint ?? `No symbols found for ${filePath}. The file may not be indexed yet.`,
        };
      }

      const filtered = includePrivate ? symbols : symbols.filter((s) => s.exported || s.parentName);

      const status = this.checkFileFreshness(project, filePath);
      return {
        status,
        data: filtered,
        ...(status === 'stale'
          ? { hint: `Index for ${filePath} may be outdated. Re-indexing in background.` }
          : {}),
      };
    } catch (err) {
      log.error('Query error: getOutline', { projectPath, filePath, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Read tool to view the file.`,
      };
    }
  }

  /** Find references to a symbol (Layer 2) */
  getReferences(
    projectPath: string,
    symbolName: string,
    kind?: string,
    limit = 20
  ): QueryResult<CallerInfo[]> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint: progressHint ?? `Project not indexed: ${projectPath}`,
        };
      }

      const refs = this.store.getCallers(project.id, symbolName, kind, limit);
      return { status: 'fresh', data: refs };
    } catch (err) {
      log.error('Query error: getReferences', { projectPath, symbolName, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Grep tool to search for references.`,
      };
    }
  }

  /** Get file dependencies (Layer 2) */
  getDependencies(
    projectPath: string,
    filePath: string,
    direction: 'imports' | 'imported_by' | 'both',
    depth = 1
  ): QueryResult<{ imports?: string[]; importedBy?: string[] }> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint: progressHint ?? `Project not indexed: ${projectPath}`,
        };
      }

      const result: { imports?: string[]; importedBy?: string[] } = {};
      if (direction === 'imports' || direction === 'both') {
        result.imports =
          depth > 1
            ? this.store.getFileDepsRecursive(project.id, filePath, 'imports', depth)
            : this.store.getFileDeps(project.id, filePath, 'imports');
      }
      if (direction === 'imported_by' || direction === 'both') {
        result.importedBy =
          depth > 1
            ? this.store.getFileDepsRecursive(project.id, filePath, 'imported_by', depth)
            : this.store.getFileDeps(project.id, filePath, 'imported_by');
      }

      const status = this.checkFileFreshness(project, filePath);
      return {
        status,
        data: result,
        ...(status === 'stale'
          ? { hint: `Index for ${filePath} may be outdated. Re-indexing in background.` }
          : {}),
      };
    } catch (err) {
      log.error('Query error: getDependencies', { projectPath, filePath, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Grep tool to search for imports.`,
      };
    }
  }

  /** Search symbols (cross-layer) */
  searchSymbols(
    projectPath: string,
    query: string,
    kind?: string,
    exportedOnly = false,
    limit = 20
  ): QueryResult<DefinitionInfo[]> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint: progressHint ?? `Project not indexed: ${projectPath}`,
        };
      }

      const results = this.store.searchSymbols(project.id, query, kind, exportedOnly, limit);
      return { status: 'fresh', data: results };
    } catch (err) {
      log.error('Query error: searchSymbols', { projectPath, query, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Grep tool to search for symbols.`,
      };
    }
  }

  /** Get project skeleton (Layer 0) */
  getSkeleton(
    projectPath: string,
    options?: SkeletonOptions
  ): QueryResult<{ content: string; tokenCount: number }> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint:
            progressHint ??
            `Project not indexed: ${projectPath}. Code intelligence will index it on the next file change.`,
        };
      }

      const result = generateSkeleton(this.store, project.id, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      log.error('Query error: getSkeleton', { projectPath, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Glob tool to explore the project structure.`,
      };
    }
  }

  /** Get definition for a symbol */
  getDefinition(projectPath: string, symbolName: string): QueryResult<DefinitionInfo[]> {
    try {
      const degraded = this.checkWatcherDegraded(projectPath);
      if (degraded) return degraded;

      const project = this.store.getProject(projectPath);
      if (!project) {
        const progressHint = this.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint: progressHint ?? `Project not indexed: ${projectPath}`,
        };
      }

      const defs = this.store.getDefinition(project.id, symbolName);
      return { status: 'fresh', data: defs };
    } catch (err) {
      log.error('Query error: getDefinition', { projectPath, symbolName, err });
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Grep tool to find definitions.`,
      };
    }
  }
}
