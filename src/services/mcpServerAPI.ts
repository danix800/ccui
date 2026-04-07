import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger('mcpServerAPI');

/**
 * MCP Server configuration interface
 */
interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
}

/**
 * MCP Server data interface
 */
interface McpServer {
  id: string;
  name: string;
  type: string;
  scope: string;
  config: McpServerConfig;
  created: string;
  updated: string;
  projectPath?: string;
}

/**
 * Server data for creation/updates
 */
interface McpServerData {
  name: string;
  type: string;
  scope: string;
  projectPath?: string;
  config?: McpServerConfig;
}

/**
 * API response wrapper
 */
type ApiResponse<T = never> = {
  success: boolean;
  error?: string;
  servers?: T;
} & UnknownRecord;

/**
 * CLI server format (from Claude CLI)
 */
interface CliServer {
  name: string;
  type: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

/**
 * Service for MCP Server CRUD operations
 * Handles all API calls for managing MCP servers
 */
class McpServerAPI {
  /**
   * Fetch MCP servers from multiple sources with fallback strategy
   * @returns Array of MCP server objects
   */
  static async fetchServers(): Promise<McpServer[]> {
    try {
      // Try to read directly from config files for complete details
      const configResponse = await authenticatedFetch('/api/mcp/config/read');

      if (configResponse.ok) {
        const configData: ApiResponse<McpServer[]> = await configResponse.json();
        if (configData.success && configData.servers) {
          return configData.servers;
        }
      }

      // Fallback to Claude CLI
      const cliResponse = await authenticatedFetch('/api/mcp/cli/list');

      if (cliResponse.ok) {
        const cliData: ApiResponse<CliServer[]> = await cliResponse.json();
        if (cliData.success && cliData.servers) {
          // Convert CLI format to our format
          const servers: McpServer[] = cliData.servers.map((server: CliServer) => ({
            id: server.name,
            name: server.name,
            type: server.type,
            scope: 'user',
            config: {
              command: server.command || '',
              args: server.args || [],
              env: server.env || {},
              url: server.url || '',
              headers: server.headers || {},
              timeout: 30000,
            },
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
          }));
          return servers;
        }
      }

      // Final fallback to direct config reading
      const response = await authenticatedFetch('/api/mcp/servers?scope=user');

      if (response.ok) {
        const data: ApiResponse<McpServer[]> = await response.json();
        return data.servers || [];
      } else {
        log.error('failed to fetch MCP servers');
        return [];
      }
    } catch (error) {
      log.error('error fetching MCP servers', { err: error });
      return [];
    }
  }

  /**
   * Save MCP server (create or update)
   * @param serverData - Server configuration data
   * @param editingServer - Existing server being edited (null for new)
   * @returns Success status
   */
  static async saveServer(
    serverData: McpServerData,
    editingServer: McpServer | null = null
  ): Promise<boolean> {
    try {
      if (editingServer) {
        // For editing, remove old server and add new one
        await this.deleteServer(editingServer.id, 'user');
      }

      // Use Claude CLI to add the server
      const response = await authenticatedFetch('/api/mcp/cli/add', {
        method: 'POST',
        body: JSON.stringify({
          name: serverData.name,
          type: serverData.type,
          scope: serverData.scope,
          projectPath: serverData.projectPath,
          command: serverData.config?.command,
          args: serverData.config?.args || [],
          url: serverData.config?.url,
          headers: serverData.config?.headers || {},
          env: serverData.config?.env || {},
        }),
      });

      if (response.ok) {
        const result: ApiResponse = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to save server via Claude CLI');
        }
      } else {
        const error: ApiResponse = await response.json();
        throw new Error(error.error || 'Failed to save server');
      }
    } catch (error) {
      log.error('error saving MCP server', { err: error });
      throw error;
    }
  }

  /**
   * Save MCP server from JSON configuration
   * @param name - Server name
   * @param jsonConfig - JSON configuration string
   * @param scope - Server scope
   * @param projectPath - Project path
   * @returns Success status
   */
  static async saveServerFromJson(
    name: string,
    jsonConfig: string,
    scope: string,
    projectPath: string
  ): Promise<boolean> {
    try {
      const response = await authenticatedFetch('/api/mcp/cli/add-json', {
        method: 'POST',
        body: JSON.stringify({
          name,
          jsonConfig,
          scope,
          projectPath,
        }),
      });

      if (response.ok) {
        const result: ApiResponse = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to add server via JSON');
        }
      } else {
        const error: ApiResponse = await response.json();
        throw new Error(error.error || 'Failed to add server');
      }
    } catch (error) {
      log.error('error saving MCP server from JSON', { err: error });
      throw error;
    }
  }

  /**
   * Delete MCP server
   * @param serverId - Server ID to delete
   * @param scope - Server scope (default: 'user')
   * @returns Success status
   */
  static async deleteServer(serverId: string, scope: string = 'user'): Promise<boolean> {
    try {
      // Use Claude CLI to remove the server with proper scope
      const response = await authenticatedFetch(`/api/mcp/cli/remove/${serverId}?scope=${scope}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        const result: ApiResponse = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to delete server via Claude CLI');
        }
      } else {
        const error: ApiResponse = await response.json();
        throw new Error(error.error || 'Failed to delete server');
      }
    } catch (error) {
      log.error('error deleting MCP server', { err: error });
      throw error;
    }
  }
}

export default McpServerAPI;
export type { McpServer, McpServerData, McpServerConfig };
