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
}

interface CachedAgent {
  entries: RawEntry[];
  fileOffset: number;
  lastAccess: number;
  refreshPromise: Promise<void> | null;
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

  constructor() {
    this.evictionTimer = setInterval(() => this.evictStale(), EVICTION_INTERVAL_MS);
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
      console.log(`[DEBUG][SessionEntryCache] MISS key=${key} → lazy-loading from disk`);
      cached = {
        entries: [],
        mainFileOffsets: new Map(),
        lastAccess: Date.now(),
        refreshPromise: null,
      };
      this.sessions.set(key, cached);
    } else {
      console.log(
        `[DEBUG][SessionEntryCache] HIT key=${key} entries=${cached.entries.length} ` +
          `age=${Math.round((Date.now() - cached.lastAccess) / 1000)}s → incremental refresh`
      );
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
      };
      this.sessions.set(key, cached);
      console.log(`[DEBUG][SessionEntryCache] appendFromStream: created new cache for key=${key}`);
    }

    cached.lastAccess = Date.now();
    cached.entries.push(entry);
    console.log(
      `[DEBUG][SessionEntryCache] appendFromStream: key=${key} totalEntries=${cached.entries.length}`
    );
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
      };
      this.agents.set(key, cached);
    }

    cached.lastAccess = Date.now();
    cached.entries.push(entry);
  }

  /**
   * Evict cached sessions that have been idle longer than TTL_MS.
   */
  evictStale(): void {
    const now = Date.now();
    const evictedSessions: string[] = [];
    const evictedAgents: string[] = [];

    for (const [key, cached] of this.sessions) {
      if (now - cached.lastAccess > TTL_MS) {
        evictedSessions.push(key);
        this.sessions.delete(key);
      }
    }

    for (const [key, cached] of this.agents) {
      if (now - cached.lastAccess > TTL_MS) {
        evictedAgents.push(key);
        this.agents.delete(key);
      }
    }

    if (evictedSessions.length > 0 || evictedAgents.length > 0) {
      console.log(
        `[DEBUG][SessionEntryCache] evictStale: evicted ${evictedSessions.length} sessions, ` +
          `${evictedAgents.length} agents. Remaining: ${this.sessions.size} sessions, ${this.agents.size} agents`
      );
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
    const currentOffset = cached.mainFileOffsets.get(filePath) || 0;

    let stat: fsSync.Stats;
    try {
      stat = await fs.stat(filePath);
    } catch {
      // File doesn't exist yet
      return;
    }

    // No new data since last read
    if (stat.size <= currentOffset) {
      console.log(
        `[DEBUG][SessionEntryCache] refreshFromDisk: ${sessionId}.jsonl unchanged ` +
          `(offset=${currentOffset}) totalCached=${cached.entries.length}`
      );
      return;
    }

    // Read only the new bytes
    const newEntries = await this.readEntriesFromOffset(filePath, currentOffset);
    for (const entry of newEntries) {
      cached.entries.push(entry);
    }

    cached.mainFileOffsets.set(filePath, stat.size);

    console.log(
      `[DEBUG][SessionEntryCache] refreshFromDisk: ${sessionId}.jsonl ` +
        `read=${newEntries.length} newEntries (offset ${currentOffset}→${stat.size}) ` +
        `totalCached=${cached.entries.length}`
    );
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
}

// ---------------------------------------------------------------------------
// Singleton & helpers
// ---------------------------------------------------------------------------

export const sessionEntryCache = new SessionEntryCache();

/**
 * Derive the projectName from a cwd, matching the pattern used by the Claude CLI.
 * This must produce the same string that appears in API route params (:projectName).
 */
export function cwdToProjectName(cwd: string): string {
  return cwd.replace(/[\\/:\s~_.]/g, '-');
}

/**
 * Build the full project directory path from a projectName.
 */
export function projectNameToDir(projectName: string): string {
  return path.join(os.homedir(), '.claude', 'projects', projectName);
}
