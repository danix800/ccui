import { authenticatedFetch } from '../utils/api';

/**
 * Service for MCP Server CRUD operations
 * Handles all API calls for managing MCP servers
 */
class McpServerAPI {
  /**
   * Fetch MCP servers from multiple sources with fallback strategy
   * @returns {Promise<Array>} Array of MCP server objects
   */
  static async fetchServers() {
    try {
      // Try to read directly from config files for complete details
      const configResponse = await authenticatedFetch('/api/mcp/config/read');

      if (configResponse.ok) {
        const configData = await configResponse.json();
        if (configData.success && configData.servers) {
          return configData.servers;
        }
      }

      // Fallback to Claude CLI
      const cliResponse = await authenticatedFetch('/api/mcp/cli/list');

      if (cliResponse.ok) {
        const cliData = await cliResponse.json();
        if (cliData.success && cliData.servers) {
          // Convert CLI format to our format
          const servers = cliData.servers.map(server => ({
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
              timeout: 30000
            },
            created: new Date().toISOString(),
            updated: new Date().toISOString()
          }));
          return servers;
        }
      }

      // Final fallback to direct config reading
      const response = await authenticatedFetch('/api/mcp/servers?scope=user');

      if (response.ok) {
        const data = await response.json();
        return data.servers || [];
      } else {
        console.error('Failed to fetch MCP servers');
        return [];
      }
    } catch (error) {
      console.error('Error fetching MCP servers:', error);
      return [];
    }
  }

  /**
   * Save MCP server (create or update)
   * @param {Object} serverData - Server configuration data
   * @param {Object|null} editingServer - Existing server being edited (null for new)
   * @returns {Promise<boolean>} Success status
   */
  static async saveServer(serverData, editingServer = null) {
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
          env: serverData.config?.env || {}
        })
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to save server via Claude CLI');
        }
      } else {
        const error = await response.json();
        throw new Error(error.error || 'Failed to save server');
      }
    } catch (error) {
      console.error('Error saving MCP server:', error);
      throw error;
    }
  }

  /**
   * Save MCP server from JSON configuration
   * @param {string} name - Server name
   * @param {string} jsonConfig - JSON configuration string
   * @param {string} scope - Server scope
   * @param {string} projectPath - Project path
   * @returns {Promise<boolean>} Success status
   */
  static async saveServerFromJson(name, jsonConfig, scope, projectPath) {
    try {
      const response = await authenticatedFetch('/api/mcp/cli/add-json', {
        method: 'POST',
        body: JSON.stringify({
          name,
          jsonConfig,
          scope,
          projectPath
        })
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to add server via JSON');
        }
      } else {
        const error = await response.json();
        throw new Error(error.error || 'Failed to add server');
      }
    } catch (error) {
      console.error('Error saving MCP server from JSON:', error);
      throw error;
    }
  }

  /**
   * Delete MCP server
   * @param {string} serverId - Server ID to delete
   * @param {string} scope - Server scope (default: 'user')
   * @returns {Promise<boolean>} Success status
   */
  static async deleteServer(serverId, scope = 'user') {
    try {
      // Use Claude CLI to remove the server with proper scope
      const response = await authenticatedFetch(`/api/mcp/cli/remove/${serverId}?scope=${scope}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          return true;
        } else {
          throw new Error(result.error || 'Failed to delete server via Claude CLI');
        }
      } else {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete server');
      }
    } catch (error) {
      console.error('Error deleting MCP server:', error);
      throw error;
    }
  }
}

export default McpServerAPI;