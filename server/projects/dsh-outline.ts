/**
 * DSH Outline
 *
 * Builds the outline views (linear, forest, raw) for DeepSeek Harness sessions
 * from the durable event log decoded by `@server/projects/dsh-sessions`.
 *
 * DSH has no branching inside one session, so the forest is a single linear
 * segment — the same shape OpenCode's outline uses.
 *
 * @module projects/dsh-outline
 */

import { getDshSessionMessages, getDshSessionRawEvents } from '@server/projects/dsh-sessions';

import type { DshMessage } from '@server/projects/dsh-sessions';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
  OutlineResponseDto,
  OutlineTreeNode,
  RawOutlineResponse,
} from '@shared/models/api/messages';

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

function messageText(message: DshMessage): string {
  return message.message?.content ?? '';
}

function timestampOf(message: DshMessage): string {
  return message.timestamp ?? '';
}

/**
 * Flatten provider messages into outline candidates, preserving file order and
 * resolving a tool result's tool name from the matching call.
 */
function buildCandidates(messages: DshMessage[]): {
  candidates: OutlineEntryDto[];
  totalMessages: number;
  totalUserMessages: number;
} {
  const candidates: OutlineEntryDto[] = [];
  const toolNames = new Map<string, string>();

  let globalIndex = 0;
  let totalMessages = 0;
  let totalUserMessages = 0;

  for (const message of messages) {
    const timestamp = timestampOf(message);

    if (message.type === 'user') {
      const text = messageText(message).trim();
      if (!text) continue;
      totalMessages += 1;
      totalUserMessages += 1;
      candidates.push({
        id: `dsh-${globalIndex}`,
        content: truncateToFirstSentence(text),
        role: 'user',
        timestamp,
        globalIndex,
        messageType: 'text',
      });
      globalIndex += 1;
      continue;
    }

    if (message.type === 'assistant') {
      const text = messageText(message).trim();
      if (!text) continue;
      totalMessages += 1;
      candidates.push({
        id: `dsh-${globalIndex}`,
        content: truncateToFirstSentence(text),
        role: 'assistant',
        timestamp,
        globalIndex,
        messageType: 'text',
      });
      globalIndex += 1;
      continue;
    }

    if (message.type === 'thinking') {
      const text = messageText(message).trim();
      if (!text) continue;
      candidates.push({
        id: `dsh-${globalIndex}`,
        content: truncateToFirstSentence(text),
        role: 'assistant',
        timestamp,
        globalIndex,
        messageType: 'thinking',
      });
      globalIndex += 1;
      continue;
    }

    if (message.type === 'tool_use') {
      const toolName = message.toolName ?? 'tool';
      if (message.toolCallId) toolNames.set(message.toolCallId, toolName);
      candidates.push({
        id: `dsh-${globalIndex}`,
        content: `tool_use: ${toolName}`,
        role: 'assistant',
        timestamp,
        globalIndex,
        messageType: 'tool_use',
        toolName,
      });
      globalIndex += 1;
      continue;
    }

    if (message.type === 'tool_result') {
      const toolName =
        (message.toolCallId ? toolNames.get(message.toolCallId) : undefined) ?? 'tool';
      const output = (message.output ?? '').trim();
      candidates.push({
        id: `dsh-${globalIndex}`,
        content: output ? truncateToFirstSentence(output) : 'tool_result',
        role: 'assistant',
        timestamp,
        globalIndex,
        messageType: 'tool_result',
        toolName,
      });
      globalIndex += 1;
    }
  }

  return { candidates, totalMessages, totalUserMessages };
}

/**
 * Apply the requested detail level. Kept identical to the Claude/OpenCode
 * outline semantics so the selector behaves the same across providers.
 */
function applyDetail(candidates: OutlineEntryDto[], detail: OutlineDetail): OutlineEntryDto[] {
  switch (detail) {
    case 'user_only':
      return candidates.filter((entry) => entry.role === 'user' && entry.messageType === 'text');

    case 'with_reply': {
      const result: OutlineEntryDto[] = [];
      let lastAssistantText: OutlineEntryDto | null = null;
      for (const entry of candidates) {
        if (entry.role === 'assistant' && entry.messageType === 'text') {
          lastAssistantText = entry;
        } else if (entry.role === 'user' && entry.messageType === 'text') {
          if (lastAssistantText) {
            result.push(lastAssistantText);
            lastAssistantText = null;
          }
          result.push(entry);
        }
      }
      return result;
    }

    case 'with_all_text':
      return candidates.filter((entry) => entry.messageType === 'text');

    case 'full':
      return candidates;

    default:
      return candidates.filter((entry) => entry.role === 'user' && entry.messageType === 'text');
  }
}

// ======================== Outline (Linear) ========================

export async function getDshSessionOutline(
  sessionId: string,
  detail: OutlineDetail = 'user_only'
): Promise<OutlineResponseDto> {
  const result = await getDshSessionMessages(sessionId, null, 0);
  const { candidates, totalMessages, totalUserMessages } = buildCandidates(result.messages);

  return {
    entries: applyDetail(candidates, detail),
    totalMessages,
    totalUserMessages,
    sessionId,
    detail,
  };
}

// ======================== Outline Tree ========================

export async function getDshSessionOutlineTree(
  sessionId: string,
  detail: OutlineDetail = 'full'
): Promise<OutlineForestResponse> {
  const outline = await getDshSessionOutline(sessionId, detail);

  const children: OutlineTreeNode[] = outline.entries.map((entry) => ({
    id: entry.id,
    type: entry.role === 'user' ? 'user' : 'assistant',
    content: entry.content,
    timestamp: entry.timestamp,
    children: [],
    depth: 1,
    role: entry.role,
    messageType: entry.messageType === 'compact_boundary' ? 'text' : entry.messageType,
    toolName: entry.toolName,
    globalIndex: entry.globalIndex,
  }));

  const segments: OutlineTreeNode[] =
    children.length > 0
      ? [
          {
            id: 'segment-0',
            type: 'segment',
            content: 'Segment 1',
            children,
            depth: 0,
            isCollapsed: false,
            branchStats: { messageCount: children.length },
          },
        ]
      : [];

  return {
    segments,
    totalMessages: outline.totalMessages,
    totalSegments: segments.length,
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

function summarizeRawEvent(event: Record<string, unknown>): string {
  const type = typeof event.type === 'string' ? event.type : 'unknown';
  const data = event.data;

  if (type === 'session/title' && data && typeof data === 'object') {
    const title = (data as Record<string, unknown>).title;
    if (typeof title === 'string') return title;
  }

  if (
    (type === 'user/message' || type === 'assistant/message') &&
    data &&
    typeof data === 'object'
  ) {
    const record = data as Record<string, unknown>;
    const message = record.message;
    const content = Array.isArray(message)
      ? message
      : message && typeof message === 'object'
        ? (message as Record<string, unknown>).content
        : record.content;
    if (Array.isArray(content)) {
      const text = content
        .map((block) =>
          block &&
          typeof block === 'object' &&
          typeof (block as Record<string, unknown>).text === 'string'
            ? ((block as Record<string, unknown>).text as string)
            : ''
        )
        .filter(Boolean)
        .join(' ')
        .trim();
      if (text) return `${type}: ${truncateToFirstSentence(text, 100)}`;
    }
  }

  if (type === 'tool/call' && data && typeof data === 'object') {
    const name = (data as Record<string, unknown>).name;
    if (typeof name === 'string') return `tool: ${name}`;
  }

  if (type === 'tool/result' && data && typeof data === 'object') {
    const message = (data as Record<string, unknown>).message;
    if (message && typeof message === 'object') {
      const content = (message as Record<string, unknown>).content;
      if (Array.isArray(content)) {
        const text = content
          .map((block) =>
            block &&
            typeof block === 'object' &&
            typeof (block as Record<string, unknown>).text === 'string'
              ? ((block as Record<string, unknown>).text as string)
              : ''
          )
          .filter(Boolean)
          .join(' ')
          .trim();
        if (text) return `tool_result: ${truncateToFirstSentence(text, 100)}`;
      }
    }
  }

  return type;
}

export async function getDshSessionRawEntries(
  sessionId: string,
  options: RawEntryOptions = {}
): Promise<RawOutlineResponse> {
  const { types, offset = 0, limit = 200 } = options;

  const result = await getDshSessionRawEvents(sessionId);
  const events = result?.events ?? [];

  const allEntries = events.map((event, globalIndex) => {
    const type = typeof event.type === 'string' ? event.type : 'unknown';
    const data =
      event.data && typeof event.data === 'object' ? (event.data as Record<string, unknown>) : {};

    let role: string | undefined;
    if (typeof data.role === 'string') role = data.role;
    else if (data.message && typeof data.message === 'object') {
      const messageRole = (data.message as Record<string, unknown>).role;
      if (typeof messageRole === 'string') role = messageRole;
    }

    const timestamp =
      typeof event.time === 'number' && Number.isFinite(event.time)
        ? new Date(event.time).toISOString()
        : undefined;

    return {
      globalIndex,
      type,
      role,
      timestamp,
      summary: summarizeRawEvent(event),
      raw: event,
    };
  });

  const typeSet = new Set<string>();
  for (const entry of allEntries) typeSet.add(entry.type);
  const availableTypes = Array.from(typeSet).sort();

  const totalUnfiltered = allEntries.length;

  let filtered = allEntries;
  if (types && types.length > 0) {
    const typeFilter = new Set(types);
    filtered = allEntries.filter((entry) => typeFilter.has(entry.type));
  }

  const total = filtered.length;
  const paginated = filtered.slice(offset, offset + limit);

  return {
    entries: paginated,
    total,
    totalUnfiltered,
    hasMore: offset + limit < total,
    files: [{ id: 'zstd-jsonl', label: 'DSH Session Log', entryCount: totalUnfiltered }],
    currentFile: 'zstd-jsonl',
    availableTypes,
  };
}
