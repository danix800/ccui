import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { RenameResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

/** Heuristic: check if `symbol` appears inside a string literal in `line`. */
function isSymbolInString(line: string, symbol: string): boolean {
  const idx = line.indexOf(symbol);
  if (idx === -1) return false;
  // Walk backwards from match to find an unescaped opening quote
  const before = line.slice(0, idx);
  for (const q of ['"', "'", '`']) {
    const count = (before.match(new RegExp(`(?<!\\\\)\\${q}`, 'g')) || []).length;
    if (count % 2 === 1) return true; // odd = inside that quote type
  }
  return false;
}

export interface RenameOptions {
  dryRun?: boolean; // default true
  includeTextSearch?: boolean; // default true
  file?: string; // disambiguate when same-name symbols exist in multiple files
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
  let defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    throw new Error(`Symbol not found: ${symbolName}`);
  }

  // If file is specified, filter definitions to that file
  if (options.file) {
    defs = defs.filter((d) => d.file === options.file);
    if (defs.length === 0) {
      throw new Error(`Symbol "${symbolName}" not found in file: ${options.file}`);
    }
  }

  // Check for ambiguity: definitions in multiple files
  const defFiles = new Set(defs.map((d) => d.file));
  if (defFiles.size > 1) {
    throw new Error(
      `Ambiguous: "${symbolName}" defined in ${defFiles.size} files: ${[...defFiles].join(', ')}. Use the file parameter to disambiguate.`
    );
  }

  const def = defs[0];

  // Get symbol ID for graph traversal
  const symbolId = store.getSymbolId(projectId, symbolName, def.file);

  if (!symbolId) throw new Error(`Symbol not found in index: ${symbolName}`);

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
  const callers = store.getSymbolCallersById(projectId, symbolId);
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
          '-F',
          '-w',
          symbolName,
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
            // Skip comments (basic heuristic)
            const content = match[3].trim();
            if (content.startsWith('//') || content.startsWith('*') || content.startsWith('#'))
              continue;

            // Check if match appears inside a string literal
            const isInString = isSymbolInString(content, symbolName);
            const confidence = isInString ? 0.3 : 0.7;

            edits.push({
              file: filePath,
              line: lineNum,
              oldText: symbolName,
              newText: newName,
              source: 'text_search',
              confidence,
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

  // a. Check for same-named symbols in other scopes (classes, files)
  // that might cause graph-based edits to be misattributed
  const allDefsForName = store.getDefinition(projectId, symbolName);
  const otherDefs = allDefsForName.filter(
    (d) => d.file !== def.file || d.lineStart !== def.lineStart
  );
  if (otherDefs.length > 0) {
    const otherLocations = otherDefs.map((d) => `${d.file}:${d.lineStart}`).join(', ');
    warnings.push({
      type: 'homonym_exists',
      message: `Same-named symbol "${symbolName}" also exists at: ${otherLocations}. Graph edits may include false positives from member method calls to the other definition.`,
      file: def.file,
      line: def.lineStart,
    });
  }

  // b. Flag uncertain text-search matches
  for (const edit of edits) {
    if (edit.source === 'text_search') {
      warnings.push({
        type: 'uncertain_match',
        message: `Text search match in ${edit.file}:${edit.line} — verify this is the correct symbol (confidence: ${edit.confidence})`,
        file: edit.file,
        line: edit.line,
      });
    }
  }

  // b. Shadowing: does new_name already exist in same scope?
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
