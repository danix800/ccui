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

// Suppress unused import warnings — these will be used in Tasks 3-4
void (undefined as unknown as OutlineTreeNode);
void (undefined as unknown as OutlineNodeType);
void (undefined as unknown as ForkType);
void (undefined as unknown as OutlineDetail);
