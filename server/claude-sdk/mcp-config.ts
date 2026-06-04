/**
 * MCP (Model Context Protocol) configuration loading and management
 */

import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

import { createLogger } from '@server/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger(import.meta.url);

// Type definitions
export interface MCPServerConfig {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface MCPServers {
  [serverName: string]: MCPServerConfig;
}

export type ClaudeProjectConfig = {
  mcpServers?: MCPServers;
} & UnknownRecord;

export interface ClaudeConfig {
  mcpServers?: MCPServers;
  claudeProjects?: Record<string, ClaudeProjectConfig>;
}

export interface ProjectMCPConfig {
  mcpServers?: MCPServers;
}

/**
 * Checks if MCP servers include browser-related MCPs
 */
function hasBrowserMCP(mcpServers: MCPServers | null): boolean {
  if (!mcpServers) return false;
  return Object.keys(mcpServers).some(
    (name) =>
      name.toLowerCase().includes('playwright') ||
      name.toLowerCase().includes('browser') ||
      name.toLowerCase().includes('puppeteer')
  );
}

/**
 * Gets the claude-code-ui MCP server configuration for auto-injection
 * This enables all sessions to have report_to_master capability
 */
async function getClaudeCodeUIMcpConfig(): Promise<MCPServerConfig | null> {
  try {
    // Get the project root (where this server is running from)
    const projectRoot = process.cwd();
    const mcpServerPath = path.join(projectRoot, 'mcp-server', 'server.py');
    const venvPythonPath = path.join(projectRoot, 'mcp-server', '.venv', 'bin', 'python');

    // Check if MCP server exists
    try {
      await fs.access(mcpServerPath);
      await fs.access(venvPythonPath);
    } catch {
      log.debug('claude-code-ui MCP server not found, skipping auto-injection');
      return null;
    }

    // Get the backend URL from environment (set by server/index.ts at startup)
    // or fall back to .claude-code-ui/dev-server.json for external callers.
    let backendUrl = process.env.CLAUDE_CODE_UI_URL;

    if (!backendUrl) {
      // Try to read from .claude-code-ui/dev-server.json
      const devServerPath = path.join(projectRoot, '.claude-code-ui', 'dev-server.json');
      try {
        const devServerContent = await fs.readFile(devServerPath, 'utf8');
        const devServerConfig = JSON.parse(devServerContent);
        if (devServerConfig.server && devServerConfig.server.port) {
          backendUrl = `http://localhost:${devServerConfig.server.port}`;
        }
      } catch {
        // Default to common port
        backendUrl = 'http://localhost:3001';
      }
      log.warn(`CLAUDE_CODE_UI_URL not in env, resolved from fallback: ${backendUrl}`);
    }

    log.info(`claude-code-ui MCP: ${mcpServerPath}, backend: ${backendUrl}`);

    return {
      command: venvPythonPath,
      args: [mcpServerPath],
      env: {
        CLAUDE_CODE_UI_URL: backendUrl || '',
      },
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Error getting claude-code-ui MCP config:', { err: new Error(message) });
    return null;
  }
}

/**
 * Loads MCP server configurations from multiple sources:
 * 1. Auto-injected claude-code-ui MCP (for cross-session coordination)
 * 2. ~/.claude.json global config
 * 3. ~/.claude.json project-specific config
 * 4. Project-level .mcp.json (highest priority)
 */
async function loadMcpConfig(cwd?: string): Promise<MCPServers | null> {
  try {
    let mcpServers: MCPServers = {};

    // 0. Auto-inject claude-code-ui MCP for cross-session coordination
    // This gives all sessions the report_to_master tool without manual config
    const claudeCodeUiMcp = await getClaudeCodeUIMcpConfig();
    if (claudeCodeUiMcp) {
      mcpServers['claude-code-ui'] = claudeCodeUiMcp;
      log.info('Added claude-code-ui MCP for cross-session coordination');
    }

    // 1. Load from ~/.claude.json (global and project-specific)
    const claudeConfigPath = path.join(os.homedir(), '.claude.json');
    try {
      await fs.access(claudeConfigPath);
      const configContent = await fs.readFile(claudeConfigPath, 'utf8');
      const claudeConfig: ClaudeConfig = JSON.parse(configContent);

      // Add global MCP servers
      if (claudeConfig.mcpServers && typeof claudeConfig.mcpServers === 'object') {
        mcpServers = { ...mcpServers, ...claudeConfig.mcpServers };
        log.info(
          `Loaded ${Object.keys(claudeConfig.mcpServers).length} global MCP servers from ~/.claude.json`
        );
      }

      // Add project-specific from claudeProjects
      if (claudeConfig.claudeProjects && cwd) {
        const projectConfig = claudeConfig.claudeProjects[cwd];
        if (
          projectConfig &&
          projectConfig.mcpServers &&
          typeof projectConfig.mcpServers === 'object'
        ) {
          mcpServers = { ...mcpServers, ...projectConfig.mcpServers };
          log.info(
            `Loaded ${Object.keys(projectConfig.mcpServers).length} project-specific MCP servers from ~/.claude.json`
          );
        }
      }
    } catch (_error: unknown) {
      const code = (_error as NodeJS.ErrnoException).code;
      const message = _error instanceof Error ? _error.message : String(_error);
      if (code !== 'ENOENT') {
        log.error('Failed to parse ~/.claude.json:', { err: new Error(message) });
      }
    }

    // 2. Load from project-level .mcp.json — ADDS entries, but must NOT
    //    override the auto-injected `claude-code-ui` MCP. A stale
    //    CLAUDE_CODE_UI_URL on disk (written by an aux process on the wrong
    //    PORT) would otherwise clobber the live URL from process.env and the
    //    next MCP child respawn would dial a dead port.
    if (cwd) {
      const projectMcpPath = path.join(cwd, '.mcp.json');
      try {
        await fs.access(projectMcpPath);
        const projectMcpContent = await fs.readFile(projectMcpPath, 'utf8');
        const projectMcpConfig: ProjectMCPConfig = JSON.parse(projectMcpContent);

        if (projectMcpConfig.mcpServers && typeof projectMcpConfig.mcpServers === 'object') {
          // Spread project entries FIRST so already-accumulated entries
          // (auto-injected + global) win for conflicting keys.
          mcpServers = { ...projectMcpConfig.mcpServers, ...mcpServers };
          log.info(
            `Loaded ${Object.keys(projectMcpConfig.mcpServers).length} MCP servers from ${projectMcpPath} (additive; auto-injected entries preserved)`
          );
        }
      } catch (_parseError: unknown) {
        const code = (_parseError as NodeJS.ErrnoException).code;
        const message = _parseError instanceof Error ? _parseError.message : String(_parseError);
        if (code !== 'ENOENT') {
          log.error(`Failed to parse ${projectMcpPath}:`, { err: new Error(message) });
        }
      }
    }

    // Return null if no servers found
    if (Object.keys(mcpServers).length === 0) {
      log.debug('No MCP servers configured');
      return null;
    }

    log.info(
      `Total MCP servers loaded: ${Object.keys(mcpServers).length} - ${Object.keys(mcpServers).join(', ')}`
    );
    return mcpServers;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Error loading MCP config:', { err: new Error(message) });
    return null;
  }
}

export { hasBrowserMCP, getClaudeCodeUIMcpConfig, loadMcpConfig };
