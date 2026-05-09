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
import type { Tree } from 'web-tree-sitter';

const log = createLogger(import.meta.url);

/**
 * Bump this whenever the dep-resolution logic changes so that existing
 * indexed files get their hashes reset and are re-indexed automatically.
 */
export const INDEXER_VERSION = '3';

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

  constructor(
    private store: CodeIntelligenceStore,
    private registry: ParserRegistry
  ) {}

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
    const project = this.store.ensureProject(projectPath);
    const parsed: ParsedFile[] = [];

    // Load tsconfig path aliases once per indexing batch
    const aliases = this.getAliases(projectPath);

    // ── Phase 1: parse files, store symbols ──────────────────────────────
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

        let tree: Tree | null;
        try {
          tree = await this.registry.parse(content, parser);
        } catch (err) {
          log.error('Error parsing file', { path: relPath, err });
          continue;
        }
        if (!tree) {
          log.warn('Failed to parse file', { path: relPath });
          continue;
        }

        try {
          const symbols = parser.extractSymbols(tree, content);
          const references = parser.extractReferences(tree, content);
          const imports = parser.extractImports(tree, content);

          // Write to content-addressable symbol cache for cross-project reuse
          this.store.setSymbolCache(
            hash,
            JSON.stringify(symbols),
            parser.languageId,
            INDEXER_VERSION
          );

          const file = this.store.upsertFile(
            project.id,
            relPath,
            parser.languageId,
            hash,
            currentMtimeMs
          );
          this.store.upsertFileSymbols(file.id, symbols);

          parsed.push({
            relPath,
            fileId: file.id,
            references,
            imports,
            parser,
          });

          log.debug('Indexed file', {
            path: relPath,
            symbols: symbols.length,
            refs: references.length,
            imports: imports.length,
          });
        } finally {
          tree.delete();
        }
      } catch (err) {
        const relPath = path.relative(projectPath, absPath);
        log.error('Error indexing file', { path: relPath, err });
      }
    }

    // ── Phase 2: store references and file deps ──────────────────────────
    // All symbols from this batch are now in the DB, so cross-file lookups work.
    for (const pf of parsed) {
      try {
        this.store.upsertReferences(pf.fileId, pf.references);

        const resolvedImports: ExtractedImport[] = [];

        for (const imp of pf.imports) {
          const dir = path.dirname(pf.relPath);

          if (imp.isRelative) {
            // Standard relative import (./ or ../)
            const resolved = pf.parser.resolveImportPath
              ? pf.parser.resolveImportPath(imp.source, dir)
              : path.normalize(path.join(dir, imp.source));
            resolvedImports.push({ source: resolved, isRelative: true });
          } else if (pf.parser.languageId === 'python') {
            // Python absolute import — try to resolve as intra-project file
            const candidates = getPythonImportCandidates(imp.source, dir);
            for (const candidate of candidates) {
              resolvedImports.push({ source: candidate, isRelative: true });
            }
          } else {
            // Non-relative import — try tsconfig path aliases
            const resolved = resolveAliasImport(imp.source, aliases);
            if (resolved) {
              resolvedImports.push({ source: resolved, isRelative: true });
            }
          }
        }

        this.store.upsertFileDeps(pf.fileId, resolvedImports, project.id);
      } catch (err) {
        log.error('Error storing references/deps', { path: pf.relPath, err });
      }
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
