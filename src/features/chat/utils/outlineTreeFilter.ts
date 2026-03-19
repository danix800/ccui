import type { OutlineTreeNode, OutlineDetail } from '@shared/models/api/messages';

/**
 * Filter tree nodes by detail level on the client side.
 * Backend always returns full tree; frontend filters locally.
 */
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
