import { authenticatedFetch } from '../utils/api';

/**
 * Utility class for MCP server testing and tool discovery operations
 * Handles server connectivity testing and tool/resource discovery
 */
class McpServerTester {
  /**
   * Test MCP server connectivity and functionality
   * @param {string} serverId - Server ID to test
   * @param {string} scope - Server scope (default: 'user')
   * @returns {Promise<Object>} Test result object
   */
  static async testServer(serverId, scope = 'user') {
    try {
      const response = await authenticatedFetch(`/api/mcp/servers/${serverId}/test?scope=${scope}`, {
        method: 'POST'
      });

      if (response.ok) {
        const data = await response.json();
        return data.testResult;
      } else {
        const error = await response.json();
        throw new Error(error.error || 'Failed to test server');
      }
    } catch (error) {
      console.error('Error testing MCP server:', error);
      throw error;
    }
  }

  /**
   * Discover tools, resources, and prompts available on an MCP server
   * @param {string} serverId - Server ID to discover tools for
   * @param {string} scope - Server scope (default: 'user')
   * @returns {Promise<Object>} Tools discovery result
   */
  static async discoverTools(serverId, scope = 'user') {
    try {
      const response = await authenticatedFetch(`/api/mcp/servers/${serverId}/tools?scope=${scope}`, {
        method: 'POST'
      });

      if (response.ok) {
        const data = await response.json();
        return data.toolsResult;
      } else {
        const error = await response.json();
        throw new Error(error.error || 'Failed to discover tools');
      }
    } catch (error) {
      console.error('Error discovering MCP tools:', error);
      throw error;
    }
  }

  /**
   * Get default test result structure for failed tests
   * @param {string} message - Error message
   * @returns {Object} Default test result structure
   */
  static getDefaultTestResult(message) {
    return {
      success: false,
      message,
      details: []
    };
  }

  /**
   * Get default tools result structure for failed discoveries
   * @returns {Object} Default tools result structure
   */
  static getDefaultToolsResult() {
    return {
      success: false,
      tools: [],
      resources: [],
      prompts: []
    };
  }
}

export default McpServerTester;