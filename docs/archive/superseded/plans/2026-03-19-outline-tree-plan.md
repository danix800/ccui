---
kind: plan
status: done
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/plans/2026-03-19-outline-tree-plan.md
---

# Outline Tree Audit View Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extend the existing linear Session Outline into a full forest/tree audit view that displays all JSONL messages including compact segments, rewind branches, and fork points — with branch switching in the message panel.

**Architecture:** Backend parses full JSONL into a forest of segments (split by compact_boundary), each containing a multi-way tree (built from parentUuid chains). Frontend renders as a collapsible file-tree, allowing click-to-switch between branches in the message panel.

**Tech Stack:** TypeScript, Zod (validation), React (recursive tree component), Express (API routes), better-sqlite3 (session metadata lookup)

**Key References:**

- Design doc: `docs/plans/2026-03-19-outline-tree-design.md`
- Message structure: `docs/explorations/claude-msg-structure.md` (§2-3, §9 fork classification)
- Existing outline code: `server/projects/claude-sessions.ts:856-1004`, `src/features/chat/components/SessionOutlinePanel.tsx`

---

### Task 1: Add Tree DTOs to Shared Types

**Files:**

- Modify: `shared/models/api/messages.ts:128-157`

**Step 1: Add the new Zod schemas after the existing OutlineResponseDtoSchema**

```typescript
// ============================================================================
// OUTLINE TREE DTOs (Phase 2 — Forest/Branch audit view)
// ============================================================================

export const OutlineNodeTypeSchema = z.enum([
  'user',
  'assistant',
  'system',
  'compact_boundary',
  'compact_summary',
  'fork_point',
  'branch',
  'segment',
]);
export type OutlineNodeType = z.infer<typeof OutlineNodeTypeSchema>;

export const ForkTypeSchema = z.enum([
  'rewind',
  'parallel_tools',
  'auto_continue',
  'multi_turn',
  'background_task',
  'compact',
]);
export type ForkType = z.infer<typeof ForkTypeSchema>;

export const CompactMetadataSchema = z.object({
  trigger: z.enum(['manual', 'auto']),
  preTokens: z.number().optional(),
  logicalParentUuid: z.string().optional(),
});

export const BranchStatsSchema = z.object({
  messageCount: z.number(),
  timeSpan: z.string().optional(),
});

// Recursive schema requires lazy()
export const OutlineTreeNodeSchema: z.ZodType<OutlineTreeNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    type: OutlineNodeTypeSchema,
    content: z.string(),
    timestamp: z.string().optional(),
    children: z.array(OutlineTreeNodeSchema),
    depth: z.number(),
    forkType: ForkTypeSchema.optional(),
    isActiveBranch: z.boolean().optional(),
    isCollapsed: z.boolean().optional(),
    role: z.enum(['user', 'assistant']).optional(),
    messageType: z.enum(['text', 'tool_use', 'tool_result', 'thinking']).optional(),
    toolName: z.string().optional(),
    globalIndex: z.number().optional(),
    compactMetadata: CompactMetadataSchema.optional(),
    branchStats: BranchStatsSchema.optional(),
  })
);

export interface OutlineTreeNode {
  id: string;
  type: OutlineNodeType;
  content: string;
  timestamp?: string;
  children: OutlineTreeNode[];
  depth: number;
  forkType?: ForkType;
  isActiveBranch?: boolean;
  isCollapsed?: boolean;
  role?: 'user' | 'assistant';
  messageType?: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string;
  globalIndex?: number;
  compactMetadata?: z.infer<typeof CompactMetadataSchema>;
  branchStats?: z.infer<typeof BranchStatsSchema>;
}

export const OutlineForestResponseSchema = z.object({
  segments: z.array(OutlineTreeNodeSchema),
  totalMessages: z.number(),
  totalBranches: z.number(),
  totalForks: z.number(),
  sessionId: z.string(),
  detail: OutlineDetailSchema,
});
export type OutlineForestResponse = z.infer<typeof OutlineForestResponseSchema>;
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS (no new errors introduced)

**Step 3: Commit**

```bash
git add shared/models/api/messages.ts
git commit -m "feat(outline): add tree node and forest response DTOs"
```

---

### Task 2: Implement Backend Forest Builder — Segment Splitting

**Files:**

- Create: `server/projects/outline-tree-builder.ts`

**Step 1: Create the segment splitting function**

This file contains the core algorithm. Start with segment splitting — take raw JSONL entries and split them by `compact_boundary` into segments.

```typescript
import type {
  OutlineTreeNode,
  OutlineNodeType,
  ForkType,
  OutlineDetail,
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
    content: string | Array<{ type: string; text?: string; name?: string; id?: string }>;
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
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add server/projects/outline-tree-builder.ts
git commit -m "feat(outline): add segment splitting for JSONL forest"
```

---

### Task 3: Implement Backend Forest Builder — Tree Construction & Fork Classification

**Files:**

- Modify: `server/projects/outline-tree-builder.ts`

**Step 1: Add tree building within a segment**

Add functions: `buildTreeFromSegment()`, `classifyFork()`, `markActiveBranch()`.

```typescript
// --- Add after splitIntoSegments ---

// Entry types that participate in the message chain (have uuid)
const CHAIN_TYPES = new Set(['user', 'assistant', 'system', 'progress']);

// Entry types to skip entirely (no uuid, not part of chain)
const SKIP_TYPES = new Set(['queue-operation', 'last-prompt', 'result', 'file-history-snapshot']);

/**
 * Build a multi-way tree from entries within a single segment.
 */
function buildTreeFromEntries(entries: RawJSONLEntry[]): OutlineTreeNode[] {
  // Filter to entries with uuid
  const chainEntries = entries.filter((e) => e.uuid && !SKIP_TYPES.has(e.type) && !e.isSidechain);

  if (chainEntries.length === 0) return [];

  // Build maps
  const entryMap = new Map<string, RawJSONLEntry>();
  const childrenMap = new Map<string, RawJSONLEntry[]>();

  for (const entry of chainEntries) {
    entryMap.set(entry.uuid!, entry);
    const parentId = entry.parentUuid || '';
    if (!childrenMap.has(parentId)) childrenMap.set(parentId, []);
    childrenMap.get(parentId)!.push(entry);
  }

  // Find roots (parentUuid is null/empty/"")
  const roots = chainEntries.filter((e) => !e.parentUuid || e.parentUuid === '');

  // Recursive tree builder
  function buildNode(entry: RawJSONLEntry, depth: number): OutlineTreeNode {
    const children = childrenMap.get(entry.uuid!) || [];
    const nodeType = mapEntryToNodeType(entry);
    const { messageType, toolName } = detectMessageType(entry);
    const content = extractContent(entry);

    const node: OutlineTreeNode = {
      id: entry.uuid!,
      type: nodeType,
      content: truncateToFirstSentence(content),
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
        const branch = buildBranchContainer(child, depth + 1, forkType);
        return branch;
      });
    }

    return node;
  }

  return roots.map((root) => buildNode(root, 0));
}

/**
 * Wrap a fork child and its descendants into a branch container node.
 */
function buildBranchContainer(
  branchRoot: RawJSONLEntry,
  depth: number,
  forkType: ForkType
): OutlineTreeNode {
  // Collect all messages in this branch linearly
  const branchId = `branch-${branchRoot.uuid}`;

  // Build subtree from branchRoot
  const subtreeNodes: OutlineTreeNode[] = [];
  function collectLinear(entry: RawJSONLEntry, d: number): OutlineTreeNode {
    const nodeType = mapEntryToNodeType(entry);
    const { messageType, toolName } = detectMessageType(entry);
    const content = extractContent(entry);

    const node: OutlineTreeNode = {
      id: entry.uuid!,
      type: nodeType,
      content: truncateToFirstSentence(content),
      timestamp: entry.timestamp,
      children: [],
      depth: d,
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

    subtreeNodes.push(node);
    return node;
  }

  // Use buildNode recursively for the subtree — but we already have buildTreeFromEntries
  // Actually: build the branch root as a normal node, then wrap it
  // For simplicity, reuse the recursive builder
  const chainEntries: RawJSONLEntry[] = [];
  const entryMap = new Map<string, RawJSONLEntry>();
  const childrenMap = new Map<string, RawJSONLEntry[]>();

  // We need access to the full segment entries to traverse children
  // This function should be called with access to the full childrenMap
  // Refactor: pass childrenMap and entryMap as params

  // For now, return a placeholder — will be refactored in the actual implementation
  return {
    id: branchId,
    type: 'branch',
    content: '',
    depth,
    children: [], // populated during full build
    forkType,
  };
}

/**
 * Classify a fork based on parent and children types.
 * See claude-msg-structure.md §9 for rules.
 */
function classifyFork(parent: RawJSONLEntry, children: RawJSONLEntry[]): ForkType {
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
    if (block.text) return block.text;
  }
  return '';
}

function truncateToFirstSentence(text: string): string {
  if (!text) return '';
  // Strip XML tags
  const clean = text.replace(/<[^>]+>/g, '').trim();
  // Find first sentence boundary
  const match = clean.match(/^(.{1,80}[.!？。])\s/);
  if (match) return match[1];
  return clean.length > 80 ? clean.slice(0, 80) + '…' : clean;
}
```

**Step 2: Add active branch marking**

```typescript
/**
 * Mark nodes on the active branch (latest leaf → root path).
 */
function markActiveBranch(roots: OutlineTreeNode[]): void {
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
```

**Step 3: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/projects/outline-tree-builder.ts
git commit -m "feat(outline): add tree construction and fork classification"
```

---

### Task 4: Implement Backend Forest Builder — Main Entry Point

**Files:**

- Modify: `server/projects/outline-tree-builder.ts`
- Modify: `server/projects/claude-sessions.ts`

**Step 1: Add the main `buildOutlineForest()` export function**

At the end of `outline-tree-builder.ts`:

```typescript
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

    // Mark active branch in last segment
    if (segment.segmentIndex === segments.length - 1) {
      markActiveBranch(treeRoots);
    }

    // Count stats
    const stats = countTreeStats(treeRoots);
    totalMessages += stats.messages;
    totalBranches += stats.branches;
    totalForks += stats.forks;

    const segmentNode: OutlineTreeNode = {
      id: `segment-${segment.segmentIndex}`,
      type: 'segment',
      content: `Segment ${segment.segmentIndex + 1} (${segment.entries.length} entries)`,
      timestamp: segment.entries[0]?.timestamp,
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

  // Step 5: Detail filtering is done on the frontend (see design §6.2)
  // Backend always returns full tree

  return {
    segments: segmentNodes,
    totalMessages,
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

  function walk(node: OutlineTreeNode): void {
    if (node.type === 'user' || node.type === 'assistant' || node.type === 'system') {
      messages++;
    }
    if (node.type === 'branch') branches++;
    if (node.forkType) forks++;
    for (const child of node.children) walk(child);
  }

  for (const node of nodes) walk(node);
  return { messages, branches, forks };
}
```

**Step 2: Add `getSessionOutlineTree()` in `claude-sessions.ts`**

Add after the existing `getSessionOutline()` function (around line 1004):

```typescript
import { buildOutlineForest } from '@server/projects/outline-tree-builder';
import type { OutlineForestResponse } from '@shared/models/api/messages';

export async function getSessionOutlineTree(
  projectName: string,
  sessionId: string,
  detail: OutlineDetail = 'full'
): Promise<OutlineForestResponse | null> {
  // Reuse existing JSONL loading logic
  const projectDir = getProjectDir(projectName);
  if (!projectDir) return null;

  const jsonlPath = path.join(projectDir, `${sessionId}.jsonl`);
  if (!fs.existsSync(jsonlPath)) return null;

  const content = fs.readFileSync(jsonlPath, 'utf-8');
  const lines = content.split('\n').filter(Boolean);

  const entries = lines
    .map((line, index) => {
      try {
        const parsed = JSON.parse(line);
        return { ...parsed, globalIndex: index };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  // Filter to this session
  const sessionEntries = entries.filter(
    (e: Record<string, unknown>) => !e.sessionId || e.sessionId === sessionId
  );

  return buildOutlineForest(sessionEntries, sessionId, detail);
}
```

**Step 3: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/projects/outline-tree-builder.ts server/projects/claude-sessions.ts
git commit -m "feat(outline): add forest builder entry point and session integration"
```

---

### Task 5: Register Backend API Routes

**Files:**

- Modify: `server/routes/internal/projects.ts`

**Step 1: Add `/outline/tree` route**

Add after the existing `/outline` route (around line 107):

```typescript
import { getSessionOutlineTree } from '@server/projects/claude-sessions';

// Outline tree (forest view — Phase 2)
router.get(
  '/projects/:projectName/sessions/:sessionId/outline/tree',
  localhostOnly,
  async (req: Request, res: Response) => {
    const { projectName, sessionId: rawSessionId } = req.params;
    const detail = (req.query.detail as string) || 'full';

    // Resolve app-session ID to provider session ID
    const sessionId = resolveProviderSessionId(projectName, rawSessionId) || rawSessionId;

    const forest = await getSessionOutlineTree(projectName, sessionId, detail as OutlineDetail);
    if (!forest) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json(forest);
  }
);
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add server/routes/internal/projects.ts
git commit -m "feat(outline): register /outline/tree API route"
```

---

### Task 6: Add Frontend API Methods

**Files:**

- Modify: `src/utils/api.ts`

**Step 1: Add `sessionOutlineTree` method**

Add after the existing `sessionOutline` method (around line 142):

```typescript
sessionOutlineTree: (
  projectName: string,
  sessionId: string,
  detail: string = 'full'
): Promise<Response> => {
  const params = new URLSearchParams();
  if (detail) params.set('detail', detail);
  return authenticatedFetch(
    `/api/projects/${projectName}/sessions/${sessionId}/outline/tree?${params.toString()}`
  );
},
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/utils/api.ts
git commit -m "feat(outline): add sessionOutlineTree API method"
```

---

### Task 7: Extend `useSessionOutline` Hook for Tree Data

**Files:**

- Modify: `src/features/chat/hooks/useSessionOutline.ts`

**Step 1: Add tree mode state and fetch logic**

Extend the hook to support both linear (existing) and tree (new) modes. Add:

- `treeData: OutlineForestResponse | null` state
- `collapseState: Map<string, boolean>` for fold/unfold tracking
- `viewingBranch: ViewingBranch | null` for branch switching
- `fetchTree()` function that calls the new API
- `toggleNode(nodeId)`, `switchBranch(path, segmentIndex)`, `returnToActiveBranch()` callbacks

The hook should detect whether the panel is in tree mode (new) or linear mode (legacy) based on a `mode` parameter. Default to tree mode.

```typescript
// New state
const [treeData, setTreeData] = useState<OutlineForestResponse | null>(null);
const [collapseState, setCollapseState] = useState<Map<string, boolean>>(new Map());
const [viewingBranch, setViewingBranch] = useState<ViewingBranch | null>(null);

// Collapse/expand toggle
const toggleNode = useCallback((nodeId: string) => {
  setCollapseState((prev) => {
    const next = new Map(prev);
    next.set(nodeId, !prev.get(nodeId));
    return next;
  });
}, []);

// Branch switching
const switchBranch = useCallback((path: string[], segmentIndex: number, label?: string) => {
  setViewingBranch({ path, segmentIndex, isActive: false, label });
}, []);

const returnToActiveBranch = useCallback(() => {
  setViewingBranch(null);
}, []);
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/hooks/useSessionOutline.ts
git commit -m "feat(outline): extend useSessionOutline hook for tree data"
```

---

### Task 8: Create Recursive Tree UI Components

**Files:**

- Create: `src/features/chat/components/OutlineTree/OutlineTreeNode.tsx`
- Create: `src/features/chat/components/OutlineTree/SegmentHeader.tsx`
- Create: `src/features/chat/components/OutlineTree/BranchContainer.tsx`
- Create: `src/features/chat/components/OutlineTree/CompactDivider.tsx`
- Create: `src/features/chat/components/OutlineTree/index.tsx`

**Step 1: Create the recursive OutlineTreeNode component**

The core recursive renderer. Delegates to specialized sub-components based on `node.type`:

```typescript
// OutlineTreeNode.tsx
interface OutlineTreeNodeProps {
  node: OutlineTreeNode;
  collapseState: Map<string, boolean>;
  onToggle: (nodeId: string) => void;
  onNavigate: (messageId: string) => void;
  onSwitchBranch: (path: string[], segmentIndex: number, label?: string) => void;
  activeMessageIds?: Set<string>;
  detail: OutlineDetail;
}
```

Renders differently per `node.type`:

- `segment` → `<SegmentHeader>` + recursion into children
- `branch` → `<BranchContainer>` + recursion into children
- `compact_boundary` → `<CompactDivider>`
- `user/assistant/system` → message entry button (reuse style from existing panel)

**Step 2: Create SegmentHeader, BranchContainer, CompactDivider**

Each is a small focused component:

- `SegmentHeader`: collapsible header with entry count, compact metadata
- `BranchContainer`: left-border colored line (green=active, gray=abandoned), fold/unfold, branch stats
- `CompactDivider`: horizontal line with trigger/tokens info

**Step 3: Create index.tsx barrel**

Re-exports `OutlineTreeNode` as default component.

**Step 4: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 5: Commit**

```bash
git add src/features/chat/components/OutlineTree/
git commit -m "feat(outline): add recursive tree UI components"
```

---

### Task 9: Integrate Tree View into SessionOutlinePanel

**Files:**

- Modify: `src/features/chat/components/SessionOutlinePanel.tsx`

**Step 1: Add tree rendering mode**

Add a toggle between "linear" (existing) and "tree" (new) view modes in the panel header. When tree mode is active, render `OutlineTreeNode` recursively from `treeData.segments`.

Keep the existing linear list rendering for backward compatibility — it's the fallback when tree data is not available.

Add new props:

```typescript
// New props for tree mode
treeData?: OutlineForestResponse | null;
collapseState?: Map<string, boolean>;
onToggleNode?: (nodeId: string) => void;
onSwitchBranch?: (path: string[], segmentIndex: number, label?: string) => void;
viewingBranch?: ViewingBranch | null;
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/components/SessionOutlinePanel.tsx
git commit -m "feat(outline): integrate tree view into outline panel"
```

---

### Task 10: Add `buildLinearView()` to messageConverter

**Files:**

- Modify: `src/utils/messageConverter.ts`

**Step 1: Add the function after `filterActiveBranch()`**

```typescript
/**
 * Build a linear message view from a specific branch path.
 * Used when viewing non-active branches in the outline tree.
 */
export function buildLinearView<T extends { id?: string; parentUuid?: string }>(
  messages: T[],
  branchPath: string[]
): T[] {
  if (!branchPath.length) return messages;

  const pathSet = new Set(branchPath);
  return messages.filter((msg) => {
    // Messages on the branch path
    if (msg.id && pathSet.has(msg.id)) return true;
    // Metadata messages (no id) whose parent is on the path
    if (!msg.id && msg.parentUuid && pathSet.has(msg.parentUuid)) return true;
    return false;
  });
}
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/utils/messageConverter.ts
git commit -m "feat(outline): add buildLinearView for branch switching"
```

---

### Task 11: Add Branch Switching to ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`
- Create: `src/features/chat/components/BranchBanner.tsx`

**Step 1: Create BranchBanner component**

A simple banner shown when viewing a non-active branch:

```typescript
interface BranchBannerProps {
  label?: string;
  onReturn: () => void;
}
```

Renders: fork icon + "正在查看废弃分支" + label + [返回活跃链] button.

**Step 2: Add viewingBranch state to ChatInterface**

Wire the outline panel's `onSwitchBranch` callback to set `viewingBranch` state. When active:

- Filter displayed messages through `buildLinearView()` using the branch path
- Show `BranchBanner` at top of message area
- Disable chat input

**Step 3: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx src/features/chat/components/BranchBanner.tsx
git commit -m "feat(outline): add branch switching and banner to ChatInterface"
```

---

### Task 12: Detail Filtering on Frontend

**Files:**

- Create: `src/features/chat/utils/outlineTreeFilter.ts`

**Step 1: Implement client-side detail filtering**

Per design §6.2, backend always returns `full` tree. Frontend filters locally:

```typescript
import type { OutlineTreeNode, OutlineDetail } from '@shared/models/api/messages';

export function filterTreeByDetail(
  node: OutlineTreeNode,
  detail: OutlineDetail
): OutlineTreeNode | null {
  // Structure nodes always kept
  const structureTypes = ['segment', 'branch', 'compact_boundary', 'compact_summary', 'fork_point'];
  if (structureTypes.includes(node.type)) {
    const filteredChildren = node.children
      .map((c) => filterTreeByDetail(c, detail))
      .filter(Boolean) as OutlineTreeNode[];
    return { ...node, children: filteredChildren };
  }

  // Message nodes filtered by detail
  switch (detail) {
    case 'user_only':
      return node.role === 'user' ? { ...node, children: [] } : null;
    case 'with_reply':
      return node.role === 'user' || (node.role === 'assistant' && node.messageType === 'text')
        ? { ...node, children: [] }
        : null;
    case 'with_all_text':
      return node.role === 'user' || (node.role === 'assistant' && node.messageType === 'text')
        ? { ...node, children: [] }
        : null;
    case 'full':
      return node;
    default:
      return node;
  }
}
```

**Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/utils/outlineTreeFilter.ts
git commit -m "feat(outline): add client-side detail filtering for tree view"
```

---

### Task 13: Full Integration Test with Real JSONL Data

**Files:**

- Uses existing test sessions at `~/.claude/projects/-Users-dingfei-Sources-claudecodeui--claude-code-ui-test-sessions/`

**Step 1: Start dev server**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run dev
```

**Step 2: Test the tree API endpoint**

Use curl to test with known sessions from `claude-msg-structure.md`:

```bash
# Linear session (af85bf61) — should produce single segment, no forks
curl -s http://localhost:PORT/api/projects/PROJECTNAME/sessions/af85bf61.../outline/tree?detail=full | jq '.segments | length'
# Expected: 1

# Rewind session (180fc2b9) — should produce single segment, 4 fork points
curl -s http://localhost:PORT/api/projects/PROJECTNAME/sessions/180fc2b9.../outline/tree?detail=full | jq '.totalForks'
# Expected: 4

# Multi-compact session (b6c87e22) — should produce 5 segments
curl -s http://localhost:PORT/api/projects/PROJECTNAME/sessions/b6c87e22.../outline/tree?detail=full | jq '.segments | length'
# Expected: 5
```

**Step 3: Visual test in browser**

Open the test-sessions project in CCUI, select a session with rewind history, toggle the outline panel, verify:

- Tree renders with segments and branches
- Collapsed/expanded states work
- Click on abandoned branch switches message panel view
- "Return to active" banner works

**Step 4: Run full check**

```bash
npm run check
```

Expected: PASS

**Step 5: Commit any fixes**

```bash
git add -A
git commit -m "fix(outline): integration fixes from real JSONL testing"
```

---

### Task 14: Final Cleanup and Verification

**Step 1: Run full quality check**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/outline-tree && npm run check
```

Expected: PASS (typecheck + lint + format)

**Step 2: Review all changes**

```bash
git log --oneline feature/outline-tree ^main
git diff main...feature/outline-tree --stat
```

**Step 3: Stop dev server**

```bash
npm run dev:stop
```
