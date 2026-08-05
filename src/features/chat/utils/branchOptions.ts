import type { OutlineTreeNode, OutlineForestResponse } from '@shared/models/api/messages';

export interface BranchOption {
  id: string;
  segmentIndex: number;
  /** Hierarchical label like "1", "2.1", "2.2.3" */
  label: string;
  messageCount: number;
  isActive: boolean;
  /** Full cross-segment path for buildLinearView */
  path: string[];
  /** Per-segment paths that compose this branch */
  segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[];
  /** Continuation branches are shown but not selectable */
  disabled?: boolean;
}

// Kept in sync with:
//   - server/projects/outline-tree-builder.ts countTreeStats INTERNAL_FORK_TYPES
//   - src/features/chat/components/OutlineTree/OutlineTreeNode.tsx isParallel
// Spec: docs/features/outline-fork-classify-fix/spec.md §3.
const INTERNAL_FORK_TYPES = new Set([
  'parallel_tools',
  'multi_turn',
  'background_task',
  'hook_attachment',
  'unknown',
]);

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

function countMessages(node: OutlineTreeNode): number {
  let count = 0;
  function walk(n: OutlineTreeNode) {
    if (n.type === 'user' || n.type === 'assistant' || n.type === 'system') count++;
    for (const child of n.children) walk(child);
  }
  walk(node);
  return count;
}

function containsId(node: OutlineTreeNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  return node.children.some((child) => containsId(child, targetId));
}

/**
 * Compute hierarchical branch labels (e.g., "1", "2.1", "2.2.3")
 * and collect all real (non-internal) branches with their labels.
 * Returns a map of branchId → hierarchical label.
 */
export function computeBranchLabels(treeData: OutlineForestResponse): Map<string, string> {
  const labels = new Map<string, string>();

  for (const segment of treeData.segments) {
    function assignLabels(node: OutlineTreeNode, prefix: string) {
      // Find real fork points (nodes with real branch children)
      const realBranches = node.children.filter(
        (c) => c.type === 'branch' && c.forkType && !INTERNAL_FORK_TYPES.has(c.forkType)
      );

      if (realBranches.length > 0) {
        realBranches.forEach((branch, idx) => {
          const label = prefix ? `${prefix}.${idx + 1}` : `${idx + 1}`;
          labels.set(branch.id, label);
          // Recurse into branch to find nested forks
          for (const child of branch.children) {
            assignLabels(child, label);
          }
        });
      } else {
        // Continue down linear chain or internal forks
        for (const child of node.children) {
          if (
            child.type === 'branch' &&
            child.forkType &&
            INTERNAL_FORK_TYPES.has(child.forkType)
          ) {
            // Internal fork branch — recurse into its children
            for (const grandchild of child.children) {
              assignLabels(grandchild, prefix);
            }
          } else if (child.type !== 'branch') {
            assignLabels(child, prefix);
          }
        }
      }
    }

    assignLabels(segment, '');
  }

  return labels;
}

interface SegmentInfo {
  segIdx: number;
  segment: OutlineTreeNode;
  continuationBranchId?: string;
}

/**
 * Extract branch options with cross-segment linking and hierarchical labels.
 * Includes ALL branches — continuation branches marked as disabled.
 */
export function extractBranchOptions(treeData: OutlineForestResponse): BranchOption[] {
  const segments = treeData.segments;
  if (segments.length === 0) return [];

  const branchLabels = computeBranchLabels(treeData);

  // Step 1: Analyze segments and find all real branches (including nested)
  const segInfos: SegmentInfo[] = segments.map((segment) => ({
    segIdx: parseInt(segment.id.replace('segment-', ''), 10) || 0,
    segment,
  }));

  // Step 2: Mark continuation branches
  for (let i = 1; i < segInfos.length; i++) {
    const logicalParent = segments[i].compactMetadata?.logicalParentUuid;
    if (!logicalParent) continue;

    const prevInfo = segInfos[i - 1];
    // Find which branch in previous segment contains the logicalParentUuid target
    const allBranches = findAllRealBranches(prevInfo.segment);
    if (allBranches.length === 0) {
      prevInfo.continuationBranchId = `main-${prevInfo.segIdx}`;
    } else {
      let found = false;
      for (const branch of allBranches) {
        if (containsId(branch, logicalParent)) {
          prevInfo.continuationBranchId = branch.id;
          found = true;
          break;
        }
      }
      // Fallback: if logicalParentUuid doesn't resolve, use the active branch
      if (!found) {
        const activeBranch = allBranches.find((b) => b.isActiveBranch);
        if (activeBranch) {
          prevInfo.continuationBranchId = activeBranch.id;
        }
      }
    }
  }

  // Step 3: Build options
  const options: BranchOption[] = [];

  for (let i = 0; i < segInfos.length; i++) {
    const info = segInfos[i];
    const allBranches = findAllRealBranches(info.segment);

    if (allBranches.length === 0) {
      // No forks — single main chain entry
      const isContinuation = !!info.continuationBranchId;
      const mainPath = collectPath(info.segment);
      const mainCount = countMessages(info.segment);

      // Build full path including ancestors
      const ancestorData = buildAncestorPath(segInfos, segments, i - 1);
      const fullPath = [...ancestorData.path, ...mainPath];
      const totalCount = ancestorData.totalCount + mainCount;

      options.push({
        id: `main-${info.segIdx}`,
        segmentIndex: info.segIdx,
        label: 'main',
        messageCount: totalCount,
        isActive: !isContinuation,
        path: fullPath,
        segmentPaths: [
          ...ancestorData.segmentPaths,
          { segmentIndex: info.segIdx, path: mainPath, messageCount: mainCount },
        ],
        disabled: isContinuation,
      });
    } else {
      // Has forks — add all branches
      for (const branch of allBranches) {
        const label = branchLabels.get(branch.id) || '?';
        const isContinuation = branch.id === info.continuationBranchId;
        // Non-leaf branches (have sub-branches) are not selectable
        const hasChildren = allBranches.some(
          (other) =>
            other.id !== branch.id && (branchLabels.get(other.id) || '').startsWith(label + '.')
        );
        const branchPath = collectPath(branch);
        const branchCount = countMessages(branch);

        const ancestorData = buildAncestorPath(segInfos, segments, i - 1);
        const prefixPath = collectPathToFork(info.segment, branch);
        const fullPath = [...ancestorData.path, ...prefixPath, ...branchPath];
        const totalCount = ancestorData.totalCount + branchCount;

        options.push({
          id: branch.id,
          segmentIndex: info.segIdx,
          label,
          messageCount: totalCount,
          isActive: branch.isActiveBranch ?? false,
          path: fullPath,
          segmentPaths: [
            ...ancestorData.segmentPaths,
            {
              segmentIndex: info.segIdx,
              path: [...prefixPath, ...branchPath],
              messageCount: branchCount,
            },
          ],
          disabled: isContinuation || hasChildren,
        });
      }
    }
  }

  return options;
}

/** Find all real (non-internal) branch nodes in a segment, including nested ones. */
function findAllRealBranches(segment: OutlineTreeNode): OutlineTreeNode[] {
  const branches: OutlineTreeNode[] = [];
  function walk(node: OutlineTreeNode) {
    if (node.type === 'branch' && node.forkType && !INTERNAL_FORK_TYPES.has(node.forkType)) {
      branches.push(node);
      // Also look inside this branch for nested forks
      for (const child of node.children) walk(child);
      return;
    }
    for (const child of node.children) walk(child);
  }
  walk(segment);
  return branches;
}

/** Build ancestor continuation path up to (and including) the given segment index. */
function buildAncestorPath(
  segInfos: SegmentInfo[],
  segments: OutlineTreeNode[],
  upToIdx: number
): {
  path: string[];
  segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[];
  totalCount: number;
} {
  const path: string[] = [];
  const segmentPaths: { segmentIndex: number; path: string[]; messageCount: number }[] = [];
  let totalCount = 0;

  for (let i = 0; i <= upToIdx && i < segInfos.length; i++) {
    const info = segInfos[i];
    const allBranches = findAllRealBranches(info.segment);
    let segPath: string[];
    let segCount: number;

    if (
      allBranches.length === 0 ||
      !info.continuationBranchId ||
      info.continuationBranchId === `main-${info.segIdx}`
    ) {
      segPath = collectPath(info.segment);
      segCount = countMessages(info.segment);
    } else {
      const contBranch = allBranches.find((b) => b.id === info.continuationBranchId);
      if (contBranch) {
        const prefix = collectPathToFork(info.segment, contBranch);
        const branchIds = collectPath(contBranch);
        segPath = [...prefix, ...branchIds];
        segCount = segPath.length;
      } else {
        segPath = collectPath(info.segment);
        segCount = countMessages(info.segment);
      }
    }

    path.push(...segPath);
    segmentPaths.push({ segmentIndex: info.segIdx, path: segPath, messageCount: segCount });
    totalCount += segCount;
  }

  return { path, segmentPaths, totalCount };
}

/** Collect path from segment root to the fork point containing a target branch.
 *  Enters branch nodes to handle nested forks. */
function collectPathToFork(segment: OutlineTreeNode, targetBranch: OutlineTreeNode): string[] {
  const path: string[] = [];

  function walk(node: OutlineTreeNode): boolean {
    if (node.type === 'segment') {
      for (const child of node.children) {
        if (walk(child)) return true;
      }
      return false;
    }

    // For branch nodes: enter them to search for nested fork points
    // but don't add the branch wrapper ID itself to the path
    if (node.type === 'branch') {
      for (const child of node.children) {
        if (walk(child)) return true;
      }
      return false;
    }

    // Check if this node's children include the target branch
    if (node.children.some((c) => c.id === targetBranch.id)) {
      path.push(node.id);
      return true;
    }

    path.push(node.id);
    for (const child of node.children) {
      if (walk(child)) return true;
    }
    path.pop();
    return false;
  }

  walk(segment);
  return path;
}
