/**
 * Cursor Provider
 *
 * Provider implementation for Cursor IDE sessions.
 * Cursor stores sessions in SQLite databases (~/.cursor/chats/).
 * This provider is read-only - sessions are created through Cursor IDE.
 *
 * @module providers/cursor
 */

import BaseProvider from '../base-provider.js';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import crypto from 'crypto';
import {
  calculateCwdId,
  getCursorChatsPath,
  getCursorConfigDir,
  getCursorConfigPath,
  getCursorMcpPath,
  parseHexJson,
  normalizeTimestamp
} from '../../routes/cursor/utils.js';

/**
 * Cursor provider implementation
 */
class CursorProvider extends BaseProvider {
  constructor(config = {}) {
    super(config);
    this.name = 'cursor';
  }

  /**
   * Gets the capabilities supported by Cursor provider
   * @returns {Object} Provider capabilities
   */
  getCapabilities() {
    return {
      streaming: false,       // No streaming - read-only access
      permissions: false,     // No permission workflow
      mcpTools: false,        // MCP config managed separately
      persistentQueries: false,
      configuration: true,    // Has MCP and other configs
      readOnly: true          // Sessions are read-only (created via Cursor IDE)
    };
  }

  /**
   * Creates a new session - not supported for Cursor
   */
  async createSession(projectPath, options = {}) {
    throw new Error('CursorProvider.createSession: Cursor sessions must be created through Cursor IDE');
  }

  /**
   * Gets a specific session by ID
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (required for Cursor)
   * @returns {Promise<Session|null>} Session data or null if not found
   */
  async getSession(sessionId, options = {}) {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.getSession: projectPath is required');
      }

      const cwdId = calculateCwdId(projectPath);
      const storeDbPath = path.join(getCursorChatsPath(projectPath), sessionId, 'store.db');

      // Check if session exists
      try {
        await fs.access(storeDbPath);
      } catch (error) {
        return null; // Session not found
      }

      // Open SQLite database
      const db = await open({
        filename: storeDbPath,
        driver: sqlite3.Database,
        mode: sqlite3.OPEN_READONLY
      });

      // Get session metadata
      const metaRows = await db.all(`SELECT key, value FROM meta`);

      let sessionData = {
        id: sessionId,
        projectPath: projectPath,
        status: 'completed', // Cursor sessions are static
        createdAt: null,
        summary: 'Untitled Session',
        messageCount: 0,
        metadata: {}
      };

      // Parse meta table entries
      for (const row of metaRows) {
        if (row.value) {
          try {
            const parsed = parseHexJson(row.value);
            sessionData.metadata[row.key] = parsed;

            if (row.key === 'agent' && typeof parsed === 'object') {
              sessionData.summary = parsed.name || sessionData.summary;
              sessionData.createdAt = normalizeTimestamp(parsed.createdAt);
              sessionData.metadata.mode = parsed.mode;
              sessionData.metadata.agentId = parsed.agentId;
            }
          } catch (e) {
            sessionData.metadata[row.key] = row.value.toString();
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
      if (!sessionData.createdAt) {
        try {
          const stat = await fs.stat(storeDbPath);
          sessionData.createdAt = new Date(stat.mtimeMs).toISOString();
        } catch {
          sessionData.createdAt = new Date().toISOString();
        }
      }

      sessionData.lastActivity = sessionData.createdAt;

      await db.close();

      return sessionData;
    } catch (error) {
      console.error(`CursorProvider.getSession error for ${sessionId}:`, error);
      throw new Error(`Failed to get Cursor session: ${error.message}`);
    }
  }

  /**
   * Lists all sessions for a project
   * @param {string} projectPath - Path to the project directory
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of sessions to return
   * @param {number} [options.offset] - Number of sessions to skip
   * @returns {Promise<Session[]>} Array of sessions
   */
  async listSessions(projectPath, options = {}) {
    try {
      const cwdId = calculateCwdId(projectPath);
      const cursorChatsPath = getCursorChatsPath(projectPath);

      // Check if the directory exists
      try {
        await fs.access(cursorChatsPath);
      } catch (error) {
        return []; // No sessions for this project
      }

      // List all session directories
      const sessionDirs = await fs.readdir(cursorChatsPath);
      const sessions = [];

      for (const sessionId of sessionDirs) {
        try {
          const session = await this.getSession(sessionId, { projectPath });
          if (session) {
            sessions.push(session);
          }
        } catch (error) {
          console.log(`Could not read session ${sessionId}:`, error.message);
          // Continue processing other sessions
        }
      }

      // Sort sessions by creation date (newest first)
      sessions.sort((a, b) => {
        if (!a.createdAt) return 1;
        if (!b.createdAt) return -1;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });

      // Apply pagination
      const { limit, offset = 0 } = options;
      if (limit !== undefined) {
        return sessions.slice(offset, offset + limit);
      }

      return sessions.slice(offset);
    } catch (error) {
      console.error('CursorProvider.listSessions error:', error);
      throw new Error(`Failed to list Cursor sessions: ${error.message}`);
    }
  }

  /**
   * Deletes a session by removing its SQLite database
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (required for Cursor)
   * @returns {Promise<boolean>} True if deleted successfully
   */
  async deleteSession(sessionId, options = {}) {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.deleteSession: projectPath is required');
      }

      const sessionPath = path.join(getCursorChatsPath(projectPath), sessionId);

      // Check if session exists
      try {
        await fs.access(sessionPath);
      } catch (error) {
        return false; // Session doesn't exist
      }

      // Remove the entire session directory
      await fs.rm(sessionPath, { recursive: true, force: true });
      return true;
    } catch (error) {
      console.error('CursorProvider.deleteSession error:', error);
      throw new Error(`Failed to delete Cursor session: ${error.message}`);
    }
  }

  /**
   * Sends a message - not supported for read-only Cursor sessions
   */
  async sendMessage(sessionId, message, options = {}) {
    throw new Error('CursorProvider.sendMessage: Cursor sessions are read-only');
  }

  /**
   * Gets messages from a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of messages to return
   * @param {number} [options.offset] - Number of messages to skip
   * @param {string} [options.projectPath] - Project path (required for Cursor)
   * @returns {Promise<{messages: Message[], total: number, hasMore: boolean}>} Messages with pagination info
   */
  async getMessages(sessionId, options = {}) {
    try {
      const { projectPath, limit, offset = 0 } = options;
      if (!projectPath) {
        throw new Error('CursorProvider.getMessages: projectPath is required');
      }

      const storeDbPath = path.join(getCursorChatsPath(projectPath), sessionId, 'store.db');

      // Open SQLite database
      const db = await open({
        filename: storeDbPath,
        driver: sqlite3.Database,
        mode: sqlite3.OPEN_READONLY
      });

      // Get all blobs to build the DAG structure (reusing existing logic)
      const allBlobs = await db.all(`SELECT rowid, id, data FROM blobs`);

      // Build the DAG structure from parent-child relationships
      const blobMap = new Map();
      const parentRefs = new Map();
      const childRefs = new Map();
      const jsonBlobs = [];

      for (const blob of allBlobs) {
        blobMap.set(blob.id, blob);

        // Check if this is a JSON blob (actual message) or protobuf (DAG structure)
        if (blob.data && blob.data[0] === 0x7B) { // Starts with '{' - JSON blob
          try {
            const parsed = JSON.parse(blob.data.toString('utf8'));
            jsonBlobs.push({ ...blob, parsed });
          } catch (e) {
            console.log('Failed to parse JSON blob:', blob.rowid);
          }
        } else if (blob.data) { // Protobuf blob - extract parent references
          const parents = [];
          let i = 0;

          // Scan for parent references (0x0A 0x20 followed by 32-byte hash)
          while (i < blob.data.length - 33) {
            if (blob.data[i] === 0x0A && blob.data[i+1] === 0x20) {
              const parentHash = blob.data.slice(i+2, i+34).toString('hex');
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
      const sorted = [];

      function visit(nodeId) {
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
        if (blob.data && blob.data[0] !== 0x7B) { // Protobuf blob
          for (const jsonBlob of jsonBlobs) {
            try {
              const jsonIdBytes = Buffer.from(jsonBlob.id, 'hex');
              if (blob.data.includes(jsonIdBytes)) {
                if (!messageOrder.has(jsonBlob.id)) {
                  messageOrder.set(jsonBlob.id, orderIndex++);
                }
              }
            } catch (e) {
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
      const allMessages = [];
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
              id: blob.id,
              type: role || 'unknown',
              timestamp: new Date(), // Cursor doesn't store timestamps per message
              message: parsed,
              sequence: allMessages.length + 1
            });
          }
        } catch (e) {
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
        hasMore
      };
    } catch (error) {
      console.error('CursorProvider.getMessages error:', error);
      throw new Error(`Failed to get Cursor messages: ${error.message}`);
    }
  }

  /**
   * Checks if Cursor is available by checking if ~/.cursor directory exists
   * @returns {Promise<boolean>} True if Cursor directory exists
   */
  async isAvailable() {
    try {
      await fs.access(getCursorConfigDir());
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Gets the status of a session (always 'completed' for Cursor)
   * @param {string} sessionId - Session identifier
   * @returns {Promise<SessionStatus>} Always returns 'completed'
   */
  async getStatus(sessionId) {
    return 'completed';
  }

  // Cursor-specific configuration methods

  /**
   * Gets Cursor CLI configuration
   * @returns {Promise<Object>} Cursor config
   */
  async getCursorConfig() {
    try {
      const configPath = getCursorConfigPath();

      try {
        const configContent = await fs.readFile(configPath, 'utf8');
        const config = JSON.parse(configContent);
        return {
          success: true,
          config: config,
          path: configPath
        };
      } catch (error) {
        // Return default config if file doesn't exist
        return {
          success: true,
          config: {
            version: 1,
            model: {
              modelId: "gpt-4",
              displayName: "GPT-4"
            },
            permissions: {
              allow: [],
              deny: []
            }
          },
          isDefault: true
        };
      }
    } catch (error) {
      throw new Error(`Failed to get Cursor config: ${error.message}`);
    }
  }

  /**
   * Updates Cursor CLI configuration
   * @param {Object} configUpdates - Configuration updates
   * @returns {Promise<Object>} Updated config
   */
  async updateCursorConfig(configUpdates) {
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
          updatedAt: Date.now()
        }
      };

      try {
        const existing = await fs.readFile(configPath, 'utf8');
        config = JSON.parse(existing);
      } catch (error) {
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
        message: 'Cursor configuration updated successfully'
      };
    } catch (error) {
      throw new Error(`Failed to update Cursor config: ${error.message}`);
    }
  }

  /**
   * Gets Cursor MCP configuration
   * @returns {Promise<Object>} MCP config
   */
  async getMcpConfig() {
    try {
      const mcpPath = getCursorMcpPath();

      try {
        const mcpContent = await fs.readFile(mcpPath, 'utf8');
        const mcpConfig = JSON.parse(mcpContent);

        // Convert to UI-friendly format
        const servers = [];
        if (mcpConfig.mcpServers && typeof mcpConfig.mcpServers === 'object') {
          for (const [name, config] of Object.entries(mcpConfig.mcpServers)) {
            const server = {
              id: name,
              name: name,
              type: 'stdio',
              scope: 'cursor',
              config: {},
              raw: config
            };

            // Determine transport type and extract config
            if (config.command) {
              server.type = 'stdio';
              server.config.command = config.command;
              server.config.args = config.args || [];
              server.config.env = config.env || {};
            } else if (config.url) {
              server.type = config.transport || 'http';
              server.config.url = config.url;
              server.config.headers = config.headers || {};
            }

            servers.push(server);
          }
        }

        return {
          success: true,
          servers: servers,
          path: mcpPath
        };
      } catch (error) {
        return {
          success: true,
          servers: [],
          isDefault: true
        };
      }
    } catch (error) {
      throw new Error(`Failed to get Cursor MCP config: ${error.message}`);
    }
  }
}

export default CursorProvider;
