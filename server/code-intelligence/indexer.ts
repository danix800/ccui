import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { ParserRegistry } from '@server/code-intelligence/parsers/registry';
import type { CodeIntelligenceStore } from '@server/code-intelligence/store';

const log = createLogger(import.meta.url);

export class Indexer {
  constructor(
    private store: CodeIntelligenceStore,
    private registry: ParserRegistry
  ) {}

  /** Index a batch of files for a project */
  async indexFiles(projectPath: string, filePaths: string[]): Promise<number> {
    const project = this.store.ensureProject(projectPath);
    let indexed = 0;

    for (const absPath of filePaths) {
      try {
        const relPath = path.relative(projectPath, absPath);

        // Skip unsupported files
        const parser = this.registry.getParserForFile(absPath);
        if (!parser) continue;

        // Read file content
        let content: string;
        try {
          content = fs.readFileSync(absPath, 'utf-8');
        } catch {
          log.debug('Skipping unreadable file', { path: relPath });
          continue;
        }

        // Skip empty or very large files (>500KB)
        if (!content || content.length > 500_000) {
          log.debug('Skipping file (empty or too large)', {
            path: relPath,
            size: content?.length ?? 0,
          });
          continue;
        }

        // Check if file needs re-indexing
        const hash = crypto.createHash('sha256').update(content).digest('hex');
        if (!this.store.isStale(project.id, relPath, hash)) {
          continue; // File unchanged, skip
        }

        // Parse and extract
        const tree = await this.registry.parse(content, parser);
        if (!tree) {
          log.warn('Failed to parse file', { path: relPath });
          continue;
        }

        try {
          const symbols = parser.extractSymbols(tree, content);
          const references = parser.extractReferences(tree, content);
          const imports = parser.extractImports(tree, content);

          // Store results
          const file = this.store.upsertFile(project.id, relPath, parser.languageId, hash);
          this.store.upsertFileSymbols(file.id, symbols);
          this.store.upsertReferences(file.id, references);

          // Resolve relative imports to project-relative paths
          const resolvedImports = imports
            .filter((imp) => imp.isRelative)
            .map((imp) => {
              const dir = path.dirname(relPath);
              const resolved = path.normalize(path.join(dir, imp.source));
              // Try to find with extension
              return { source: resolved, isRelative: true };
            });
          this.store.upsertFileDeps(file.id, resolvedImports, project.id);

          indexed++;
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

    return indexed;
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
