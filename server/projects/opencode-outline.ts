/**
 * OpenCode Outline
 *
 * Generates outline views (linear, tree, raw) for OpenCode sessions
 * by reading from the OpenCode SQLite database.
 */

import { runOpencodeLocalDbQuery, normalizeToolName } from '@server/projects/opencode-sessions';

import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineResponseDto,
  OutlineForestResponse,
  OutlineTreeNode,
  RawOutlineResponse,
} from '@shared/models/api/messages';

// ======================== Types ========================

interface MessageRow {
  [key: string]: unknown;
  id?: string;
  timeCreated?: number;
  role?: string;
}

interface PartRow {
  [key: string]: unknown;
  messageId?: string;
  type?: string;
  text?: string;
  tool?: string;
  callID?: string;
  stateInput?: string;
  metadataInput?: string;
  stateOutput?: string;
  stateError?: string;
  stateStatus?: string;
}

interface ParsedPart {
  type: string;
  text?: string;
  tool?: string;
  callID?: string;
  stateInput?: string;
  metadataInput?: string;
  stateOutput?: string;
  stateError?: string;
  stateStatus?: string;
}

// ======================== Helpers ========================

function truncateToFirstSentence(text: string, maxLen = 120): string {
  const clean = text.replace(/\n/g, ' ').trim();
  const sentenceEnd = clean.search(/[.!?]\s/);
  if (sentenceEnd > 0 && sentenceEnd < maxLen) {
    return clean.slice(0, sentenceEnd + 1);
  }
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen) + '…';
}

function queryMessagesAndParts(sessionId: string): {
  messages: MessageRow[];
  partsByMessage: Map<string, ParsedPart[]>;
} {
  const messages = runOpencodeLocalDbQuery<MessageRow>(
    `SELECT id, time_created AS timeCreated, json_extract(data, '$.role') AS role
     FROM message
     WHERE session_id = ?
     ORDER BY time_created ASC, rowid ASC`,
    [sessionId]
  );

  const partRows = runOpencodeLocalDbQuery<PartRow>(
    `SELECT message_id AS messageId,
            json_extract(data, '$.type') AS type,
            substr(json_extract(data, '$.text'), 1, 20000) AS text,
            json_extract(data, '$.tool') AS tool,
            json_extract(data, '$.callID') AS callID,
            substr(json_extract(data, '$.state.input'), 1, 20000) AS stateInput,
            substr(json_extract(data, '$.metadata.input'), 1, 20000) AS metadataInput,
            substr(json_extract(data, '$.state.output'), 1, 20000) AS stateOutput,
            substr(json_extract(data, '$.state.error'), 1, 20000) AS stateError,
            json_extract(data, '$.state.status') AS stateStatus
     FROM part
     WHERE session_id = ?
     ORDER BY time_created ASC, rowid ASC`,
    [sessionId]
  );

  const partsByMessage = new Map<string, ParsedPart[]>();
  for (const row of partRows) {
    if (typeof row.messageId !== 'string' || typeof row.type !== 'string') continue;
    const existing = partsByMessage.get(row.messageId) ?? [];
    existing.push({
      type: row.type,
      text: typeof row.text === 'string' ? row.text : undefined,
      tool: typeof row.tool === 'string' ? row.tool : undefined,
      callID: typeof row.callID === 'string' ? row.callID : undefined,
      stateInput: typeof row.stateInput === 'string' ? row.stateInput : undefined,
      metadataInput: typeof row.metadataInput === 'string' ? row.metadataInput : undefined,
      stateOutput: typeof row.stateOutput === 'string' ? row.stateOutput : undefined,
      stateError: typeof row.stateError === 'string' ? row.stateError : undefined,
      stateStatus: typeof row.stateStatus === 'string' ? row.stateStatus : undefined,
    });
    partsByMessage.set(row.messageId, existing);
  }

  return { messages, partsByMessage };
}

// ======================== Outline (Linear) ========================

export function getOpencodeSessionOutline(
  sessionId: string,
  detail: OutlineDetail = 'user_only'
): OutlineResponseDto {
  const { messages, partsByMessage } = queryMessagesAndParts(sessionId);

  type CandidateEntry = OutlineEntryDto & { _role: string };
  const candidates: CandidateEntry[] = [];
  let totalMessages = 0;
  let totalUserMessages = 0;
  let globalIndex = 0;

  for (const msg of messages) {
    if (typeof msg.id !== 'string') continue;
    const role = msg.role;
    if (role !== 'user' && role !== 'assistant') continue;

    totalMessages++;
    const timestamp =
      typeof msg.timeCreated === 'number' ? new Date(msg.timeCreated).toISOString() : '';
    const parts = partsByMessage.get(msg.id) ?? [];

    if (role === 'user') {
      totalUserMessages++;
      const textContent = parts
        .filter((p) => p.type === 'text')
        .map((p) => p.text ?? '')
        .filter(Boolean)
        .join('\n')
        .trim();
      if (!textContent) {
        globalIndex++;
        continue;
      }
      candidates.push({
        _role: 'user',
        id: `oc-${msg.id}-${globalIndex}`,
        content: truncateToFirstSentence(textContent),
        role: 'user',
        timestamp,
        globalIndex,
        messageType: 'text',
      });
      globalIndex++;
      continue;
    }

    // assistant message — process parts in order
    for (const part of parts) {
      if (part.type === 'text') {
        const text = (part.text ?? '').trim();
        if (!text) continue;
        candidates.push({
          _role: 'assistant',
          id: `oc-${msg.id}-text-${globalIndex}`,
          content: truncateToFirstSentence(text),
          role: 'assistant',
          timestamp,
          globalIndex,
          messageType: 'text',
        });
        globalIndex++;
      } else if (part.type === 'reasoning') {
        const text = (part.text ?? '').trim();
        if (!text) continue;
        candidates.push({
          _role: 'assistant',
          id: `oc-${msg.id}-think-${globalIndex}`,
          content: truncateToFirstSentence(text),
          role: 'assistant',
          timestamp,
          globalIndex,
          messageType: 'thinking',
        });
        globalIndex++;
      } else if (part.type === 'tool') {
        const toolName = normalizeToolName(part.tool ?? 'tool');
        candidates.push({
          _role: 'assistant',
          id: `oc-${msg.id}-tu-${globalIndex}`,
          content: `tool_use: ${toolName}`,
          role: 'assistant',
          timestamp,
          globalIndex,
          messageType: 'tool_use',
          toolName,
        });
        globalIndex++;

        // Generate tool_result entry
        const output = part.stateError || part.stateOutput || '';
        const resultContent = output
          ? truncateToFirstSentence(typeof output === 'string' ? output : String(output))
          : 'tool_result';
        candidates.push({
          _role: 'assistant',
          id: `oc-${msg.id}-tr-${globalIndex}`,
          content: resultContent,
          role: 'assistant',
          timestamp,
          globalIndex,
          messageType: 'tool_result',
          toolName,
        });
        globalIndex++;
      } else if (part.type === 'compaction') {
        candidates.push({
          _role: 'assistant',
          id: `compact-${globalIndex}`,
          content: 'compact',
          role: 'assistant',
          timestamp,
          globalIndex,
          messageType: 'compact_boundary',
        });
        globalIndex++;
      }
      // skip step-start, step-finish, patch, file
    }
  }

  // Filter based on detail level (same logic as claude-sessions)
  const compactEntries = candidates
    .filter((c) => c.messageType === 'compact_boundary')
    .map(stripInternal);

  let entries: OutlineEntryDto[];

  switch (detail) {
    case 'user_only':
      entries = candidates
        .filter((c) => c.role === 'user' && c.messageType === 'text')
        .map(stripInternal);
      break;

    case 'with_reply': {
      const result: OutlineEntryDto[] = [];
      let lastAssistantText: CandidateEntry | null = null;
      for (const c of candidates) {
        if (c.role === 'assistant' && c.messageType === 'text') {
          lastAssistantText = c;
        } else if (c.role === 'user' && c.messageType === 'text') {
          if (lastAssistantText) {
            result.push(stripInternal(lastAssistantText));
            lastAssistantText = null;
          }
          result.push(stripInternal(c));
        }
      }
      entries = result;
      break;
    }

    case 'with_all_text':
      entries = candidates.filter((c) => c.messageType === 'text').map(stripInternal);
      break;

    case 'full':
      entries = candidates.map(stripInternal);
      break;

    default:
      entries = candidates
        .filter((c) => c.role === 'user' && c.messageType === 'text')
        .map(stripInternal);
  }

  // Merge compact_boundary entries back at correct positions
  if (compactEntries.length > 0 && detail !== 'full') {
    const merged = [...entries, ...compactEntries];
    merged.sort((a, b) => a.globalIndex - b.globalIndex);
    entries = merged;
  }

  return {
    entries,
    totalMessages,
    totalUserMessages,
    sessionId,
    detail,
  };
}

function stripInternal(c: OutlineEntryDto & { _role?: string }): OutlineEntryDto {
  const { _role: _, ...rest } = c;
  return rest;
}

// ======================== Outline Tree ========================

export function getOpencodeSessionOutlineTree(
  sessionId: string,
  detail: OutlineDetail = 'full'
): OutlineForestResponse {
  // Get the full outline first (always 'full' detail for tree building)
  const outline = getOpencodeSessionOutline(sessionId, detail);

  // OpenCode has no branching — build a simple linear tree
  // Split into segments at compact_boundary entries
  const segments: OutlineTreeNode[] = [];
  let currentChildren: OutlineTreeNode[] = [];
  let segmentIndex = 0;

  for (const entry of outline.entries) {
    if (entry.messageType === 'compact_boundary') {
      // Flush current segment
      if (currentChildren.length > 0) {
        segments.push({
          id: `segment-${segmentIndex}`,
          type: 'segment',
          content: `Segment ${segmentIndex + 1}`,
          children: currentChildren,
          depth: 0,
          isCollapsed: true,
          branchStats: { messageCount: currentChildren.length },
        });
        segmentIndex++;
        currentChildren = [];
      }
      // Add the compact_boundary as a segment divider
      segments.push({
        id: entry.id,
        type: 'compact_boundary',
        content: entry.content,
        timestamp: entry.timestamp,
        children: [],
        depth: 0,
        globalIndex: entry.globalIndex,
      });
      continue;
    }

    currentChildren.push({
      id: entry.id,
      type: entry.role === 'user' ? 'user' : 'assistant',
      content: entry.content,
      timestamp: entry.timestamp,
      children: [],
      depth: 1,
      role: entry.role,
      messageType: entry.messageType,
      toolName: entry.toolName,
      globalIndex: entry.globalIndex,
    });
  }

  // Flush remaining entries
  if (currentChildren.length > 0) {
    segments.push({
      id: `segment-${segmentIndex}`,
      type: 'segment',
      content: `Segment ${segmentIndex + 1}`,
      children: currentChildren,
      depth: 0,
      isCollapsed: false, // Latest segment is expanded
      branchStats: { messageCount: currentChildren.length },
    });
  }

  return {
    segments,
    totalMessages: outline.totalMessages,
    totalSegments: segments.filter((s) => s.type === 'segment').length,
    totalBranches: 0,
    totalForks: 0,
    sessionId,
    detail,
  };
}

// ======================== Raw Entries ========================

interface RawEntryOptions {
  types?: string[];
  offset?: number;
  limit?: number;
}

export function getOpencodeSessionRawEntries(
  sessionId: string,
  options: RawEntryOptions = {}
): RawOutlineResponse {
  const { types, offset = 0, limit = 200 } = options;

  // Query raw messages
  const messageRows = runOpencodeLocalDbQuery<{
    id?: string;
    timeCreated?: number;
    role?: string;
    data?: string;
  }>(
    `SELECT id, time_created AS timeCreated,
            json_extract(data, '$.role') AS role,
            data
     FROM message
     WHERE session_id = ?
     ORDER BY time_created ASC, rowid ASC`,
    [sessionId]
  );

  // Query raw parts
  const partRows = runOpencodeLocalDbQuery<{
    messageId?: string;
    type?: string;
    timeCreated?: number;
    data?: string;
  }>(
    `SELECT message_id AS messageId,
            json_extract(data, '$.type') AS type,
            time_created AS timeCreated,
            data
     FROM part
     WHERE session_id = ?
     ORDER BY time_created ASC, rowid ASC`,
    [sessionId]
  );

  // Build raw entries (interleave messages and their parts)
  interface RawEntry {
    globalIndex: number;
    type: string;
    subtype?: string;
    role?: string;
    timestamp?: string;
    summary: string;
    raw: Record<string, unknown>;
  }

  const allEntries: RawEntry[] = [];
  let globalIndex = 0;

  // Group parts by message ID
  const partsByMsg = new Map<string, typeof partRows>();
  for (const part of partRows) {
    if (typeof part.messageId !== 'string') continue;
    const arr = partsByMsg.get(part.messageId) ?? [];
    arr.push(part);
    partsByMsg.set(part.messageId, arr);
  }

  for (const msg of messageRows) {
    if (typeof msg.id !== 'string') continue;
    const role = typeof msg.role === 'string' ? msg.role : undefined;
    const timestamp =
      typeof msg.timeCreated === 'number' ? new Date(msg.timeCreated).toISOString() : undefined;

    let rawData: Record<string, unknown> = {};
    if (typeof msg.data === 'string') {
      try {
        rawData = JSON.parse(msg.data) as Record<string, unknown>;
      } catch {
        rawData = { _raw: msg.data };
      }
    }

    // Add message entry
    allEntries.push({
      globalIndex,
      type: 'message',
      role,
      timestamp,
      summary: `[${role ?? 'unknown'}] message`,
      raw: { id: msg.id, ...rawData },
    });
    globalIndex++;

    // Add part entries for this message
    const msgParts = partsByMsg.get(msg.id) ?? [];
    for (const part of msgParts) {
      const partType = typeof part.type === 'string' ? part.type : 'unknown';
      const partTimestamp =
        typeof part.timeCreated === 'number' ? new Date(part.timeCreated).toISOString() : timestamp;

      let partRaw: Record<string, unknown> = {};
      if (typeof part.data === 'string') {
        try {
          partRaw = JSON.parse(part.data) as Record<string, unknown>;
        } catch {
          partRaw = { _raw: part.data };
        }
      }

      // Build summary from part data
      let summary = partType;
      if (partType === 'text' && partRaw.text && typeof partRaw.text === 'string') {
        summary = partRaw.text.slice(0, 120);
      } else if (partType === 'tool' && partRaw.tool) {
        summary = `tool: ${String(partRaw.tool)}`;
      } else if (partType === 'reasoning') {
        const text = partRaw.text;
        summary = typeof text === 'string' ? `reasoning: ${text.slice(0, 100)}` : 'reasoning';
      }

      allEntries.push({
        globalIndex,
        type: 'part',
        subtype: partType,
        role,
        timestamp: partTimestamp,
        summary,
        raw: { messageId: msg.id, ...partRaw },
      });
      globalIndex++;
    }
  }

  // Collect available types
  const typeSet = new Set<string>();
  for (const e of allEntries) {
    typeSet.add(e.type);
    if (e.subtype) typeSet.add(e.subtype);
  }
  const availableTypes = Array.from(typeSet).sort();

  const totalUnfiltered = allEntries.length;

  // Apply type filter
  let filtered = allEntries;
  if (types && types.length > 0) {
    const typeFilter = new Set(types);
    filtered = allEntries.filter(
      (e) => typeFilter.has(e.type) || (e.subtype && typeFilter.has(e.subtype))
    );
  }

  const total = filtered.length;

  // Apply pagination
  const paginated = filtered.slice(offset, offset + limit);

  return {
    entries: paginated.map((e) => ({
      globalIndex: e.globalIndex,
      type: e.type,
      subtype: e.subtype,
      role: e.role,
      timestamp: e.timestamp,
      summary: e.summary,
      raw: e.raw,
    })),
    total,
    totalUnfiltered,
    hasMore: offset + limit < total,
    files: [{ id: 'sqlite', label: 'SQLite Database', entryCount: totalUnfiltered }],
    currentFile: 'sqlite',
    availableTypes,
  };
}
