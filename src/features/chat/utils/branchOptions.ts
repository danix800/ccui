import type { OutlineTreeNode, OutlineForestResponse } from '@shared/models/api/messages';

export interface BranchOption {
  id: string;
  segmentIndex: number;
  label: string;
  messageCount: number;
  isActive: boolean;
  path: string[];
}

const INTERNAL_FORK_TYPES = new Set(['parallel_tools', 'multi_turn']);

/**
 * Collect all message node IDs in a subtree for buildLinearView path.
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
 * Extract branch options from tree data for the branch selector dropdown.
 * Only includes rewind-type branches (skips parallel_tools/multi_turn).
 */
export function extractBranchOptions(treeData: OutlineForestResponse): BranchOption[] {
  const options: BranchOption[] = [];

  for (const segment of treeData.segments) {
    const segIdx = parseInt(segment.id.replace('segment-', ''), 10) || 0;

    // Find rewind-type branch nodes in this segment
    const branches: OutlineTreeNode[] = [];
    function findBranches(node: OutlineTreeNode, ancestorPath: string[]) {
      if (node.type === 'branch' && node.forkType && !INTERNAL_FORK_TYPES.has(node.forkType)) {
        branches.push(node);
        return; // Don't look inside branches for nested branches (first level only)
      }
      const path =
        node.type !== 'segment' && node.type !== 'branch'
          ? [...ancestorPath, node.id]
          : ancestorPath;
      for (const child of node.children) {
        findBranches(child, path);
      }
    }
    findBranches(segment, []);

    if (branches.length === 0) {
      // No forks — single "main chain" entry
      const allIds = collectPath(segment);
      options.push({
        id: `main-${segIdx}`,
        segmentIndex: segIdx,
        label: 'main',
        messageCount: countMessages(segment),
        isActive: true,
        path: allIds,
      });
    } else {
      // Has forks — one option per branch
      branches.forEach((branch, i) => {
        const branchIds = collectPath(branch);
        options.push({
          id: branch.id,
          segmentIndex: segIdx,
          label: `${i + 1}`,
          messageCount: countMessages(branch),
          isActive: branch.isActiveBranch ?? false,
          path: branchIds,
        });
      });
    }
  }

  return options;
}
