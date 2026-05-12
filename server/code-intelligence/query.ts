import { buildCallGraph } from '@server/code-intelligence/analysis/callgraph';
import { detectChanges } from '@server/code-intelligence/analysis/detect-changes';
import { analyzeImpact } from '@server/code-intelligence/analysis/impact';
import { planRename } from '@server/code-intelligence/analysis/rename';
import { FailSafeWrapper } from '@server/code-intelligence/fail-safe';
import { generateSkeleton } from '@server/code-intelligence/skeleton';

import type { CallGraphOptions } from '@server/code-intelligence/analysis/callgraph';
import type { DetectChangesOptions } from '@server/code-intelligence/analysis/detect-changes';
import type { ImpactOptions } from '@server/code-intelligence/analysis/impact';
import type { RenameOptions } from '@server/code-intelligence/analysis/rename';
import type { IndexingProgressFn, WatcherStatusFn } from '@server/code-intelligence/fail-safe';
import type { SkeletonOptions } from '@server/code-intelligence/skeleton';
import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type {
  CallerInfo,
  CallGraphResult,
  DefinitionInfo,
  DetectChangesResult,
  ImpactResult,
  QueryResult,
  RenameResult,
  SymbolOutline,
} from '@server/code-intelligence/types';

export type { WatcherStatusFn, IndexingProgressFn };

export class QueryEngine {
  private store: CodeIntelligenceStore;
  private failSafe: FailSafeWrapper;

  constructor(
    store: CodeIntelligenceStore,
    getWatcherStatus?: WatcherStatusFn,
    getIndexingProgress?: IndexingProgressFn
  ) {
    this.store = store;
    this.failSafe = new FailSafeWrapper(store, getWatcherStatus, getIndexingProgress);
  }

  /** Get file outline (Layer 1) */
  getOutline(
    projectPath: string,
    filePath: string,
    includePrivate = false
  ): QueryResult<SymbolOutline[]> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const symbols = this.store.getFileOutline(project.id, filePath);
      if (symbols.length === 0) {
        const progressHint = this.failSafe.buildProgressHint(projectPath);
        return {
          status: 'unavailable',
          hint:
            progressHint ?? `No symbols found for ${filePath}. The file may not be indexed yet.`,
        };
      }

      const filtered = includePrivate ? symbols : symbols.filter((s) => s.exported || s.parentName);

      return this.failSafe.wrapWithFreshness(project, filePath, filtered);
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getOutline',
        { projectPath, filePath, err },
        'Code intelligence index unavailable. Use Read tool to view the file.'
      );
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
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const refs = this.store.getCallers(project.id, symbolName, kind, limit);
      return { status: 'fresh', data: refs };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getReferences',
        { projectPath, symbolName, err },
        'Code intelligence index unavailable. Use Grep tool to search for references.'
      );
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
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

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

      return this.failSafe.wrapWithFreshness(project, filePath, result);
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getDependencies',
        { projectPath, filePath, err },
        'Code intelligence index unavailable. Use Grep tool to search for imports.'
      );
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
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const results = this.store.searchSymbols(project.id, query, kind, exportedOnly, limit);
      return { status: 'fresh', data: results };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'searchSymbols',
        { projectPath, query, err },
        'Code intelligence index unavailable. Use Grep tool to search for symbols.'
      );
    }
  }

  /** Get project skeleton (Layer 0) */
  getSkeleton(
    projectPath: string,
    options?: SkeletonOptions
  ): QueryResult<{ content: string; tokenCount: number }> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = generateSkeleton(this.store, project.id, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getSkeleton',
        { projectPath, err },
        'Code intelligence index unavailable. Use Glob tool to explore the project structure.'
      );
    }
  }

  /** Get definition for a symbol */
  getDefinition(projectPath: string, symbolName: string): QueryResult<DefinitionInfo[]> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const defs = this.store.getDefinition(project.id, symbolName);
      return { status: 'fresh', data: defs };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getDefinition',
        { projectPath, symbolName, err },
        'Code intelligence index unavailable. Use Grep tool to find definitions.'
      );
    }
  }

  /** Impact / blast radius analysis */
  getImpact(
    projectPath: string,
    symbolName: string,
    options: ImpactOptions
  ): QueryResult<ImpactResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = analyzeImpact(this.store, project.id, symbolName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getImpact',
        { projectPath, symbolName, err },
        'Impact analysis unavailable. Use code_refs to find direct references.'
      );
    }
  }

  /** Detect changed symbols from git diff */
  getDetectChanges(
    projectPath: string,
    options: DetectChangesOptions
  ): QueryResult<DetectChangesResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = detectChanges(this.store, project.id, projectPath, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getDetectChanges',
        { projectPath, err },
        'Detect changes unavailable. Use git diff and Grep tools as alternatives.'
      );
    }
  }

  /** Call graph traversal */
  getCallGraph(
    projectPath: string,
    symbolName: string,
    options: CallGraphOptions
  ): QueryResult<CallGraphResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = buildCallGraph(this.store, project.id, symbolName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getCallGraph',
        { projectPath, symbolName, err },
        'Call graph unavailable. Use code_refs to find direct callers.'
      );
    }
  }

  /** Coordinated rename with conflict detection */
  getRename(
    projectPath: string,
    symbolName: string,
    newName: string,
    options: RenameOptions
  ): QueryResult<RenameResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = planRename(this.store, project.id, projectPath, symbolName, newName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return this.failSafe.handleQueryError(
        'getRename',
        { projectPath, symbolName, err },
        `Rename failed: ${message}`
      );
    }
  }
}
