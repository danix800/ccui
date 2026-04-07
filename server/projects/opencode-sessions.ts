import { spawn } from 'child_process';
import os from 'os';
import path from 'path';

import Database from 'better-sqlite3';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface OpencodeSessionOptions {
  limit?: number;
  includeMessageCount?: boolean;
}

export interface OpencodeProviderSessionMeta {
  id: string;
  summary: string;
  messageCount?: number;
  lastActivity: Date;
  cwd?: string;
  provider: 'opencode';
}

type OpencodeExportResult = {
  info?: {
    id?: string;
    directory?: string;
    title?: string;
    time?: {
      created?: number;
      updated?: number;
    };
  };
  messages?: Array<{
    info?: {
      role?: string;
      time?: {
        created?: number;
      };
    };
    parts?: Array<{
      type?: string;
      text?: string;
      tool?: string;
      callID?: string;
      state?: {
        input?: unknown;
        output?: unknown;
        error?: unknown;
      };
      metadata?: {
        input?: unknown;
      };
    }>;
  }>;
};

type OpencodeExportMessage = NonNullable<OpencodeExportResult['messages']>[number];

type ToolPartPayload = {
  input?: unknown;
  output?: unknown;
  error?: unknown;
  status?: string;
};

export interface OpencodeMessage {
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

export interface OpencodeMessagesResult {
  messages: OpencodeMessage[];
  total: number;
  hasMore: boolean;
  offset?: number;
  limit?: number;
}

const messageCountCache = new Map<string, { count: number; ts: number }>();
const MESSAGE_COUNT_CACHE_TTL = 60 * 1000;
const SESSIONS_CACHE_TTL = 30 * 1000;
const EXPORT_MESSAGES_CACHE_TTL = 5 * 60 * 1000;
const EXPORT_MESSAGES_CACHE_MAX = 4;
const PARSED_MESSAGES_CACHE_TTL = 45 * 1000;
const PARSED_MESSAGES_CACHE_MAX = 4;

type OpencodeSessionListEntry = {
  id: string;
  directory: string;
  title: string;
  updated: number;
};

const sessionsListCache = new Map<string, { entries: OpencodeSessionListEntry[]; ts: number }>();
const exportMessagesCache = new Map<string, { messages: OpencodeExportMessage[]; ts: number }>();
const parsedMessagesCache = new Map<
  string,
  {
    messages: OpencodeMessage[];
    ts: number;
    totalMessages: number;
    lastMessageTime: number;
  }
>();
const OPENCODE_DB_PATH = path.join(os.homedir(), '.local/share/opencode/opencode.db');

export function runOpencodeLocalDbQuery<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): T[] {
  let db: Database.Database | null = null;
  try {
    db = new Database(OPENCODE_DB_PATH, { readonly: true });
    return db.prepare(sql).all(...params) as T[];
  } catch (error) {
    log.warn('[OpenCode] local db query failed:', { err: error });
    return [];
  } finally {
    db?.close();
  }
}

function getCachedParsedMessages(
  sessionId: string,
  stats: { totalMessages: number; lastMessageTime: number }
): OpencodeMessage[] | null {
  const cached = parsedMessagesCache.get(sessionId);
  if (!cached) return null;
  if (Date.now() - cached.ts >= PARSED_MESSAGES_CACHE_TTL) {
    parsedMessagesCache.delete(sessionId);
    return null;
  }
  if (
    cached.totalMessages !== stats.totalMessages ||
    cached.lastMessageTime !== stats.lastMessageTime
  ) {
    parsedMessagesCache.delete(sessionId);
    return null;
  }

  parsedMessagesCache.delete(sessionId);
  parsedMessagesCache.set(sessionId, cached);
  return cached.messages;
}

function setCachedParsedMessages(
  sessionId: string,
  messages: OpencodeMessage[],
  stats: { totalMessages: number; lastMessageTime: number }
): void {
  parsedMessagesCache.delete(sessionId);
  parsedMessagesCache.set(sessionId, {
    messages,
    ts: Date.now(),
    totalMessages: stats.totalMessages,
    lastMessageTime: stats.lastMessageTime,
  });

  while (parsedMessagesCache.size > PARSED_MESSAGES_CACHE_MAX) {
    const oldestKey = parsedMessagesCache.keys().next().value;
    if (!oldestKey) break;
    parsedMessagesCache.delete(oldestKey);
  }
}

function parsePossiblyJson(value: string | undefined): unknown {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const first = trimmed[0];
  const looksJsonLike =
    first === '{' ||
    first === '[' ||
    first === '"' ||
    trimmed === 'null' ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    first === '-' ||
    (first >= '0' && first <= '9');

  if (!looksJsonLike) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

function toToolPayloadString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function normalizeToolName(name: string): string {
  const normalized = name.trim().toLowerCase();
  switch (normalized) {
    case 'bash':
      return 'Bash';
    case 'read':
      return 'Read';
    case 'write':
      return 'Write';
    case 'edit':
      return 'Edit';
    case 'grep':
      return 'Grep';
    case 'glob':
      return 'Glob';
    case 'task':
      return 'Task';
    case 'question':
      return 'Question';
    case 'webfetch':
      return 'WebFetch';
    default:
      return name;
  }
}

async function getOpencodeSessionMessagesFromDb(sessionId: string): Promise<OpencodeMessage[]> {
  const statsRows = runOpencodeLocalDbQuery<{
    totalMessages?: number;
    lastMessageTime?: number;
  }>(
    `select count(*) as totalMessages, coalesce(max(time_created), 0) as lastMessageTime from message where session_id=? and json_extract(data, '$.role') in ('user','assistant')`,
    [sessionId]
  );
  const totalMessages =
    typeof statsRows[0]?.totalMessages === 'number' ? statsRows[0].totalMessages : 0;
  const lastMessageTime =
    typeof statsRows[0]?.lastMessageTime === 'number' ? statsRows[0].lastMessageTime : 0;

  const cached = getCachedParsedMessages(sessionId, { totalMessages, lastMessageTime });
  if (cached) return cached;

  const messageRows = runOpencodeLocalDbQuery<{
    id?: string;
    timeCreated?: number;
    role?: string;
    rowid?: number;
  }>(
    `select rowid as rowid, id as id, time_created as timeCreated, json_extract(data, '$.role') as role from message where session_id=? order by time_created asc, rowid asc`,
    [sessionId]
  );

  const partRows = runOpencodeLocalDbQuery<{
    messageId?: string;
    type?: string;
    text?: string;
    tool?: string;
    callID?: string;
    rowid?: number;
    stateInput?: string;
    metadataInput?: string;
    stateOutput?: string;
    stateError?: string;
    stateStatus?: string;
  }>(
    `select rowid as rowid, message_id as messageId, json_extract(data, '$.type') as type, substr(json_extract(data, '$.text'), 1, 20000) as text, json_extract(data, '$.tool') as tool, json_extract(data, '$.callID') as callID, substr(json_extract(data, '$.state.input'), 1, 20000) as stateInput, substr(json_extract(data, '$.metadata.input'), 1, 20000) as metadataInput, substr(json_extract(data, '$.state.output'), 1, 20000) as stateOutput, substr(json_extract(data, '$.state.error'), 1, 20000) as stateError, json_extract(data, '$.state.status') as stateStatus from part where session_id=? and json_extract(data, '$.type') in ('text','reasoning','tool') order by time_created asc, rowid asc`,
    [sessionId]
  );

  const partsByMessage = new Map<
    string,
    Array<{
      type: string;
      text?: string;
      tool?: string;
      callID?: string;
      payload?: ToolPartPayload;
    }>
  >();
  for (const row of partRows) {
    if (typeof row.messageId !== 'string' || typeof row.type !== 'string') continue;
    const existing = partsByMessage.get(row.messageId) ?? [];
    existing.push({
      type: row.type,
      text: typeof row.text === 'string' ? row.text : undefined,
      tool: typeof row.tool === 'string' ? row.tool : undefined,
      callID: typeof row.callID === 'string' ? row.callID : undefined,
      payload:
        row.type === 'tool'
          ? {
              input: parsePossiblyJson(row.stateInput) ?? parsePossiblyJson(row.metadataInput),
              output: parsePossiblyJson(row.stateOutput),
              error: parsePossiblyJson(row.stateError),
              status: typeof row.stateStatus === 'string' ? row.stateStatus : undefined,
            }
          : undefined,
    });
    partsByMessage.set(row.messageId, existing);
  }

  const parsedMessages: OpencodeMessage[] = [];

  for (const row of messageRows) {
    if (typeof row.id !== 'string') continue;
    const role = row.role;
    const timestamp =
      typeof row.timeCreated === 'number' ? new Date(row.timeCreated).toISOString() : undefined;
    const parts = partsByMessage.get(row.id) ?? [];

    if (role === 'assistant') {
      let pendingTextParts: string[] = [];
      const flushAssistantText = (): void => {
        const textContent = pendingTextParts.join('\n').trim();
        if (!textContent) return;
        parsedMessages.push({
          type: 'assistant',
          timestamp,
          message: { role: 'assistant', content: textContent },
        });
        pendingTextParts = [];
      };

      for (const part of parts) {
        if (part.type === 'text') {
          const text = part.text ?? '';
          if (text) pendingTextParts.push(text);
          continue;
        }

        if (part.type === 'reasoning') {
          const reasoning = (part.text ?? '').trim();
          if (reasoning) {
            parsedMessages.push({
              type: 'thinking',
              timestamp,
              message: { role: 'assistant', content: reasoning },
            });
          }
          continue;
        }

        if (part.type === 'tool') {
          flushAssistantText();

          const toolName = normalizeToolName(part.tool ?? 'tool');
          const toolCallId = part.callID;
          const toolInput = toToolPayloadString(part.payload?.input);

          parsedMessages.push({
            type: 'tool_use',
            timestamp,
            toolName,
            toolCallId,
            toolInput,
          });

          const toolOutputValue = part.payload?.error ?? part.payload?.output;
          const toolOutput = toToolPayloadString(toolOutputValue);
          const hasToolResult = toolOutput.trim().length > 0;

          if (!hasToolResult) {
            continue;
          }

          parsedMessages.push({
            type: 'tool_result',
            timestamp,
            toolCallId,
            output: toolOutput,
          });
        }
      }

      flushAssistantText();
      continue;
    }

    if (role === 'user') {
      const textContent = parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .filter(Boolean)
        .join('\n')
        .trim();
      if (!textContent) continue;

      parsedMessages.push({
        type: 'user',
        timestamp,
        message: { role: 'user', content: textContent },
      });
    }
  }

  setCachedParsedMessages(sessionId, parsedMessages, { totalMessages, lastMessageTime });
  return parsedMessages;
}

function getCachedExportMessages(sessionId: string): OpencodeExportMessage[] | null {
  const cached = exportMessagesCache.get(sessionId);
  if (!cached) return null;
  if (Date.now() - cached.ts >= EXPORT_MESSAGES_CACHE_TTL) {
    exportMessagesCache.delete(sessionId);
    return null;
  }

  // Mark as recently used.
  exportMessagesCache.delete(sessionId);
  exportMessagesCache.set(sessionId, cached);
  return cached.messages;
}

function setCachedExportMessages(sessionId: string, messages: OpencodeExportMessage[]): void {
  exportMessagesCache.delete(sessionId);
  exportMessagesCache.set(sessionId, { messages, ts: Date.now() });

  while (exportMessagesCache.size > EXPORT_MESSAGES_CACHE_MAX) {
    const oldestKey = exportMessagesCache.keys().next().value;
    if (!oldestKey) break;
    exportMessagesCache.delete(oldestKey);
  }
}

async function getExportMessages(sessionId: string): Promise<OpencodeExportMessage[]> {
  const cached = getCachedExportMessages(sessionId);
  if (cached) return cached;

  let best: OpencodeExportMessage[] = [];
  const attempts = 2;

  for (let i = 0; i < attempts; i += 1) {
    const output = await runOpencode(['export', sessionId], 60000);
    const parsed = parseExportMessages(output);

    if (parsed.messages.length > best.length) {
      best = parsed.messages;
    }

    if (parsed.complete) {
      best = parsed.messages;
      break;
    }
  }

  setCachedExportMessages(sessionId, best);
  return best;
}

function normalizePath(value: string): string {
  return path.resolve(value);
}

function pathsMatch(a: string, b: string): boolean {
  const aa = normalizePath(a);
  const bb = normalizePath(b);
  return aa === bb || path.relative(aa, bb) === '' || path.relative(bb, aa) === '';
}

function extractJsonPayload(raw: string): string {
  const objectIndex = raw.indexOf('{');
  const arrayIndex = raw.indexOf('[');

  if (objectIndex < 0 && arrayIndex < 0) {
    throw new Error('No JSON payload found in OpenCode output');
  }

  if (objectIndex < 0) return raw.slice(arrayIndex);
  if (arrayIndex < 0) return raw.slice(objectIndex);
  return raw.slice(Math.min(objectIndex, arrayIndex));
}

function extractExportMessages(raw: string): OpencodeExportMessage[] {
  const markerMatch = /"messages"\s*:\s*\[/.exec(raw);
  if (!markerMatch) return [];

  const arrayStart = markerMatch.index + markerMatch[0].length - 1;
  const messages: OpencodeExportMessage[] = [];

  let inString = false;
  let escaped = false;
  let arrayDepth = 0;
  let objectDepth = 0;
  let objectStart = -1;

  for (let i = arrayStart; i < raw.length; i += 1) {
    const ch = raw[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '[') {
      arrayDepth += 1;
      continue;
    }

    if (ch === ']') {
      arrayDepth -= 1;
      if (arrayDepth <= 0) {
        break;
      }
      continue;
    }

    if (ch === '{') {
      if (arrayDepth === 1 && objectDepth === 0) {
        objectStart = i;
      }
      objectDepth += 1;
      continue;
    }

    if (ch === '}') {
      objectDepth -= 1;
      if (arrayDepth === 1 && objectDepth === 0 && objectStart >= 0) {
        const chunk = raw.slice(objectStart, i + 1);
        try {
          messages.push(JSON.parse(chunk) as OpencodeExportMessage);
        } catch {
          // Skip malformed partial message chunks.
        }
        objectStart = -1;
      }
    }
  }

  return messages;
}

function parseExportMessages(raw: string): {
  messages: OpencodeExportMessage[];
  complete: boolean;
} {
  try {
    const parsed = JSON.parse(extractJsonPayload(raw)) as OpencodeExportResult;
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      complete: true,
    };
  } catch {
    return {
      messages: extractExportMessages(raw),
      complete: false,
    };
  }
}

function runOpencode(
  args: string[],
  timeoutMs = 30000,
  options: { cwd?: string } = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('opencode', args, {
      env: { ...process.env },
      cwd: options.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`OpenCode command timed out: opencode ${args.join(' ')}`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('error', (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code: number | null) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(`OpenCode command failed (${String(code)}): ${stderr || stdout}`));
    });
  });
}

export async function getOpencodeSessions(
  projectPath: string,
  options: OpencodeSessionOptions = {}
): Promise<OpencodeProviderSessionMeta[]> {
  const { limit = 5, includeMessageCount = false } = options;

  try {
    const now = Date.now();
    const cacheKey = normalizePath(projectPath);
    let indexed = sessionsListCache.get(cacheKey) ?? null;
    if (!indexed || now - indexed.ts >= SESSIONS_CACHE_TTL) {
      const normalizedProjectPath = normalizePath(projectPath);
      const projectPrefix = `${normalizedProjectPath}${path.sep}%`;
      const rows = runOpencodeLocalDbQuery<{
        id?: string;
        directory?: string;
        title?: string;
        timeUpdated?: number;
      }>(
        `select id as id, directory as directory, title as title, time_updated as timeUpdated
         from session
         where time_archived is null
           and (directory = ? or directory like ? or ? like directory || '/%')
         order by time_updated desc`,
        [normalizedProjectPath, projectPrefix, normalizedProjectPath]
      );

      const entries = rows
        .map((row) => {
          const id = typeof row.id === 'string' ? row.id : '';
          const directory = typeof row.directory === 'string' ? row.directory : '';
          const title = typeof row.title === 'string' ? row.title : 'OpenCode Session';
          const updated = typeof row.timeUpdated === 'number' ? row.timeUpdated : Date.now();
          return { id, directory, title, updated };
        })
        .filter((entry) => Boolean(entry.id && entry.directory));

      indexed = { entries, ts: now };
      sessionsListCache.set(cacheKey, indexed);
    }

    const sessions = indexed.entries
      .filter((entry) => pathsMatch(entry.directory, projectPath))
      .map((entry) => ({
        id: entry.id,
        summary: entry.title,
        lastActivity: new Date(entry.updated),
        cwd: entry.directory,
        provider: 'opencode' as const,
      }));

    sessions.sort((a, b) => b.lastActivity.getTime() - a.lastActivity.getTime());

    const limited = limit > 0 ? sessions.slice(0, limit) : sessions;
    if (!includeMessageCount || limited.length === 0) {
      return limited;
    }

    return Promise.all(
      limited.map(async (session) => ({
        ...session,
        messageCount: await getOpencodeSessionMessageCount(session.id),
      }))
    );
  } catch (error) {
    log.warn('[OpenCode] Failed to list sessions:', { err: error });
    return [];
  }
}

export async function getOpencodeSessionMessageCount(sessionId: string): Promise<number> {
  const cached = messageCountCache.get(sessionId);
  const now = Date.now();
  if (cached && now - cached.ts < MESSAGE_COUNT_CACHE_TTL) {
    return cached.count;
  }

  try {
    const rows = runOpencodeLocalDbQuery<{ count?: number }>(
      `select count(*) as count from message where session_id=? and json_extract(data, '$.role') in ('user','assistant')`,
      [sessionId]
    );
    const dbCount = rows[0]?.count;
    const count =
      typeof dbCount === 'number' ? dbCount : (await getExportMessages(sessionId)).length;
    messageCountCache.set(sessionId, { count, ts: now });
    return count;
  } catch (error) {
    log.warn('[OpenCode] Failed to compute session message count:', { sessionId, err: error });
    messageCountCache.set(sessionId, { count: 0, ts: now });
    return 0;
  }
}

export async function getOpencodeSessionMessages(
  sessionId: string,
  limit: number | null = null,
  offset = 0
): Promise<OpencodeMessagesResult> {
  try {
    let messages = await getOpencodeSessionMessagesFromDb(sessionId);
    if (messages.length === 0) {
      // Fallback for unexpected DB schema/runtime failures.
      const rawMessages = await getExportMessages(sessionId);
      messages = rawMessages.flatMap((rawMessage) => {
        const role = rawMessage.info?.role;
        const ts = rawMessage.info?.time?.created;
        const timestamp = typeof ts === 'number' ? new Date(ts).toISOString() : undefined;
        const parts = Array.isArray(rawMessage.parts) ? rawMessage.parts : [];

        if (role === 'user') {
          const text = parts
            .filter((part) => part?.type === 'text')
            .map((part) => (typeof part?.text === 'string' ? part.text : ''))
            .filter(Boolean)
            .join('\n')
            .trim();
          if (!text) return [];
          return [
            {
              type: 'user',
              timestamp,
              message: { role: 'user', content: text },
            } as OpencodeMessage,
          ];
        }

        if (role === 'assistant') {
          const thinking = parts
            .filter((part) => part?.type === 'reasoning')
            .map((part) => (typeof part?.text === 'string' ? part.text : ''))
            .filter(Boolean)
            .join('\n')
            .trim();
          const text = parts
            .filter((part) => part?.type === 'text')
            .map((part) => (typeof part?.text === 'string' ? part.text : ''))
            .filter(Boolean)
            .join('\n')
            .trim();

          const out: OpencodeMessage[] = [];
          if (thinking) {
            out.push({
              type: 'thinking',
              timestamp,
              message: { role: 'assistant', content: thinking },
            });
          }
          if (text) {
            out.push({
              type: 'assistant',
              timestamp,
              message: { role: 'assistant', content: text },
            });
          }
          return out;
        }

        return [];
      });
    }

    const total = messages.length;
    const safeOffset = Math.max(0, offset);

    let paged = messages;
    let hasMore = false;

    if (limit !== null) {
      const startIndex = Math.max(0, total - safeOffset - limit);
      const endIndex = total - safeOffset;
      paged = messages.slice(startIndex, endIndex);
      hasMore = startIndex > 0;
    }

    return {
      messages: paged,
      total,
      hasMore,
      offset: safeOffset,
      limit: limit ?? undefined,
    };
  } catch (error) {
    log.warn('[OpenCode] Failed to load session messages:', { err: error });
    return {
      messages: [],
      total: 0,
      hasMore: false,
      offset,
      limit: limit ?? undefined,
    };
  }
}

export function invalidateOpencodeSessionCache(sessionId: string): void {
  messageCountCache.delete(sessionId);
  exportMessagesCache.delete(sessionId);
  parsedMessagesCache.delete(sessionId);
  sessionsListCache.clear();
}

export async function deleteOpencodeSession(sessionId: string): Promise<void> {
  await runOpencode(['session', 'delete', sessionId], 20000);
  invalidateOpencodeSessionCache(sessionId);
}
