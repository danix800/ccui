import type { OutlineTreeNode, OutlineForestResponse } from '@shared/models/api/messages';

export interface BranchOption {
  id: string;
  segmentIndex: number;
  label: string;
  messageCount: number;
  isActive: boolean;
  /** Full cross-segment path for buildLinearView */
  path: string[];
  /** Per-segment paths that compose this branch (for display with compact dividers) */
  segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[];
}

const INTERNAL_FORK_TYPES = new Set(['parallel_tools', 'multi_turn', 'background_task']);

/**
 * Collect all message node IDs in a subtree.
 */
function collectPath(node: OutlineTreeNode): string[] {
  const ids: string[] = [];
  function walk(n: OutlineTreeNode) {
    if (n.type !== 'branch' && n.type !== 'segment' && n.type !== 'fork_point') {
      ids.push(n.id);
    }
    for (const child of n.children) walk(child);
  }
  walk(node);
  return ids;
}

/**
 * Count message nodes in a subtree.
 */
function countMessages(node: OutlineTreeNode): number {
  let count = 0;
  function walk(n: OutlineTreeNode) {
    if (n.type === 'user' || n.type === 'assistant' || n.type === 'system') count++;
    for (const child of n.children) walk(child);
  }
  walk(node);
  return count;
}

/**
 * Check if a subtree contains a node with the given ID.
 */
function containsId(node: OutlineTreeNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  return node.children.some((child) => containsId(child, targetId));
}

interface SegmentBranchInfo {
  segIdx: number;
  segment: OutlineTreeNode;
  branches: OutlineTreeNode[];
  /** The branch (or entire segment if no forks) that continues into the next segment */
  continuationBranchId?: string;
  /** All IDs in the segment's main/continuation chain */
  mainPath: string[];
  mainMessageCount: number;
}

/**
 * Extract branch options with cross-segment linking.
 *
 * Segments are linked via logicalParentUuid: each compact_boundary points to
 * a message in the previous segment. The branch containing that message is
 * the "continuation branch" — not independently selectable, as it's
 * automatically prepended when viewing any descendant branch.
 *
 * Selectable options:
 * - Leaf branches (in the latest segment)
 * - Abandoned branches in any segment (not the continuation branch)
 */
export function extractBranchOptions(treeData: OutlineForestResponse): BranchOption[] {
  const segments = treeData.segments;
  if (segments.length === 0) return [];

  // Step 1: Analyze each segment
  const segInfos: SegmentBranchInfo[] = segments.map((segment) => {
    const segIdx = parseInt(segment.id.replace('segment-', ''), 10) || 0;
    const branches: OutlineTreeNode[] = [];

    function findBranches(node: OutlineTreeNode) {
      if (node.type === 'branch' && node.forkType && !INTERNAL_FORK_TYPES.has(node.forkType)) {
        branches.push(node);
        return;
      }
      for (const child of node.children) findBranches(child);
    }
    findBranches(segment);

    return {
      segIdx,
      segment,
      branches,
      mainPath: collectPath(segment),
      mainMessageCount: countMessages(segment),
    };
  });

  // Step 2: Mark continuation branches using logicalParentUuid
  // Walk backwards: segment N+1's logicalParentUuid points into segment N
  for (let i = 1; i < segInfos.length; i++) {
    const logicalParent = segments[i].compactMetadata?.logicalParentUuid;
    if (!logicalParent) continue;

    const prevInfo = segInfos[i - 1];
    if (prevInfo.branches.length === 0) {
      // No forks in previous segment — the entire segment is the continuation
      prevInfo.continuationBranchId = `main-${prevInfo.segIdx}`;
    } else {
      // Find which branch contains the logicalParentUuid target
      for (const branch of prevInfo.branches) {
        if (containsId(branch, logicalParent)) {
          prevInfo.continuationBranchId = branch.id;
          break;
        }
      }
    }
  }

  // Step 3: Build the continuation chain path (ancestor segments' continuation branches)
  // Walk from first segment forward, accumulating the continuation path
  function buildAncestorPath(upToSegIdx: number): {
    path: string[];
    segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[];
  } {
    const path: string[] = [];
    const segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[] = [];

    for (let i = 0; i <= upToSegIdx; i++) {
      const info = segInfos[i];
      let segPath: string[];
      let segCount: number;

      if (info.branches.length === 0) {
        // No forks — use entire segment
        segPath = info.mainPath;
        segCount = info.mainMessageCount;
      } else if (info.continuationBranchId && info.continuationBranchId !== `main-${info.segIdx}`) {
        // Has forks, continuation is a specific branch
        const contBranch = info.branches.find((b) => b.id === info.continuationBranchId);
        if (contBranch) {
          // Need path from segment root to fork point + continuation branch
          segPath = collectContinuationPath(info.segment, contBranch);
          segCount = countPathMessages(segPath, info.segment);
        } else {
          segPath = info.mainPath;
          segCount = info.mainMessageCount;
        }
      } else {
        segPath = info.mainPath;
        segCount = info.mainMessageCount;
      }

      path.push(...segPath);
      segmentPaths.push({ segmentIndex: info.segIdx, path: segPath, messageCount: segCount });
    }

    return { path, segmentPaths };
  }

  // Step 4: Generate selectable options
  const options: BranchOption[] = [];

  for (let i = 0; i < segInfos.length; i++) {
    const info = segInfos[i];

    if (info.branches.length === 0) {
      // No forks in this segment
      if (info.continuationBranchId) {
        // This segment's main chain continues into a later segment — not selectable
        continue;
      }
      // Leaf segment (latest or no successor) — selectable
      const ancestor = buildAncestorPath(i);
      options.push({
        id: `main-${info.segIdx}`,
        segmentIndex: info.segIdx,
        label: 'main',
        messageCount: ancestor.segmentPaths.reduce((sum, s) => sum + s.messageCount, 0),
        isActive: true,
        path: ancestor.path,
        segmentPaths: ancestor.segmentPaths,
      });
    } else {
      // Has forks — add non-continuation branches as selectable
      info.branches.forEach((branch, branchIdx) => {
        if (branch.id === info.continuationBranchId) {
          // This branch continues into a later segment — not independently selectable
          return;
        }

        // Build path: ancestors up to previous segment + path to fork + this branch
        const ancestor = i > 0 ? buildAncestorPath(i - 1) : { path: [], segmentPaths: [] };
        const branchPath = collectPath(branch);
        // Also need the path from segment root to the fork point
        const prefixPath = collectPathToFork(info.segment, branch);
        const fullPath = [...ancestor.path, ...prefixPath, ...branchPath];
        const branchCount = countMessages(branch);
        const totalCount =
          ancestor.segmentPaths.reduce((sum, s) => sum + s.messageCount, 0) + branchCount;

        options.push({
          id: branch.id,
          segmentIndex: info.segIdx,
          label: `${branchIdx + 1}`,
          messageCount: totalCount,
          isActive: branch.isActiveBranch ?? false,
          path: fullPath,
          segmentPaths: [
            ...ancestor.segmentPaths,
            {
              segmentIndex: info.segIdx,
              path: [...prefixPath, ...branchPath],
              messageCount: branchCount,
            },
          ],
        });
      });
    }
  }

  return options;
}

/**
 * Collect path from segment root to the fork point that contains a target branch,
 * following the linear chain (not entering other branches).
 */
function collectPathToFork(segment: OutlineTreeNode, targetBranch: OutlineTreeNode): string[] {
  const path: string[] = [];

  function walk(node: OutlineTreeNode): boolean {
    if (node.type === 'segment') {
      for (const child of node.children) {
        if (walk(child)) return true;
      }
      return false;
    }

    if (node.type === 'branch') return false; // Don't enter other branches

    // Check if this node's children include the target branch
    if (node.children.some((c) => c.id === targetBranch.id)) {
      path.push(node.id);
      return true; // Found the fork point
    }

    path.push(node.id);

    // Continue down linear chain (skip branch children)
    for (const child of node.children) {
      if (child.type !== 'branch') {
        if (walk(child)) return true;
      } else {
        // Enter branches to check if they lead to the fork
        if (walk(child)) return true;
      }
    }

    path.pop(); // Backtrack
    return false;
  }

  walk(segment);
  return path;
}

/**
 * Collect the continuation path through a segment (root → fork point → continuation branch).
 */
function collectContinuationPath(
  segment: OutlineTreeNode,
  continuationBranch: OutlineTreeNode
): string[] {
  const prefix = collectPathToFork(segment, continuationBranch);
  const branchPath = collectPath(continuationBranch);
  return [...prefix, ...branchPath];
}

/**
 * Count messages for a given path within a segment tree.
 */
function countPathMessages(path: string[], _segment: OutlineTreeNode): number {
  return path.length; // Each ID in path is a message node
}
