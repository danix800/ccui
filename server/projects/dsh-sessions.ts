/**
 * DSH Session Discovery
 *
 * Reads DeepSeek Harness' durable session store so dsh sessions appear in the
 * sidebar and can be re-opened after a page refresh.
 *
 * Layout: `$DSH_HOME/sessions/--<encoded cwd>--/<session-id>/session.v<N>.jsonl.zstd`
 *
 * The artifact is a sequence of zstd frames, one per append. Node's zstd API
 * decodes a single frame per call, so the reader walks frame headers to split
 * the file, then concatenates the decoded JSONL.
 *
 * @module projects/dsh-sessions
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';

import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

const log = createLogger(import.meta.url);

/** Little-endian view of the zstd frame magic `28 B5 2F FD`. */
const ZSTD_MAGIC = 0xfd2fb528;

/** Artifact filename: `session.v4.jsonl.zstd`. */
const SESSION_ARTIFACT_PATTERN = /^session\.v(\d+)\.jsonl\.zstd$/;

export interface DshProviderSessionMeta {
  id: string;
  summary: string;
  messageCount?: number;
  lastActivity: Date;
  createdAt: Date;
  cwd?: string;
  provider: 'dsh';
}

export interface DshMessage {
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

export interface DshMessagesResult {
  messages: DshMessage[];
  total: number;
  hasMore: boolean;
  offset?: number;
  limit?: number;
}

interface DshSessionOptions {
  limit?: number;
  includeMessageCount?: boolean;
}

interface ParsedSession {
  meta: DshProviderSessionMeta;
  messages: DshMessage[];
  events: Record<string, unknown>[];
}

interface CachedMeta {
  mtimeMs: number;
  size: number;
  meta: DshProviderSessionMeta;
}

const metaCache = new Map<string, CachedMeta>();
const sessionDirIndex = new Map<string, string>();

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

function getDshHome(): string {
  const configured = process.env.DSH_HOME?.trim();
  return configured && configured.length > 0 ? configured : path.join(os.homedir(), '.dsh');
}

function getSessionsRoot(): string {
  return path.join(getDshHome(), 'sessions');
}

/**
 * Mirror DSH's project-directory encoding: separators collapse to a single
 * `-`, unsafe code units become `~XXXX`, and the key is wrapped in `--`.
 *
 * @param cwd - absolute project directory.
 * @returns the encoded directory name, or null when it cannot be a safe segment.
 */
function encodeProjectKey(cwd: string): string | null {
  if (!cwd) return null;

  let readable = '';
  let separatorRun = false;
  for (let i = 0; i < cwd.length; i += 1) {
    const code = cwd.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`;
      separatorRun = false;
    }
  }

  const trimmed = readable.replace(/^-+/, '') || 'root';
  const key = `--${trimmed.slice(0, 251)}--`;
  // Never allow a computed key to escape the sessions root.
  return /^--[A-Za-z0-9._~-]+--$/.test(key) ? key : null;
}

// ---------------------------------------------------------------------------
// zstd multi-frame decoding
// ---------------------------------------------------------------------------

/**
 * Compute the compressed length of the zstd frame at `start` by walking its
 * header and block table. Returns null for a malformed or truncated frame.
 */
function frameLength(buffer: Buffer, start: number): number | null {
  if (buffer.length - start < 5) return null;
  if (buffer.readUInt32LE(start) !== ZSTD_MAGIC) return null;

  const descriptor = buffer[start + 4];
  const fcsFlag = (descriptor >> 6) & 0x3;
  const singleSegment = (descriptor >> 5) & 0x1;
  const hasChecksum = (descriptor >> 2) & 0x1;
  const dictionaryFlag = descriptor & 0x3;

  let cursor = start + 5;
  if (!singleSegment) cursor += 1; // window descriptor
  cursor += dictionaryFlag === 0 ? 0 : dictionaryFlag === 1 ? 1 : dictionaryFlag === 2 ? 2 : 4;

  const fcsSize =
    fcsFlag === 0 ? (singleSegment ? 1 : 0) : fcsFlag === 1 ? 2 : fcsFlag === 2 ? 4 : 8;
  cursor += fcsSize;

  for (;;) {
    if (cursor + 3 > buffer.length) return null;
    const header = buffer[cursor] | (buffer[cursor + 1] << 8) | (buffer[cursor + 2] << 16);
    const lastBlock = header & 1;
    const blockType = (header >> 1) & 0x3;
    const blockSize = header >> 3;
    cursor += 3;

    if (blockType === 0) cursor += blockSize;
    else if (blockType === 1) cursor += 1;
    else if (blockType === 2) cursor += blockSize;
    else return null; // reserved block type

    if (cursor > buffer.length) return null;
    if (lastBlock) break;
  }

  if (hasChecksum) cursor += 4;
  if (cursor > buffer.length) return null;
  return cursor - start;
}

/**
 * Decode every zstd frame in a DSH session artifact.
 *
 * @param buffer - raw artifact contents.
 * @returns concatenated UTF-8 payload.
 */
function decodeZstdFrames(buffer: Buffer): string {
  const chunks: string[] = [];
  let offset = 0;
  let frameCount = 0;

  while (offset < buffer.length) {
    if (buffer.length - offset < 4 || buffer.readUInt32LE(offset) !== ZSTD_MAGIC) {
      log.warn(`Unexpected bytes at offset ${offset} in dsh session artifact; stopping decode`);
      break;
    }

    const length = frameLength(buffer, offset);
    if (length === null) {
      log.warn(`Malformed zstd frame at offset ${offset} in dsh session artifact; stopping decode`);
      break;
    }

    try {
      chunks.push(
        zlib.zstdDecompressSync(buffer.subarray(offset, offset + length)).toString('utf8')
      );
    } catch (error) {
      log.warn(`Failed to decompress dsh session frame at offset ${offset}`, {
        err: error instanceof Error ? error.message : String(error),
      });
    }

    offset += length;
    frameCount += 1;
  }

  log.debug(`Decoded ${frameCount} zstd frames from dsh session artifact`);
  return chunks.join('');
}

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------

/**
 * Pick the highest format generation present in a session directory.
 */
async function findSessionArtifact(sessionDir: string): Promise<string | null> {
  let entries: string[];
  try {
    entries = await fs.readdir(sessionDir);
  } catch (_error) {
    return null;
  }

  let best: { file: string; version: number } | null = null;
  for (const entry of entries) {
    const match = SESSION_ARTIFACT_PATTERN.exec(entry);
    if (!match) continue;
    const version = Number(match[1]);
    if (!Number.isFinite(version)) continue;
    if (!best || version > best.version) {
      best = { file: entry, version };
    }
  }

  return best ? path.join(sessionDir, best.file) : null;
}

function toIso(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
  }
  return undefined;
}

function textFromBlocks(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string' && block.text) {
      parts.push(block.text);
    }
  }
  return parts.join('\n').trim();
}

/** Normalize an absolute project path the same way a spawned dsh process would. */
function normalizeProjectPath(projectPath: string): string {
  return path.resolve(projectPath);
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Parse one artifact into session metadata plus display messages.
 *
 * @param collectMessages - when false, only metadata is computed. Project
 * discovery lists every known project, so building thousands of message
 * objects there is wasted work; transcripts are parsed on demand.
 */
function parseSessionEvents(
  rawText: string,
  fallbackId: string,
  collectMessages = true
): ParsedSession {
  const messages: DshMessage[] = [];
  const events: Record<string, unknown>[] = [];
  const seenToolCalls = new Set<string>();

  const pushMessage = (message: DshMessage): void => {
    if (collectMessages) messages.push(message);
  };

  let id = fallbackId;
  let cwd: string | undefined;
  let createdAt: Date | null = null;
  let lastActivity: Date | null = null;
  let title = '';
  let firstUserText = '';
  let userMessageCount = 0;
  let assistantMessageCount = 0;

  for (const line of rawText.split('\n')) {
    if (!line.trim()) continue;

    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch (_error) {
      continue;
    }
    if (!isRecord(event) || typeof event.type !== 'string') continue;

    events.push(event);

    if (typeof event.time === 'number' && Number.isFinite(event.time)) {
      const when = new Date(event.time);
      if (!lastActivity || when > lastActivity) lastActivity = when;
    }

    const data = isRecord(event.data) ? event.data : {};

    switch (event.type) {
      case 'session': {
        if (typeof event.id === 'string' && event.id) id = event.id;
        if (typeof event.cwd === 'string' && event.cwd) cwd = event.cwd;
        if (typeof event.createdAt === 'number' && Number.isFinite(event.createdAt)) {
          createdAt = new Date(event.createdAt);
        }
        break;
      }

      case 'session/title': {
        if (typeof data.title === 'string' && data.title.trim()) {
          title = data.title.trim();
        }
        break;
      }

      case 'user/message': {
        // Only real user turns; skip injected instructions and runtime context.
        const source = isRecord(data.source) ? data.source : {};
        if (source.kind !== 'user') break;

        const text = textFromBlocks(data.content);
        if (!text) break;
        userMessageCount += 1;
        if (!firstUserText) firstUserText = text;
        pushMessage({
          type: 'user',
          timestamp: toIso(event.time),
          message: { role: 'user', content: text },
        });
        break;
      }

      case 'assistant/message': {
        const message = isRecord(data.message) ? data.message : {};
        const blocks = Array.isArray(message.content) ? message.content : [];
        let produced = false;

        for (const block of blocks) {
          if (!isRecord(block)) continue;

          if (block.type === 'reasoning' && typeof block.text === 'string' && block.text.trim()) {
            pushMessage({
              type: 'thinking',
              timestamp: toIso(event.time),
              message: { role: 'assistant', content: block.text },
            });
            produced = true;
            continue;
          }

          if (block.type === 'text' && typeof block.text === 'string' && block.text) {
            pushMessage({
              type: 'assistant',
              timestamp: toIso(event.time),
              message: { role: 'assistant', content: block.text },
            });
            produced = true;
            continue;
          }

          if (block.type === 'tool-call' && typeof block.id === 'string' && block.id) {
            seenToolCalls.add(block.id);
            pushMessage({
              type: 'tool_use',
              timestamp: toIso(event.time),
              toolName: typeof block.name === 'string' ? block.name : 'UnknownTool',
              toolInput: typeof block.arguments === 'string' ? block.arguments : undefined,
              toolCallId: block.id,
            });
            produced = true;
          }
        }

        if (produced) assistantMessageCount += 1;
        break;
      }

      case 'tool/call': {
        // Standalone records duplicate the assistant message's tool-call blocks.
        const callId = typeof data.callId === 'string' ? data.callId : '';
        if (!callId || seenToolCalls.has(callId)) break;
        seenToolCalls.add(callId);
        pushMessage({
          type: 'tool_use',
          timestamp: toIso(event.time),
          toolName: typeof data.name === 'string' ? data.name : 'UnknownTool',
          toolInput: typeof data.arguments === 'string' ? data.arguments : undefined,
          toolCallId: callId,
        });
        break;
      }

      case 'tool/result': {
        const message = isRecord(data.message) ? data.message : {};
        const callId =
          (typeof message.toolCallId === 'string' && message.toolCallId) ||
          (typeof data.toolCallId === 'string' && data.toolCallId) ||
          '';
        if (!callId) break;
        pushMessage({
          type: 'tool_result',
          timestamp: toIso(event.time),
          toolCallId: callId,
          output: textFromBlocks(message.content),
        });
        break;
      }

      default:
        break;
    }
  }

  const resolvedCreatedAt = createdAt ?? lastActivity ?? new Date(0);
  const resolvedLastActivity = lastActivity ?? resolvedCreatedAt;
  const summary = title || firstUserText.slice(0, 80).replace(/\s+/g, ' ').trim() || 'dsh session';

  return {
    meta: {
      id,
      summary,
      messageCount: userMessageCount + assistantMessageCount,
      lastActivity: resolvedLastActivity,
      createdAt: resolvedCreatedAt,
      cwd,
      provider: 'dsh',
    },
    messages,
    events,
  };
}

/**
 * Read and parse one artifact, caching only the (small) metadata by mtime/size.
 */
async function readSessionArtifact(
  sessionDir: string,
  options: { includeMessages: boolean }
): Promise<ParsedSession | null> {
  const artifact = await findSessionArtifact(sessionDir);
  if (!artifact) return null;

  const stat = await fs.stat(artifact).catch(() => null);
  if (!stat) return null;

  const fallbackId = path.basename(sessionDir);
  const cached = metaCache.get(artifact);
  if (
    !options.includeMessages &&
    cached &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.size === stat.size
  ) {
    return { meta: cached.meta, messages: [], events: [] };
  }

  let raw: Buffer;
  try {
    raw = await fs.readFile(artifact);
  } catch (error) {
    log.warn(`Failed to read dsh session artifact ${artifact}`, {
      err: error instanceof Error ? error.message : String(error),
    });
    return null;
  }

  const parsed = parseSessionEvents(decodeZstdFrames(raw), fallbackId, options.includeMessages);

  metaCache.set(artifact, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    meta: parsed.meta,
  });
  sessionDirIndex.set(parsed.meta.id, sessionDir);
  sessionDirIndex.set(fallbackId, sessionDir);

  return options.includeMessages
    ? parsed
    : { meta: parsed.meta, messages: [], events: parsed.events };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * List DSH sessions recorded for a project directory.
 *
 * Message counts are always reported: the artifact is parsed anyway and the
 * result is cached by mtime, so there is no separate counting query to skip.
 *
 * @param projectPath - absolute project directory.
 * @param options - limit (0 = all).
 */
export async function getDshSessions(
  projectPath: string,
  options: DshSessionOptions = {}
): Promise<DshProviderSessionMeta[]> {
  const { limit = 20 } = options;

  const key = encodeProjectKey(normalizeProjectPath(projectPath));
  if (!key) return [];

  const projectDir = path.join(getSessionsRoot(), key);
  const entries = await fs.readdir(projectDir, { withFileTypes: true }).catch(() => null);
  if (!entries) return [];

  const results: DshProviderSessionMeta[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sessionDir = path.join(projectDir, entry.name);
    const parsed = await readSessionArtifact(sessionDir, { includeMessages: false });
    if (!parsed) continue;
    results.push(parsed.meta);
  }

  results.sort((a, b) => b.lastActivity.getTime() - a.lastActivity.getTime());
  return limit > 0 ? results.slice(0, limit) : results;
}

/**
 * Resolve a session directory by id, scanning the store when the index is cold.
 */
async function findSessionDirById(sessionId: string): Promise<string | null> {
  const indexed = sessionDirIndex.get(sessionId);
  if (indexed) return indexed;

  let projects: string[];
  try {
    projects = await fs.readdir(getSessionsRoot());
  } catch (_error) {
    return null;
  }

  for (const project of projects) {
    const candidate = path.join(getSessionsRoot(), project, sessionId);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        sessionDirIndex.set(sessionId, candidate);
        return candidate;
      }
    } catch (_error) {
      // Not in this project directory.
    }
  }

  return null;
}

/**
 * Load a session transcript, paginated from the newest message backward to
 * match the other file-backed providers.
 */
export async function getDshSessionMessages(
  sessionId: string,
  limit: number | null = null,
  offset = 0
): Promise<DshMessagesResult> {
  try {
    const sessionDir = await findSessionDirById(sessionId);
    if (!sessionDir) {
      return { messages: [], total: 0, hasMore: false, offset, limit: limit ?? undefined };
    }

    const parsed = await readSessionArtifact(sessionDir, { includeMessages: true });
    if (!parsed) {
      return { messages: [], total: 0, hasMore: false, offset, limit: limit ?? undefined };
    }

    const messages = parsed.messages;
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
    log.warn('[DSH] Failed to load session messages', {
      err: error instanceof Error ? error.message : String(error),
    });
    return { messages: [], total: 0, hasMore: false, offset, limit: limit ?? undefined };
  }
}

/**
 * Read the raw durable events of one session, in file order.
 *
 * Used by the outline raw/debug view, so it always re-decodes rather than
 * relying on the metadata cache.
 */
export async function getDshSessionRawEvents(
  sessionId: string
): Promise<{ sessionId: string; events: Record<string, unknown>[] } | null> {
  const sessionDir = await findSessionDirById(sessionId);
  if (!sessionDir) return null;

  const artifact = await findSessionArtifact(sessionDir);
  if (!artifact) return null;

  const raw = await fs.readFile(artifact).catch((error: unknown) => {
    log.warn(`Failed to read dsh session artifact ${artifact}`, {
      err: error instanceof Error ? error.message : String(error),
    });
    return null;
  });
  if (!raw) return null;

  // Raw/debug view needs events only, not reconstructed messages.
  const parsed = parseSessionEvents(decodeZstdFrames(raw), path.basename(sessionDir), false);
  return { sessionId: parsed.meta.id, events: parsed.events };
}

/**
 * Delete a session directory from the DSH store.
 */
export async function deleteDshSession(sessionId: string): Promise<void> {
  const sessionDir = await findSessionDirById(sessionId);
  if (!sessionDir) return;

  await fs.rm(sessionDir, { recursive: true, force: true });
  invalidateDshSessionCache(sessionId);
}

/**
 * Drop cached metadata for one session (a live turn rewrites its artifact).
 */
export function invalidateDshSessionCache(sessionId?: string): void {
  if (!sessionId) {
    metaCache.clear();
    sessionDirIndex.clear();
    return;
  }
  const sessionDir = sessionDirIndex.get(sessionId);
  if (sessionDir) {
    for (const cachedPath of metaCache.keys()) {
      if (cachedPath.startsWith(sessionDir)) metaCache.delete(cachedPath);
    }
  }
}
