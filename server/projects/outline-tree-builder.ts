import type {
  OutlineTreeNode,
  OutlineNodeType,
  ForkType,
  OutlineDetail,
  OutlineForestResponse,
} from '@shared/models/api/messages';

// Raw JSONL entry shape (subset of fields we need)
interface RawJSONLEntry {
  type: string;
  subtype?: string;
  uuid?: string;
  parentUuid?: string | null;
  logicalParentUuid?: string;
  timestamp?: string;
  sessionId?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  isVisibleInTranscriptOnly?: boolean;
  message?: {
    role: string;
    content:
      | string
      | Array<{
          type: string;
          text?: string;
          name?: string;
          id?: string;
          input?: Record<string, unknown>;
        }>;
  };
  content?: string;
  compactMetadata?: {
    trigger: string;
    preTokens?: number;
  };
  globalIndex: number; // assigned during parsing
}

interface Segment {
  entries: RawJSONLEntry[];
  compactBoundary?: RawJSONLEntry; // the compact_boundary that started this segment
  segmentIndex: number;
}

/**
 * Split JSONL entries into segments separated by compact_boundary entries.
 * First segment has no compact_boundary header.
 */
export function splitIntoSegments(entries: RawJSONLEntry[]): Segment[] {
  const segments: Segment[] = [];
  let currentEntries: RawJSONLEntry[] = [];
  let currentBoundary: RawJSONLEntry | undefined;
  let segmentIndex = 0;

  for (const entry of entries) {
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      // Save previous segment
      if (currentEntries.length > 0 || segmentIndex === 0) {
        segments.push({
          entries: currentEntries,
          compactBoundary: currentBoundary,
          segmentIndex: segmentIndex++,
        });
      }
      currentBoundary = entry;
      currentEntries = [];
    } else {
      currentEntries.push(entry);
    }
  }

  // Push final segment
  segments.push({
    entries: currentEntries,
    compactBoundary: currentBoundary,
    segmentIndex,
  });

  return segments;
}

// Entry types to skip entirely (no uuid, not part of chain)
const SKIP_TYPES = new Set(['queue-operation', 'last-prompt', 'result', 'file-history-snapshot']);

/**
 * Build a multi-way tree from entries within a single segment.
 */
export function buildTreeFromEntries(entries: RawJSONLEntry[]): OutlineTreeNode[] {
  // Filter to entries with uuid
  const chainEntries = entries.filter((e) => e.uuid && !SKIP_TYPES.has(e.type) && !e.isSidechain);

  if (chainEntries.length === 0) return [];

  // Build maps — deduplicate by uuid first (last occurrence wins, matching entryMap semantics).
  // Without dedup, duplicate uuids cause exponential tree expansion: each duplicate registers
  // as a separate child, but buildNode looks up children by uuid, so the same subtree is
  // recursively built once per duplicate, leading to 2^N node explosion and OOM.
  const entryMap = new Map<string, RawJSONLEntry>();
  for (const entry of chainEntries) {
    entryMap.set(entry.uuid!, entry);
  }

  const childrenMap = new Map<string, RawJSONLEntry[]>();
  for (const entry of entryMap.values()) {
    const parentId = entry.parentUuid || '';
    if (!childrenMap.has(parentId)) childrenMap.set(parentId, []);
    childrenMap.get(parentId)!.push(entry);
  }

  // Find roots: parentUuid is null/empty OR parent not in this segment
  // (e.g. parent was a compact_boundary consumed by segment splitting)
  const dedupedEntries = [...entryMap.values()];
  const roots = dedupedEntries.filter(
    (e) => !e.parentUuid || e.parentUuid === '' || !entryMap.has(e.parentUuid)
  );

  // Recursive tree builder
  function buildNode(entry: RawJSONLEntry, depth: number): OutlineTreeNode {
    const children = childrenMap.get(entry.uuid!) || [];
    const nodeType = mapEntryToNodeType(entry);
    const { messageType, toolName } = detectMessageType(entry);

    const node: OutlineTreeNode = {
      id: entry.uuid!,
      type: nodeType,
      content: extractContent(entry),
      timestamp: entry.timestamp,
      children: [],
      depth,
      role:
        entry.message?.role === 'user'
          ? 'user'
          : entry.message?.role === 'assistant'
            ? 'assistant'
            : undefined,
      messageType,
      toolName,
      globalIndex: entry.globalIndex,
    };

    if (children.length === 1) {
      // Linear chain — single child
      node.children = [buildNode(children[0], depth)];
    } else if (children.length > 1) {
      // Fork point — classify and wrap in branch containers
      const forkType = classifyFork(entry, children);
      node.forkType = forkType;
      node.children = children.map((child) => {
        const branchId = `branch-${child.uuid}`;
        const subtree = buildNode(child, depth + 2);
        const branchNode: OutlineTreeNode = {
          id: branchId,
          type: 'branch',
          content: '',
          depth: depth + 1,
          children: [subtree],
          forkType,
        };
        return branchNode;
      });
    }

    return node;
  }

  return roots.map((root) => buildNode(root, 0));
}

/**
 * Classify a fork based on parent and children types.
 * See claude-msg-structure.md §9 for rules.
 */
export function classifyFork(parent: RawJSONLEntry, children: RawJSONLEntry[]): ForkType {
  // Check for compact boundary child
  if (children.some((c) => c.type === 'system' && c.subtype === 'compact_boundary')) {
    return 'compact';
  }

  // Check for parallel tool calls:
  // parent is assistant with tool_use, one child is assistant (next tool), one is user (tool_result)
  if (parent.type === 'assistant' && parent.message) {
    const content = parent.message.content;
    const hasToolUse = Array.isArray(content) && content.some((b) => b.type === 'tool_use');
    if (hasToolUse) {
      const hasAssistantChild = children.some((c) => c.type === 'assistant');
      const hasUserResultChild = children.some((c) => {
        if (c.type !== 'user' || !c.message) return false;
        const cc = c.message.content;
        return Array.isArray(cc) && cc.some((b) => b.type === 'tool_result');
      });
      if (hasAssistantChild && hasUserResultChild) return 'parallel_tools';
    }
  }

  // Check for auto-continue
  if (
    children.some((c) => {
      if (c.type !== 'user' || !c.message) return false;
      const cc = c.message.content;
      return typeof cc === 'string' && cc === 'Continue from where you left off.';
    })
  ) {
    return 'auto_continue';
  }

  // Check for progress-based forks
  const progressChildren = children.filter((c) => c.type === 'progress');
  if (progressChildren.length > 0) {
    // Large gap = background task reconnect
    const parentIdx = parent.globalIndex;
    const hasLargeGap = progressChildren.some((c) => c.globalIndex - parentIdx > 50);
    if (hasLargeGap) return 'background_task';

    // If there's also a user message child, this is a rewind where the original
    // path continued via progress but the user rewound and sent a new message
    const hasUserChild = children.some((c) => c.type === 'user' && c.message?.role === 'user');
    if (hasUserChild) return 'rewind';

    // Otherwise multi-turn continuation
    return 'multi_turn';
  }

  // Default: user rewind
  return 'rewind';
}

function mapEntryToNodeType(entry: RawJSONLEntry): OutlineNodeType {
  if (entry.type === 'system' && entry.subtype === 'compact_boundary') return 'compact_boundary';
  if (entry.isCompactSummary) return 'compact_summary';
  if (entry.type === 'user') return 'user';
  if (entry.type === 'assistant') return 'assistant';
  if (entry.type === 'system') return 'system';
  // progress and other types map to system for display
  return 'system';
}

function detectMessageType(entry: RawJSONLEntry): {
  messageType?: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string;
} {
  if (!entry.message) return {};
  const content = entry.message.content;
  if (typeof content === 'string') return { messageType: 'text' };
  if (!Array.isArray(content)) return {};

  for (const block of content) {
    if (block.type === 'tool_use') return { messageType: 'tool_use', toolName: block.name };
    if (block.type === 'tool_result') return { messageType: 'tool_result' };
    if (block.type === 'thinking') return { messageType: 'thinking' };
  }
  return { messageType: 'text' };
}

function extractContent(entry: RawJSONLEntry): string {
  if (entry.content) return entry.content;
  if (!entry.message) return '';
  const content = entry.message.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  for (const block of content) {
    // For tool_use blocks, extract key input parameters as content
    if (block.type === 'tool_use' && block.input) {
      const input = block.input as Record<string, unknown>;
      // Common tool input fields in priority order
      return (
        (input.file_path as string) ||
        (input.command as string) ||
        (input.pattern as string) ||
        (input.query as string) ||
        (input.url as string) ||
        (input.content as string) ||
        (input.prompt as string) ||
        (input.description as string) ||
        ''
      );
    }
    if (block.text) return block.text;
  }
  return '';
}

/**
 * Mark nodes on the active branch (latest leaf → root path).
 */
export function markActiveBranch(roots: OutlineTreeNode[]): void {
  // Find latest leaf by timestamp
  let latestNode: OutlineTreeNode | null = null;
  let latestTime = '';

  function findLatestLeaf(node: OutlineTreeNode): void {
    if (node.children.length === 0 && node.type !== 'branch' && node.type !== 'segment') {
      if (node.timestamp && node.timestamp > latestTime) {
        latestTime = node.timestamp;
        latestNode = node;
      }
    }
    for (const child of node.children) {
      findLatestLeaf(child);
    }
  }

  for (const root of roots) findLatestLeaf(root);
  if (!latestNode) return;

  // Build id→parent map to walk up
  const parentMap = new Map<string, OutlineTreeNode>();
  function buildParentMap(node: OutlineTreeNode): void {
    for (const child of node.children) {
      parentMap.set(child.id, node);
      buildParentMap(child);
    }
  }
  for (const root of roots) buildParentMap(root);

  // Walk up from latest leaf, marking active
  let current: OutlineTreeNode | null | undefined = latestNode;
  while (current) {
    current.isActiveBranch = true;
    current = parentMap.get(current.id);
  }
}

/**
 * Build the complete outline forest from raw JSONL entries.
 * Main entry point called by the API handler.
 */
export function buildOutlineForest(
  allEntries: RawJSONLEntry[],
  sessionId: string,
  detail: OutlineDetail
): OutlineForestResponse {
  // Step 1: Split into segments
  const segments = splitIntoSegments(allEntries);

  let totalMessages = 0;
  let totalBranches = 0;
  let totalForks = 0;

  // Step 2-4: Build tree per segment
  const segmentNodes: OutlineTreeNode[] = segments.map((segment) => {
    const treeRoots = buildTreeFromEntries(segment.entries);

    // Mark active branch (latest leaf → root) in every segment
    markActiveBranch(treeRoots);

    // Count stats
    const stats = countTreeStats(treeRoots);
    totalMessages += stats.messages;
    totalBranches += stats.branches;
    totalForks += stats.forks;

    const segmentNode: OutlineTreeNode = {
      id: `segment-${segment.segmentIndex}`,
      type: 'segment',
      content: `${stats.branches} · ${stats.messages}`,
      timestamp:
        segment.entries.find((e) => e.timestamp)?.timestamp || segment.entries[0]?.timestamp,
      children: treeRoots,
      depth: 0,
      // Default collapse: old segments collapsed, latest expanded
      isCollapsed: segment.segmentIndex < segments.length - 1,
      compactMetadata: segment.compactBoundary
        ? {
            trigger:
              (segment.compactBoundary.compactMetadata?.trigger as 'manual' | 'auto') || 'auto',
            preTokens: segment.compactBoundary.compactMetadata?.preTokens,
            logicalParentUuid: segment.compactBoundary.logicalParentUuid,
          }
        : undefined,
    };

    return segmentNode;
  });

  return {
    segments: segmentNodes,
    totalMessages,
    totalSegments: segments.length,
    totalBranches,
    totalForks,
    sessionId,
    detail,
  };
}

function countTreeStats(nodes: OutlineTreeNode[]): {
  messages: number;
  branches: number;
  forks: number;
} {
  let messages = 0;
  let branches = 0;
  let forks = 0;

  const INTERNAL_FORK_TYPES = new Set(['parallel_tools', 'multi_turn', 'background_task']);

  function walk(node: OutlineTreeNode): void {
    if (node.type === 'user' || node.type === 'assistant' || node.type === 'system') {
      messages++;
    }
    if (node.type === 'branch' && !INTERNAL_FORK_TYPES.has(node.forkType || '')) branches++;
    if (node.forkType && node.type !== 'branch' && !INTERNAL_FORK_TYPES.has(node.forkType)) forks++;
    for (const child of node.children) walk(child);
  }

  for (const node of nodes) walk(node);
  return { messages, branches, forks };
}
