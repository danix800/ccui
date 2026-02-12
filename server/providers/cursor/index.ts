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

import {
  calculateCwdId,
  getCursorChatsPath,
  getCursorConfigDir,
  getCursorConfigPath,
  getCursorMcpPath,
  parseHexJson,
  normalizeTimestamp,
} from '../../routes/cursor/utils.js';
import { BaseProvider } from '../base-provider.js';

import type {
  Session,
  SessionStatus,
  ProviderCapabilities,
  CreateSessionOptions,
  CreateSessionResponse,
  SessionOperationOptions,
  SessionQueryOptions,
  MessageOptions,
  SendMessageResponse,
  MessageQueryOptions,
  MessagesResponse,
  ResumeSessionOptions,
} from '../base-provider.js';

/**
 * SQLite database interface
 */
interface SQLiteDatabase {
  all: (sql: string, params?: any[]) => Promise<any[]>;
  get: (sql: string, params?: any[]) => Promise<any>;
  close: () => Promise<void>;
}

/**
 * Cursor session metadata from meta table
 */
interface CursorSessionMeta {
  key: string;
  value: Buffer | string;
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
interface CursorProviderConfig {
  [key: string]: any;
}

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
  ): Promise<Session | null> {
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
      const metaRows: CursorSessionMeta[] = await db.all(`SELECT key, value FROM meta`);

      const sessionData: Session = {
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

            if (row.key === 'agent' && typeof parsed === 'object') {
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
      sessionData.messageCount = blobCount.count;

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
    } catch (error: any) {
      console.error(`CursorProvider.getSession error for ${sessionId}:`, error);
      throw new Error(`Failed to get Cursor session: ${error.message}`);
    }
  }

  /**
   * Lists all sessions for a project
   * @param projectPath - Path to the project directory
   * @param options - Query options
   * @returns Array of sessions
   */
  async listSessions(projectPath: string, options: SessionQueryOptions = {}): Promise<Session[]> {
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
      const sessions: Session[] = [];

      for (const sessionId of sessionDirs) {
        try {
          const session = await this.getSession(sessionId, { projectPath });
          if (session) {
            sessions.push(session);
          }
        } catch (error: any) {
          console.log(`Could not read session ${sessionId}:`, error.message);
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
    } catch (error: any) {
      console.error('CursorProvider.listSessions error:', error);
      throw new Error(`Failed to list Cursor sessions: ${error.message}`);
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
    } catch (error: any) {
      console.error('CursorProvider.deleteSession error:', error);
      throw new Error(`Failed to delete Cursor session: ${error.message}`);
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
      const allBlobs = await db.all(`SELECT rowid, id, data FROM blobs`);

      // Build the DAG structure from parent-child relationships
      const blobMap = new Map();
      const parentRefs = new Map();
      const childRefs = new Map();
      const jsonBlobs: any[] = [];

      for (const blob of allBlobs) {
        blobMap.set(blob.id, blob);

        // Check if this is a JSON blob (actual message) or protobuf (DAG structure)
        if (blob.data && blob.data[0] === 0x7b) {
          // Starts with '{' - JSON blob
          try {
            const parsed = JSON.parse(blob.data.toString('utf8'));
            jsonBlobs.push({ ...blob, parsed });
          } catch (_e) {
            console.log('Failed to parse JSON blob:', blob.rowid);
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
              childRefs.get(parentId).push(blob.id);
            }
          }
        }
      }

      // Perform topological sort to get chronological order
      const visited = new Set();
      const sorted: any[] = [];

      function visit(nodeId: string) {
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
      const messageOrder = new Map();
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
      const allMessages: any[] = [];
      for (const blob of sortedJsonBlobs) {
        try {
          const parsed = blob.parsed;

          if (parsed) {
            // Filter out system messages
            const role = parsed?.role || parsed?.message?.role;
            if (role === 'system') {
              continue;
            }

            allMessages.push({
              type: role || 'unknown',
              timestamp: new Date(), // Cursor doesn't store timestamps per message
              message: parsed,
              sequence: allMessages.length + 1,
            });
          }
        } catch (e: any) {
          console.log(`Skipping blob ${blob.id}: ${e.message}`);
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
    } catch (error: any) {
      console.error('CursorProvider.getMessages error:', error);
      throw new Error(`Failed to get Cursor messages: ${error.message}`);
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
    config?: any;
    path?: string;
    isDefault?: boolean;
    message?: string;
  }> {
    try {
      const configPath = getCursorConfigPath();

      try {
        const configContent = await fs.readFile(configPath, 'utf8');
        const config = JSON.parse(configContent);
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
    } catch (error: any) {
      throw new Error(`Failed to get Cursor config: ${error.message}`);
    }
  }

  /**
   * Updates Cursor CLI configuration
   * @param configUpdates - Configuration updates
   * @returns Updated config
   */
  async updateCursorConfig(configUpdates: Record<string, any>): Promise<{
    success: boolean;
    config: any;
    message: string;
  }> {
    try {
      const configPath = getCursorConfigPath();

      // Read existing config or create default
      let config = {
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
        config = JSON.parse(existing);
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
    } catch (error: any) {
      throw new Error(`Failed to update Cursor config: ${error.message}`);
    }
  }

  /**
   * Gets Cursor MCP configuration
   * @returns MCP config
   */
  async getMcpConfig(): Promise<{
    success: boolean;
    servers: any[];
    path?: string;
    isDefault?: boolean;
  }> {
    try {
      const mcpPath = getCursorMcpPath();

      try {
        const mcpContent = await fs.readFile(mcpPath, 'utf8');
        const mcpConfig = JSON.parse(mcpContent);

        // Convert to UI-friendly format
        const servers: any[] = [];
        if (mcpConfig.mcpServers && typeof mcpConfig.mcpServers === 'object') {
          for (const [name, config] of Object.entries(mcpConfig.mcpServers)) {
            const server: any = {
              id: name,
              name: name,
              type: 'stdio',
              scope: 'cursor',
              config: {},
              raw: config,
            };

            const configObj = config as any;
            // Determine transport type and extract config
            if (configObj.command) {
              server.type = 'stdio';
              server.config.command = configObj.command;
              server.config.args = configObj.args || [];
              server.config.env = configObj.env || {};
            } else if (configObj.url) {
              server.type = configObj.transport || 'http';
              server.config.url = configObj.url;
              server.config.headers = configObj.headers || {};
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
    } catch (error: any) {
      throw new Error(`Failed to get Cursor MCP config: ${error.message}`);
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
  async resumeSession(_sessionId: string, _options: ResumeSessionOptions = {}): Promise<Session> {
    throw new Error('Cursor sessions cannot be resumed - they are static SQLite databases');
  }
}

export default CursorProvider;
