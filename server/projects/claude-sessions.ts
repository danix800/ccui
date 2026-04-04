/**
 * CLAUDE SESSIONS MODULE
 * ======================
 *
 * Handles Claude Code session discovery, parsing, and management
 */

import fsSync, { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
  OutlineResponseDto,
  RawOutlineResponse,
} from '@shared/models/api/messages';

// ======================= Interfaces ========================

/** Strip sender-type markers, identity blocks, and legacy AI Master prefix from message text */
function stripSenderMarkers(text: string): string {
  let result = text.replace(/^<!-- sender-type:(?:user|master|session) -->/, '');
  // Remove session identity blocks (parent/child/master)
  result = result.replace(
    /<!-- session-identity:(?:parent|child|master)-start -->[\s\S]*?<!-- session-identity:(?:parent|child|master)-end -->/g,
    ''
  );
  if (result.startsWith('[AI Master] ')) {
    result = result.slice('[AI Master] '.length);
  }
  return result.trim();
}

interface SessionMessage {
  role: 'user' | 'assistant' | 'system';
  content: string | Array<{ type: string; text?: string }>;
}

interface ClaudeProviderSessionEntry {
  sessionId?: string;
  uuid?: string;
  parentUuid?: string | null;
  leafUuid?: string;
  type?: string;
  subtype?: string;
  summary?: string;
  timestamp?: string;
  cwd?: string;
  message?: SessionMessage;
  isApiErrorMessage?: boolean;
  parent_tool_use_id?: string | null;
  isSidechain?: boolean;
  agentId?: string;
  /** Structured tool result data (e.g. for Task/Agent tools, contains agentId) */
  toolUseResult?: unknown;
  /** Compact boundary metadata */
  compactMetadata?: { trigger?: string; preTokens?: number };
}

interface ClaudeProviderSessionMeta {
  id: string;
  summary: string;
  messageCount: number;
  lastActivity: Date;
  cwd: string;
  lastUserMessage?: string | null;
  lastAssistantMessage?: string | null;
  isGrouped?: boolean;
  groupSize?: number;
  groupSessions?: string[];
}

interface ClaudeProviderSessionsResult {
  sessions: ClaudeProviderSessionMeta[];
  hasMore: boolean;
  total: number;
  offset?: number;
  limit?: number;
}

interface ClaudeParseJsonlSessionsResult {
  sessions: ClaudeProviderSessionMeta[];
  entries: ClaudeProviderSessionEntry[];
}

interface ClaudeProviderSessionMessagesResult {
  messages: ClaudeProviderSessionEntry[];
  total: number;
  hasMore: boolean;
  offset?: number;
  limit?: number;
  paginatedMainCount?: number;
}

interface FileWithStats {
  file: string;
  mtime: Date;
}

interface SessionGroup {
  latestSession: ClaudeProviderSessionMeta;
  allSessions: ClaudeProviderSessionMeta[];
}

interface SessionSummaryCacheEntry {
  data: ClaudeProviderSessionsResult;
  time: number;
}

const sessionSummaryCache = new Map<string, SessionSummaryCacheEntry>();
const SESSION_CACHE_TTL = 2 * 60 * 1000;

function clearSessionSummaryCache(): void {
  sessionSummaryCache.clear();
}

// ======================= Functions ========================

async function getSessions(
  projectName: string,
  limit: number = 5,
  offset: number = 0
): Promise<ClaudeProviderSessionsResult> {
  if (limit === 5 && offset === 0) {
    const cached = sessionSummaryCache.get(projectName);
    if (cached && Date.now() - cached.time < SESSION_CACHE_TTL) {
      return cached.data;
    }
  }

  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  try {
    const files = await fs.readdir(projectDir);
    // agent-*.jsonl files contain session start data at this point. This needs to be revisited
    // periodically to make sure only accurate data is there and no new functionality is added there
    const jsonlFiles = files.filter(
      (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
    );

    if (jsonlFiles.length === 0) {
      return { sessions: [], hasMore: false, total: 0 };
    }

    // Sort files by modification time (newest first)
    const filesWithStats: FileWithStats[] = await Promise.all(
      jsonlFiles.map(async (file): Promise<FileWithStats> => {
        const filePath = path.join(projectDir, file);
        const stats = await fs.stat(filePath);
        return { file, mtime: stats.mtime };
      })
    );
    filesWithStats.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

    const allSessions = new Map<string, ClaudeProviderSessionMeta>();
    const allEntries: ClaudeProviderSessionEntry[] = [];
    const uuidToSessionMap = new Map<string, string>();

    // Collect all sessions and entries from all files
    for (const { file } of filesWithStats) {
      const jsonlFile = path.join(projectDir, file);
      const result = await parseJsonlSessions(jsonlFile);

      result.sessions.forEach((session) => {
        if (!allSessions.has(session.id)) {
          allSessions.set(session.id, session);
        }
      });

      allEntries.push(...result.entries);

      // Early exit optimization for paginated requests (not the initial cached load,
      // which needs an accurate total count for the sidebar display)
      const isInitialLoad = limit === 5 && offset === 0;
      if (
        !isInitialLoad &&
        allSessions.size >= (limit + offset) * 2 &&
        allEntries.length >= Math.min(3, filesWithStats.length)
      ) {
        break;
      }
    }

    // Build UUID-to-session mapping for timeline detection
    allEntries.forEach((entry) => {
      if (entry.uuid && entry.sessionId) {
        uuidToSessionMap.set(entry.uuid, entry.sessionId);
      }
    });

    // Group sessions by first user message ID
    const sessionGroups = new Map<string, SessionGroup>(); // firstUserMsgId -> { latestSession, allSessions[] }
    const sessionToFirstUserMsgId = new Map<string, string>(); // sessionId -> firstUserMsgId

    // Find the first user message for each session
    allEntries.forEach((entry) => {
      if (entry.sessionId && entry.type === 'user' && entry.parentUuid === null && entry.uuid) {
        // This is a first user message in a session (parentUuid is null)
        const firstUserMsgId = entry.uuid;

        if (!sessionToFirstUserMsgId.has(entry.sessionId)) {
          sessionToFirstUserMsgId.set(entry.sessionId, firstUserMsgId);

          const session = allSessions.get(entry.sessionId);
          if (session) {
            if (!sessionGroups.has(firstUserMsgId)) {
              sessionGroups.set(firstUserMsgId, {
                latestSession: session,
                allSessions: [session],
              });
            } else {
              const group = sessionGroups.get(firstUserMsgId)!;
              group.allSessions.push(session);

              // Update latest session if this one is more recent
              if (new Date(session.lastActivity) > new Date(group.latestSession.lastActivity)) {
                group.latestSession = session;
              }
            }
          }
        }
      }
    });

    // Collect all sessions that don't belong to any group (standalone sessions)
    const groupedSessionIds = new Set<string>();
    sessionGroups.forEach((group) => {
      group.allSessions.forEach((session) => groupedSessionIds.add(session.id));
    });

    const standaloneSessionsArray = Array.from(allSessions.values()).filter(
      (session) => !groupedSessionIds.has(session.id)
    );

    // Combine grouped sessions (only show latest from each group) + standalone sessions
    const latestFromGroups = Array.from(sessionGroups.values()).map((group) => {
      const session = { ...group.latestSession };
      // Add metadata about grouping
      if (group.allSessions.length > 1) {
        session.isGrouped = true;
        session.groupSize = group.allSessions.length;
        session.groupSessions = group.allSessions.map((s) => s.id);
      }
      return session;
    });
    const visibleSessions = [...latestFromGroups, ...standaloneSessionsArray]
      .filter((session) => !session.summary.startsWith('{ "'))
      .sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime());

    const total = visibleSessions.length;
    const paginatedSessions = visibleSessions.slice(offset, offset + limit);
    const hasMore = offset + limit < total;

    const result = {
      sessions: paginatedSessions,
      hasMore,
      total,
      offset,
      limit,
    };

    if (limit === 5 && offset === 0) {
      sessionSummaryCache.set(projectName, { data: result, time: Date.now() });
    }

    return result;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { sessions: [], hasMore: false, total: 0 };
    }
    console.error(`Error reading sessions for project ${projectName}:`, error);
    return { sessions: [], hasMore: false, total: 0 };
  }
}

async function parseJsonlSessions(filePath: string): Promise<ClaudeParseJsonlSessionsResult> {
  const sessions = new Map<string, ClaudeProviderSessionMeta>();
  const entries: ClaudeProviderSessionEntry[] = [];
  const pendingSummaries = new Map<string, string>(); // leafUuid -> summary for entries without sessionId

  try {
    const fileStream = fsSync.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      if (line.trim()) {
        try {
          const entry: ClaudeProviderSessionEntry = JSON.parse(line);
          entries.push(entry);

          // Handle summary entries that don't have sessionId yet
          if (entry.type === 'summary' && entry.summary && !entry.sessionId && entry.leafUuid) {
            pendingSummaries.set(entry.leafUuid, entry.summary);
          }

          if (entry.sessionId) {
            if (!sessions.has(entry.sessionId)) {
              sessions.set(entry.sessionId, {
                id: entry.sessionId,
                summary: 'New Session',
                messageCount: 0,
                lastActivity: new Date(),
                cwd: entry.cwd || '',
                lastUserMessage: null,
                lastAssistantMessage: null,
              });
            }

            const session = sessions.get(entry.sessionId)!;

            // Apply pending summary if this entry has a parentUuid that matches a pending summary
            if (
              session.summary === 'New Session' &&
              entry.parentUuid &&
              pendingSummaries.has(entry.parentUuid)
            ) {
              session.summary = pendingSummaries.get(entry.parentUuid)!;
            }

            // Update summary from summary entries with sessionId
            if (entry.type === 'summary' && entry.summary) {
              session.summary = entry.summary;
            }

            // Track last user and assistant messages (skip system messages)
            if (entry.message?.role === 'user' && entry.message?.content) {
              const content = entry.message.content;

              // Extract text from array format if needed
              let textContent: string = typeof content === 'string' ? content : '';
              if (
                Array.isArray(content) &&
                content.length > 0 &&
                content[0].type === 'text' &&
                content[0].text
              ) {
                textContent = content[0].text;
              }

              const isSystemMessage =
                typeof textContent === 'string' &&
                (textContent.startsWith('<command-name>') ||
                  textContent.startsWith('<command-message>') ||
                  textContent.startsWith('<command-args>') ||
                  textContent.startsWith('<local-command-stdout>') ||
                  textContent.startsWith('<system-reminder>') ||
                  textContent.startsWith('Caveat:') ||
                  textContent.startsWith('This session is being continued from a previous') ||
                  textContent.startsWith('Invalid API key') ||
                  textContent.startsWith('Base directory for this skill:') || // Filter Skill content
                  textContent.includes('{"subtasks":') || // Filter Task Master prompts
                  textContent.includes('CRITICAL: You MUST respond with ONLY a JSON') || // Filter Task Master system prompts
                  textContent === 'Warmup' || // Explicitly filter out "Warmup"
                  /^\[Image: original \d+x\d+/.test(textContent) || // Filter image metadata from Read tool
                  textContent === 'Continue from where you left off.'); // Filter CLI resume prompt

              if (typeof textContent === 'string' && textContent.length > 0 && !isSystemMessage) {
                session.lastUserMessage = stripSenderMarkers(textContent);
              }
            } else if (entry.message?.role === 'assistant' && entry.message?.content) {
              // Skip API error messages using the isApiErrorMessage flag
              if (entry.isApiErrorMessage === true) {
                // Skip this message entirely
              } else {
                // Track last assistant text message
                let assistantText: string | null = null;

                if (Array.isArray(entry.message.content)) {
                  for (const part of entry.message.content) {
                    if (part.type === 'text' && part.text) {
                      assistantText = part.text;
                    }
                  }
                } else if (typeof entry.message.content === 'string') {
                  assistantText = entry.message.content;
                }

                // Additional filter for assistant messages with system content
                const isSystemAssistantMessage =
                  typeof assistantText === 'string' &&
                  (assistantText.startsWith('Invalid API key') ||
                    assistantText.includes('{"subtasks":') ||
                    assistantText.includes('CRITICAL: You MUST respond with ONLY a JSON'));

                if (assistantText && !isSystemAssistantMessage) {
                  session.lastAssistantMessage = assistantText;
                }
              }
            }

            session.messageCount++;

            if (entry.timestamp) {
              session.lastActivity = new Date(entry.timestamp);
            }
          }
        } catch (_parseError) {
          // Skip malformed lines silently
        }
      }
    }

    // After processing all entries, set final summary based on last message if no summary exists
    for (const session of sessions.values()) {
      if (session.summary === 'New Session') {
        // Prefer last user message, fall back to last assistant message
        const lastMessage = session.lastUserMessage || session.lastAssistantMessage;
        if (lastMessage) {
          session.summary =
            lastMessage.length > 50 ? lastMessage.substring(0, 50) + '...' : lastMessage;
        }
      }
    }

    // Filter out sessions that contain JSON responses (Task Master errors)
    const allSessions = Array.from(sessions.values());
    const filteredSessions = allSessions.filter((session) => {
      const shouldFilter = session.summary.startsWith('{ "');
      if (shouldFilter) {
        // intentionally empty - filtered sessions handled below
      }
      // Log a sample of summaries to debug
      if (Math.random() < 0.01) {
        // Log 1% of sessions
        // intentionally empty - debug logging omitted in production
      }
      return !shouldFilter;
    });

    return {
      sessions: filteredSessions,
      entries: entries,
    };
  } catch (error) {
    console.error('Error reading JSONL file:', error);
    return { sessions: [], entries: [] };
  }
}

// Get messages for a specific session with pagination support
async function getSessionMessages(
  projectName: string,
  sessionId: string,
  limit: number | null = null,
  offset: number = 0
): Promise<ClaudeProviderSessionEntry[] | ClaudeProviderSessionMessagesResult> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  try {
    const files = await fs.readdir(projectDir);
    // Main session files (exclude agent-*.jsonl for session listing)
    const mainJsonlFiles = files.filter(
      (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
    );
    // Agent sidechain files (subagent/Task tool activity)
    const agentJsonlFiles = files.filter(
      (file) => file.endsWith('.jsonl') && file.startsWith('agent-')
    );

    if (mainJsonlFiles.length === 0) {
      return { messages: [], total: 0, hasMore: false };
    }

    const messages: ClaudeProviderSessionEntry[] = [];

    // Process main JSONL files to find messages for this session
    for (const file of mainJsonlFiles) {
      const jsonlFile = path.join(projectDir, file);
      const fileStream = fsSync.createReadStream(jsonlFile);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity,
      });

      for await (const line of rl) {
        if (line.trim()) {
          try {
            const entry: ClaudeProviderSessionEntry = JSON.parse(line);
            if (entry.sessionId === sessionId) {
              messages.push(entry);
            }
          } catch (parseError) {
            console.warn('Error parsing line:', (parseError as Error).message);
          }
        }
      }
    }

    // Load agent sidechain messages from BOTH old and new formats:
    // Old format: agent-{agentId}.jsonl in the same directory as the main JSONL
    // New format: {sessionId}/subagents/agent-{agentId}.jsonl in a subdirectory
    // Both contain inner tool calls/results produced by Task/Agent subagents.
    // We mark them with isSidechain=true so the frontend can nest them inside Task/Agent cards.

    // Collect all agent JSONL file paths to process.
    // `fromSubagentsDir` indicates the file comes from the new-format
    // {sessionId}/subagents/ directory, so we can be more permissive with
    // entry filtering (the path already confirms session ownership).
    const agentFilesToProcess: Array<{
      filePath: string;
      agentId: string;
      fromSubagentsDir: boolean;
    }> = [];

    // Old format: agent-*.jsonl in project directory
    for (const file of agentJsonlFiles) {
      agentFilesToProcess.push({
        filePath: path.join(projectDir, file),
        agentId: file.replace('agent-', '').replace('.jsonl', ''),
        fromSubagentsDir: false,
      });
    }

    // New format: {sessionId}/subagents/agent-*.jsonl
    const subagentsDir = path.join(projectDir, sessionId, 'subagents');
    try {
      const subagentFiles = await fs.readdir(subagentsDir);
      for (const file of subagentFiles) {
        if (file.startsWith('agent-') && file.endsWith('.jsonl')) {
          agentFilesToProcess.push({
            filePath: path.join(subagentsDir, file),
            agentId: file.replace('agent-', '').replace('.jsonl', ''),
            fromSubagentsDir: true,
          });
        }
      }
    } catch {
      // subagents directory doesn't exist — no new-format agents for this session
    }

    for (const { filePath, agentId, fromSubagentsDir } of agentFilesToProcess) {
      const fileStream = fsSync.createReadStream(filePath);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity,
      });

      for await (const line of rl) {
        if (line.trim()) {
          try {
            const entry: ClaudeProviderSessionEntry = JSON.parse(line);
            // For files from {sessionId}/subagents/, the path already confirms
            // they belong to this session — accept entries even if isSidechain
            // or sessionId are missing (older CLI versions may omit them).
            const belongsToSession = fromSubagentsDir
              ? !entry.sessionId || entry.sessionId === sessionId
              : entry.sessionId === sessionId && entry.isSidechain;

            if (belongsToSession) {
              // Ensure sidechain markers are present for DTO conversion
              entry.isSidechain = true;
              entry.agentId = entry.agentId || agentId;
              messages.push(entry);
            }
          } catch (_parseError) {
            // Skip malformed lines
          }
        }
      }
    }

    // Separate main messages from sidechain (agent) messages.
    // Sidechain messages must NOT be subject to pagination — they need to be
    // included whenever their parent Task/Agent card is in the paginated window.
    const mainMessages: ClaudeProviderSessionEntry[] = [];
    const sidechainMessages: ClaudeProviderSessionEntry[] = [];

    for (const msg of messages) {
      if (msg.isSidechain) {
        sidechainMessages.push(msg);
      } else {
        mainMessages.push(msg);
      }
    }

    // Sort both arrays by timestamp
    mainMessages.sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );
    sidechainMessages.sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );

    const mainTotal = mainMessages.length;

    // If no limit is specified, return all messages (backward compatibility)
    if (limit === null) {
      // Merge and sort all messages together
      const allMessages = [...mainMessages, ...sidechainMessages].sort(
        (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
      );
      return allMessages;
    }

    // Apply pagination ONLY to main messages
    // offset 0 should give us the most recent messages
    const startIndex = Math.max(0, mainTotal - offset - limit);
    const endIndex = mainTotal - offset;
    const paginatedMain = mainMessages.slice(startIndex, endIndex);
    const hasMore = startIndex > 0;

    // Always include ALL sidechain messages — the frontend conversion
    // (convertSessionMessages third pass) handles grouping them under
    // parent Task cards. Sidechain messages without a parent in the
    // current page are harmlessly filtered out by the frontend.

    // If sidechain messages exist, ensure their parent Agent/Task cards
    // from the main messages are included even when outside the pagination
    // window. Without the parent card, sidechain messages have no home.
    // We need BOTH:
    //   (a) the tool_result entry with toolUseResult.agentId (carries the link)
    //   (b) the assistant entry containing the tool_use block (renders the card)
    const extraParentMessages: ClaudeProviderSessionEntry[] = [];

    if (sidechainMessages.length > 0) {
      // Collect all agentIds referenced by sidechain messages
      const sidechainAgentIds = new Set<string>();
      for (const msg of sidechainMessages) {
        if (msg.agentId) sidechainAgentIds.add(msg.agentId);
      }

      // Build a set of UUIDs already in the paginated window for dedup
      const paginatedUuids = new Set(paginatedMain.map((m) => m.uuid).filter(Boolean));

      // Messages outside the current pagination window
      const outsideWindow = [...mainMessages.slice(0, startIndex), ...mainMessages.slice(endIndex)];

      // Pass 1: find tool_result entries with toolUseResult.agentId matching sidechain
      const parentAssistantUuids = new Set<string>();
      for (const msg of outsideWindow) {
        if (paginatedUuids.has(msg.uuid)) continue;
        const tur = msg.toolUseResult;
        if (
          tur &&
          typeof tur === 'object' &&
          'agentId' in (tur as Record<string, unknown>) &&
          typeof (tur as Record<string, unknown>).agentId === 'string' &&
          sidechainAgentIds.has((tur as Record<string, unknown>).agentId as string)
        ) {
          extraParentMessages.push(msg);
          paginatedUuids.add(msg.uuid);
          // parentUuid on a tool_result points to the assistant message
          if (msg.parentUuid) parentAssistantUuids.add(msg.parentUuid);
        }
      }

      // Pass 2: find the assistant messages that issued the Agent/Task tool_use.
      // Identified by uuid matching a collected parentUuid, OR by containing
      // an Agent/Task tool_use block whose tool_use_id matches a tool_result
      // parent_tool_use_id.
      if (parentAssistantUuids.size > 0) {
        for (const msg of outsideWindow) {
          if (paginatedUuids.has(msg.uuid)) continue;
          if (msg.uuid && parentAssistantUuids.has(msg.uuid)) {
            extraParentMessages.push(msg);
            paginatedUuids.add(msg.uuid);
          }
        }
      }

      // Fallback: if parentUuid wasn't available, also scan for assistant
      // messages with Agent/Task tool_use blocks. This is broader but ensures
      // we catch them even when parentUuid isn't set.
      if (parentAssistantUuids.size === 0 && extraParentMessages.length > 0) {
        // We found tool_results but couldn't trace to assistant messages.
        // Include assistant messages that have Agent/Task tool_use content.
        for (const msg of outsideWindow) {
          if (paginatedUuids.has(msg.uuid)) continue;
          if (msg.message?.role !== 'assistant') continue;
          const content = msg.message?.content;
          if (!Array.isArray(content)) continue;
          const hasAgentToolUse = content.some(
            (block: { type?: string; name?: string }) =>
              block.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task')
          );
          if (hasAgentToolUse) {
            extraParentMessages.push(msg);
            paginatedUuids.add(msg.uuid);
          }
        }
      }
    }

    // For the initial load (offset=0), include sidechain + extra parent messages.
    // For subsequent "load more" pages (offset > 0), only return paginated main
    // messages. Sidechain & extra parents were already delivered on page 0; repeating
    // them inflates the message count and breaks offset tracking.
    const includeSidechain = offset === 0;
    const paginatedMessages = includeSidechain
      ? [...paginatedMain, ...extraParentMessages, ...sidechainMessages].sort(
          (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
        )
      : paginatedMain; // already sorted

    return {
      messages: paginatedMessages,
      total: mainTotal + sidechainMessages.length,
      hasMore,
      offset,
      limit,
      // Number of main messages in this page — the frontend should use this
      // (not messages.length) for offset tracking, since page 0 also contains
      // sidechain & extra parent messages that aren't part of the pagination window.
      paginatedMainCount: paginatedMain.length,
    };
  } catch (error) {
    console.error(`Error reading messages for session ${sessionId}:`, error);
    return limit === null ? [] : { messages: [], total: 0, hasMore: false };
  }
}

// Delete a session from a project
async function deleteSession(projectName: string, sessionId: string): Promise<boolean> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  try {
    const files = await fs.readdir(projectDir);
    const jsonlFiles = files.filter((file) => file.endsWith('.jsonl'));

    if (jsonlFiles.length === 0) {
      throw new Error('No session files found for this project');
    }

    // Check all JSONL files to find which one contains the session
    for (const file of jsonlFiles) {
      const jsonlFile = path.join(projectDir, file);
      const content = await fs.readFile(jsonlFile, 'utf8');
      const lines = content.split('\n').filter((line) => line.trim());

      // Check if this file contains the session
      const hasSession = lines.some((line) => {
        try {
          const data = JSON.parse(line);
          return data.sessionId === sessionId;
        } catch {
          return false;
        }
      });

      if (hasSession) {
        // Filter out all entries for this session
        const filteredLines = lines.filter((line) => {
          try {
            const data = JSON.parse(line);
            return data.sessionId !== sessionId;
          } catch {
            return true; // Keep malformed lines
          }
        });

        if (filteredLines.length === 0) {
          // No entries left — delete the file entirely
          await fs.unlink(jsonlFile);
        } else {
          // Write back the filtered content
          await fs.writeFile(jsonlFile, filteredLines.join('\n') + '\n');
        }
        clearSessionSummaryCache();
        return true;
      }
    }

    // Fallback: try deleting the JSONL file named after the sessionId directly
    const directFile = path.join(projectDir, `${sessionId}.jsonl`);
    try {
      await fs.access(directFile);
      await fs.unlink(directFile);
      clearSessionSummaryCache();
      return true;
    } catch {
      // File doesn't exist either
    }

    throw new Error(`Session ${sessionId} not found in any files`);
  } catch (error) {
    console.error(`Error deleting session ${sessionId} from project ${projectName}:`, error);
    throw error;
  }
}

// Delete all sessions from a project (keeps the project itself)
async function deleteAllSessions(projectName: string): Promise<boolean> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  try {
    // Delete all Claude sessions (JSONL files)
    const files = await fs.readdir(projectDir);
    const jsonlFiles = files.filter((file) => file.endsWith('.jsonl'));

    for (const file of jsonlFiles) {
      const jsonlFile = path.join(projectDir, file);
      await fs.unlink(jsonlFile);
    }

    clearSessionSummaryCache();

    return true;
  } catch (error) {
    console.error(`Error deleting all sessions from project ${projectName}:`, error);
    throw error;
  }
}

// ======================= Outline Helpers ========================

function truncateToFirstSentence(text: string, maxLen = 80): string {
  const cleaned = text.replace(/\n+/g, ' ').trim();
  const sentenceEnd = cleaned.search(/[.。!！?？\n]/);
  const end = sentenceEnd > 0 && sentenceEnd < maxLen ? sentenceEnd + 1 : maxLen;
  const truncated = cleaned.slice(0, end);
  return truncated.length < cleaned.length ? truncated.trimEnd() + '…' : truncated;
}

const SYSTEM_MESSAGE_PREFIXES = [
  '<command-name>',
  '<command-message>',
  '<command-args>',
  '<local-command-stdout>',
  '<local-command-caveat>',
  '<system-reminder>',
  '<task-notification>',
  'Caveat:',
  'This session is being continued from a previous',
  '[Request interrupted',
  'Base directory for this skill:',
  'ARGUMENTS:',
];

const IMAGE_METADATA_RE = /^\[Image: original \d+x\d+/;

function isSystemContent(text: string): boolean {
  if (!text || text.length === 0) return true;
  if (text === 'Continue from where you left off.') return true;
  if (IMAGE_METADATA_RE.test(text)) return true;
  return SYSTEM_MESSAGE_PREFIXES.some((prefix) => text.startsWith(prefix));
}

function extractTextContent(
  content: string | Array<{ type: string; text?: string }>
): string | null {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part.type === 'text' && part.text) return part.text;
    }
  }
  return null;
}

function detectMessageType(entry: ClaudeProviderSessionEntry): {
  messageType: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string;
} {
  const contentBlocks = Array.isArray(entry.message?.content) ? entry.message.content : null;

  if (contentBlocks) {
    for (const block of contentBlocks) {
      if (block.type === 'tool_use') {
        const toolName =
          typeof (block as Record<string, unknown>).name === 'string'
            ? String((block as Record<string, unknown>).name)
            : undefined;
        return { messageType: 'tool_use', toolName };
      }
      if (block.type === 'tool_result') return { messageType: 'tool_result' };
      if (block.type === 'thinking' || block.type === 'reasoning') {
        return { messageType: 'thinking' };
      }
    }
  }

  if (entry.type === 'tool_use') {
    // Tool name may be stored in the first content block's `name` field (not in the TS interface)
    const firstBlock = Array.isArray(entry.message?.content) ? entry.message.content[0] : undefined;
    const toolName =
      firstBlock && typeof firstBlock === 'object' && 'name' in firstBlock
        ? String((firstBlock as Record<string, unknown>).name)
        : undefined;
    return { messageType: 'tool_use', toolName };
  }
  if (entry.type === 'tool_result') return { messageType: 'tool_result' };
  if (entry.type === 'thinking') return { messageType: 'thinking' };
  return { messageType: 'text' };
}

// Get outline for a specific session
async function getSessionOutline(
  projectName: string,
  sessionId: string,
  detail: OutlineDetail = 'user_only'
): Promise<OutlineResponseDto> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  const allEntries: Array<{
    entry: ClaudeProviderSessionEntry;
    idx: number;
  }> = [];

  try {
    const files = await fs.readdir(projectDir);
    const mainJsonlFiles = files.filter(
      (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
    );

    let globalIdx = 0;

    for (const file of mainJsonlFiles) {
      const jsonlFile = path.join(projectDir, file);
      const fileStream = fsSync.createReadStream(jsonlFile);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity,
      });

      for await (const line of rl) {
        if (line.trim()) {
          try {
            const entry: ClaudeProviderSessionEntry = JSON.parse(line);
            if (entry.sessionId === sessionId) {
              allEntries.push({ entry, idx: globalIdx });
              globalIdx++;
            }
          } catch {
            // Skip malformed lines
          }
        }
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`Error reading outline for session ${sessionId}:`, error);
    }
    return {
      entries: [],
      totalMessages: 0,
      totalUserMessages: 0,
      sessionId,
      detail,
    };
  }

  // Sort by timestamp
  allEntries.sort(
    (a, b) =>
      new Date(a.entry.timestamp || 0).getTime() - new Date(b.entry.timestamp || 0).getTime()
  );

  // Build candidate outline entries (skip sidechain and system messages)
  const candidates: Array<OutlineEntryDto & { _role: string }> = [];
  let totalMessages = 0;
  let totalUserMessages = 0;

  for (let i = 0; i < allEntries.length; i++) {
    const { entry, idx } = allEntries[i];

    // Skip sidechain messages
    if (entry.isSidechain) continue;

    // Emit compact_boundary entries as special outline dividers
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      const compactMeta = entry.compactMetadata as
        | { trigger?: string; preTokens?: number }
        | undefined;
      const triggerLabel = compactMeta?.trigger === 'manual' ? ' (manual)' : '';
      const tokenLabel = compactMeta?.preTokens
        ? ` · ${Math.round(compactMeta.preTokens / 1000)}k tokens`
        : '';
      candidates.push({
        _role: 'assistant',
        id: `compact-${idx}`,
        content: `compact${triggerLabel}${tokenLabel}`,
        role: 'assistant',
        timestamp: entry.timestamp || '',
        globalIndex: idx,
        messageType: 'compact_boundary',
        ...(entry.uuid ? { uuid: entry.uuid } : {}),
      });
      continue;
    }

    // Skip entries without a message
    if (!entry.message) continue;

    const role = entry.message.role;
    if (role !== 'user' && role !== 'assistant') continue;

    totalMessages++;

    const rawContent = extractTextContent(entry.message.content);
    if (!rawContent) continue;
    const textContent = stripSenderMarkers(rawContent);
    if (!textContent) continue;
    if (isSystemContent(textContent)) continue;

    if (role === 'user') totalUserMessages++;

    const { messageType, toolName } = detectMessageType(entry);
    const id = `${entry.timestamp || idx}-${idx}`;

    candidates.push({
      _role: role,
      id,
      content: truncateToFirstSentence(textContent),
      role: role as 'user' | 'assistant',
      timestamp: entry.timestamp || '',
      globalIndex: idx,
      messageType,
      ...(toolName ? { toolName } : {}),
      ...(entry.uuid ? { uuid: entry.uuid } : {}),
    });
  }

  // Filter based on detail level
  // Always preserve compact_boundary entries regardless of detail level
  const compactEntries = candidates
    .filter((c) => c.messageType === 'compact_boundary')
    .map(stripInternal);
  let entries: OutlineEntryDto[];

  switch (detail) {
    case 'user_only':
      entries = candidates.filter((c) => c.role === 'user' && c.messageType === 'text');
      break;

    case 'with_reply': {
      // user messages + last assistant text message before each new user message
      const result: OutlineEntryDto[] = [];
      let lastAssistantText: (typeof candidates)[number] | null = null;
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

  // Merge compact_boundary entries back into the list at their correct positions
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

/** Strip internal _role field used during filtering */
function stripInternal(c: OutlineEntryDto & { _role?: string }): OutlineEntryDto {
  const { _role: _, ...rest } = c;
  return rest;
}

/**
 * Build outline tree (forest view) from session JSONL data.
 */
async function getSessionOutlineTree(
  projectName: string,
  sessionId: string,
  detail: OutlineDetail = 'full'
): Promise<OutlineForestResponse> {
  const { buildOutlineForest } = await import('@server/projects/outline-tree-builder');

  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  const allEntries: Array<Record<string, unknown> & { globalIndex: number }> = [];

  try {
    const files = await fs.readdir(projectDir);
    const mainJsonlFiles = files.filter(
      (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
    );

    let globalIdx = 0;

    for (const file of mainJsonlFiles) {
      const jsonlFile = path.join(projectDir, file);
      const fileStream = fsSync.createReadStream(jsonlFile);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity,
      });

      for await (const line of rl) {
        if (line.trim()) {
          try {
            const entry = JSON.parse(line) as Record<string, unknown>;
            if (!entry.sessionId || entry.sessionId === sessionId) {
              allEntries.push({ ...entry, globalIndex: globalIdx });
              globalIdx++;
            }
          } catch {
            // Skip malformed lines
          }
        }
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`Error reading outline tree for session ${sessionId}:`, error);
    }
    return {
      segments: [],
      totalMessages: 0,
      totalSegments: 0,
      totalBranches: 0,
      totalForks: 0,
      sessionId,
      detail,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return buildOutlineForest(allEntries as any[], sessionId, detail);
}

// ======================= Raw JSONL Entries ========================

interface RawEntryOptions {
  file?: string;
  types?: string[];
  offset?: number;
  limit?: number;
}

interface RawEntryInternal {
  globalIndex: number;
  type: string;
  subtype?: string;
  role?: string;
  uuid?: string;
  parentUuid?: string | null;
  logicalParentUuid?: string;
  timestamp?: string;
  summary: string;
  raw: Record<string, unknown>;
  fileId: string;
}

function summarizeRawEntry(entry: Record<string, unknown>): string {
  const type = String(entry.type || 'unknown');
  const message = entry.message as
    | { role?: string; content?: string | Array<{ type?: string; text?: string; name?: string }> }
    | undefined;

  if (message?.content) {
    if (typeof message.content === 'string') {
      return message.content.slice(0, 120);
    }
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === 'text' && block.text) {
          return block.text.slice(0, 120);
        }
        if (block.type === 'tool_use' && block.name) {
          return `tool_use: ${block.name}`;
        }
        if (block.type === 'tool_result') {
          return 'tool_result';
        }
      }
    }
  }

  if (entry.summary && typeof entry.summary === 'string') {
    return entry.summary.slice(0, 120);
  }

  return type;
}

async function readJsonlFileRaw(
  filePath: string,
  fileId: string,
  sessionId: string | null
): Promise<RawEntryInternal[]> {
  const entries: RawEntryInternal[] = [];
  let globalIndex = 0;

  try {
    const fileStream = fsSync.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      if (!line.trim()) continue;
      try {
        const raw = JSON.parse(line) as Record<string, unknown>;

        // For main files, filter by sessionId
        if (sessionId && raw.sessionId && raw.sessionId !== sessionId) {
          globalIndex++;
          continue;
        }

        const message = raw.message as { role?: string } | undefined;

        entries.push({
          globalIndex,
          type: String(raw.type || 'unknown'),
          subtype: typeof raw.subtype === 'string' ? raw.subtype : undefined,
          role: message?.role || undefined,
          uuid: typeof raw.uuid === 'string' ? raw.uuid : undefined,
          parentUuid:
            raw.parentUuid === null
              ? null
              : typeof raw.parentUuid === 'string'
                ? raw.parentUuid
                : undefined,
          logicalParentUuid:
            typeof raw.logicalParentUuid === 'string' ? raw.logicalParentUuid : undefined,
          timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : undefined,
          summary: summarizeRawEntry(raw),
          raw,
          fileId,
        });

        globalIndex++;
      } catch {
        globalIndex++;
      }
    }
  } catch {
    // File doesn't exist or can't be read
  }

  return entries;
}

async function getSessionRawEntries(
  projectName: string,
  sessionId: string,
  options: RawEntryOptions = {}
): Promise<RawOutlineResponse> {
  const { file = 'main', types, offset = 0, limit = 200 } = options;
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  // Discover all JSONL files
  interface FileInfo {
    id: string;
    label: string;
    filePath: string;
    isAgent: boolean;
  }

  const fileInfos: FileInfo[] = [];

  try {
    const dirFiles = await fs.readdir(projectDir);

    // Main JSONL files (not agent-*)
    const mainFiles = dirFiles.filter((f) => f.endsWith('.jsonl') && !f.startsWith('agent-'));
    for (const f of mainFiles) {
      fileInfos.push({
        id: `main:${f}`,
        label: f.replace('.jsonl', ''),
        filePath: path.join(projectDir, f),
        isAgent: false,
      });
    }

    // Agent files scoped to this session: {sessionId}/subagents/agent-*.jsonl
    const subagentsDir = path.join(projectDir, sessionId, 'subagents');
    try {
      const subFiles = await fs.readdir(subagentsDir);
      for (const f of subFiles) {
        if (f.startsWith('agent-') && f.endsWith('.jsonl')) {
          const agentId = f.replace('agent-', '').replace('.jsonl', '');
          fileInfos.push({
            id: `agent:${agentId}`,
            label: `agent: ${agentId.slice(0, 8)}`,
            filePath: path.join(subagentsDir, f),
            isAgent: true,
          });
        }
      }
    } catch {
      // subagents directory doesn't exist
    }
  } catch {
    // Project directory doesn't exist
    return {
      entries: [],
      total: 0,
      totalUnfiltered: 0,
      hasMore: false,
      files: [],
      currentFile: file,
      availableTypes: [],
    };
  }

  // Read entries from selected file(s)
  let allEntries: RawEntryInternal[] = [];

  if (file === 'main') {
    // Read all main files and re-assign globalIndex to avoid duplicates
    for (const fi of fileInfos) {
      if (!fi.isAgent) {
        const entries = await readJsonlFileRaw(fi.filePath, fi.id, sessionId);
        allEntries.push(...entries);
      }
    }
    // Re-index after merging multiple files
    for (let i = 0; i < allEntries.length; i++) {
      allEntries[i].globalIndex = i;
    }
  } else {
    // Read specific file
    const targetFile = fileInfos.find((fi) => fi.id === file);
    if (targetFile) {
      // Agent files don't need sessionId filtering (they belong to this session)
      allEntries = await readJsonlFileRaw(
        targetFile.filePath,
        targetFile.id,
        targetFile.isAgent ? null : sessionId
      );
    }
  }

  // Build file list: one "main" entry + agent files with entries
  const agentFiles: Array<{ id: string; label: string; entryCount: number; path?: string }> = [];
  let mainEntryCount = 0;
  const mainFilePaths: string[] = [];

  for (const fi of fileInfos) {
    if (fi.isAgent) {
      const entries = await readJsonlFileRaw(fi.filePath, fi.id, null);
      if (entries.length > 0) {
        agentFiles.push({
          id: fi.id,
          label: fi.label,
          entryCount: entries.length,
          path: fi.filePath,
        });
      }
    } else {
      const entries = await readJsonlFileRaw(fi.filePath, fi.id, sessionId);
      mainEntryCount += entries.length;
      if (entries.length > 0) {
        mainFilePaths.push(fi.filePath);
      }
    }
  }

  // For "main", use the session's own JSONL file path (avoid duplicating when
  // multiple main files contribute entries for the same session).
  const mainPath =
    mainFilePaths.find((p) => p.endsWith(`${sessionId}.jsonl`)) || mainFilePaths[0] || '';
  const filesResponse = [
    { id: 'main', label: 'Main', entryCount: mainEntryCount, path: mainPath },
    ...agentFiles,
  ];

  // Collect available types
  const typeSet = new Set<string>();
  for (const e of allEntries) {
    typeSet.add(e.type);
  }
  const availableTypes = Array.from(typeSet).sort();

  const totalUnfiltered = allEntries.length;

  // Build uuid -> globalIndex lookup for parent jumping BEFORE type filtering,
  // so parent/logicalParent jumps work even when target type is filtered out
  const uuidToIndex = new Map<string, number>();
  for (const e of allEntries) {
    if (e.uuid) {
      uuidToIndex.set(e.uuid, e.globalIndex);
    }
  }

  // Count children per uuid (how many entries reference each uuid as parentUuid)
  const uuidChildCount = new Map<string, number>();
  for (const e of allEntries) {
    if (e.parentUuid) {
      uuidChildCount.set(e.parentUuid, (uuidChildCount.get(e.parentUuid) ?? 0) + 1);
    }
  }

  // Apply type filter
  if (types && types.length > 0) {
    const typeFilter = new Set(types);
    allEntries = allEntries.filter((e) => typeFilter.has(e.type));
  }

  const total = allEntries.length;

  // Apply pagination
  const paginatedEntries = allEntries.slice(offset, offset + limit);

  // Build response entries with parentIndex/logicalParentIndex
  const responseEntries = paginatedEntries.map((e) => ({
    globalIndex: e.globalIndex,
    type: e.type,
    subtype: e.subtype,
    role: e.role,
    uuid: e.uuid,
    parentUuid: e.parentUuid,
    logicalParentUuid: e.logicalParentUuid,
    timestamp: e.timestamp,
    summary: e.summary,
    raw: e.raw,
    parentIndex: e.parentUuid ? uuidToIndex.get(e.parentUuid) : undefined,
    logicalParentIndex: e.logicalParentUuid ? uuidToIndex.get(e.logicalParentUuid) : undefined,
    childCount: e.uuid ? uuidChildCount.get(e.uuid) : undefined,
  }));

  return {
    entries: responseEntries,
    total,
    totalUnfiltered,
    hasMore: offset + limit < total,
    files: filesResponse,
    currentFile: file,
    availableTypes,
  };
}

export {
  getSessions,
  parseJsonlSessions,
  getSessionMessages,
  getSessionOutline,
  getSessionOutlineTree,
  getSessionRawEntries,
  deleteSession,
  deleteAllSessions,
  clearSessionSummaryCache,
};

export type {
  ClaudeProviderSessionEntry,
  ClaudeProviderSessionMeta,
  ClaudeProviderSessionsResult,
  ClaudeProviderSessionMessagesResult,
  ClaudeParseJsonlSessionsResult,
};
