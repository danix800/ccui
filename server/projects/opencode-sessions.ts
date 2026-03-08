import { spawn } from 'child_process';
import path from 'path';

import { isRecord } from '@shared/utils/record';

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

export interface OpencodeMessage {
  type: 'user' | 'assistant' | 'tool_use' | 'tool_result';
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

type OpencodeSessionListEntry = {
  id: string;
  directory: string;
  title: string;
  updated: number;
};

let sessionsListCache: { entries: OpencodeSessionListEntry[]; ts: number } | null = null;

function normalizePath(value: string): string {
  return path.resolve(value);
}

function pathsMatch(a: string, b: string): boolean {
  const aa = normalizePath(a);
  const bb = normalizePath(b);
  return aa === bb || path.relative(aa, bb) === '' || path.relative(bb, aa) === '';
}

function jsonStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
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

function runOpencode(args: string[], timeoutMs = 30000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('opencode', args, {
      env: { ...process.env },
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
    let indexed = sessionsListCache;
    if (!indexed || now - indexed.ts >= SESSIONS_CACHE_TTL) {
      const output = await runOpencode(['session', 'list', '--format', 'json']);
      const parsed = JSON.parse(extractJsonPayload(output)) as unknown;
      if (!Array.isArray(parsed)) return [];

      const entries = parsed
        .filter((entry): entry is Record<string, unknown> => isRecord(entry))
        .map((entry) => {
          const id = typeof entry.id === 'string' ? entry.id : '';
          const directory = typeof entry.directory === 'string' ? entry.directory : '';
          const title = typeof entry.title === 'string' ? entry.title : 'OpenCode Session';
          const updated = typeof entry.updated === 'number' ? entry.updated : Date.now();
          return { id, directory, title, updated };
        })
        .filter((entry) => Boolean(entry.id && entry.directory));

      indexed = { entries, ts: now };
      sessionsListCache = indexed;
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
    console.warn('[OpenCode] Failed to list sessions:', error);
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
    const output = await runOpencode(['export', sessionId], 60000);
    const count = extractExportMessages(output).length;
    messageCountCache.set(sessionId, { count, ts: now });
    return count;
  } catch (error) {
    console.warn('[OpenCode] Failed to compute session message count:', sessionId, error);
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
    const output = await runOpencode(['export', sessionId], 60000);
    const rawMessages = extractExportMessages(output);
    const messages: OpencodeMessage[] = [];

    for (const rawMessage of rawMessages) {
      const role = rawMessage.info?.role;
      const ts = rawMessage.info?.time?.created;
      const timestamp = typeof ts === 'number' ? new Date(ts).toISOString() : undefined;
      const parts = Array.isArray(rawMessage.parts) ? rawMessage.parts : [];

      const textContent = parts
        .filter((part) => part?.type === 'text' || part?.type === 'reasoning')
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();

      if ((role === 'user' || role === 'assistant') && textContent) {
        messages.push({
          type: role,
          timestamp,
          message: {
            role,
            content: textContent,
          },
        });
      }

      for (const part of parts) {
        if (part?.type !== 'tool') continue;
        const toolName = typeof part.tool === 'string' ? part.tool : 'tool';
        const toolCallId = typeof part.callID === 'string' ? part.callID : undefined;
        const toolInput = part.state?.input ?? part.metadata?.input;
        const toolOutput = part.state?.output ?? part.state?.error;

        messages.push({
          type: 'tool_use',
          timestamp,
          toolName,
          toolCallId,
          toolInput: jsonStringify(toolInput),
        });

        messages.push({
          type: 'tool_result',
          timestamp,
          toolCallId,
          output: jsonStringify(toolOutput),
        });
      }
    }

    const total = messages.length;
    const start = Math.max(0, offset);
    const end = limit === null ? total : start + limit;
    const paged = messages.slice(start, end);

    return {
      messages: paged,
      total,
      hasMore: end < total,
      offset: start,
      limit: limit ?? undefined,
    };
  } catch (error) {
    console.warn('[OpenCode] Failed to load session messages:', error);
    return {
      messages: [],
      total: 0,
      hasMore: false,
      offset,
      limit: limit ?? undefined,
    };
  }
}

export async function deleteOpencodeSession(sessionId: string): Promise<void> {
  await runOpencode(['session', 'delete', sessionId], 20000);
  messageCountCache.delete(sessionId);
  sessionsListCache = null;
}
