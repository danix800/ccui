import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { CallGraphResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

const MAX_NODES = 100;

export interface CallGraphOptions {
  direction: 'callers' | 'callees' | 'both';
  depth?: number; // 1-5, default 2
  includeTests?: boolean; // default false
}

/**
 * Build a call graph rooted at a symbol.
 *
 * Unlike Impact, this only follows `ref_kind='call'` edges
 * and outputs a graph (nodes + edges) structure.
 */
export function buildCallGraph(
  store: CodeIntelligenceStore,
  projectId: number,
  symbolName: string,
  options: CallGraphOptions
): CallGraphResult {
  const maxDepth = Math.max(1, Math.min(options.depth ?? 2, 5));
  const includeTests = options.includeTests ?? false;

  // Resolve symbol
  const defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    log.debug('CallGraph: symbol not found', { symbolName });
    return {
      root: { name: symbolName, file: '', line: 0, kind: '' },
      nodes: [],
      edges: [],
      depth: maxDepth,
      truncated: false,
    };
  }

  const target = defs[0];
  const symRow = store['db']
    .prepare(
      `SELECT s.id FROM ci_symbols s
     JOIN ci_files f ON s.file_id = f.id
     WHERE f.project_id = ? AND s.name = ? AND f.path = ?
     ORDER BY s.exported DESC LIMIT 1`
    )
    .get(projectId, symbolName, target.file) as { id: number } | undefined;

  if (!symRow) {
    return {
      root: { name: symbolName, file: '', line: 0, kind: '' },
      nodes: [],
      edges: [],
      depth: maxDepth,
      truncated: false,
    };
  }

  const nodeMap = new Map<
    number,
    { id: string; name: string; file: string; line: number; kind: string }
  >();
  const edges: CallGraphResult['edges'] = [];
  let truncated = false;

  function makeNodeId(file: string, name: string): string {
    return `${file}:${name}`;
  }

  // Add root node
  const rootNodeId = makeNodeId(target.file, target.name);
  nodeMap.set(symRow.id, {
    id: rootNodeId,
    name: target.name,
    file: target.file,
    line: target.lineStart,
    kind: target.kind,
  });

  type QueueItem = { symbolId: number; depth: number; traverseDirection: 'callers' | 'callees' };
  const visited = new Map<string, Set<number>>(); // direction → visited IDs
  visited.set('callers', new Set([symRow.id]));
  visited.set('callees', new Set([symRow.id]));

  const queue: QueueItem[] = [];

  if (options.direction === 'callers' || options.direction === 'both') {
    queue.push({ symbolId: symRow.id, depth: 0, traverseDirection: 'callers' });
  }
  if (options.direction === 'callees' || options.direction === 'both') {
    queue.push({ symbolId: symRow.id, depth: 0, traverseDirection: 'callees' });
  }

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.depth >= maxDepth) continue;

    const neighbors =
      item.traverseDirection === 'callers'
        ? store.getSymbolCallersById(projectId, item.symbolId, ['call'])
        : store.getSymbolCalleesById(projectId, item.symbolId, ['call']);

    const dirVisited = visited.get(item.traverseDirection)!;

    for (const neighbor of neighbors) {
      if (dirVisited.has(neighbor.symbolId)) continue;
      if (!includeTests && isTestFile(neighbor.file)) continue;

      if (nodeMap.size >= MAX_NODES) {
        truncated = true;
        break;
      }

      dirVisited.add(neighbor.symbolId);

      const neighborNodeId = makeNodeId(neighbor.file, neighbor.name);
      if (!nodeMap.has(neighbor.symbolId)) {
        nodeMap.set(neighbor.symbolId, {
          id: neighborNodeId,
          name: neighbor.name,
          file: neighbor.file,
          line: neighbor.line,
          kind: neighbor.kind,
        });
      }

      const existingNode = nodeMap.get(item.symbolId)!;
      const newNode = nodeMap.get(neighbor.symbolId)!;

      // Edge direction: caller → callee
      if (item.traverseDirection === 'callers') {
        edges.push({ from: newNode.id, to: existingNode.id, line: neighbor.line });
      } else {
        edges.push({ from: existingNode.id, to: newNode.id, line: neighbor.line });
      }

      queue.push({
        symbolId: neighbor.symbolId,
        depth: item.depth + 1,
        traverseDirection: item.traverseDirection,
      });
    }

    if (truncated) break;
  }

  return {
    root: { name: target.name, file: target.file, line: target.lineStart, kind: target.kind },
    nodes: [...nodeMap.values()],
    edges,
    depth: maxDepth,
    truncated,
  };
}

function isTestFile(filePath: string): boolean {
  return (
    /[._](?:test|spec)\.[jt]sx?$/.test(filePath) ||
    filePath.includes('__tests__/') ||
    filePath.includes('/test/')
  );
}
