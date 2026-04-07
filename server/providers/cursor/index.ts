/**
 * Cursor Provider
 *
 * Provider implementation for Cursor IDE sessions.
 * Cursor stores sessions in SQLite databases (~/.cursor/chats/).
 * This provider is read-only - sessions are created through Cursor IDE.
 *
 * @module providers/cursor
 */

import { promises as fs } from 'fs';
import path from 'path';

import { open } from 'sqlite';
import sqlite3 from 'sqlite3';

import { BaseProvider } from '@server/providers/base-provider';
import {
  calculateCwdId,
  getCursorChatsPath,
  getCursorConfigDir,
  getCursorConfigPath,
  getCursorMcpPath,
  parseHexJson,
  normalizeTimestamp,
} from '@server/routes/cursor/utils';
import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type {
  ProviderSession,
  SessionStatus,
  ProviderCapabilities,
  CreateSessionOptions,
  CreateSessionResponse,
  SessionOperationOptions,
  SessionQueryOptions,
  ProviderMessage,
  MessageOptions,
  SendMessageResponse,
  MessageQueryOptions,
  MessagesResponse,
  ResumeSessionOptions,
} from '@server/providers/base-provider';
import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger(import.meta.url);

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function safeJsonParse(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * SQLite database interface
 */
interface SQLiteDatabase {
  all: (sql: string, params?: unknown[]) => Promise<unknown[]>;
  get: (sql: string, params?: unknown[]) => Promise<unknown>;
  close: () => Promise<void>;
}

/**
 * Cursor session metadata from meta table
 */
interface CursorSessionMeta {
  key: string;
  value: Buffer | string;
}

function toCursorSessionMeta(value: unknown): CursorSessionMeta | null {
  if (!isRecord(value)) return null;
  const key = value.key;
  const metaValue = value.value;
  if (typeof key !== 'string') return null;
  if (typeof metaValue === 'string') return { key, value: metaValue };
  if (Buffer.isBuffer(metaValue)) return { key, value: metaValue };
  return null;
}

/**
 * Cursor agent metadata
 */
interface CursorAgentMeta {
  name?: string;
  createdAt?: string;
  mode?: string;
  agentId?: string;
}

/**
 * Cursor provider configuration interface
 */
type CursorProviderConfig = UnknownRecord;

type CursorBlobRow = {
  rowid: number;
  id: string;
  data: Buffer | null;
};

function toCursorBlobRow(value: unknown): CursorBlobRow | null {
  if (!isRecord(value)) return null;
  const rowid = value.rowid;
  const id = value.id;
  const data = value.data;
  if (typeof rowid !== 'number') return null;
  if (typeof id !== 'string') return null;
  if (data !== null && !Buffer.isBuffer(data)) return null;
  return { rowid, id, data };
}

type CursorMcpServer = {
  id: string;
  name: string;
  type: 'stdio' | 'http' | 'sse' | 'ws' | string;
  scope: 'cursor';
  config: UnknownRecord;
  raw: unknown;
};

/**
 * Cursor provider implementation
 */
class CursorProvider extends BaseProvider {
  constructor(config: CursorProviderConfig = {}) {
    super(config);
    this.name = 'cursor';
  }

  /**
   * Gets the capabilities supported by Cursor provider
   * @returns Provider capabilities
   */
  getCapabilities(): ProviderCapabilities {
    return {
      streaming: false, // No streaming - read-only access
      permissions: false, // No permission workflow
      mcpTools: false, // MCP config managed separately
      persistentQueries: false,
      configuration: true, // Has MCP and other configs
      readOnly: true, // Sessions are read-only (created via Cursor IDE)
    };
  }

  /**
   * Creates a new session - not supported for Cursor
   */
  async createSession(
    projectPath: string,
    _options: CreateSessionOptions = {}
  ): Promise<CreateSessionResponse> {
    throw new Error(
      'CursorProvider.createSession: Cursor sessions must be created through Cursor IDE'
    );
  }

  /**
   * Gets a specific session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(
    sessionId: string,
    options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.getSession: projectPath is required');
      }

      const _cwdId = calculateCwdId(projectPath);
      const storeDbPath = path.join(getCursorChatsPath(projectPath), sessionId, 'store.db');

      // Check if session exists
      try {
        await fs.access(storeDbPath);
      } catch (_error) {
        return null; // Session not found
      }

      // Open SQLite database
      const db: SQLiteDatabase = await open({
        filename: storeDbPath,
        driver: sqlite3.Database,
        mode: sqlite3.OPEN_READONLY,
      });

      // Get session metadata
      const metaRowsRaw = await db.all(`SELECT key, value FROM meta`);
      const metaRows: CursorSessionMeta[] = metaRowsRaw
        .map(toCursorSessionMeta)
        .filter((row): row is CursorSessionMeta => Boolean(row));

      const sessionData: ProviderSession = {
        id: sessionId,
        projectPath: projectPath,
        status: 'completed', // Cursor sessions are static
        createdAt: new Date(),
        summary: 'Untitled Session',
        messageCount: 0,
        metadata: {},
      };

      // Parse meta table entries
      for (const row of metaRows) {
        if (row.value) {
          try {
            const parsed = parseHexJson(row.value);
            sessionData.metadata![row.key] = parsed;

            if (row.key === 'agent' && isRecord(parsed)) {
              const agentMeta = parsed as CursorAgentMeta;
              sessionData.summary = agentMeta.name || sessionData.summary;
              const normalizedTs = normalizeTimestamp(agentMeta.createdAt);
              sessionData.createdAt = normalizedTs ? new Date(normalizedTs) : sessionData.createdAt;
              sessionData.metadata!.mode = agentMeta.mode;
              sessionData.metadata!.agentId = agentMeta.agentId;
            }
          } catch (_e) {
            sessionData.metadata![row.key] = row.value.toString();
          }
        }
      }

      // Get message count
      const blobCount = await db.get(`
	        SELECT COUNT(*) as count
	        FROM blobs
	        WHERE substr(data, 1, 1) = X'7B'
	      `);
      const count =
        isRecord(blobCount) && typeof blobCount.count === 'number' ? blobCount.count : 0;
      sessionData.messageCount = count;

      // Fallback timestamp from DB file
      if (!sessionData.createdAt || sessionData.createdAt.getTime() === 0) {
        try {
          const stat = await fs.stat(storeDbPath);
          sessionData.createdAt = new Date(stat.mtimeMs);
        } catch {
          sessionData.createdAt = new Date();
        }
      }

      sessionData.lastActivity = sessionData.createdAt;

      await db.close();

      return sessionData;
    } catch (error: unknown) {
      log.error(`getSession error for ${sessionId}: ${getErrorMessage(error)}`, { err: error });
      throw new Error(`Failed to get Cursor session: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Lists all sessions for a project
   * @param projectPath - Path to the project directory
   * @param options - Query options
   * @returns Array of sessions
   */
  async listSessions(
    projectPath: string,
    options: SessionQueryOptions = {}
  ): Promise<ProviderSession[]> {
    try {
      const _cwdId = calculateCwdId(projectPath);
      const cursorChatsPath = getCursorChatsPath(projectPath);

      // Check if the directory exists
      try {
        await fs.access(cursorChatsPath);
      } catch (_error) {
        return []; // No sessions for this project
      }

      // List all session directories
      const sessionDirs = await fs.readdir(cursorChatsPath);
      const sessions: ProviderSession[] = [];

      for (const sessionId of sessionDirs) {
        try {
          const session = await this.getSession(sessionId, { projectPath });
          if (session) {
            sessions.push(session);
          }
        } catch (error: unknown) {
          log.debug(`Could not read session ${sessionId}: ${getErrorMessage(error)}`);
          // Continue processing other sessions
        }
      }

      // Sort sessions by creation date (newest first)
      sessions.sort((a, b) => {
        if (!a.createdAt) return 1;
        if (!b.createdAt) return -1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      // Apply pagination
      const { limit, offset = 0 } = options;
      if (limit !== undefined) {
        return sessions.slice(offset, offset + limit);
      }

      return sessions.slice(offset);
    } catch (error: unknown) {
      log.error(`listSessions error: ${getErrorMessage(error)}`, { err: error });
      throw new Error(`Failed to list Cursor sessions: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Deletes a session by removing its SQLite database
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   */
  async deleteSession(sessionId: string, options: SessionOperationOptions = {}): Promise<boolean> {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.deleteSession: projectPath is required');
      }

      const sessionPath = path.join(getCursorChatsPath(projectPath), sessionId);

      // Check if session exists
      try {
        await fs.access(sessionPath);
      } catch (_error) {
        return false; // Session doesn't exist
      }

      // Remove the entire session directory
      await fs.rm(sessionPath, { recursive: true, force: true });
      return true;
    } catch (error: unknown) {
      log.error(`deleteSession error: ${getErrorMessage(error)}`, { err: error });
      throw new Error(`Failed to delete Cursor session: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Sends a message - not supported for read-only Cursor sessions
   */
  async sendMessage(
    sessionId: string,
    message: string,
    _options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    throw new Error('CursorProvider.sendMessage: Cursor sessions are read-only');
  }

  /**
   * Gets messages from a session
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  async getMessages(
    sessionId: string,
    options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    try {
      const { projectPath, limit, offset = 0 } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.getMessages: projectPath is required');
      }

      const storeDbPath = path.join(getCursorChatsPath(projectPath), sessionId, 'store.db');

      // Open SQLite database
      const db: SQLiteDatabase = await open({
        filename: storeDbPath,
        driver: sqlite3.Database,
        mode: sqlite3.OPEN_READONLY,
      });

      // Get all blobs to build the DAG structure (reusing existing logic)
      const allBlobsRaw = await db.all(`SELECT rowid, id, data FROM blobs`);
      const allBlobs: CursorBlobRow[] = allBlobsRaw
        .map(toCursorBlobRow)
        .filter((row): row is CursorBlobRow => Boolean(row));

      // Build the DAG structure from parent-child relationships
      const blobMap = new Map<string, CursorBlobRow>();
      const parentRefs = new Map<string, string[]>();
      const childRefs = new Map<string, string[]>();
      const jsonBlobs: Array<CursorBlobRow & { parsed: unknown }> = [];

      for (const blob of allBlobs) {
        blobMap.set(blob.id, blob);

        // Check if this is a JSON blob (actual message) or protobuf (DAG structure)
        if (blob.data && blob.data[0] === 0x7b) {
          // Starts with '{' - JSON blob
          const parsed = safeJsonParse(blob.data.toString('utf8'));
          if (parsed !== null) {
            jsonBlobs.push({ ...blob, parsed });
          } else {
            log.debug(`Failed to parse JSON blob: ${blob.rowid}`);
          }
        } else if (blob.data) {
          // Protobuf blob - extract parent references
          const parents: string[] = [];
          let i = 0;

          // Scan for parent references (0x0A 0x20 followed by 32-byte hash)
          while (i < blob.data.length - 33) {
            if (blob.data[i] === 0x0a && blob.data[i + 1] === 0x20) {
              const parentHash = blob.data.slice(i + 2, i + 34).toString('hex');
              if (blobMap.has(parentHash)) {
                parents.push(parentHash);
              }
              i += 34;
            } else {
              i++;
            }
          }

          if (parents.length > 0) {
            parentRefs.set(blob.id, parents);
            for (const parentId of parents) {
              if (!childRefs.has(parentId)) {
                childRefs.set(parentId, []);
              }
              childRefs.get(parentId)!.push(blob.id);
            }
          }
        }
      }

      // Perform topological sort to get chronological order
      const visited = new Set<string>();
      const sorted: CursorBlobRow[] = [];

      function visit(nodeId: string): void {
        if (visited.has(nodeId)) return;
        visited.add(nodeId);

        const parents = parentRefs.get(nodeId) || [];
        for (const parentId of parents) {
          visit(parentId);
        }

        const blob = blobMap.get(nodeId);
        if (blob) {
          sorted.push(blob);
        }
      }

      // Start with nodes that have no parents (roots)
      for (const blob of allBlobs) {
        if (!parentRefs.has(blob.id)) {
          visit(blob.id);
        }
      }

      // Visit any remaining nodes
      for (const blob of allBlobs) {
        visit(blob.id);
      }

      // Extract JSON messages in the order they appear in the sorted DAG
      const messageOrder = new Map<string, number>();
      let orderIndex = 0;

      for (const blob of sorted) {
        if (blob.data && blob.data[0] !== 0x7b) {
          // Protobuf blob
          for (const jsonBlob of jsonBlobs) {
            try {
              const jsonIdBytes = Buffer.from(jsonBlob.id, 'hex');
              if (blob.data.includes(jsonIdBytes)) {
                if (!messageOrder.has(jsonBlob.id)) {
                  messageOrder.set(jsonBlob.id, orderIndex++);
                }
              }
            } catch (_e) {
              // Skip if can't convert ID
            }
          }
        }
      }

      // Sort JSON blobs by their appearance order in the DAG
      const sortedJsonBlobs = jsonBlobs.sort((a, b) => {
        const orderA = messageOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const orderB = messageOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return a.rowid - b.rowid;
      });

      // Extract messages from sorted JSON blobs
      const allMessages: ProviderMessage[] = [];
      for (const blob of sortedJsonBlobs) {
        try {
          const parsed = blob.parsed;

          if (parsed) {
            // Filter out system messages
            const role = (() => {
              if (!isRecord(parsed)) return undefined;
              const topRole = parsed.role;
              if (typeof topRole === 'string') return topRole;
              const message = isRecord(parsed.message) ? parsed.message : undefined;
              return typeof message?.role === 'string' ? message.role : undefined;
            })();
            if (role === 'system') {
              continue;
            }

            allMessages.push({
              type: role === 'user' || role === 'assistant' ? role : 'thinking',
              timestamp: new Date(), // Cursor doesn't store timestamps per message
              message: parsed,
            });
          }
        } catch (e: unknown) {
          log.debug(`Skipping blob ${blob.id}: ${getErrorMessage(e)}`);
        }
      }

      await db.close();

      // Apply pagination
      const total = allMessages.length;
      const startIndex = offset;
      const endIndex = limit !== undefined ? startIndex + limit : total;
      const messages = allMessages.slice(startIndex, endIndex);
      const hasMore = endIndex < total;

      return {
        messages,
        total,
        hasMore,
      };
    } catch (error: unknown) {
      log.error(`getMessages error: ${getErrorMessage(error)}`, { err: error });
      throw new Error(`Failed to get Cursor messages: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Checks if Cursor is available by checking if ~/.cursor directory exists
   * @returns True if Cursor directory exists
   */
  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(getCursorConfigDir());
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Gets the status of a session (always 'completed' for Cursor)
   * @param sessionId - Session identifier
   * @returns Always returns 'completed'
   */
  async getStatus(_sessionId: string): Promise<SessionStatus> {
    return 'completed';
  }

  // Cursor-specific configuration methods

  /**
   * Gets Cursor CLI configuration
   * @returns Cursor config
   */
  async getCursorConfig(): Promise<{
    success: boolean;
    config?: unknown;
    path?: string;
    isDefault?: boolean;
    message?: string;
  }> {
    try {
      const configPath = getCursorConfigPath();

      try {
        const configContent = await fs.readFile(configPath, 'utf8');
        const config = safeJsonParse(configContent);
        return {
          success: true,
          config: config,
          path: configPath,
        };
      } catch (_error) {
        // Return default config if file doesn't exist
        return {
          success: true,
          config: {
            version: 1,
            model: {
              modelId: 'gpt-4',
              displayName: 'GPT-4',
            },
            permissions: {
              allow: [],
              deny: [],
            },
          },
          isDefault: true,
        };
      }
    } catch (error: unknown) {
      throw new Error(`Failed to get Cursor config: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Updates Cursor CLI configuration
   * @param configUpdates - Configuration updates
   * @returns Updated config
   */
  async updateCursorConfig(configUpdates: UnknownRecord): Promise<{
    success: boolean;
    config: unknown;
    message: string;
  }> {
    try {
      const configPath = getCursorConfigPath();

      // Read existing config or create default
      let config: UnknownRecord = {
        version: 1,
        editor: { vimMode: false },
        hasChangedDefaultModel: false,
        privacyCache: {
          ghostMode: false,
          privacyMode: 3,
          updatedAt: Date.now(),
        },
      };

      try {
        const existing = await fs.readFile(configPath, 'utf8');
        const parsed = safeJsonParse(existing);
        if (isRecord(parsed)) {
          config = parsed;
        }
      } catch (_error) {
        // Config doesn't exist, use defaults
      }

      // Apply updates
      Object.assign(config, configUpdates);

      // Ensure directory exists
      const configDir = path.dirname(configPath);
      await fs.mkdir(configDir, { recursive: true });

      // Write updated config
      await fs.writeFile(configPath, JSON.stringify(config, null, 2));

      return {
        success: true,
        config: config,
        message: 'Cursor configuration updated successfully',
      };
    } catch (error: unknown) {
      throw new Error(`Failed to update Cursor config: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Gets Cursor MCP configuration
   * @returns MCP config
   */
  async getMcpConfig(): Promise<{
    success: boolean;
    servers: CursorMcpServer[];
    path?: string;
    isDefault?: boolean;
  }> {
    try {
      const mcpPath = getCursorMcpPath();

      try {
        const mcpContent = await fs.readFile(mcpPath, 'utf8');
        const mcpConfig = safeJsonParse(mcpContent);

        // Convert to UI-friendly format
        const servers: CursorMcpServer[] = [];
        if (isRecord(mcpConfig) && isRecord(mcpConfig.mcpServers)) {
          for (const [name, config] of Object.entries(mcpConfig.mcpServers)) {
            const server: CursorMcpServer = {
              id: name,
              name: name,
              type: 'stdio',
              scope: 'cursor',
              config: {},
              raw: config,
            };

            const configObj = isRecord(config) ? config : {};
            // Determine transport type and extract config
            if (typeof configObj.command === 'string') {
              server.type = 'stdio';
              server.config.command = configObj.command;
              server.config.args = Array.isArray(configObj.args) ? configObj.args : [];
              server.config.env = isRecord(configObj.env) ? configObj.env : {};
            } else if (typeof configObj.url === 'string') {
              server.type = typeof configObj.transport === 'string' ? configObj.transport : 'http';
              server.config.url = configObj.url;
              server.config.headers = isRecord(configObj.headers) ? configObj.headers : {};
            }

            servers.push(server);
          }
        }

        return {
          success: true,
          servers: servers,
          path: mcpPath,
        };
      } catch (_error) {
        return {
          success: true,
          servers: [],
          isDefault: true,
        };
      }
    } catch (error: unknown) {
      throw new Error(`Failed to get Cursor MCP config: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Aborts a session - Not supported for Cursor
   * @param sessionId - Session identifier
   * @throws Always throws - sessions cannot be aborted
   */
  async abortSession(_sessionId: string): Promise<boolean> {
    throw new Error('Cursor sessions cannot be aborted - they are static SQLite databases');
  }

  /**
   * Resumes a session - Not supported for Cursor
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @throws Always throws - sessions cannot be resumed
   */
  async resumeSession(
    _sessionId: string,
    _options: ResumeSessionOptions = {}
  ): Promise<ProviderSession> {
    throw new Error('Cursor sessions cannot be resumed - they are static SQLite databases');
  }
}

export default CursorProvider;
