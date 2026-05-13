import { isTestFile } from '@server/code-intelligence/analysis/utils';
import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { ImpactResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

/** Confidence floor per ref_kind — see spec for rationale */
const CONFIDENCE_MAP: Record<string, number> = {
  call: 0.95,
  extends: 0.9,
  instantiate: 0.9,
  import: 0.85,
  write: 0.8,
  type_ref: 0.7,
  usage: 0.6,
};

const MAX_RESULTS = 200;

export interface ImpactOptions {
  direction: 'upstream' | 'downstream';
  maxDepth?: number; // 1-10, default 3
  minConfidence?: number; // 0-1, default 0.5
  includeTests?: boolean; // default false
  file?: string; // disambiguate when same-name symbols exist in multiple files
}

/**
 * BFS impact analysis with multiplicative confidence decay.
 *
 * For 'downstream': finds who depends on the target symbol (callers).
 * For 'upstream': finds what the target symbol depends on (callees).
 */
export function analyzeImpact(
  store: CodeIntelligenceStore,
  projectId: number,
  symbolName: string,
  options: ImpactOptions
): ImpactResult {
  const maxDepth = Math.max(1, Math.min(options.maxDepth ?? 3, 10));
  const minConfidence = options.minConfidence ?? 0.5;
  const includeTests = options.includeTests ?? false;

  // 1. Resolve symbol → definition (prefer exported)
  let defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    log.debug('Impact: symbol not found', { symbolName });
    return emptyResult(symbolName, options.direction);
  }

  // If file is specified, filter definitions to that file
  if (options.file) {
    defs = defs.filter((d) => d.file === options.file);
    if (defs.length === 0) {
      log.debug('Impact: symbol not found in specified file', { symbolName, file: options.file });
      return {
        ...emptyResult(symbolName, options.direction),
        warnings: [`Symbol "${symbolName}" not found in file: ${options.file}`],
      };
    }
  }

  const target = defs[0]; // First match (exported first due to ORDER BY)

  // Get symbol ID from DB
  const symbolId = store.getSymbolId(projectId, symbolName, target.file);

  if (!symbolId) return emptyResult(symbolName, options.direction);

  // 2. BFS
  const visited = new Set<number>();
  const byDepth: ImpactResult['byDepth'] = {};
  const affectedFilesSet = new Set<string>();
  let totalAffected = 0;
  let truncated = false;

  type QueueItem = { symbolId: number; depth: number; confidence: number };
  const queue: QueueItem[] = [{ symbolId: symbolId, depth: 0, confidence: 1.0 }];
  visited.add(symbolId);

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.depth >= maxDepth) continue;

    // Get neighbors based on direction
    const neighbors =
      options.direction === 'downstream'
        ? store.getSymbolCallersById(projectId, item.symbolId)
        : store.getSymbolCalleesById(projectId, item.symbolId);

    for (const neighbor of neighbors) {
      if (visited.has(neighbor.symbolId)) continue;
      if (!includeTests && isTestFile(neighbor.file)) continue;

      const edgeConfidence = CONFIDENCE_MAP[neighbor.refKind] ?? 0.6;
      const pathConfidence = item.confidence * edgeConfidence;

      if (pathConfidence < minConfidence) continue;

      visited.add(neighbor.symbolId);

      if (totalAffected >= MAX_RESULTS) {
        truncated = true;
        break;
      }

      const nextDepth = item.depth + 1;
      if (!byDepth[nextDepth]) byDepth[nextDepth] = { symbols: [] };

      byDepth[nextDepth].symbols.push({
        name: neighbor.name,
        file: neighbor.file,
        line: neighbor.line,
        kind: neighbor.kind,
        confidence: Math.round(pathConfidence * 1000) / 1000,
        via: neighbor.refKind,
      });

      affectedFilesSet.add(neighbor.file);
      totalAffected++;

      queue.push({ symbolId: neighbor.symbolId, depth: nextDepth, confidence: pathConfidence });
    }

    if (truncated) break;
  }

  // Check for homonym symbols (same name in different scopes)
  const warnings: string[] = [];
  if (defs.length > 1) {
    const otherLocations = defs
      .slice(1)
      .map((d) => `${d.file}:${d.lineStart}`)
      .join(', ');
    warnings.push(
      `Same-named symbol "${symbolName}" also exists at: ${otherLocations}. ` +
        `Impact results may include false positives from calls to the other definition. ` +
        `Use the \`file\` parameter to disambiguate.`
    );
  }

  return {
    target: { name: target.name, file: target.file, line: target.lineStart },
    direction: options.direction,
    byDepth,
    affectedFiles: [...affectedFilesSet].sort(),
    totalAffected,
    truncated,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

function emptyResult(symbolName: string, direction: 'upstream' | 'downstream'): ImpactResult {
  return {
    target: { name: symbolName, file: '', line: 0 },
    direction,
    byDepth: {},
    affectedFiles: [],
    totalAffected: 0,
    truncated: false,
  };
}
