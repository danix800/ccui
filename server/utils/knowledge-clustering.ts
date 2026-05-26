import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ClusterEntry {
  id: string;
  title: string;
  content: string;
  tags: string[];
  confidence: number;
}

export interface KnowledgeCluster {
  sharedTags: string[];
  entryIds: string[];
  entries: ClusterEntry[];
}

/**
 * Cluster entries by shared tags using Union-Find.
 * Two entries sharing >= minSharedTags tags are considered connected.
 * Returns clusters with >= minClusterSize entries.
 */
export function clusterByTags(
  entries: ClusterEntry[],
  minSharedTags: number = 2,
  minClusterSize: number = 3
): KnowledgeCluster[] {
  if (entries.length < minClusterSize) {
    return [];
  }

  // Union-Find data structure
  const parent = new Map<number, number>();
  const rank = new Map<number, number>();

  function find(x: number): number {
    if (parent.get(x) !== x) {
      parent.set(x, find(parent.get(x)!));
    }
    return parent.get(x)!;
  }

  function union(a: number, b: number): void {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    const rankA = rank.get(ra) ?? 0;
    const rankB = rank.get(rb) ?? 0;
    if (rankA < rankB) {
      parent.set(ra, rb);
    } else if (rankA > rankB) {
      parent.set(rb, ra);
    } else {
      parent.set(rb, ra);
      rank.set(ra, rankA + 1);
    }
  }

  // Initialize Union-Find
  for (let i = 0; i < entries.length; i++) {
    parent.set(i, i);
    rank.set(i, 0);
  }

  // Build adjacency: entries sharing >= minSharedTags tags
  for (let i = 0; i < entries.length; i++) {
    const tagsI = new Set(entries[i].tags);
    for (let j = i + 1; j < entries.length; j++) {
      const shared = entries[j].tags.filter((t) => tagsI.has(t));
      if (shared.length >= minSharedTags) {
        union(i, j);
      }
    }
  }

  // Group entries by root
  const groups = new Map<number, number[]>();
  for (let i = 0; i < entries.length; i++) {
    const root = find(i);
    if (!groups.has(root)) {
      groups.set(root, []);
    }
    groups.get(root)!.push(i);
  }

  // Filter clusters with >= minClusterSize entries and compute shared tags
  const clusters: KnowledgeCluster[] = [];
  for (const indices of groups.values()) {
    if (indices.length < minClusterSize) continue;

    const clusterEntries = indices.map((i) => entries[i]);

    // Compute shared tags: tags that appear in >= 2 entries of the cluster
    const tagCounts = new Map<string, number>();
    for (const entry of clusterEntries) {
      for (const tag of entry.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const sharedTags = [...tagCounts.entries()]
      .filter(([, count]) => count >= minSharedTags)
      .map(([tag]) => tag)
      .sort();

    clusters.push({
      sharedTags,
      entryIds: clusterEntries.map((e) => e.id),
      entries: clusterEntries,
    });

    log.debug('Knowledge cluster formed', {
      size: clusterEntries.length,
      sharedTags,
    });
  }

  log.info('Knowledge clustering complete', {
    inputEntries: entries.length,
    clustersFound: clusters.length,
  });

  return clusters;
}
