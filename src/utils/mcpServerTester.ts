import { authenticatedFetch } from '../utils/api';

/**
 * Test result interface
 */
export interface TestResult {
  success: boolean;
  message: string;
  details: any[];
}

/**
 * Tools discovery result interface
 */
export interface ToolsResult {
  success: boolean;
  tools: any[];
  resources: any[];
  prompts: any[];
}

/**
 * Utility class for MCP server testing and tool discovery operations
 * Handles server connectivity testing and tool/resource discovery
 */
class McpServerTester {
  /**
   * Test MCP server connectivity and functionality
   * @param serverId - Server ID to test
   * @param scope - Server scope (default: 'user')
   * @returns Test result object
   */
  static async testServer(serverId: string, scope: string = 'user'): Promise<TestResult> {
    try {
      const response = await authenticatedFetch(
        `/api/mcp/servers/${serverId}/test?scope=${scope}`,
        {
          method: 'POST',
        }
      );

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
   * @param serverId - Server ID to discover tools for
   * @param scope - Server scope (default: 'user')
   * @returns Tools discovery result
   */
  static async discoverTools(serverId: string, scope: string = 'user'): Promise<ToolsResult> {
    try {
      const response = await authenticatedFetch(
        `/api/mcp/servers/${serverId}/tools?scope=${scope}`,
        {
          method: 'POST',
        }
      );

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
   * @param message - Error message
   * @returns Default test result structure
   */
  static getDefaultTestResult(message: string): TestResult {
    return {
      success: false,
      message,
      details: [],
    };
  }

  /**
   * Get default tools result structure for failed discoveries
   * @returns Default tools result structure
   */
  static getDefaultToolsResult(): ToolsResult {
    return {
      success: false,
      tools: [],
      resources: [],
      prompts: [],
    };
  }
}

export default McpServerTester;
