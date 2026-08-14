/**
 * SessionEntryCache — In-memory cache for parsed JSONL session entries.
 *
 * Active sessions append entries from WebSocket streams (zero I/O).
 * Inactive sessions lazy-load from JSONL with byte-offset incremental reads.
 * TTL eviction clears idle sessions after 5 minutes.
 */

import fsSync, { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import { pathToProjectName } from '@shared/utils/project-name';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A raw JSONL entry — typed loosely to preserve all fields from the Claude CLI
 * provider format.  Consumers cast to their own domain interfaces after reading.
 */
export interface RawEntry {
  sessionId?: string;
  uuid?: string;
  parentUuid?: string | null;
  leafUuid?: string;
  type?: string;
  subtype?: string;
  summary?: string;
  timestamp?: string;
  cwd?: string;
  message?: {
    role: 'user' | 'assistant' | 'system';
    content: string | Array<{ type: string; text?: string; [k: string]: unknown }>;
    /** Set on completed assistant turns (e.g. "end_turn", "tool_use", "stop_sequence").
     *  `null` indicates the turn was interrupted (network drop, abort) before the
     *  model finished generating — SDK's loadConversationForResume will prune such
     *  turns, so they are invalid `resumeSessionAt` targets. */
    stop_reason?: string | null;
  };
  isApiErrorMessage?: boolean;
  parent_tool_use_id?: string | null;
  isSidechain?: boolean;
  agentId?: string;
  toolUseResult?: unknown;
  compactMetadata?: { trigger?: string; preTokens?: number };
  [key: string]: unknown;
}

interface CachedSession {
  /** Raw JSON.parse'd objects, all fields preserved */
  entries: RawEntry[];
  /** Bytes read from main JSONL file(s) — for incremental read */
  mainFileOffsets: Map<string, number>;
  /** Timestamp of last access (for TTL eviction) */
  lastAccess: number;
  /** De-duplicate concurrent refreshFromDisk calls */
  refreshPromise: Promise<void> | null;
  /** True when entries were added via appendFromStream but offset not yet synced */
  hasPendingStreamData: boolean;
}

interface CachedAgent {
  entries: RawEntry[];
  fileOffset: number;
  lastAccess: number;
  refreshPromise: Promise<void> | null;
  /** True when entries were added via appendAgentFromStream but offset not yet synced */
  hasPendingStreamData: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How long a cached session can be idle before eviction (ms) */
const TTL_MS = 5 * 60 * 1000; // 5 minutes

/** How often to run the eviction sweep (ms) */
const EVICTION_INTERVAL_MS = 60 * 1000; // 60 seconds

// ---------------------------------------------------------------------------
// SessionEntryCache
// ---------------------------------------------------------------------------

export class SessionEntryCache {
  private sessions = new Map<string, CachedSession>();
  private agents = new Map<string, CachedAgent>();
  private evictionTimer: ReturnType<typeof setInterval> | null = null;
  private onDataChangedCallback: ((projectName: string) => void) | null = null;

  constructor() {
    this.evictionTimer = setInterval(() => this.evictStale(), EVICTION_INTERVAL_MS);
  }

  /**
   * Register a callback to be notified when cached data changes for a project.
   * Used to invalidate higher-level caches (e.g. messageService.messageCache).
   */
  onDataChanged(callback: (projectName: string) => void): void {
    this.onDataChangedCallback = callback;
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Get all raw entries for a session's main JSONL files.
   * Lazy-loads from disk on first access; incremental refresh on subsequent access.
   */
  async getEntries(
    projectDir: string,
    projectName: string,
    sessionId: string
  ): Promise<RawEntry[]> {
    const key = this.sessionKey(projectName, sessionId);
    let cached = this.sessions.get(key);

    if (!cached) {
      cached = {
        entries: [],
        mainFileOffsets: new Map(),
        lastAccess: Date.now(),
        refreshPromise: null,
        hasPendingStreamData: false,
      };
      this.sessions.set(key, cached);
    }

    cached.lastAccess = Date.now();

    // De-duplicate concurrent disk refreshes
    if (cached.refreshPromise) {
      await cached.refreshPromise;
      return cached.entries;
    }

    const promise = this.refreshFromDisk(cached, projectDir, sessionId);
    cached.refreshPromise = promise;
    try {
      await promise;
    } finally {
      cached.refreshPromise = null;
    }

    return cached.entries;
  }

  /**
   * Get agent sidechain entries for a specific agent.
   */
  async getAgentEntries(
    projectDir: string,
    projectName: string,
    sessionId: string,
    agentId: string,
    agentFilePath: string
  ): Promise<RawEntry[]> {
    const key = this.agentKey(projectName, sessionId, agentId);
    let cached = this.agents.get(key);

    if (!cached) {
      cached = {
        entries: [],
        fileOffset: 0,
        lastAccess: Date.now(),
        refreshPromise: null,
        hasPendingStreamData: false,
      };
      this.agents.set(key, cached);
    }

    cached.lastAccess = Date.now();

    if (cached.refreshPromise) {
      await cached.refreshPromise;
      return cached.entries;
    }

    const promise = this.refreshAgentFromDisk(cached, agentFilePath);
    cached.refreshPromise = promise;
    try {
      await promise;
    } finally {
      cached.refreshPromise = null;
    }

    return cached.entries;
  }

  /**
   * Append an entry from the WebSocket stream (active session — zero disk I/O).
   */
  appendFromStream(projectName: string, sessionId: string, entry: RawEntry): void {
    const key = this.sessionKey(projectName, sessionId);
    let cached = this.sessions.get(key);

    if (!cached) {
      cached = {
        entries: [],
        mainFileOffsets: new Map(),
        lastAccess: Date.now(),
        refreshPromise: null,
        hasPendingStreamData: false,
      };
      this.sessions.set(key, cached);
    }

    cached.lastAccess = Date.now();
    cached.entries.push(entry);
    cached.hasPendingStreamData = true;

    // Notify higher-level caches that data changed for this project
    this.onDataChangedCallback?.(projectName);
  }

  /**
   * Append an agent entry from the sidechain poller (active session — zero disk I/O).
   */
  appendAgentFromStream(
    projectName: string,
    sessionId: string,
    agentId: string,
    entry: RawEntry
  ): void {
    const key = this.agentKey(projectName, sessionId, agentId);
    let cached = this.agents.get(key);

    if (!cached) {
      cached = {
        entries: [],
        fileOffset: 0,
        lastAccess: Date.now(),
        refreshPromise: null,
        hasPendingStreamData: false,
      };
      this.agents.set(key, cached);
    }

    cached.lastAccess = Date.now();
    cached.entries.push(entry);
    cached.hasPendingStreamData = true;
  }

  /**
   * Evict cached sessions that have been idle longer than TTL_MS.
   */
  evictStale(): void {
    const now = Date.now();

    for (const [key, cached] of this.sessions) {
      if (now - cached.lastAccess > TTL_MS) {
        this.sessions.delete(key);
      }
    }

    for (const [key, cached] of this.agents) {
      if (now - cached.lastAccess > TTL_MS) {
        this.agents.delete(key);
      }
    }
  }

  /**
   * Force-clear a specific session's cache (and its agent caches).
   */
  invalidate(projectName: string, sessionId: string): void {
    const prefix = this.sessionKey(projectName, sessionId);
    this.sessions.delete(prefix);

    // Also clear any agent caches for this session
    const agentPrefix = `${projectName}::${sessionId}::`;
    for (const key of this.agents.keys()) {
      if (key.startsWith(agentPrefix)) {
        this.agents.delete(key);
      }
    }
  }

  /**
   * Clear all cached entries.
   */
  clear(): void {
    this.sessions.clear();
    this.agents.clear();
  }

  /**
   * Stop the eviction timer and clear all data.
   */
  destroy(): void {
    if (this.evictionTimer) {
      clearInterval(this.evictionTimer);
      this.evictionTimer = null;
    }
    this.clear();
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  private sessionKey(projectName: string, sessionId: string): string {
    return `${projectName}::${sessionId}`;
  }

  private agentKey(projectName: string, sessionId: string, agentId: string): string {
    return `${projectName}::${sessionId}::${agentId}`;
  }

  /**
   * Incrementally read the session's JSONL file from disk.
   * One session = one file ({sessionId}.jsonl). Only reads new bytes.
   */
  private async refreshFromDisk(
    cached: CachedSession,
    projectDir: string,
    sessionId: string
  ): Promise<void> {
    const filePath = path.join(projectDir, `${sessionId}.jsonl`);

    let stat: fsSync.Stats;
    try {
      stat = await fs.stat(filePath);
    } catch {
      // File doesn't exist yet
      return;
    }

    // When stream data was appended without updating the offset, the offset is
    // stale and an incremental read would produce duplicates.  Reset and do a
    // full reload from disk (disk is the source of truth).
    if (cached.hasPendingStreamData) {
      cached.entries.length = 0;
      cached.mainFileOffsets.clear();
      cached.hasPendingStreamData = false;
    }

    const currentOffset = cached.mainFileOffsets.get(filePath) || 0;

    // No new data since last read
    if (stat.size <= currentOffset) {
      return;
    }

    // Read only the new bytes
    const newEntries = await this.readEntriesFromOffset(filePath, currentOffset);
    for (const entry of newEntries) {
      cached.entries.push(entry);
    }

    cached.mainFileOffsets.set(filePath, stat.size);
  }

  /**
   * Incrementally read an agent sidechain JSONL file from disk.
   */
  private async refreshAgentFromDisk(cached: CachedAgent, filePath: string): Promise<void> {
    let stat: fsSync.Stats;
    try {
      stat = await fs.stat(filePath);
    } catch {
      return; // file doesn't exist yet
    }

    if (cached.hasPendingStreamData) {
      cached.entries.length = 0;
      cached.fileOffset = 0;
      cached.hasPendingStreamData = false;
    }

    if (stat.size <= cached.fileOffset) return;

    const newEntries = await this.readEntriesFromOffset(filePath, cached.fileOffset);
    for (const entry of newEntries) {
      cached.entries.push(entry);
    }

    cached.fileOffset = stat.size;
  }

  /**
   * Read JSONL entries starting from a byte offset.
   * When reading from offset > 0, skip the first partial line.
   */
  private async readEntriesFromOffset(filePath: string, byteOffset: number): Promise<RawEntry[]> {
    const entries: RawEntry[] = [];
    let isFirstLine = byteOffset > 0;

    return new Promise<RawEntry[]>((resolve) => {
      const stream = fsSync.createReadStream(filePath, {
        start: byteOffset,
        encoding: 'utf8',
      });

      const rl = readline.createInterface({
        input: stream,
        crlfDelay: Infinity,
      });

      rl.on('line', (line) => {
        // When reading from a non-zero offset, the first "line" is likely
        // the tail end of a line we already read — skip it.
        if (isFirstLine) {
          isFirstLine = false;
          return;
        }

        if (!line.trim()) return;

        try {
          const entry = JSON.parse(line) as RawEntry;
          entries.push(entry);
        } catch {
          // Skip malformed lines
        }
      });

      rl.on('close', () => resolve(entries));
      rl.on('error', () => resolve(entries));
    });
  }

  /**
   * Non-conversation types that should never be a resume target.
   * Shared by `getLatestLeafUuid` and `validateResumeUuid`.
   */
  private static readonly RESUME_SKIP_TYPES = new Set([
    'progress',
    'queue-operation',
    'last-prompt',
    'result',
    'file-history-snapshot',
    'summary',
    'attachment',
  ]);

  /**
   * True when `entries[i]` is a valid `resumeSessionAt` target.
   *
   * Mirrors the filtering that the SDK's `loadConversationForResume` (`ht`)
   * applies to the JSONL before building `w.messages`.  Passing an entry that
   * the SDK would prune causes `findIndex(j => j.uuid === resumeSessionAt)` to
   * return -1, surfacing as `Claude Code returned an error result: No message
   * found with message.uuid of: <uuid>`.
   */
  private isValidResumeTarget(entries: RawEntry[], i: number): boolean {
    const e = entries[i];
    if (!e || !e.uuid) return false;

    // Skip sidechain (subagent) entries
    if (e.isSidechain) return false;

    // Skip non-conversation metadata types
    if (e.type && SessionEntryCache.RESUME_SKIP_TYPES.has(e.type)) return false;

    // Skip api_error system entries (synthetic SDK "API Error: terminated"
    // assistant turns + classic system/api_error entries).
    if (e.isApiErrorMessage) return false;
    if (e.type === 'system' && e.subtype === 'api_error') return false;

    if (e.type === 'assistant' && e.message?.role === 'assistant') {
      // Skip interrupted turns: SDK only writes stop_reason when generation
      // finishes cleanly.  `stop_reason === null` indicates the model was cut
      // off mid-stream (network drop / abort) — the SDK then prunes the turn
      // when rebuilding the conversation tree on resume.
      if ('stop_reason' in e.message && e.message.stop_reason === null) return false;

      const content = e.message.content;

      // Also skip interrupted turns where `stop_reason` is absent entirely
      // (some SDK versions omit the field on aborted turns instead of writing
      // `null`).  A completed assistant turn always ends in a text or tool_use
      // block; a `content` array that contains ONLY thinking blocks means the
      // model started reasoning and was cut off before producing any visible
      // output.  The SDK prunes these, so they are invalid resume targets.
      if (Array.isArray(content) && content.length > 0) {
        const hasVisibleBlock = content.some((b) => b.type === 'text' || b.type === 'tool_use');
        if (!hasVisibleBlock) return false;
      }

      // Skip assistant messages with orphaned tool_use (user aborted before
      // tool_result was recorded).  The API requires every tool_use to have a
      // matching tool_result; resuming at such an entry would fail.
      if (Array.isArray(content) && content.some((b) => b.type === 'tool_use')) {
        let hasToolResult = false;
        for (let j = i + 1; j < entries.length; j++) {
          const next = entries[j];
          if (next.isSidechain) continue;
          if (next.type && SessionEntryCache.RESUME_SKIP_TYPES.has(next.type)) continue;
          // Found a subsequent user message → check for tool_result
          if (next.type === 'user' && next.message?.role === 'user') {
            const nc = next.message.content;
            hasToolResult = Array.isArray(nc) && nc.some((b) => b.type === 'tool_result');
            break;
          }
          // Another assistant message before any user message → still orphaned
          if (next.type === 'assistant') continue;
          break;
        }
        if (!hasToolResult) return false;
      }
    }

    return true;
  }

  /**
   * Compute the UUID of the latest conversation-leaf entry for a session.
   * Walks backwards from the end of the cached entries, skipping metadata,
   * sidechain, and error entries.  Returns `null` when no suitable leaf exists.
   *
   * Used by `queryClaudeSDK` to pass an explicit `resumeSessionAt` and prevent
   * accidental forks caused by delayed `api_error` entries in the JSONL.
   */
  async getLatestLeafUuid(
    projectDir: string,
    projectName: string,
    sessionId: string
  ): Promise<string | null> {
    const entries = await this.getEntries(projectDir, projectName, sessionId);

    for (let i = entries.length - 1; i >= 0; i--) {
      if (this.isValidResumeTarget(entries, i)) return entries[i].uuid ?? null;
    }
    return null;
  }

  /**
   * Validate an externally-supplied `resumeSessionAt` UUID (e.g. from a UI
   * rewind action) and return a SDK-resumable UUID.
   *
   * If `candidate` exists in the JSONL and is a valid resume target → return it.
   * If `candidate` exists but is a pruned/invalid target → return the closest
   * valid leaf at-or-before `candidate`'s position.
   * If `candidate` is not in the JSONL at all → return `null` so the caller
   * can decide whether to fall back to `getLatestLeafUuid` or fail loudly.
   */
  async validateResumeUuid(
    projectDir: string,
    projectName: string,
    sessionId: string,
    candidate: string
  ): Promise<string | null> {
    const entries = await this.getEntries(projectDir, projectName, sessionId);

    const idx = entries.findIndex((e) => e.uuid === candidate);
    if (idx === -1) return null;

    if (this.isValidResumeTarget(entries, idx)) return candidate;

    for (let i = idx - 1; i >= 0; i--) {
      if (this.isValidResumeTarget(entries, i)) return entries[i].uuid ?? null;
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// Singleton & helpers
// ---------------------------------------------------------------------------

export const sessionEntryCache = new SessionEntryCache();

/**
 * @deprecated Use `pathToProjectName` from `@shared/utils/project-name` directly.
 */
export { pathToProjectName as cwdToProjectName } from '@shared/utils/project-name';

/**
 * Build the full project directory path from a projectName.
 */
export function projectNameToDir(projectName: string): string {
  return path.join(os.homedir(), '.claude', 'projects', projectName);
}

/**
 * Convenience wrapper: resolve the latest conversation-leaf UUID for a session
 * given its working directory and provider session ID.
 */
export async function getLatestLeafUuid(cwd: string, sessionId: string): Promise<string | null> {
  const projectName = pathToProjectName(cwd);
  const projectDir = projectNameToDir(projectName);
  return sessionEntryCache.getLatestLeafUuid(projectDir, projectName, sessionId);
}

/**
 * Convenience wrapper: validate an externally-supplied `resumeSessionAt`
 * candidate (e.g. from a UI rewind action) against the SDK's filtering rules.
 * Returns the candidate if it's a valid resume target, the nearest valid leaf
 * before it if it would be pruned by the SDK, or `null` if the candidate is
 * not present in the JSONL at all.
 */
export async function validateResumeUuid(
  cwd: string,
  sessionId: string,
  candidate: string
): Promise<string | null> {
  const projectName = pathToProjectName(cwd);
  const projectDir = projectNameToDir(projectName);
  return sessionEntryCache.validateResumeUuid(projectDir, projectName, sessionId, candidate);
}

/**
 * Check whether a session's JSONL contains a compact_boundary entry.
 * Returns the timestamp of the latest compact_boundary, or null if none.
 */
export async function getCompactBoundaryTime(
  cwd: string,
  sessionId: string
): Promise<string | null> {
  const projectName = pathToProjectName(cwd);
  const projectDir = projectNameToDir(projectName);
  const entries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
  // Scan from the end — most recent compact boundary is what matters
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type === 'system' && e.subtype === 'compact_boundary' && e.timestamp) {
      return e.timestamp;
    }
  }
  return null;
}
