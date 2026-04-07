import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { createLogger } from '@server/utils/logger';
import { CURSOR_MODELS } from '@shared/modelConstants';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

interface CursorModel {
  modelId: string;
  displayName: string;
}

interface CursorPermissions {
  allow: string[];
  deny: string[];
}

interface CursorConfig {
  version: number;
  model?: CursorModel;
  permissions?: CursorPermissions;
  editor?: {
    vimMode: boolean;
  };
  hasChangedDefaultModel?: boolean;
  privacyCache?: {
    ghostMode: boolean;
    privacyMode: number;
    updatedAt: number;
  };
}

interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  transport?: string;
  headers?: Record<string, string>;
}

interface McpConfig {
  mcpServers: Record<string, McpServerConfig>;
}

interface McpServer {
  id: string;
  name: string;
  type: string;
  scope: string;
  config: {
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
  };
  raw: McpServerConfig;
}

/**
 * GET /api/cursor/config - Read Cursor CLI configuration
 */
export async function getConfig(req: Request, res: Response): Promise<void> {
  try {
    const configPath = path.join(os.homedir(), '.cursor', 'cli-config.json');

    try {
      const configContent = await fs.readFile(configPath, 'utf8');
      const config = JSON.parse(configContent) as CursorConfig;

      res.json({
        success: true,
        config: config,
        path: configPath,
      });
    } catch (error) {
      // Config doesn't exist or is invalid
      log.debug('Cursor config not found or invalid', { err: (error as Error).message });

      // Return default config
      res.json({
        success: true,
        config: {
          version: 1,
          model: {
            modelId: CURSOR_MODELS.DEFAULT,
            displayName: 'GPT-5',
          },
          permissions: {
            allow: [],
            deny: [],
          },
        },
        isDefault: true,
      });
    }
  } catch (error) {
    log.error('Error reading Cursor config:', { err: error });
    res.status(500).json({
      error: 'Failed to read Cursor configuration',
      details: (error as Error).message,
    });
  }
}

/**
 * POST /api/cursor/config - Update Cursor CLI configuration
 */
export async function updateConfig(req: Request, res: Response): Promise<void> {
  try {
    const { permissions, model }: { permissions?: CursorPermissions; model?: CursorModel } =
      req.body;
    const configPath = path.join(os.homedir(), '.cursor', 'cli-config.json');

    // Read existing config or create default
    let config: CursorConfig = {
      version: 1,
      editor: {
        vimMode: false,
      },
      hasChangedDefaultModel: false,
      privacyCache: {
        ghostMode: false,
        privacyMode: 3,
        updatedAt: Date.now(),
      },
    };

    try {
      const existing = await fs.readFile(configPath, 'utf8');
      config = JSON.parse(existing) as CursorConfig;
    } catch (_error) {
      // Config doesn't exist, use defaults
      log.debug('Creating new Cursor config');
    }

    // Update permissions if provided
    if (permissions) {
      config.permissions = {
        allow: permissions.allow || [],
        deny: permissions.deny || [],
      };
    }

    // Update model if provided
    if (model) {
      config.model = model;
      config.hasChangedDefaultModel = true;
    }

    // Ensure directory exists
    const configDir = path.dirname(configPath);
    await fs.mkdir(configDir, { recursive: true });

    // Write updated config
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    res.json({
      success: true,
      config: config,
      message: 'Cursor configuration updated successfully',
    });
  } catch (error) {
    log.error('Error updating Cursor config:', { err: error });
    res.status(500).json({
      error: 'Failed to update Cursor configuration',
      details: (error as Error).message,
    });
  }
}

/**
 * GET /api/cursor/mcp - Read Cursor MCP servers configuration
 */
export async function getMcpConfig(req: Request, res: Response): Promise<void> {
  try {
    const mcpPath = path.join(os.homedir(), '.cursor', 'mcp.json');

    try {
      const mcpContent = await fs.readFile(mcpPath, 'utf8');
      const mcpConfig = JSON.parse(mcpContent) as McpConfig;

      // Convert to UI-friendly format
      const servers: McpServer[] = [];
      if (mcpConfig.mcpServers && typeof mcpConfig.mcpServers === 'object') {
        for (const [name, config] of Object.entries(mcpConfig.mcpServers)) {
          const server: McpServer = {
            id: name,
            name: name,
            type: 'stdio',
            scope: 'cursor',
            config: {},
            raw: config,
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

      res.json({
        success: true,
        servers: servers,
        path: mcpPath,
      });
    } catch (error) {
      // MCP config doesn't exist
      log.debug('Cursor MCP config not found', { err: (error as Error).message });
      res.json({
        success: true,
        servers: [],
        isDefault: true,
      });
    }
  } catch (error) {
    log.error('Error reading Cursor MCP config:', { err: error });
    res.status(500).json({
      error: 'Failed to read Cursor MCP configuration',
      details: (error as Error).message,
    });
  }
}

/**
 * POST /api/cursor/mcp/add - Add MCP server to Cursor configuration
 */
export async function addMcpServer(req: Request, res: Response): Promise<void> {
  try {
    const {
      name,
      type = 'stdio',
      command,
      args = [],
      url,
      headers = {},
      env = {},
    }: {
      name: string;
      type?: string;
      command?: string;
      args?: string[];
      url?: string;
      headers?: Record<string, string>;
      env?: Record<string, string>;
    } = req.body;
    const mcpPath = path.join(os.homedir(), '.cursor', 'mcp.json');

    log.info(`Adding MCP server to Cursor config: ${name}`);

    // Read existing config or create new
    let mcpConfig: McpConfig = { mcpServers: {} };

    try {
      const existing = await fs.readFile(mcpPath, 'utf8');
      mcpConfig = JSON.parse(existing) as McpConfig;
      if (!mcpConfig.mcpServers) {
        mcpConfig.mcpServers = {};
      }
    } catch (_error) {
      log.debug('Creating new Cursor MCP config');
    }

    // Build server config based on type
    let serverConfig: McpServerConfig = {};

    if (type === 'stdio') {
      serverConfig = {
        command: command,
        args: args,
        env: env,
      };
    } else if (type === 'http' || type === 'sse') {
      serverConfig = {
        url: url,
        transport: type,
        headers: headers,
      };
    }

    // Add server to config
    mcpConfig.mcpServers[name] = serverConfig;

    // Ensure directory exists
    const mcpDir = path.dirname(mcpPath);
    await fs.mkdir(mcpDir, { recursive: true });

    // Write updated config
    await fs.writeFile(mcpPath, JSON.stringify(mcpConfig, null, 2));

    res.json({
      success: true,
      message: `MCP server "${name}" added to Cursor configuration`,
      config: mcpConfig,
    });
  } catch (error) {
    log.error('Error adding MCP server to Cursor:', { err: error });
    res.status(500).json({
      error: 'Failed to add MCP server',
      details: (error as Error).message,
    });
  }
}

/**
 * DELETE /api/cursor/mcp/:name - Remove MCP server from Cursor configuration
 */
export async function removeMcpServer(req: Request, res: Response): Promise<void> {
  try {
    const { name } = req.params;
    const mcpPath = path.join(os.homedir(), '.cursor', 'mcp.json');

    log.info(`Removing MCP server from Cursor config: ${name}`);

    // Read existing config
    let mcpConfig: McpConfig = { mcpServers: {} };

    try {
      const existing = await fs.readFile(mcpPath, 'utf8');
      mcpConfig = JSON.parse(existing) as McpConfig;
    } catch (_error) {
      res.status(404).json({
        error: 'Cursor MCP configuration not found',
      });
      return;
    }

    // Check if server exists
    if (!mcpConfig.mcpServers || !mcpConfig.mcpServers[name]) {
      res.status(404).json({
        error: `MCP server "${name}" not found in Cursor configuration`,
      });
      return;
    }

    // Remove server from config
    delete mcpConfig.mcpServers[name];

    // Write updated config
    await fs.writeFile(mcpPath, JSON.stringify(mcpConfig, null, 2));

    res.json({
      success: true,
      message: `MCP server "${name}" removed from Cursor configuration`,
      config: mcpConfig,
    });
  } catch (error) {
    log.error('Error removing MCP server from Cursor:', { err: error });
    res.status(500).json({
      error: 'Failed to remove MCP server',
      details: (error as Error).message,
    });
  }
}

/**
 * POST /api/cursor/mcp/add-json - Add MCP server using JSON format
 */
export async function addMcpServerJson(req: Request, res: Response): Promise<void> {
  try {
    const { name, jsonConfig }: { name: string; jsonConfig: string | object } = req.body;
    const mcpPath = path.join(os.homedir(), '.cursor', 'mcp.json');

    log.info(`Adding MCP server to Cursor config via JSON: ${name}`);

    // Validate and parse JSON config
    let parsedConfig: McpServerConfig;
    try {
      parsedConfig =
        typeof jsonConfig === 'string'
          ? (JSON.parse(jsonConfig) as McpServerConfig)
          : (jsonConfig as McpServerConfig);
    } catch (parseError) {
      res.status(400).json({
        error: 'Invalid JSON configuration',
        details: (parseError as Error).message,
      });
      return;
    }

    // Read existing config or create new
    let mcpConfig: McpConfig = { mcpServers: {} };

    try {
      const existing = await fs.readFile(mcpPath, 'utf8');
      mcpConfig = JSON.parse(existing) as McpConfig;
      if (!mcpConfig.mcpServers) {
        mcpConfig.mcpServers = {};
      }
    } catch (_error) {
      log.debug('Creating new Cursor MCP config');
    }

    // Add server to config
    mcpConfig.mcpServers[name] = parsedConfig;

    // Ensure directory exists
    const mcpDir = path.dirname(mcpPath);
    await fs.mkdir(mcpDir, { recursive: true });

    // Write updated config
    await fs.writeFile(mcpPath, JSON.stringify(mcpConfig, null, 2));

    res.json({
      success: true,
      message: `MCP server "${name}" added to Cursor configuration via JSON`,
      config: mcpConfig,
    });
  } catch (error) {
    log.error('Error adding MCP server to Cursor via JSON:', { err: error });
    res.status(500).json({
      error: 'Failed to add MCP server',
      details: (error as Error).message,
    });
  }
}
