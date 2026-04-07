/**
 * OpenCode MCP configuration bridge
 *
 * Converts Claude Code UI MCP server configs (.mcp.json format) to
 * OpenCode's native config format (opencode.json) so that opencode
 * sessions can use project-level custom MCP servers.
 *
 * Claude format:  { mcpServers: { name: { command, args, env } } }
 * OpenCode format: { mcp: { name: { type: "local", command: [...], environment: {...} } } }
 */

import { promises as fs } from 'fs';
import * as path from 'path';

import { loadMcpConfig } from '@server/claude-sdk/mcp-config';
import { createLogger } from '@server/utils/logger';

import type { MCPServers } from '@server/claude-sdk/mcp-config';

const log = createLogger(import.meta.url);

interface OpencodeMcpLocal {
  type: 'local';
  command: string[];
  environment?: Record<string, string>;
  enabled?: boolean;
}

interface OpencodeConfig {
  mcp?: Record<string, OpencodeMcpLocal>;
}

/**
 * Convert Claude MCP server configs to OpenCode format.
 *
 * Claude format per server: { command: string, args: string[], env?: Record<string, string> }
 * OpenCode format per server: { type: "local", command: string[], environment?: Record<string, string> }
 */
function convertToOpencodeFormat(mcpServers: MCPServers): Record<string, OpencodeMcpLocal> {
  const result: Record<string, OpencodeMcpLocal> = {};

  for (const [name, config] of Object.entries(mcpServers)) {
    const commandArray = [config.command, ...config.args];
    const entry: OpencodeMcpLocal = {
      type: 'local',
      command: commandArray,
      enabled: true,
    };

    if (config.env && Object.keys(config.env).length > 0) {
      entry.environment = config.env;
    }

    result[name] = entry;
  }

  return result;
}

/**
 * Write an opencode.json config file in the given directory with MCP servers
 * loaded from the project's Claude MCP config sources.
 *
 * If an opencode.json already exists, its `mcp` section is merged (our servers
 * take precedence for same-name entries). Other config keys are preserved.
 *
 * Returns the number of MCP servers written, or 0 if none were configured.
 */
export async function writeOpencodeMcpConfig(workingDirectory: string): Promise<number> {
  const mcpServers = await loadMcpConfig(workingDirectory);
  if (!mcpServers || Object.keys(mcpServers).length === 0) {
    return 0;
  }

  const opencodeMcp = convertToOpencodeFormat(mcpServers);
  const configPath = path.join(workingDirectory, 'opencode.json');

  // Load existing config if present, to preserve non-MCP settings
  let existingConfig: OpencodeConfig = {};
  try {
    const existing = await fs.readFile(configPath, 'utf8');
    existingConfig = JSON.parse(existing) as OpencodeConfig;
  } catch {
    // No existing config or parse error — start fresh
  }

  const merged: OpencodeConfig = {
    ...existingConfig,
    mcp: {
      ...(existingConfig.mcp ?? {}),
      ...opencodeMcp,
    },
  };

  await fs.writeFile(configPath, JSON.stringify(merged, null, 2), 'utf8');
  log.info(`Wrote ${Object.keys(opencodeMcp).length} MCP servers to ${configPath}`);

  return Object.keys(opencodeMcp).length;
}
