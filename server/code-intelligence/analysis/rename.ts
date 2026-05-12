import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { RenameResult } from '@server/code-intelligence/types';
import type Database from 'better-sqlite3';

const log = createLogger(import.meta.url);

export interface RenameOptions {
  dryRun?: boolean; // default true
  includeTextSearch?: boolean; // default true
}

/**
 * Plan (and optionally execute) a coordinated rename across the project.
 *
 * Phase 1: Graph-based reference collection (high confidence).
 * Phase 2: ripgrep text search fallback (optional, lower confidence).
 * Conflict detection: shadowing and cross-file name conflicts.
 */
export function planRename(
  store: CodeIntelligenceStore,
  projectId: number,
  projectPath: string,
  symbolName: string,
  newName: string,
  options: RenameOptions
): RenameResult {
  const dryRun = options.dryRun ?? true;
  const includeTextSearch = options.includeTextSearch ?? true;

  // 1. Symbol resolution
  const defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    throw new Error(`Symbol not found: ${symbolName}`);
  }
  if (
    defs.filter((d) => d.exported).length > 1 ||
    (defs.length > 1 && defs.every((d) => d.exported))
  ) {
    throw new Error(
      `Ambiguous: multiple exported definitions for "${symbolName}" in files: ${defs.map((d) => d.file).join(', ')}. Specify the file to disambiguate.`
    );
  }

  const def = defs[0];

  // Get symbol ID for graph traversal
  const symRow = (store as unknown as { db: Database.Database }).db
    .prepare(
      `SELECT s.id FROM ci_symbols s
     JOIN ci_files f ON s.file_id = f.id
     WHERE f.project_id = ? AND s.name = ? AND f.path = ?
     ORDER BY s.exported DESC LIMIT 1`
    )
    .get(projectId, symbolName, def.file) as { id: number } | undefined;

  if (!symRow) throw new Error(`Symbol not found in index: ${symbolName}`);

  // 2. Reference collection — Phase 1: graph references
  const edits: RenameResult['edits'] = [];
  const graphLocations = new Set<string>(); // "file:line" for dedup with text search

  // Add the definition itself
  edits.push({
    file: def.file,
    line: def.lineStart,
    oldText: symbolName,
    newText: newName,
    source: 'graph',
    confidence: 1.0,
  });
  graphLocations.add(`${def.file}:${def.lineStart}`);

  // Get all references to this symbol via graph
  const callers = store.getSymbolCallersById(projectId, symRow.id);
  for (const caller of callers) {
    const locKey = `${caller.file}:${caller.line}`;
    if (!graphLocations.has(locKey)) {
      graphLocations.add(locKey);
      edits.push({
        file: caller.file,
        line: caller.line,
        oldText: symbolName,
        newText: newName,
        source: 'graph',
        confidence: 1.0,
      });
    }
  }

  // Phase 2: Text search fallback (ripgrep) — only --with-filename
  let textSearchEdits = 0;
  if (includeTextSearch) {
    try {
      const rgOutput = execFileSync(
        'rg',
        [
          '--line-number',
          '--no-heading',
          '--with-filename',
          `\\b${symbolName}\\b`,
          projectPath,
          '--type',
          'ts',
          '--type',
          'js',
          '--type',
          'py',
          '--glob',
          '!node_modules',
          '--glob',
          '!dist',
          '--glob',
          '!.git',
        ],
        { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }
      ).trim();

      if (rgOutput) {
        for (const line of rgOutput.split('\n')) {
          const match = /^(.+):(\d+):(.*)$/.exec(line);
          if (!match) continue;

          const filePath = path.relative(projectPath, match[1]);
          const lineNum = parseInt(match[2]);
          const locKey = `${filePath}:${lineNum}`;

          if (!graphLocations.has(locKey)) {
            // Skip comments and strings (basic heuristic)
            const content = match[3].trim();
            if (content.startsWith('//') || content.startsWith('*') || content.startsWith('#'))
              continue;

            edits.push({
              file: filePath,
              line: lineNum,
              oldText: symbolName,
              newText: newName,
              source: 'text_search',
              confidence: 0.7,
            });
            textSearchEdits++;
          }
        }
      }
    } catch {
      // ripgrep not found or no matches — skip silently
      log.debug('Text search fallback skipped (ripgrep error or no matches)');
    }
  }

  // 3. Conflict detection
  const warnings: RenameResult['warnings'] = [];

  // a. Shadowing: does new_name already exist in same scope?
  const existingNewName = store.searchSymbols(projectId, newName, undefined, false, 10);
  for (const existing of existingNewName) {
    if (existing.file === def.file) {
      warnings.push({
        type: 'shadowing',
        message: `"${newName}" already exists in ${existing.file} at line ${existing.lineStart}`,
        file: existing.file,
        line: existing.lineStart,
      });
    } else {
      // Check if it's in an affected file
      const affectedFiles = new Set(edits.map((e) => e.file));
      if (affectedFiles.has(existing.file)) {
        warnings.push({
          type: 'name_conflict',
          message: `"${newName}" already exists in affected file ${existing.file} at line ${existing.lineStart}`,
          file: existing.file,
          line: existing.lineStart,
        });
      }
    }
  }

  // 4. Summary
  const affectedFiles = new Set(edits.map((e) => e.file));
  const graphEdits = edits.filter((e) => e.source === 'graph').length;

  const result: RenameResult = {
    symbol: symbolName,
    newName,
    dryRun,
    definition: { file: def.file, line: def.lineStart, kind: def.kind },
    edits: edits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    warnings,
    summary: {
      filesAffected: affectedFiles.size,
      graphEdits,
      textSearchEdits,
      warningCount: warnings.length,
    },
  };

  // 5. Execute if not dry run
  if (!dryRun) {
    applyEdits(projectPath, edits);
    result.applied = true;
  }

  return result;
}

/**
 * Apply rename edits to files. Processes back-to-front to avoid line offset cascading.
 */
function applyEdits(projectPath: string, edits: RenameResult['edits']): void {
  // Group by file
  const byFile = new Map<string, RenameResult['edits']>();
  for (const edit of edits) {
    const list = byFile.get(edit.file) ?? [];
    list.push(edit);
    byFile.set(edit.file, list);
  }

  for (const [filePath, fileEdits] of byFile) {
    const absPath = path.join(projectPath, filePath);
    if (!fs.existsSync(absPath)) {
      log.warn('Rename: file not found, skipping', { filePath });
      continue;
    }

    const content = fs.readFileSync(absPath, 'utf-8');
    const lines = content.split('\n');

    // Sort by line descending (back-to-front) to avoid offset issues
    const sorted = [...fileEdits].sort((a, b) => b.line - a.line);
    for (const edit of sorted) {
      const lineIdx = edit.line - 1;
      if (lineIdx >= 0 && lineIdx < lines.length) {
        lines[lineIdx] = lines[lineIdx].replace(edit.oldText, edit.newText);
      }
    }

    fs.writeFileSync(absPath, lines.join('\n'), 'utf-8');
    log.info('Rename: applied edits', { filePath, count: fileEdits.length });
  }
}
