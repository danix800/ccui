import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import {
  type PathAlias,
  parseTsconfigPaths,
  resolveAliasImport,
  getPythonImportCandidates,
} from '@server/code-intelligence/resolve-alias';
import { createLogger } from '@server/utils/logger';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type { ParserRegistry } from '@server/code-intelligence/parsers/registry';
import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';
import type { WorkerPool } from '@server/code-intelligence/worker-pool';
import type { Tree } from 'web-tree-sitter';

const log = createLogger(import.meta.url);

/**
 * Bump this whenever the dep-resolution logic changes so that existing
 * indexed files get their hashes reset and are re-indexed automatically.
 */
export const INDEXER_VERSION = '7';

/** Intermediate result from phase-1 parsing */
interface ParsedFile {
  relPath: string;
  fileId: number;
  references: ExtractedReference[];
  imports: ExtractedImport[];
  parser: LanguageParser;
}

export class Indexer {
  /** Cache of tsconfig path aliases per project root */
  private aliasCache = new Map<string, PathAlias[]>();

  /** Optional worker pool for parallel parsing */
  private workerPool: WorkerPool | null = null;

  constructor(
    private store: CodeIntelligenceStore,
    private registry: ParserRegistry
  ) {}

  /** Set an optional worker pool for parallel parsing in Phase 1 */
  setWorkerPool(pool: WorkerPool): void {
    this.workerPool = pool;
  }

  /** Get (or cache) tsconfig path aliases for a project */
  private getAliases(projectPath: string): PathAlias[] {
    let aliases = this.aliasCache.get(projectPath);
    if (aliases === undefined) {
      aliases = parseTsconfigPaths(projectPath);
      this.aliasCache.set(projectPath, aliases);
    }
    return aliases;
  }

  /**
   * Index a batch of files for a project.
   *
   * Uses two-phase indexing so that cross-file symbol references resolve
   * correctly regardless of file ordering:
   *   Phase 1 — parse all files, store symbols (populates the symbol table)
   *   Phase 2 — store references and file deps (can now look up any symbol)
   */
  async indexFiles(projectPath: string, filePaths: string[]): Promise<number> {
    const indexStart = Date.now();
    const batchSize = filePaths.length;

    const project = this.store.ensureProject(projectPath);
    const parsed: ParsedFile[] = [];

    // Load tsconfig path aliases once per indexing batch
    const aliases = this.getAliases(projectPath);

    // ── Phase 1: parse files, store symbols ──────────────────────────────
    // Pre-read files and check staleness (main thread — requires store access)
    const filesToParse: Array<{
      absPath: string;
      relPath: string;
      content: string;
      hash: string;
      parser: LanguageParser;
      currentMtimeMs: number;
    }> = [];

    for (const absPath of filePaths) {
      try {
        const relPath = path.relative(projectPath, absPath);

        const parser = this.registry.getParserForFile(absPath);
        if (!parser) continue;

        // mtime pre-check: skip file read + hash if mtime unchanged
        let stat: fs.Stats;
        try {
          stat = fs.statSync(absPath);
        } catch {
          log.debug('Skipping unreadable file (stat failed)', { path: relPath });
          continue;
        }
        const currentMtimeMs = stat.mtimeMs;
        const storedMtimeMs = this.store.getFileMtime(project.id, relPath);
        if (storedMtimeMs !== null && currentMtimeMs === storedMtimeMs) {
          continue; // mtime unchanged — skip entirely
        }

        let content: string;
        try {
          content = fs.readFileSync(absPath, 'utf-8');
        } catch {
          log.debug('Skipping unreadable file', { path: relPath });
          continue;
        }

        if (!content || content.length > 500_000) {
          log.debug('Skipping file (empty or too large)', {
            path: relPath,
            size: content?.length ?? 0,
          });
          continue;
        }

        const hash = crypto.createHash('sha256').update(content).digest('hex');
        if (!this.store.isStale(project.id, relPath, hash)) {
          // Hash unchanged despite mtime change — update stored mtime and skip
          this.store.upsertFile(project.id, relPath, parser.languageId, hash, currentMtimeMs);
          continue;
        }

        // Content-addressable symbol cache: skip symbol extraction if hash seen before
        const cachedSymbols = this.store.getSymbolCache(hash);
        if (cachedSymbols) {
          const symbols = JSON.parse(cachedSymbols.symbolsJson) as ExtractedSymbol[];
          const file = this.store.upsertFile(
            project.id,
            relPath,
            parser.languageId,
            hash,
            currentMtimeMs
          );
          this.store.upsertFileSymbols(file.id, symbols);

          // Still need to parse for references/imports (they depend on file position)
          let tree: Tree | null;
          try {
            tree = await this.registry.parse(content, parser);
          } catch {
            continue;
          }
          if (!tree) continue;

          try {
            const references = parser.extractReferences(tree, content);
            const imports = parser.extractImports(tree, content);
            parsed.push({ relPath, fileId: file.id, references, imports, parser });
          } finally {
            tree.delete();
          }
          continue;
        }

        filesToParse.push({ absPath, relPath, content, hash, parser, currentMtimeMs });
      } catch (err) {
        const relPath = path.relative(projectPath, absPath);
        log.error('Error reading file for indexing', { path: relPath, err });
      }
    }

    // Dispatch parsing — worker pool (parallel) or sequential fallback
    if (this.workerPool?.isInitialized && filesToParse.length > 0) {
      const results = await this.workerPool.parseFiles(
        filesToParse.map((f) => ({ filePath: f.absPath, content: f.content }))
      );

      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        const fileInfo = filesToParse[i];

        if (!result.success) {
          log.error('Worker parse error', { path: fileInfo.relPath, error: result.error });
          continue;
        }

        try {
          const file = this.store.upsertFile(
            project.id,
            fileInfo.relPath,
            result.languageId ?? fileInfo.parser.languageId,
            fileInfo.hash,
            fileInfo.currentMtimeMs
          );
          this.store.upsertFileSymbols(file.id, result.symbols ?? []);

          // Write to content-addressable symbol cache for cross-project reuse
          if (result.symbols && result.symbols.length > 0) {
            this.store.setSymbolCache(
              fileInfo.hash,
              JSON.stringify(result.symbols),
              fileInfo.parser.languageId,
              INDEXER_VERSION
            );
          }

          parsed.push({
            relPath: fileInfo.relPath,
            fileId: file.id,
            references: result.references ?? [],
            imports: result.imports ?? [],
            parser: fileInfo.parser,
          });

          log.debug('Indexed file (worker)', {
            path: fileInfo.relPath,
            symbols: result.symbols?.length ?? 0,
            refs: result.references?.length ?? 0,
            imports: result.imports?.length ?? 0,
          });
        } catch (err) {
          log.error('Error storing worker results', { path: fileInfo.relPath, err });
        }
      }
    } else {
      // Sequential fallback (no worker pool or pool not initialized)
      for (const fileInfo of filesToParse) {
        try {
          let tree: Tree | null;
          try {
            tree = await this.registry.parse(fileInfo.content, fileInfo.parser);
          } catch (err) {
            log.error('Error parsing file', { path: fileInfo.relPath, err });
            continue;
          }
          if (!tree) {
            log.warn('Failed to parse file', { path: fileInfo.relPath });
            continue;
          }

          try {
            const symbols = fileInfo.parser.extractSymbols(tree, fileInfo.content);
            const references = fileInfo.parser.extractReferences(tree, fileInfo.content);
            const imports = fileInfo.parser.extractImports(tree, fileInfo.content);

            // Write to content-addressable symbol cache for cross-project reuse
            this.store.setSymbolCache(
              fileInfo.hash,
              JSON.stringify(symbols),
              fileInfo.parser.languageId,
              INDEXER_VERSION
            );

            const file = this.store.upsertFile(
              project.id,
              fileInfo.relPath,
              fileInfo.parser.languageId,
              fileInfo.hash,
              fileInfo.currentMtimeMs
            );
            this.store.upsertFileSymbols(file.id, symbols);

            parsed.push({
              relPath: fileInfo.relPath,
              fileId: file.id,
              references,
              imports,
              parser: fileInfo.parser,
            });

            log.debug('Indexed file', {
              path: fileInfo.relPath,
              symbols: symbols.length,
              refs: references.length,
              imports: imports.length,
            });
          } finally {
            tree.delete();
          }
        } catch (err) {
          log.error('Error indexing file', { path: fileInfo.relPath, err });
        }
      }
    }

    // ── Phase 2: store import specs, references, and file deps ────────────
    // Order matters: import specs must be stored BEFORE references, because
    // upsertReferences uses import specs for qualifier disambiguation.
    for (const pf of parsed) {
      try {
        // 2a. Resolve import paths
        const resolvedImports: ExtractedImport[] = [];

        for (const imp of pf.imports) {
          const dir = path.dirname(pf.relPath);

          if (imp.isRelative) {
            const resolved = pf.parser.resolveImportPath
              ? pf.parser.resolveImportPath(imp.source, dir)
              : path.normalize(path.join(dir, imp.source));
            resolvedImports.push({ ...imp, source: resolved, isRelative: true });
          } else if (pf.parser.languageId === 'python') {
            const candidates = getPythonImportCandidates(imp.source, dir);
            for (const candidate of candidates) {
              resolvedImports.push({ ...imp, source: candidate, isRelative: true });
            }
          } else {
            const resolved = resolveAliasImport(imp.source, aliases);
            if (resolved) {
              resolvedImports.push({ ...imp, source: resolved, isRelative: true });
            }
          }
        }

        // 2b. Store file deps (import edges between files)
        this.store.upsertFileDeps(pf.fileId, resolvedImports, project.id);

        // 2c. Store import specifiers (for qualifier disambiguation + default export chain)
        const importSpecs: Array<{
          localName: string;
          originalName?: string;
          isDefault: boolean;
          line: number;
          toFileId: number | null;
        }> = [];

        for (const imp of resolvedImports) {
          if (!imp.specifiers || imp.specifiers.length === 0) continue;
          const toFileId = this.store.resolveFileId(project.id, imp.source);
          for (const spec of imp.specifiers) {
            importSpecs.push({
              localName: spec.localName,
              originalName: spec.originalName,
              isDefault: spec.isDefault,
              line: spec.line,
              toFileId,
            });
          }
        }

        if (importSpecs.length > 0) {
          this.store.upsertImportSpecs(pf.fileId, importSpecs);
        }

        // 2d. Store references (last — depends on import specs for disambiguation)
        this.store.upsertReferences(pf.fileId, pf.references);
      } catch (err) {
        log.error('Error storing references/deps', { path: pf.relPath, err });
      }
    }

    // Slow-batch warning — a single batch crossing 3s usually means a runaway
    // file or a stuck parser; surface enough context to identify the suspect.
    const elapsed = Date.now() - indexStart;
    if (elapsed > 3000) {
      log.warn('Slow indexFiles batch', {
        projectPath,
        batchSize,
        filesToParseSize: filesToParse.length,
        parsedSize: parsed.length,
        elapsedMs: elapsed,
        msPerFile: Math.round(elapsed / Math.max(batchSize, 1)),
        firstFile: filePaths[0],
        lastFile: filePaths[filePaths.length - 1],
      });
    }

    return parsed.length;
  }

  /** Remove a file from the index */
  deleteFile(projectPath: string, filePath: string): void {
    const project = this.store.getProject(projectPath);
    if (!project) return;

    const relPath = path.relative(projectPath, filePath);
    this.store.deleteFile(project.id, relPath);
    log.debug('Deleted file from index', { path: relPath });
  }

  /** Invalidate the skeleton cache for a project */
  invalidateSkeleton(projectPath: string): void {
    const project = this.store.getProject(projectPath);
    if (project) {
      this.store.invalidateSkeletonCache(project.id);
    }
  }
}
