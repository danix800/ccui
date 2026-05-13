import { execFileSync } from 'child_process';

import { analyzeImpact } from '@server/code-intelligence/analysis/impact';
import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { DetectChangesResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

export interface DiffHunk {
  file: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  changeType: 'add' | 'delete' | 'modify';
}

/**
 * Parse unified diff output into structured hunks.
 */
export function parseDiffHunks(diffOutput: string): DiffHunk[] {
  if (!diffOutput.trim()) return [];

  const hunks: DiffHunk[] = [];
  let currentFile = '';

  const lines = diffOutput.split('\n');
  for (const line of lines) {
    // Track current file
    const fileMatch = /^diff --git a\/(.*) b\/(.*)/.exec(line);
    if (fileMatch) {
      currentFile = fileMatch[2];
      continue;
    }

    // Parse hunk headers
    const hunkMatch = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line);
    if (hunkMatch && currentFile) {
      const oldStart = parseInt(hunkMatch[1]);
      const oldCount = parseInt(hunkMatch[2] ?? '1');
      const newStart = parseInt(hunkMatch[3]);
      const newCount = parseInt(hunkMatch[4] ?? '1');

      let changeType: DiffHunk['changeType'];
      if (oldCount === 0) changeType = 'add';
      else if (newCount === 0) changeType = 'delete';
      else changeType = 'modify';

      hunks.push({ file: currentFile, oldStart, oldCount, newStart, newCount, changeType });
    }
  }

  return hunks;
}

/**
 * Map diff hunks to overlapping symbols in the index.
 */
export function mapHunksToSymbols(
  store: CodeIntelligenceStore,
  projectId: number,
  hunks: DiffHunk[]
): Array<{
  path: string;
  directSymbols: Array<{
    name: string;
    kind: string;
    line: number;
    changeType: 'add' | 'delete' | 'modify';
    confidence: number;
  }>;
}> {
  // Group hunks by file
  const byFile = new Map<string, DiffHunk[]>();
  for (const h of hunks) {
    const list = byFile.get(h.file) ?? [];
    list.push(h);
    byFile.set(h.file, list);
  }

  const results: Array<{
    path: string;
    directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number;
    }>;
  }> = [];

  for (const [file, fileHunks] of byFile) {
    const seenSymbols = new Set<string>();
    const directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number;
    }> = [];

    for (const hunk of fileHunks) {
      const startLine = hunk.newStart;
      const endLine = hunk.newStart + Math.max(hunk.newCount - 1, 0);
      const overlapping = store.getSymbolsByLineRange(projectId, file, startLine, endLine);

      for (const sym of overlapping) {
        const key = `${file}:${sym.name}:${sym.lineStart}`;
        if (seenSymbols.has(key)) continue;
        seenSymbols.add(key);

        // Derive symbol-level changeType (not hunk-level)
        let symbolChangeType: DiffHunk['changeType'];
        if (hunk.changeType === 'add') {
          // Symbol fully within added lines → truly new; otherwise existing symbol modified
          symbolChangeType =
            sym.lineStart >= hunk.newStart && sym.lineEnd <= endLine ? 'add' : 'modify';
        } else if (hunk.changeType === 'delete') {
          // If we found the symbol in the new file, it still exists → modify
          symbolChangeType = 'modify';
        } else {
          symbolChangeType = hunk.changeType;
        }

        directSymbols.push({
          name: sym.name,
          kind: sym.kind,
          line: sym.lineStart,
          changeType: symbolChangeType,
          confidence: 1.0,
        });
      }
    }

    results.push({ path: file, directSymbols });
  }

  return results;
}

export type DetectChangesScope = 'unstaged' | 'staged' | 'all' | 'compare';

export interface DetectChangesOptions {
  scope?: DetectChangesScope; // default 'all'
  baseRef?: string; // required when scope='compare'
  expandImpact?: boolean; // default true
  impactDepth?: number; // default 1
}

/**
 * Full detect-changes pipeline: git diff → parse → symbol map → optional impact expansion.
 */
export function detectChanges(
  store: CodeIntelligenceStore,
  projectId: number,
  projectPath: string,
  options: DetectChangesOptions
): DetectChangesResult {
  const scope = options.scope ?? 'all';
  const expandImpact = options.expandImpact ?? true;
  const impactDepth = options.impactDepth ?? 1;

  // Validate parameter combinations
  if (scope !== 'compare' && options.baseRef) {
    throw new Error(
      `baseRef is only used when scope="compare". Current scope="${scope}" ignores baseRef. ` +
        `Change scope to "compare" or remove baseRef.`
    );
  }

  // 1. Build git diff args
  const args = ['diff', '-U0', '--no-color'];
  switch (scope) {
    case 'unstaged':
      break; // default: working tree vs index
    case 'staged':
      args.push('--staged');
      break;
    case 'all':
      args.push('HEAD');
      break;
    case 'compare':
      if (!options.baseRef) throw new Error('baseRef is required when scope=compare');
      if (options.baseRef.startsWith('-')) throw new Error('baseRef must not start with a dash');
      args.push(options.baseRef, '--');
      break;
  }

  // 2. Execute git diff
  let diffOutput: string;
  try {
    diffOutput = execFileSync('git', args, {
      cwd: projectPath,
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf-8',
    });
  } catch (err: unknown) {
    log.warn('git diff failed', { scope, err });
    diffOutput = '';
  }

  // 3. Parse + map
  const hunks = parseDiffHunks(diffOutput);
  const fileResults = mapHunksToSymbols(store, projectId, hunks);

  // 4. Optional impact expansion
  const changedFiles: DetectChangesResult['changedFiles'] = fileResults.map((fr) => {
    const entry: DetectChangesResult['changedFiles'][number] = {
      path: fr.path,
      directSymbols: fr.directSymbols,
    };

    if (expandImpact && fr.directSymbols.length > 0) {
      const indirectSymbols: Array<{
        name: string;
        kind: string;
        file: string;
        line: number;
        confidence: number;
        via: string;
      }> = [];
      const seen = new Set<string>();

      for (const ds of fr.directSymbols) {
        const impact = analyzeImpact(store, projectId, ds.name, {
          direction: 'downstream',
          maxDepth: impactDepth,
          minConfidence: 0.5,
        });

        for (const [, group] of Object.entries(impact.byDepth)) {
          for (const sym of group.symbols) {
            const key = `${sym.file}:${sym.name}:${sym.line}`;
            if (!seen.has(key)) {
              seen.add(key);
              indirectSymbols.push({ ...sym, via: ds.name });
            }
          }
        }
      }

      if (indirectSymbols.length > 0) {
        entry.indirectSymbols = indirectSymbols;
      }
    }

    return entry;
  });

  // 5. Summary
  let directCount = 0;
  let indirectCount = 0;
  for (const cf of changedFiles) {
    directCount += cf.directSymbols.length;
    indirectCount += cf.indirectSymbols?.length ?? 0;
  }

  return {
    scope,
    baseRef: options.baseRef,
    changedFiles,
    summary: {
      filesChanged: changedFiles.length,
      directSymbolsAffected: directCount,
      indirectSymbolsAffected: indirectCount,
    },
  };
}
