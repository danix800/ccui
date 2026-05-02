/**
 * messageConverter.ts - Utility for converting raw session messages to display format
 *
 * Handles:
 * - Converting raw API messages to display format
 * - Processing tool uses and linking with tool results (2-pass algorithm)
 * - Extracting images from messages (both base64 and file paths)
 * - Filtering out system/command messages
 * - Handling special message types (AI Master, skill content, thinking)
 */

import { decodeHtmlEntities } from '@/utils/htmlUtils';

import type { MessageRole, SessionMessageDto } from '@shared/models';

function unescapeWithMathProtection(text: string): string {
  if (!text || typeof text !== 'string') return text;

  const mathBlocks: string[] = [];
  const PLACEHOLDER_PREFIX = '__MATH_BLOCK_';
  const PLACEHOLDER_SUFFIX = '__';

  // Extract and protect math formulas
  let processedText = text.replace(/\$\$([\s\S]*?)\$\$|\$([^$\n]+?)\$/g, (match) => {
    const index = mathBlocks.length;
    mathBlocks.push(match);
    return `${PLACEHOLDER_PREFIX}${index}${PLACEHOLDER_SUFFIX}`;
  });

  // Process escape sequences on non-math content
  processedText = processedText.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');

  // Restore math formulas
  processedText = processedText.replace(
    new RegExp(`${PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g'),
    (_match, index) => {
      return mathBlocks[parseInt(index)];
    }
  );

  return processedText;
}

// Types for message conversion
export type RawMessage = Omit<SessionMessageDto, 'message'> & {
  message?: {
    role: MessageRole | string;
    content: string | NonNullable<SessionMessageDto['message']>['content'];
  };
  _extractedBase64Images?: Base64Image[];
};

/** Marker inserted into the converted message list at compact boundary positions */
export interface CompactBoundaryMarker {
  _compactBoundary: true;
  trigger?: 'manual' | 'auto';
  preTokens?: number;
  timestamp?: string;
}

export interface Base64Image {
  type: 'base64';
  mediaType: string;
  data: string;
}

export interface ImagePath {
  path: string;
  name: string;
}

export interface ToolResult {
  content: string;
  /** Raw JSON string of the original content block array (only set when content was extracted from blocks) */
  rawContent?: string;
  isError?: boolean;
  timestamp?: Date;
  toolUseResult?: unknown;
}

export interface ToolResultDisplay {
  content: string;
  /** Raw JSON string of the original content block array (only set when content was extracted from blocks) */
  rawContent?: string;
  isError: boolean;
  toolUseResult?: unknown;
}

export type SenderType = 'user' | 'master' | 'session';

export interface ConvertedMessage {
  type: 'user' | 'assistant';
  content: string;
  timestamp: string;
  id?: string;
  /** Original message UUID from the provider session transcript (JSONL) */
  sourceId?: string;
  isThinking?: boolean;
  isToolUse?: boolean;
  toolName?: string;
  toolInput?: string;
  toolCallId?: string;
  toolId?: string;
  toolResult?: ToolResultDisplay | null;
  toolError?: boolean;
  toolResultTimestamp?: Date;
  isSkillContent?: boolean;
  skillName?: string | null;
  /** @deprecated Use senderType instead */
  isFromAIMaster?: boolean;
  senderType?: SenderType;
  imagePaths?: ImagePath[];
  base64Images?: Base64Image[];
  /** Attached video for playback (restored from session history) */
  video?: {
    url: string;
    name: string;
    duration?: number;
    transcription?: string | null;
    videoPath?: string;
  };
  parentToolUseId?: string;
  parentUuid?: string;
  childMessages?: ConvertedMessage[];
  agentId?: string;
  /** Structured tool result data (contains agentId for Task tools) */
  toolUseResult?: unknown;
  /** Compact boundary divider — rendered as a visual separator between segments */
  isCompactBoundary?: boolean;
  compactTrigger?: 'manual' | 'auto';
  compactPreTokens?: number;
  /** Compact summary — the AI-generated context summary after a compact */
  isCompactSummary?: boolean;
  /** Working directory for tool invocations (e.g., Bash) */
  cwd?: string;
  /** Frontend-generated message ID embedded in JSONL for injection card matching */
  clientMessageId?: string;
}

export interface ExtractImageResult {
  displayContent: string;
  extractedImages: ImagePath[];
  /** Video path extracted from session history content */
  extractedVideoPath?: string;
}

function stringifyUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch (_e) {
    return String(value);
  }
}

function extractToolResultText(content: unknown): { text: string; rawJson?: string } {
  if (typeof content === 'string') {
    return { text: content };
  }
  if (!Array.isArray(content)) {
    return { text: '' };
  }

  // Check if this is an array of content blocks with { type, text }
  const textParts: string[] = [];
  let isContentBlocks = true;
  for (const item of content) {
    if (item && typeof item === 'object' && 'type' in item) {
      if (item.type === 'text' && typeof (item as Record<string, unknown>).text === 'string') {
        textParts.push((item as Record<string, unknown>).text as string);
      }
      // Skip non-text content blocks (e.g., images)
    } else {
      isContentBlocks = false;
      break;
    }
  }

  if (isContentBlocks && textParts.length > 0) {
    try {
      return { text: textParts.join('\n\n'), rawJson: JSON.stringify(content, null, 2) };
    } catch {
      return { text: textParts.join('\n\n') };
    }
  }

  // Fallback: Pretty-print the content array
  try {
    return { text: JSON.stringify(content, null, 2) };
  } catch {
    return { text: String(content) };
  }
}

/**
 * Convert raw session messages to display format.
 *
 * @param rawMessages - Active-branch messages to render (output of filterActiveBranch)
 * @param allRawMessages - Full unfiltered message set used for tool_result collection.
 *   Pass this when rawMessages is a filtered subset (e.g. active branch only) so that
 *   tool_results on "sibling" branches (sequential multi-tool-call chains) are not lost.
 *   Defaults to rawMessages for backward compatibility.
 */
export function convertSessionMessages(
  rawMessages: RawMessage[],
  allRawMessages: RawMessage[] = rawMessages
): ConvertedMessage[] {
  const converted: ConvertedMessage[] = [];
  const toolResults = new Map<string, ToolResult>(); // Map tool_use_id to tool result

  // First pass: collect ALL tool results from the full unfiltered set.
  // Using allRawMessages here is critical: filterActiveBranch can strip tool_result
  // user-messages that share a parentUuid with a subsequent tool_use (the Claude SDK
  // chains sequential tool calls this way), making them look like abandoned branches.
  for (const msg of allRawMessages) {
    if (msg.message?.role === 'user' && Array.isArray(msg.message?.content)) {
      for (const part of msg.message.content) {
        if (part.type === 'tool_result' && part.tool_use_id) {
          const extracted = extractToolResultText(part.content);
          toolResults.set(part.tool_use_id, {
            content: extracted.text,
            rawContent: extracted.rawJson,
            isError: part.is_error,
            timestamp: new Date(msg.timestamp || Date.now()),
            // Extract structured tool result data (e.g., for Grep, Glob)
            toolUseResult: msg.toolUseResult || null,
          });
        }
      }
    }
  }

  // Second pass: process active-branch messages and attach tool results to tool uses
  for (const msg of rawMessages) {
    // Handle compact_boundary entries — insert a visual divider
    if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
      converted.push({
        type: 'assistant',
        content: '',
        timestamp: msg.timestamp || new Date().toISOString(),
        isCompactBoundary: true,
        compactTrigger: (msg.compactTrigger as 'manual' | 'auto') || undefined,
        compactPreTokens: msg.compactPreTokens || undefined,
        sourceId: msg.id,
      });
      continue;
    }

    // Handle compact summary entries
    if (msg.isCompactSummary) {
      const summaryContent =
        typeof msg.message?.content === 'string'
          ? msg.message.content
          : Array.isArray(msg.message?.content)
            ? msg.message.content
                .filter((p): p is { type: string; text: string } => p.type === 'text' && !!p.text)
                .map((p) => p.text)
                .join('\n')
            : '';
      if (summaryContent) {
        converted.push({
          type: 'assistant',
          content: summaryContent,
          timestamp: msg.timestamp || new Date().toISOString(),
          isCompactSummary: true,
          sourceId: msg.id,
          parentUuid: msg.parentUuid ?? undefined,
        });
      }
      continue;
    }

    // Handle user messages
    if (msg.message?.role === 'user' && msg.message?.content) {
      // Agent sidechain user messages (e.g. Task prompt, tool results) should
      // be grouped under their parent Task card, not shown in the main stream.
      if (msg.agentId) {
        // Still need to process tool_result blocks inside these user messages
        // so they can be linked to tool_use cards within the agent's childMessages.
        if (Array.isArray(msg.message.content)) {
          for (const part of msg.message.content) {
            if (
              part.type === 'tool_result' &&
              part.tool_use_id &&
              typeof part.tool_use_id === 'string'
            ) {
              // Find matching tool_use in converted and attach result
              for (let i = converted.length - 1; i >= 0; i--) {
                if (converted[i].isToolUse && converted[i].toolCallId === part.tool_use_id) {
                  const extracted2 = extractToolResultText(part.content);
                  converted[i].toolResult = {
                    content: extracted2.text,
                    rawContent: extracted2.rawJson,
                    isError: part.is_error || false,
                  };
                  break;
                }
              }
            }
          }
        }
        continue; // Skip adding to main message list
      }

      const processedUserMessage = processUserMessage(msg);
      if (processedUserMessage) {
        converted.push(processedUserMessage);
      }
    }

    // Handle thinking messages (Codex reasoning)
    else if (msg.type === 'thinking' && msg.message?.content) {
      converted.push({
        type: 'assistant',
        content: unescapeWithMathProtection(String(msg.message.content)),
        timestamp: msg.timestamp || new Date().toISOString(),
        isThinking: true,
      });
    }

    // Handle tool_use messages (Codex function calls)
    else if (msg.type === 'tool_use' && msg.toolName) {
      converted.push({
        type: 'assistant',
        content: '',
        timestamp: msg.timestamp || new Date().toISOString(),
        isToolUse: true,
        toolName: msg.toolName,
        toolInput: msg.toolInput == null ? '' : stringifyUnknown(msg.toolInput),
        toolCallId: msg.toolCallId,
        toolId: msg.toolCallId,
        parentToolUseId: msg.parentToolUseId,
        agentId: msg.agentId,
        cwd: msg.cwd,
      });
    }

    // Handle tool_result messages (Codex function outputs)
    else if (msg.type === 'tool_result') {
      linkToolResult(converted, msg);
    }

    // Handle assistant messages
    else if (msg.message?.role === 'assistant' && msg.message?.content) {
      const processedAssistantMessages = processAssistantMessage(msg, toolResults);
      converted.push(...processedAssistantMessages);
    }
  }

  // Third pass: group child messages under their parent Task tool calls.
  //
  // Four grouping strategies (applied in order):
  // 1. parentToolUseId — real-time streaming: SDK messages carry parent_tool_use_id
  // 2. agentId — history loading: agent JSONL entries carry agentId, and the Task
  //    tool_result's toolUseResult.agentId links them to the Task card.
  // 3. toolResult.toolUseResult.agentId — fallback: check nested toolResult field
  // 4. Heuristic — running agent after page refresh: match orphaned sidechain
  //    messages to Agent/Task tool_use cards that have no toolResult yet
  const grouped: ConvertedMessage[] = [];
  const childByParentToolUseId = new Map<string, ConvertedMessage[]>();
  const childByAgentId = new Map<string, ConvertedMessage[]>();

  // Separate children from top-level messages
  for (const msg of converted) {
    if (msg.parentToolUseId) {
      const existing = childByParentToolUseId.get(msg.parentToolUseId) || [];
      existing.push(msg);
      childByParentToolUseId.set(msg.parentToolUseId, existing);
    } else if (msg.agentId) {
      const existing = childByAgentId.get(msg.agentId) || [];
      existing.push(msg);
      childByAgentId.set(msg.agentId, existing);
    } else {
      grouped.push(msg);
    }
  }

  // Attach children to their parent Task cards
  for (const msg of grouped) {
    if (msg.isToolUse && msg.toolId) {
      // Strategy 1: match by parentToolUseId (real-time)
      const byParent = childByParentToolUseId.get(msg.toolId);
      if (byParent && byParent.length > 0) {
        msg.childMessages = byParent;
        continue;
      }

      // Strategy 2: match by agentId from top-level toolUseResult (history)
      const result = msg.toolUseResult;
      if (result && typeof result === 'object' && 'agentId' in result) {
        const taskAgentId = (result as { agentId?: string }).agentId;
        if (taskAgentId) {
          const byAgent = childByAgentId.get(taskAgentId);
          if (byAgent && byAgent.length > 0) {
            msg.childMessages = byAgent;
            continue;
          }
        }
      }

      // Strategy 3: match by agentId from nested toolResult.toolUseResult (fallback)
      // The toolUseResult might only be inside the toolResult display object
      const nestedResult = msg.toolResult?.toolUseResult;
      if (nestedResult && typeof nestedResult === 'object' && 'agentId' in nestedResult) {
        const taskAgentId = (nestedResult as { agentId?: string }).agentId;
        if (taskAgentId) {
          const byAgent = childByAgentId.get(taskAgentId);
          if (byAgent && byAgent.length > 0) {
            msg.childMessages = byAgent;
          }
        }
      }
    }
  }

  // Strategy 4: Heuristic matching for running agents after page refresh.
  // When an agent is still running, its tool_result doesn't exist yet so
  // strategies 2 & 3 can't link sidechain messages to the parent card.
  // Match remaining orphaned sidechain groups (in childByAgentId) to
  // Agent/Task tool_use cards that have no childMessages and no toolResult.
  const remainingAgentGroups = [...childByAgentId.entries()].filter(([agentId]) => {
    // Only keep groups not already consumed by strategies 2/3
    for (const msg of grouped) {
      if (msg.childMessages) {
        const linkedAgentId =
          (msg.toolUseResult &&
            typeof msg.toolUseResult === 'object' &&
            'agentId' in msg.toolUseResult &&
            (msg.toolUseResult as { agentId?: string }).agentId) ||
          (msg.toolResult?.toolUseResult &&
            typeof msg.toolResult.toolUseResult === 'object' &&
            'agentId' in msg.toolResult.toolUseResult &&
            (msg.toolResult.toolUseResult as { agentId?: string }).agentId);
        if (linkedAgentId === agentId) return false;
      }
    }
    return true;
  });

  if (remainingAgentGroups.length > 0) {
    // Find unmatched Agent/Task tool_use cards (no children, no result = still running)
    const AGENT_TOOL_NAMES = new Set(['Agent', 'Task', 'agent', 'task']);
    const unmatchedParents = grouped.filter(
      (msg) =>
        msg.isToolUse &&
        msg.toolName &&
        AGENT_TOOL_NAMES.has(msg.toolName) &&
        !msg.childMessages &&
        !msg.toolResult
    );

    if (unmatchedParents.length === 1 && remainingAgentGroups.length === 1) {
      // Simple case: single running agent → direct match
      unmatchedParents[0].childMessages = remainingAgentGroups[0][1];
    } else if (unmatchedParents.length > 0 && remainingAgentGroups.length > 0) {
      // Multiple running agents: match by timestamp proximity.
      // Sort orphan groups by their earliest message timestamp.
      const sortedOrphans = remainingAgentGroups
        .map(([, children]) => ({
          children,
          earliest: Math.min(...children.map((c) => new Date(c.timestamp || 0).getTime())),
        }))
        .sort((a, b) => a.earliest - b.earliest);

      // Sort parents by timestamp
      const sortedParents = unmatchedParents
        .map((msg) => ({
          msg,
          time: new Date(msg.timestamp || 0).getTime(),
        }))
        .sort((a, b) => a.time - b.time);

      // Greedily assign each orphan group to the closest preceding parent
      const usedParents = new Set<number>();
      for (const orphan of sortedOrphans) {
        let bestIdx = -1;
        for (let i = sortedParents.length - 1; i >= 0; i--) {
          if (usedParents.has(i)) continue;
          if (sortedParents[i].time <= orphan.earliest) {
            bestIdx = i;
            break;
          }
        }
        if (bestIdx >= 0) {
          sortedParents[bestIdx].msg.childMessages = orphan.children;
          usedParents.add(bestIdx);
        }
      }
    }
  }

  // Add unique IDs to all messages for stable React keys
  grouped.forEach((msg, idx) => {
    msg.id = `${msg.timestamp || idx}-${idx}`;
  });

  return grouped;
}

/**
 * Process user message content and extract relevant data
 */
function processUserMessage(msg: RawMessage): ConvertedMessage | null {
  let content = '';
  const messageType = 'user' as const;

  if (Array.isArray(msg.message?.content)) {
    // Handle array content, but skip tool results (they're attached to tool uses)
    const textParts: string[] = [];
    const imageParts: Base64Image[] = []; // Collect base64 images from content

    for (const part of msg.message.content) {
      if (part.type === 'text' && part.text) {
        textParts.push(decodeHtmlEntities(part.text));
      } else if (part.type === 'image' && part.source?.type === 'base64') {
        // Handle base64 image content blocks
        if (part.source.media_type && part.source.data) {
          imageParts.push({
            type: 'base64',
            mediaType: part.source.media_type,
            data: part.source.data,
          });
        }
      }
      // Skip tool_result parts - they're handled in the first pass
    }

    content = textParts.join('\n');

    // Store images for later use
    if (imageParts.length > 0) {
      msg._extractedBase64Images = imageParts;
    }
  } else if (typeof msg.message?.content === 'string') {
    content = decodeHtmlEntities(msg.message.content);
  } else {
    content = decodeHtmlEntities(String(msg.message?.content || ''));
  }

  // Extract clientMessageId from <system-reminder> block where ccui-mid is embedded.
  // Updated regex handles new format where sender-type/identity lines may precede ccui-mid.
  // See also: server/claude-sdk/core.ts (embedding), server/utils/message-metadata.ts (strip)
  const SR_MID_REGEX = /<system-reminder>[\s\S]*?<!-- ccui-mid:([\w-]+) -->/;
  let clientMessageId: string | undefined;

  const srMidMatch = content.match(SR_MID_REGEX);
  if (srMidMatch) {
    clientMessageId = srMidMatch[1];
  }

  // Extract sender-type and session-identity from ALL system-reminder blocks.
  // Normally core.ts merges into a single block, but old JSONL data may have multiple.
  let senderType: SenderType = 'user';
  const allSRBlocks = content.match(/<system-reminder>[\s\S]*?<\/system-reminder>/g) || [];
  let extractedIdentityLines = '';

  for (const block of allSRBlocks) {
    if (senderType === 'user') {
      const srSenderMatch = block.match(/<!-- sender-type:(user|master|session) -->/);
      if (srSenderMatch) {
        senderType = srSenderMatch[1] as SenderType;
      }
    }
    const identityMatches = block.match(
      /<!-- session-identity:(?:parent|child|master) session=\S+ project=\S+ -->/g
    );
    if (identityMatches) {
      extractedIdentityLines += '\n' + identityMatches.join('\n');
    }
  }

  // Strip all <system-reminder> blocks (CCUI metadata: knowledge, ccui-mid, sender-type, identity)
  content = content.replace(/\n?<system-reminder>[\s\S]*?<\/system-reminder>/g, '');

  // Re-inject extracted session-identity lines so the parser can find them downstream
  if (extractedIdentityLines) {
    content += extractedIdentityLines;
  }

  // Backward compat: sender-type prefix at start of text (old format)
  if (senderType === 'user') {
    const SENDER_PREFIX_REGEX = /^<!-- sender-type:(user|master|session) -->/;
    const prefixMatch = content.match(SENDER_PREFIX_REGEX);
    if (prefixMatch) {
      senderType = prefixMatch[1] as SenderType;
      content = content.slice(prefixMatch[0].length);
    }
  }

  // Backward compat: strip old multi-line session-identity blocks
  content = content.replace(
    /\n?\n?<!-- session-identity:(?:parent|child|master)-start -->[\s\S]*?<!-- session-identity:(?:parent|child|master)-end -->\n?/g,
    ''
  );

  // Backward compatibility: detect AI Master from legacy prefix
  if (senderType === 'user') {
    const AI_MASTER_MARKER = '[AI Master] ';
    if (content.startsWith(AI_MASTER_MARKER)) {
      senderType = 'master';
      content = content.slice(AI_MASTER_MARKER.length);
    }
  }
  const isFromAIMaster = senderType === 'master';

  // Skip command messages, system messages, and empty content
  const shouldSkip =
    !content ||
    content.startsWith('<command-name>') ||
    content.startsWith('<command-message>') ||
    content.startsWith('<command-args>') ||
    content.startsWith('<local-command-stdout>') ||
    content.startsWith('<local-command-caveat>') ||
    content.startsWith('<system-reminder>') ||
    content.startsWith('<task-notification>') ||
    content.startsWith('ARGUMENTS:') ||
    content.startsWith('Caveat:') ||
    content.startsWith('This session is being continued from a previous') ||
    content.startsWith('[Request interrupted') ||
    /^\[Image: original \d+x\d+/.test(content) ||
    content === 'Continue from where you left off.';

  if (shouldSkip) {
    return null;
  }

  // Check if this is skill content (injected by Claude Code after Skill tool call)
  const isSkillContent = content.startsWith('Base directory for this skill:');

  // Extract skill name from the content if it's skill content
  let skillName: string | null = null;
  if (isSkillContent) {
    // Try to extract skill name from path like "/Users/.../skills/agent-browser"
    const pathMatch = content.match(/Base directory for this skill:\s*([^\n]+)/);
    if (pathMatch) {
      const pathParts = pathMatch[1].trim().split('/');
      skillName = pathParts[pathParts.length - 1] || 'Skill';
    }
  }

  // Unescape with math formula protection
  content = unescapeWithMathProtection(content);

  // Extract image paths from the message content if present
  const { displayContent: contentAfterImages, extractedImages } = extractImagePaths(content);

  // Extract video path from the message content if present
  const {
    displayContent: finalDisplayContent,
    videoPath: extractedVideoPath,
    transcription: extractedTranscription,
  } = extractVideoPath(contentAfterImages);

  // Build video info from extracted path if available
  const videoInfo = extractedVideoPath
    ? {
        url: '', // Will be loaded lazily from videoPath
        name: extractedVideoPath.split('/').pop() || 'video',
        videoPath: extractedVideoPath,
        transcription: extractedTranscription || null,
      }
    : undefined;

  return {
    type: messageType,
    content: finalDisplayContent,
    timestamp: msg.timestamp || new Date().toISOString(),
    sourceId: msg.id,
    parentUuid: msg.parentUuid ?? undefined,
    isSkillContent: isSkillContent,
    skillName: skillName,
    isFromAIMaster: isFromAIMaster,
    senderType: senderType,
    // Include extracted image paths for lazy loading
    imagePaths: extractedImages.length > 0 ? extractedImages : undefined,
    // Include base64 images extracted from content blocks
    base64Images: msg._extractedBase64Images || undefined,
    // Include video info for lazy loading
    video: videoInfo,
    // Preserve clientMessageId for injection card matching:
    // - Extracted from embedded marker in JSONL content (reload path)
    // - Falls back to raw JSONL field (real-time streaming path, if SDK ever preserves it)
    clientMessageId:
      clientMessageId ||
      (typeof msg.clientMessageId === 'string' ? msg.clientMessageId : undefined),
  };
}

/**
 * Process assistant message and handle both text and tool use content
 */
function processAssistantMessage(
  msg: RawMessage,
  toolResults: Map<string, ToolResult>
): ConvertedMessage[] {
  const converted: ConvertedMessage[] = [];
  const parentToolUseId = msg.parentToolUseId;
  const parentUuid = msg.parentUuid ?? undefined;
  const agentId = msg.agentId;
  const sourceId = msg.id;

  if (Array.isArray(msg.message?.content)) {
    for (const part of msg.message.content) {
      if (part.type === 'text' && part.text) {
        // Unescape with math formula protection
        let text = part.text;
        if (typeof text === 'string') {
          text = unescapeWithMathProtection(text);
        }
        converted.push({
          type: 'assistant',
          content: text,
          timestamp: msg.timestamp || new Date().toISOString(),
          sourceId,
          parentUuid,
          parentToolUseId,
          agentId,
        });
      } else if (part.type === 'thinking' || part.type === 'reasoning') {
        const thinkingCandidate = (part as { thinking?: unknown }).thinking;
        const textCandidate = (part as { text?: unknown }).text;
        const maybeThinking =
          typeof thinkingCandidate === 'string'
            ? thinkingCandidate
            : typeof textCandidate === 'string'
              ? textCandidate
              : '';

        if (maybeThinking) {
          converted.push({
            type: 'assistant',
            content: unescapeWithMathProtection(maybeThinking),
            timestamp: msg.timestamp || new Date().toISOString(),
            sourceId,
            parentUuid,
            parentToolUseId,
            agentId,
            isThinking: true,
          });
        }
      } else if (part.type === 'tool_use' && part.id && part.name) {
        // Get the corresponding tool result
        const toolResult = toolResults.get(part.id);

        converted.push({
          type: 'assistant',
          content: '',
          timestamp: msg.timestamp || new Date().toISOString(),
          isToolUse: true,
          toolName: part.name,
          toolInput: stringifyUnknown(part.input),
          toolCallId: part.id,
          toolId: part.id,
          toolResult: toolResult
            ? {
                content:
                  typeof toolResult.content === 'string'
                    ? toolResult.content
                    : JSON.stringify(toolResult.content),
                isError: toolResult.isError || false,
                toolUseResult: toolResult.toolUseResult,
              }
            : null,
          toolError: toolResult?.isError || false,
          toolResultTimestamp: toolResult?.timestamp || new Date(),
          parentUuid,
          parentToolUseId,
          agentId,
          // Preserve toolUseResult so we can extract agentId for Task grouping
          toolUseResult: toolResult?.toolUseResult,
          cwd: msg.cwd,
        });
      }
    }
  } else if (typeof msg.message?.content === 'string') {
    // Unescape with math formula protection
    let text = msg.message.content;
    text = unescapeWithMathProtection(text);
    converted.push({
      type: 'assistant',
      content: text,
      timestamp: msg.timestamp || new Date().toISOString(),
      sourceId,
      parentUuid,
      parentToolUseId,
      agentId,
    });
  }

  return converted;
}

/**
 * Link tool result to its corresponding tool use message
 */
function linkToolResult(converted: ConvertedMessage[], msg: RawMessage): void {
  // Find the matching tool_use by callId, or the last tool_use without a result
  for (let i = converted.length - 1; i >= 0; i--) {
    if (converted[i].isToolUse && !converted[i].toolResult) {
      if (!msg.toolCallId || converted[i].toolCallId === msg.toolCallId) {
        converted[i].toolResult = {
          content: msg.output || '',
          isError: false,
          // Preserve toolUseResult for Task/Agent agentId linking
          toolUseResult: msg.toolUseResult,
        };
        // Also set top-level toolUseResult for third-pass grouping
        if (msg.toolUseResult && !converted[i].toolUseResult) {
          converted[i].toolUseResult = msg.toolUseResult;
        }
        break;
      }
    }
  }
}

/**
 * Extract image paths from message content
 */
function extractImagePaths(content: string): ExtractImageResult {
  // Extract image paths from the message content if present
  // The Claude SDK adds image paths in the format:
  // [Images provided at the following paths:]
  // 1. /path/to/image_0.png
  // 2. /path/to/image_1.png
  const extractedImages: ImagePath[] = [];
  let displayContent = content;
  const imagePathsMatch = content.match(
    /\n\n\[Images provided at the following paths:\]\n([\s\S]*?)$/
  );
  if (imagePathsMatch) {
    // Remove the image paths section from display content
    displayContent = content.replace(
      /\n\n\[Images provided at the following paths:\]\n[\s\S]*?$/,
      ''
    );
    // Extract individual image paths
    const pathLines = imagePathsMatch[1].trim().split('\n');
    for (const line of pathLines) {
      // Match pattern like "1. /path/to/image.png" or just "/path/to/image.png"
      const pathMatch =
        line.match(/^\d+\.\s*(.+)$/) || line.match(/^(.+\.(?:png|jpg|jpeg|gif|webp))$/i);
      if (pathMatch) {
        const imagePath = pathMatch[1].trim();
        extractedImages.push({
          path: imagePath,
          name: imagePath.split('/').pop() || 'image',
        });
      }
    }
  }

  return { displayContent, extractedImages };
}

/**
 * Extract video path from message content
 * Pattern: [Video provided at the following path:]
 * /path/to/video.mp4
 * Also strips [Video transcription: "..."] prefix
 */
function extractVideoPath(content: string): {
  displayContent: string;
  videoPath?: string;
  transcription?: string;
} {
  let displayContent = content;
  let videoPath: string | undefined;
  let transcription: string | undefined;

  // Extract video path (use \S+ to match non-whitespace path reliably)
  const videoPathMatch = displayContent.match(
    /\n\n\[Video provided at the following path:\]\n(\S+)$/
  );
  if (videoPathMatch) {
    displayContent = displayContent.replace(
      /\n\n\[Video provided at the following path:\]\n\S+$/,
      ''
    );
    videoPath = videoPathMatch[1].trim();
  }

  // Extract and strip transcription prefix ([\s\S]*? handles quotes in transcription)
  const transcriptionMatch = displayContent.match(/^\[Video transcription: "([\s\S]*?)"\]\n\n/);
  if (transcriptionMatch) {
    transcription = transcriptionMatch[1];
    displayContent = displayContent.replace(/^\[Video transcription: "[\s\S]*?"\]\n\n/, '');
  }

  return { displayContent, videoPath, transcription };
}

/**
 * Preserve `childMessages` from existing messages when reloading from JSONL.
 *
 * JSONL history does not persist `parent_tool_use_id`, so child messages
 * collected during the real-time session are lost after a reload.  This helper
 * transplants `childMessages` from the previous message list into newly
 * converted messages by matching on `toolId`.
 */
export function mergeChildMessages(
  newMessages: ConvertedMessage[],
  prevMessages: ConvertedMessage[]
): ConvertedMessage[] {
  // Build a lookup: toolId -> childMessages from previous state
  const childMap = new Map<string, ConvertedMessage[]>();
  for (const msg of prevMessages) {
    if (msg.isToolUse && msg.toolId && msg.childMessages && msg.childMessages.length > 0) {
      childMap.set(msg.toolId, msg.childMessages);
    }
  }

  if (childMap.size === 0) return newMessages;

  return newMessages.map((msg) => {
    if (msg.isToolUse && msg.toolId && childMap.has(msg.toolId) && !msg.childMessages) {
      return { ...msg, childMessages: childMap.get(msg.toolId) };
    }
    return msg;
  });
}

/**
 * Filter messages to only include entries on the "active" branch.
 *
 * When a conversation is rewound via resumeSessionAt, the JSONL is append-only:
 * old (abandoned) entries remain, and new entries fork from an earlier parentUuid.
 * This creates a tree with multiple branches at the fork point.
 *
 * This function walks backwards from the last entry following the parentUuid
 * chain and keeps only entries on that active path. Entries without an `id`
 * (metadata like queue-operation, last-prompt) are always kept.
 *
 * When the chain hits a compact_boundary entry, the function follows its
 * logicalParentUuid to continue tracing into the prior segment, enabling
 * cross-segment active branch display.
 *
 * Assumption: the last entry with an `id` in the array is always on the active
 * branch. This holds because the JSONL is append-only and the most recently
 * appended entries belong to the latest branch. Multiple rewinds are handled
 * correctly — each creates a new fork, and the latest fork is always last.
 */
export function filterActiveBranch<
  T extends {
    id?: string;
    parentUuid?: string;
    agentId?: string;
    subtype?: string;
    type?: string;
    logicalParentUuid?: string;
  },
>(messages: T[]): T[] {
  // Fast path: no messages or no parentUuid data
  if (messages.length === 0) return messages;

  // Sidechain (subagent) messages have agentId set — they form independent
  // chains and must not participate in main chain tracing
  const isSC = (m: T) => !!m.agentId;

  // Non-conversation entry types (progress hooks, queue ops, etc.) must not
  // participate in tree traversal. They carry uuid/parentUuid but produce no
  // visible output, and when they share a parentUuid with a conversation entry
  // they create accidental forks that cause real messages to be filtered out.
  const NON_CONVERSATION_TYPES = new Set(['progress', 'queue-operation', 'last-prompt']);
  const isNonConversation = (m: T) => !!m.type && NON_CONVERSATION_TYPES.has(m.type);

  // Build uuid → message map (only main conversation entries with id)
  const byUuid = new Map<string, T>();
  for (const msg of messages) {
    if (msg.id && !isSC(msg) && !isNonConversation(msg)) byUuid.set(msg.id, msg);
  }

  // If no main entries have parentUuid, no fork detection is possible — return as-is
  if (!messages.some((m) => m.parentUuid && !isSC(m))) return messages;

  // Walk backwards from the last main entry with an id, following parentUuid chain.
  // When a compact_boundary is encountered, bridge into the prior segment.
  const activeUuids = new Set<string>();
  let chainBroken = false;

  // pendingSegmentBridges: compact_boundary ids to trace prior segments from
  const pendingSegmentBridges: string[] = [];

  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].id && !isSC(messages[i]) && !isNonConversation(messages[i])) {
      let current: T | undefined = messages[i];
      while (current) {
        if (current.id) activeUuids.add(current.id);

        // When we reach a compact_boundary, bridge into the prior segment
        if (current.subtype === 'compact_boundary') {
          // Try logicalParentUuid first
          if (current.logicalParentUuid) {
            const logicalParent = byUuid.get(current.logicalParentUuid);
            if (logicalParent) {
              current = logicalParent;
              continue;
            }
          }
          // logicalParentUuid not resolvable — queue for prior segment tracing
          if (current.id) {
            pendingSegmentBridges.push(current.id);
          }
          break; // Done with this chain — prior segment will be traced below
        }

        const parent: T | undefined = current.parentUuid
          ? byUuid.get(current.parentUuid)
          : undefined;
        if (!parent && current.parentUuid) {
          // Parent not in loaded messages — check if a compact_boundary can bridge
          const compactBridge: { boundary: T; logicalParent: T } | null = findCompactBridge(
            messages,
            current.parentUuid,
            byUuid
          );
          if (compactBridge) {
            if (compactBridge.boundary.id) activeUuids.add(compactBridge.boundary.id);
            current = compactBridge.logicalParent;
            continue;
          }
          chainBroken = true;
        }
        current = parent;
      }
      break;
    }
  }

  // Iteratively trace prior segments (handles multiple compacts without recursion).
  // JSONL ordering doesn't guarantee segment 1 entries are all before the boundary
  // (e.g., /compact command entries may appear between segments). Instead, find the
  // last entry that is NOT already on the active chain AND whose parentUuid chain
  // doesn't reach any already-active entry — this identifies segment 1 entries.
  const visitedBoundaries = new Set<string>();
  while (pendingSegmentBridges.length > 0) {
    const boundaryId = pendingSegmentBridges.pop()!;
    if (visitedBoundaries.has(boundaryId)) continue;
    visitedBoundaries.add(boundaryId);

    // First, expand siblings of the current active set so we fully cover
    // the current segment before looking for the prior one
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const msg of messages) {
        if (
          msg.id &&
          !isSC(msg) &&
          !activeUuids.has(msg.id) &&
          msg.parentUuid &&
          activeUuids.has(msg.parentUuid)
        ) {
          activeUuids.add(msg.id);
          expanded = true;
        }
      }
    }

    // Now find the last main entry NOT in activeUuids — this must be a prior segment entry
    for (let j = messages.length - 1; j >= 0; j--) {
      const msg = messages[j];
      if (msg.id && !isSC(msg) && !activeUuids.has(msg.id) && msg.subtype !== 'compact_boundary') {
        let cur: T | undefined = msg;
        while (cur) {
          if (cur.id) {
            if (activeUuids.has(cur.id)) break; // Hit current segment — stop
            activeUuids.add(cur.id);
          }
          if (cur.subtype === 'compact_boundary') {
            if (cur.id) activeUuids.add(cur.id);
            if (cur.logicalParentUuid) {
              const logicalParent = byUuid.get(cur.logicalParentUuid);
              if (logicalParent) {
                cur = logicalParent;
                continue;
              }
            }
            if (cur.id) {
              pendingSegmentBridges.push(cur.id);
            }
            break;
          }
          const nextParent: T | undefined = cur.parentUuid ? byUuid.get(cur.parentUuid) : undefined;
          if (!nextParent && cur.parentUuid) {
            // Parent not in loaded messages — data is incomplete (pagination)
            chainBroken = true;
            break;
          }
          cur = nextParent;
        }
        break;
      }
    }
  }

  // Forward expansion: include parallel tool-call siblings.
  //
  // When the SDK dispatches N tool calls in parallel it serialises them as a
  // linear chain of assistant messages (agent_1 → agent_2 → … → agent_N).
  // Each tool_result (user message) points back to its own tool_use as parent.
  // The backward walk above follows only ONE branch at each fork, so agents
  // 2..N and their results land on pruned side-branches.
  //
  // Fix: from every active assistant node, include assistant-type children that
  // are NOT yet active.  This is safe because rewind forks originate from USER
  // messages, not assistant messages, so we won't resurrect abandoned branches.
  // Then include user-type children of the newly-added assistant nodes (these
  // are the tool_results that correspond to the parallel tool calls).
  const preExpansionActive = new Set(activeUuids);
  {
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const msg of messages) {
        if (
          msg.id &&
          !isSC(msg) &&
          !isNonConversation(msg) &&
          !activeUuids.has(msg.id) &&
          msg.parentUuid
        ) {
          const parent = byUuid.get(msg.parentUuid);
          if (
            parent &&
            parent.id &&
            activeUuids.has(parent.id) &&
            msg.type === 'assistant' &&
            parent.type === 'assistant'
          ) {
            activeUuids.add(msg.id);
            expanded = true;
          }
        }
      }
    }
  }

  // Include tool_result user messages whose parent was added during expansion
  // (i.e., the results for newly-included parallel tool calls).
  {
    for (const msg of messages) {
      if (
        msg.id &&
        !isSC(msg) &&
        !isNonConversation(msg) &&
        !activeUuids.has(msg.id) &&
        msg.parentUuid &&
        msg.type === 'user'
      ) {
        const parent = byUuid.get(msg.parentUuid);
        if (
          parent &&
          parent.id &&
          !preExpansionActive.has(parent.id) &&
          activeUuids.has(parent.id)
        ) {
          activeUuids.add(msg.id);
        }
      }
    }
  }

  // If chain broke due to incomplete data, return all messages unfiltered
  if (chainBroken) return messages;

  // Keep: active chain entries, metadata (no id), non-conversation entries, and all sidechain entries
  return messages.filter(
    (msg) => !msg.id || isSC(msg) || isNonConversation(msg) || activeUuids.has(msg.id)
  );
}

/**
 * Find a compact_boundary that can bridge a broken parentUuid chain.
 *
 * When a message's parentUuid points to an entry not in the loaded set,
 * check if a compact_boundary's id matches the parentUuid. If so,
 * use its logicalParentUuid to find the logical parent in a prior segment.
 */
function findCompactBridge<
  T extends {
    id?: string;
    parentUuid?: string;
    subtype?: string;
    logicalParentUuid?: string;
    agentId?: string;
  },
>(
  messages: T[],
  missingParentUuid: string,
  byUuid: Map<string, T>
): { boundary: T; logicalParent: T } | null {
  // Check if any compact_boundary entry has the missingParentUuid as its id
  for (const msg of messages) {
    if (msg.id === missingParentUuid && msg.subtype === 'compact_boundary') {
      if (msg.logicalParentUuid) {
        const logicalParent = byUuid.get(msg.logicalParentUuid);
        if (logicalParent) {
          return { boundary: msg, logicalParent };
        }
      }
    }
  }

  // Also check if any compact_boundary's logicalParentUuid can bridge:
  // the message's parentUuid might point to a regular entry whose own parent
  // chain is severed at the compact boundary
  for (const msg of messages) {
    if (
      msg.subtype === 'compact_boundary' &&
      msg.logicalParentUuid &&
      msg.parentUuid === missingParentUuid
    ) {
      const logicalParent = byUuid.get(msg.logicalParentUuid);
      if (logicalParent) {
        return { boundary: msg, logicalParent };
      }
    }
  }

  return null;
}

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

/**
 * Strip CCUI metadata markers from message text for display/copy.
 *
 * Removes:
 * - `<!-- sender-type:user|master|session -->` prefix (legacy)
 * - `<!-- session-identity:*-start -->...end -->` blocks (legacy)
 * - `<system-reminder>` blocks (contain sender-type, identity, ccui-mid, knowledge)
 * - Legacy `[AI Master] ` prefix
 */
export function stripCcuiMetadata(text: string): string {
  let result = text;

  // Remove sender-type prefix (legacy)
  result = result.replace(/^<!-- sender-type:(?:user|master|session) -->/, '');

  // Remove session identity blocks (legacy)
  result = result.replace(
    /<!-- session-identity:(?:parent|child|master)-start -->[\s\S]*?<!-- session-identity:(?:parent|child|master)-end -->/g,
    ''
  );

  // Remove AI Master prefix (legacy)
  if (result.startsWith('[AI Master] ')) {
    result = result.slice('[AI Master] '.length);
  }

  // Remove all <system-reminder> blocks
  result = result.replace(/\n?<system-reminder>[\s\S]*?<\/system-reminder>/g, '');

  return result.trim();
}
