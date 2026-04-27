import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';

const log = createLogger(import.meta.url);

// ── Scoring weights (per design doc section 4.4) ────────────────────────────

const W_REF_COUNT = 0.4;
const W_EXPORTED = 0.25;
const W_FILE_CENTRALITY = 0.25;
const W_KIND_WEIGHT = 0.1;

const KIND_WEIGHTS: Record<string, number> = {
  class: 1.0,
  interface: 0.8,
  function: 0.6,
  type: 0.5,
  enum: 0.5,
  namespace: 0.4,
  variable: 0.3,
  method: 0.3,
  property: 0.2,
  constructor: 0.2,
  getter: 0.1,
  setter: 0.1,
};

/** Rough token estimation: ~4 chars per token */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ── PageRank ────────────────────────────────────────────────────────────────

/** Simple PageRank implementation for file centrality scoring */
function computePageRank(
  graph: Map<string, string[]>,
  damping = 0.85,
  iterations = 20
): Map<string, number> {
  // Collect all nodes
  const nodes = new Set<string>();
  for (const [from, tos] of graph) {
    nodes.add(from);
    for (const to of tos) nodes.add(to);
  }

  const nodeCount = nodes.size;
  if (nodeCount === 0) return new Map();

  // Build inbound graph
  const inbound = new Map<string, string[]>();
  for (const node of nodes) inbound.set(node, []);
  for (const [from, tos] of graph) {
    for (const to of tos) {
      inbound.get(to)?.push(from);
    }
  }

  // Outbound count
  const outbound = new Map<string, number>();
  for (const node of nodes) outbound.set(node, 0);
  for (const [from, tos] of graph) {
    outbound.set(from, tos.length);
  }

  // Initialize ranks
  const initialRank = 1 / nodeCount;
  let ranks = new Map<string, number>();
  for (const node of nodes) ranks.set(node, initialRank);

  // Iterate
  for (let i = 0; i < iterations; i++) {
    const newRanks = new Map<string, number>();
    for (const node of nodes) {
      let sum = 0;
      const inboundNodes = inbound.get(node) || [];
      for (const src of inboundNodes) {
        const outCount = outbound.get(src) || 1;
        sum += (ranks.get(src) || 0) / outCount;
      }
      newRanks.set(node, (1 - damping) / nodeCount + damping * sum);
    }
    ranks = newRanks;
  }

  return ranks;
}

// ── Skeleton generation ─────────────────────────────────────────────────────

export interface SkeletonOptions {
  tokenBudget?: number;
  format?: 'compact' | 'detailed';
  /** Cache TTL in milliseconds (default: 1 hour). Set 0 to disable TTL. */
  cacheTtlMs?: number;
}

/** Default skeleton cache TTL: 1 hour */
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;

export function generateSkeleton(
  store: CodeIntelligenceStore,
  projectId: number,
  options: SkeletonOptions = {}
): { content: string; tokenCount: number } {
  const { tokenBudget = 2000, format = 'compact', cacheTtlMs = DEFAULT_CACHE_TTL_MS } = options;

  // Check cache first (with TTL)
  const cached = store.getSkeletonCache(projectId, cacheTtlMs);
  if (cached && cached.tokenCount && cached.tokenCount <= tokenBudget) {
    return { content: cached.content, tokenCount: cached.tokenCount };
  }

  const project = store.getProjectById(projectId);
  const projectName = project?.name || 'unknown';
  const fileCount = store.getFileCount(projectId);
  const totalLoc = store.getTotalLoc(projectId);

  // 1. Get all symbols with ref counts
  const symbols = store.getSymbolsWithRefCounts(projectId);

  // 2. Compute file centrality via PageRank
  const depGraph = store.getFileDependencyGraph(projectId);
  const pageRanks = computePageRank(depGraph);

  // Normalize PageRank to [0, 1]
  const maxRank = Math.max(...pageRanks.values(), 0.001);

  // 3. Score each symbol
  const scored = symbols.map((sym) => {
    const refScore = Math.min(sym.refCount / 10, 1); // normalize to [0, 1]
    const exportScore = sym.exported ? 1 : 0;
    const centralityScore = (pageRanks.get(sym.filePath) || 0) / maxRank;
    const kindScore = KIND_WEIGHTS[sym.kind] || 0.1;

    const score =
      W_REF_COUNT * refScore +
      W_EXPORTED * exportScore +
      W_FILE_CENTRALITY * centralityScore +
      W_KIND_WEIGHT * kindScore;

    return { ...sym, score };
  });

  // 4. Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  // 5. Build skeleton output within token budget
  const header = `Project: ${projectName} (${fileCount} files, ${formatLoc(totalLoc)} LOC)\n\n`;
  const headerTokens = estimateTokens(header);

  // Group by file, maintaining score order
  const fileGroups = new Map<string, typeof scored>();
  for (const sym of scored) {
    const group = fileGroups.get(sym.filePath) || [];
    group.push(sym);
    fileGroups.set(sym.filePath, group);
  }

  // Build output, respecting token budget
  let output = header;
  let currentTokens = headerTokens;
  const usedFiles = new Set<string>();

  for (const sym of scored) {
    if (currentTokens >= tokenBudget) break;

    const filePath = sym.filePath;

    // Add file header if not yet added
    if (!usedFiles.has(filePath)) {
      const fileHeader = `${filePath}:\n`;
      const fileHeaderTokens = estimateTokens(fileHeader);
      if (currentTokens + fileHeaderTokens > tokenBudget) break;
      output += fileHeader;
      currentTokens += fileHeaderTokens;
      usedFiles.add(filePath);
    }

    // Format the symbol line
    const exportTag = sym.exported ? 'export ' : '';
    let line: string;

    if (format === 'detailed' && sym.signature) {
      line = `│ ${exportTag}${sym.signature}\n`;
    } else if (sym.signature) {
      // Compact: simplify the signature
      line = `│ ${exportTag}${compactSignature(sym.signature)}\n`;
    } else {
      line = `│ ${exportTag}${sym.kind} ${sym.name}\n`;
    }

    const lineTokens = estimateTokens(line);
    if (currentTokens + lineTokens > tokenBudget) break;

    output += line;
    currentTokens += lineTokens;
  }

  // Cache the result
  store.setSkeletonCache(projectId, output, currentTokens);

  log.debug('Generated skeleton', {
    projectId,
    tokenCount: currentTokens,
    symbolCount: scored.length,
    fileCount: usedFiles.size,
  });

  return { content: output, tokenCount: currentTokens };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function formatLoc(loc: number): string {
  if (loc >= 1000) return `${(loc / 1000).toFixed(1)}K`;
  return String(loc);
}

/** Simplify a signature for compact mode */
function compactSignature(sig: string): string {
  // Remove leading keywords like async, static, etc. that are redundant
  return sig
    .replace(/\s+/g, ' ') // normalize whitespace
    .trim();
}
