import { authenticatedFetch } from '../utils/api';

import type { UnknownRecord } from '../types/unknown-record';

/**
 * Test result interface
 */
export interface TestResult {
  success: boolean;
  message: string;
  details: Array<string | UnknownRecord>;
}

export interface McpTool {
  name: string;
}

/**
 * Tools discovery result interface
 */
export interface ToolsResult {
  success: boolean;
  tools: McpTool[];
  resources: UnknownRecord[];
  prompts: UnknownRecord[];
}

/**
 * Utility class for MCP server testing and tool discovery operations
 * Handles server connectivity testing and tool/resource discovery
 */
class McpServerTester {
  static isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null;
  }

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
        const data: unknown = await response.json();
        if (McpServerTester.isRecord(data) && 'testResult' in data) {
          return data.testResult as TestResult;
        }
        return McpServerTester.getDefaultTestResult('Invalid test server response');
      } else {
        const errorBody: unknown = await response.json();
        const message =
          McpServerTester.isRecord(errorBody) && typeof errorBody.error === 'string'
            ? errorBody.error
            : 'Failed to test server';
        throw new Error(message);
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
        const data: unknown = await response.json();
        if (McpServerTester.isRecord(data) && 'toolsResult' in data) {
          return data.toolsResult as ToolsResult;
        }
        return McpServerTester.getDefaultToolsResult();
      } else {
        const errorBody: unknown = await response.json();
        const message =
          McpServerTester.isRecord(errorBody) && typeof errorBody.error === 'string'
            ? errorBody.error
            : 'Failed to discover tools';
        throw new Error(message);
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
