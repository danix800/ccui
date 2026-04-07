import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as express from 'express';

import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();

// Type definitions
interface ServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  transport?: 'stdio' | 'http' | 'sse';
}

interface ConfigServer {
  id: string;
  name: string;
  type: 'stdio' | 'http' | 'sse';
  scope: 'user' | 'local';
  projectPath?: string;
  config: {
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
  };
  raw: ServerConfig;
}

interface ClaudeConfig {
  mcpServers?: Record<string, ServerConfig>;
  projects?: Record<string, { mcpServers?: Record<string, ServerConfig> }>;
}

// GET /api/mcp/config/read - Read MCP servers directly from Claude config files
router.get('/config/read', async (req: Request, res: Response) => {
  try {
    log.info('reading MCP servers from Claude config files');

    const homeDir = os.homedir();
    const configPaths = [
      path.join(homeDir, '.claude.json'),
      path.join(homeDir, '.claude', 'settings.json'),
    ];

    let configData: ClaudeConfig | null = null;
    let configPath: string | null = null;

    // Try to read from either config file
    for (const filepath of configPaths) {
      try {
        const fileContent = await fs.readFile(filepath, 'utf8');
        configData = JSON.parse(fileContent);
        configPath = filepath;
        log.info('found Claude config', { filepath });
        break;
      } catch (_error) {
        // File doesn't exist or is not valid JSON, try next
        log.debug('config not found or invalid', { filepath });
      }
    }

    if (!configData) {
      return res.json({
        success: false,
        message: 'No Claude configuration file found',
        servers: [],
      });
    }

    // Extract MCP servers from the config
    const servers: ConfigServer[] = [];

    // Check for user-scoped MCP servers (at root level)
    if (
      configData.mcpServers &&
      typeof configData.mcpServers === 'object' &&
      Object.keys(configData.mcpServers).length > 0
    ) {
      log.debug('found user-scoped MCP servers', { names: Object.keys(configData.mcpServers) });
      for (const [name, config] of Object.entries(configData.mcpServers)) {
        const server: ConfigServer = {
          id: name,
          name: name,
          type: 'stdio', // Default type
          scope: 'user', // User scope - available across all projects
          config: {},
          raw: config, // Include raw config for full details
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

    // Check for local-scoped MCP servers (project-specific)
    const currentProjectPath = process.cwd();

    // Check under 'projects' key
    if (configData.projects && configData.projects[currentProjectPath]) {
      const projectConfig = configData.projects[currentProjectPath];
      if (
        projectConfig.mcpServers &&
        typeof projectConfig.mcpServers === 'object' &&
        Object.keys(projectConfig.mcpServers).length > 0
      ) {
        log.debug('found local-scoped MCP servers', {
          projectPath: currentProjectPath,
          names: Object.keys(projectConfig.mcpServers),
        });
        for (const [name, config] of Object.entries(projectConfig.mcpServers)) {
          const server: ConfigServer = {
            id: `local:${name}`, // Prefix with scope for uniqueness
            name: name, // Keep original name
            type: 'stdio', // Default type
            scope: 'local', // Local scope - only for this project
            projectPath: currentProjectPath,
            config: {},
            raw: config, // Include raw config for full details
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
    }

    log.info('MCP servers found in config', { count: servers.length });

    res.json({
      success: true,
      configPath: configPath,
      servers: servers,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('failed to read Claude config', { err: error });
    res.status(500).json({
      error: 'Failed to read Claude configuration',
      details: message,
    });
  }
});

export default router;
