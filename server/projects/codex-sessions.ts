/**
 * CODEX SESSIONS MODULE
 * =====================
 *
 * Handles Codex CLI session discovery, parsing, and management
 */

import fsSync, { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

const log = createLogger(import.meta.url);

// ======================= Interfaces ========================

interface CodexSessionOptions {
  limit?: number;
}

interface CodexProviderSessionMeta {
  id: string;
  summary: string;
  messageCount: number;
  lastActivity: Date;
  cwd?: string;
  model?: string;
  filePath?: string;
  provider: 'codex';
}

interface CodexSessionMeta {
  id: string;
  cwd?: string;
  model?: string;
  timestamp?: string;
  git?: unknown;
  summary?: string;
  messageCount?: number;
}

interface CodexSessionPayload {
  id?: string;
  cwd?: string;
  model?: string;
  model_provider?: string;
  git?: unknown;
  type?: string;
  message?: string;
  role?: string;
  name?: string;
  arguments?: string;
  call_id?: string;
  output?: string;
  input?: string;
  info?: unknown;
  content?: unknown;
  summary?: unknown;
}

interface CodexSessionEntry {
  type?: string;
  timestamp?: string;
  payload?: CodexSessionPayload;
}

// interface CodexMessageContent {
//   type: string;
//   text?: string;
// }

interface CodexTokenUsage {
  used: number;
  total: number;
}

interface CodexMessage {
  type: 'user' | 'assistant' | 'thinking' | 'tool_use' | 'tool_result';
  timestamp?: string;
  message?: {
    role: string;
    content: string;
  };
  toolName?: string;
  toolInput?: string;
  toolCallId?: string;
  output?: string;
}

interface CodexMessagesResult {
  messages: CodexMessage[];
  total: number;
  hasMore: boolean;
  offset?: number;
  limit?: number;
  tokenUsage?: CodexTokenUsage | null;
}

interface CodexMessagesUnpaginated {
  messages: CodexMessage[];
  tokenUsage?: CodexTokenUsage | null;
}

interface IndexedCodexSession extends CodexSessionMeta {
  filePath: string;
}

let codexSessionsCache: IndexedCodexSession[] | null = null;
let codexSessionsCacheTime = 0;
const CODEX_CACHE_TTL = 5 * 60 * 1000;

async function getCodexSessionIndex(): Promise<IndexedCodexSession[]> {
  const now = Date.now();
  if (codexSessionsCache && now - codexSessionsCacheTime < CODEX_CACHE_TTL) {
    return codexSessionsCache;
  }

  const codexSessionsDir = path.join(os.homedir(), '.codex', 'sessions');

  try {
    await fs.access(codexSessionsDir);
  } catch (_error) {
    codexSessionsCache = [];
    codexSessionsCacheTime = now;
    return [];
  }

  const findJsonlFiles = async (dir: string): Promise<string[]> => {
    const files: string[] = [];
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...(await findJsonlFiles(fullPath)));
        } else if (entry.name.endsWith('.jsonl')) {
          files.push(fullPath);
        }
      }
    } catch (_error) {
      // Skip directories we can't read
    }
    return files;
  };

  const jsonlFiles = await findJsonlFiles(codexSessionsDir);
  const indexedSessions: IndexedCodexSession[] = [];
  const batchSize = 10;

  for (let i = 0; i < jsonlFiles.length; i += batchSize) {
    const batch = jsonlFiles.slice(i, i + batchSize);
    const parsedBatch = await Promise.all(
      batch.map(async (filePath) => {
        try {
          const sessionData = await parseCodexSessionFile(filePath);
          if (!sessionData) return null;
          return { ...sessionData, filePath };
        } catch (_error) {
          return null;
        }
      })
    );

    indexedSessions.push(
      ...parsedBatch.filter((item): item is IndexedCodexSession => item !== null)
    );
  }

  codexSessionsCache = indexedSessions;
  codexSessionsCacheTime = now;
  return indexedSessions;
}

function invalidateCodexSessionsCache(): void {
  codexSessionsCache = null;
  codexSessionsCacheTime = 0;
}

// ======================= Functions ========================

// Fetch Codex sessions for a given project path
async function getCodexSessions(
  projectPath: string,
  options: CodexSessionOptions = {}
): Promise<CodexProviderSessionMeta[]> {
  const { limit = 5 } = options;
  try {
    const indexedSessions = await getCodexSessionIndex();
    const cleanProjectPath = projectPath.startsWith('\\\\?\\') ? projectPath.slice(4) : projectPath;

    const sessions = indexedSessions
      .filter((sessionData) => {
        const sessionCwd = sessionData.cwd || '';
        const cleanSessionCwd = sessionCwd.startsWith('\\\\?\\') ? sessionCwd.slice(4) : sessionCwd;
        return (
          sessionData.cwd === projectPath ||
          cleanSessionCwd === cleanProjectPath ||
          path.relative(cleanSessionCwd, cleanProjectPath) === ''
        );
      })
      .map((sessionData) => ({
        id: sessionData.id,
        summary: sessionData.summary || 'Codex Session',
        messageCount: sessionData.messageCount || 0,
        lastActivity: sessionData.timestamp ? new Date(sessionData.timestamp) : new Date(),
        cwd: sessionData.cwd,
        model: sessionData.model,
        filePath: sessionData.filePath,
        provider: 'codex' as const,
      }));

    // Sort sessions by last activity (newest first)
    sessions.sort(
      (a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime()
    );

    // Return limited sessions for performance (0 = unlimited for deletion)
    return limit > 0 ? sessions.slice(0, limit) : sessions;
  } catch (error) {
    log.error('Error fetching Codex sessions:', { err: error });
    return [];
  }
}

// Parse a Codex session JSONL file to extract metadata
async function parseCodexSessionFile(filePath: string): Promise<CodexSessionMeta | null> {
  try {
    const fileStream = fsSync.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    let sessionMeta: CodexSessionMeta | null = null;
    let lastTimestamp: string | null = null;
    let firstUserMessage: string | null = null;
    let messageCount = 0;
    let linesRead = 0;
    const maxLines = 100;

    for await (const line of rl) {
      if (line.trim()) {
        linesRead++;
        try {
          const entry: CodexSessionEntry = JSON.parse(line);

          // Track timestamp
          if (entry.timestamp) {
            lastTimestamp = entry.timestamp;
          }

          // Extract session metadata
          if (entry.type === 'session_meta' && entry.payload) {
            sessionMeta = {
              id: entry.payload.id || '',
              cwd: entry.payload.cwd,
              model: entry.payload.model || entry.payload.model_provider,
              timestamp: entry.timestamp,
              git: entry.payload.git,
            };
          }

          // Count messages and extract first user message for summary
          if (entry.type === 'event_msg' && entry.payload?.type === 'user_message') {
            messageCount++;
            if (!firstUserMessage && entry.payload.message) {
              firstUserMessage = entry.payload.message;
            }
          }

          if (
            entry.type === 'response_item' &&
            entry.payload?.type === 'message' &&
            entry.payload.role === 'assistant'
          ) {
            messageCount++;
          }

          if (sessionMeta && firstUserMessage && linesRead >= maxLines) {
            rl.close();
            fileStream.destroy();
            break;
          }
        } catch (_parseError) {
          // Skip malformed lines
        }
      }
    }

    if (sessionMeta) {
      return {
        ...sessionMeta,
        timestamp: lastTimestamp || sessionMeta.timestamp,
        summary: firstUserMessage
          ? firstUserMessage.length > 50
            ? firstUserMessage.substring(0, 50) + '...'
            : firstUserMessage
          : 'Codex Session',
        messageCount,
      };
    }

    return null;
  } catch (error) {
    log.error('Error parsing Codex session file:', { err: error });
    return null;
  }
}

// Get messages for a specific Codex session
async function getCodexSessionMessages(
  sessionId: string,
  limit: number | null = null,
  offset: number = 0
): Promise<CodexMessagesResult | CodexMessagesUnpaginated> {
  try {
    // Fast path: resolve file path by indexed session id
    const indexedSessions = await getCodexSessionIndex();
    const indexedMatch = indexedSessions.find((session) => session.id === sessionId);
    let sessionFilePath = indexedMatch?.filePath ?? null;

    // Fallback for legacy/edge cases: filename-based lookup
    if (!sessionFilePath) {
      const codexSessionsDir = path.join(os.homedir(), '.codex', 'sessions');
      const findSessionFile = async (dir: string): Promise<string | null> => {
        try {
          const entries = await fs.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              const found = await findSessionFile(fullPath);
              if (found) return found;
            } else if (entry.name.includes(sessionId) && entry.name.endsWith('.jsonl')) {
              return fullPath;
            }
          }
        } catch (_error) {
          // Skip directories we can't read
        }
        return null;
      };

      sessionFilePath = await findSessionFile(codexSessionsDir);
    }

    if (!sessionFilePath) {
      log.warn(`Codex session file not found for session ${sessionId}`);
      return { messages: [], total: 0, hasMore: false };
    }

    const messages: CodexMessage[] = [];
    let tokenUsage: CodexTokenUsage | null = null;
    const fileStream = fsSync.createReadStream(sessionFilePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    // Helper to extract text from Codex content array
    const extractText = (content: unknown): string => {
      if (typeof content === 'string') return content;
      if (!Array.isArray(content)) return '';

      return content
        .map((item) => {
          if (!isPlainRecord(item)) return '';
          const type = typeof item.type === 'string' ? item.type : '';
          const text = typeof item.text === 'string' ? item.text : '';
          if (type === 'input_text' || type === 'output_text' || type === 'text') return text;
          return '';
        })
        .filter(Boolean)
        .join('\n');
    };

    for await (const line of rl) {
      if (line.trim()) {
        try {
          const entry: CodexSessionEntry = JSON.parse(line);

          // Extract token usage from token_count events (keep latest)
          if (
            entry.type === 'event_msg' &&
            entry.payload?.type === 'token_count' &&
            isPlainRecord(entry.payload) &&
            isPlainRecord(entry.payload.info)
          ) {
            const info = entry.payload.info;
            const totalTokenUsage = isPlainRecord(info.total_token_usage)
              ? info.total_token_usage
              : null;
            const totalTokens =
              totalTokenUsage && typeof totalTokenUsage.total_tokens === 'number'
                ? totalTokenUsage.total_tokens
                : 0;
            const modelContextWindow =
              typeof info.model_context_window === 'number' ? info.model_context_window : 200000;

            if (totalTokenUsage) {
              tokenUsage = {
                used: totalTokens,
                total: modelContextWindow,
              };
            }
          }

          // Extract messages from response_item
          if (entry.type === 'response_item' && entry.payload?.type === 'message') {
            const role = entry.payload.role || 'assistant';
            const textContent = extractText(entry.payload.content);

            // Skip system context messages (environment_context)
            if (textContent?.includes('<environment_context>')) {
              continue;
            }

            // Only add if there's actual content
            if (textContent?.trim()) {
              messages.push({
                type: role === 'user' ? 'user' : 'assistant',
                timestamp: entry.timestamp,
                message: {
                  role: role,
                  content: textContent,
                },
              });
            }
          }

          if (entry.type === 'response_item' && entry.payload?.type === 'reasoning') {
            const summary = entry.payload.summary;
            const summaryText = Array.isArray(summary)
              ? summary
                  .map((s) => (isPlainRecord(s) && typeof s.text === 'string' ? s.text : ''))
                  .filter(Boolean)
                  .join('\n')
              : '';
            if (summaryText?.trim()) {
              messages.push({
                type: 'thinking',
                timestamp: entry.timestamp,
                message: {
                  role: 'assistant',
                  content: summaryText,
                },
              });
            }
          }

          if (entry.type === 'response_item' && entry.payload?.type === 'function_call') {
            let toolName = entry.payload.name || '';
            let toolInput = entry.payload.arguments || '';

            // Map Codex tool names to Claude equivalents
            if (toolName === 'shell_command') {
              toolName = 'Bash';
              try {
                const args = JSON.parse(entry.payload.arguments || '');
                toolInput = JSON.stringify({ command: args.command });
              } catch (_e) {
                // Keep original if parsing fails
              }
            }

            messages.push({
              type: 'tool_use',
              timestamp: entry.timestamp,
              toolName: toolName,
              toolInput: toolInput,
              toolCallId: entry.payload.call_id,
            });
          }

          if (entry.type === 'response_item' && entry.payload?.type === 'function_call_output') {
            messages.push({
              type: 'tool_result',
              timestamp: entry.timestamp,
              toolCallId: entry.payload.call_id,
              output: entry.payload.output,
            });
          }

          if (entry.type === 'response_item' && entry.payload?.type === 'custom_tool_call') {
            const toolName = entry.payload.name || 'custom_tool';
            const input = entry.payload.input || '';

            if (toolName === 'apply_patch') {
              // Parse Codex patch format and convert to Claude Edit format
              const fileMatch = input.match(/\*\*\* Update File: (.+)/);
              const filePath = fileMatch ? fileMatch[1].trim() : 'unknown';

              // Extract old and new content from patch
              const lines = input.split('\n');
              const oldLines: string[] = [];
              const newLines: string[] = [];

              for (const line of lines) {
                if (line.startsWith('-') && !line.startsWith('---')) {
                  oldLines.push(line.substring(1));
                } else if (line.startsWith('+') && !line.startsWith('+++')) {
                  newLines.push(line.substring(1));
                }
              }

              messages.push({
                type: 'tool_use',
                timestamp: entry.timestamp,
                toolName: 'Edit',
                toolInput: JSON.stringify({
                  file_path: filePath,
                  old_string: oldLines.join('\n'),
                  new_string: newLines.join('\n'),
                }),
                toolCallId: entry.payload.call_id,
              });
            } else {
              messages.push({
                type: 'tool_use',
                timestamp: entry.timestamp,
                toolName: toolName,
                toolInput: input,
                toolCallId: entry.payload.call_id,
              });
            }
          }

          if (entry.type === 'response_item' && entry.payload?.type === 'custom_tool_call_output') {
            messages.push({
              type: 'tool_result',
              timestamp: entry.timestamp,
              toolCallId: entry.payload.call_id,
              output: entry.payload.output || '',
            });
          }
        } catch (_parseError) {
          // Skip malformed lines
        }
      }
    }

    // Sort by timestamp
    messages.sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );

    const total = messages.length;

    // Apply pagination if limit is specified
    if (limit !== null) {
      const startIndex = Math.max(0, total - offset - limit);
      const endIndex = total - offset;
      const paginatedMessages = messages.slice(startIndex, endIndex);
      const hasMore = startIndex > 0;

      return {
        messages: paginatedMessages,
        total,
        hasMore,
        offset,
        limit,
        tokenUsage,
      };
    }

    return { messages, tokenUsage };
  } catch (error) {
    log.error(`Error reading Codex session messages for ${sessionId}:`, { err: error });
    return { messages: [], total: 0, hasMore: false };
  }
}

async function deleteCodexSession(sessionId: string): Promise<boolean> {
  try {
    const codexSessionsDir = path.join(os.homedir(), '.codex', 'sessions');

    const findJsonlFiles = async (dir: string): Promise<string[]> => {
      const files: string[] = [];
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            files.push(...(await findJsonlFiles(fullPath)));
          } else if (entry.name.endsWith('.jsonl')) {
            files.push(fullPath);
          }
        }
      } catch (_error) {
        // intentionally empty - errors reading directory entries are ignored
      }
      return files;
    };

    const jsonlFiles = await findJsonlFiles(codexSessionsDir);

    for (const filePath of jsonlFiles) {
      const sessionData = await parseCodexSessionFile(filePath);
      if (sessionData && sessionData.id === sessionId) {
        await fs.unlink(filePath);
        invalidateCodexSessionsCache();
        return true;
      }
    }

    throw new Error(`Codex session file not found for session ${sessionId}`);
  } catch (error) {
    log.error(`Error deleting Codex session ${sessionId}:`, { err: error });
    throw error;
  }
}

export { getCodexSessions, parseCodexSessionFile, getCodexSessionMessages, deleteCodexSession };

export type {
  CodexProviderSessionMeta,
  CodexSessionMeta,
  CodexMessage,
  CodexMessagesResult,
  CodexTokenUsage,
  CodexSessionOptions,
};
