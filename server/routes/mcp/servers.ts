import * as express from 'express';

import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { ChildProcess, SpawnOptions } from 'child_process';
import type { Request, Response } from 'express';

const router = express.Router();

function isUnknownRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

// Type definitions
interface McpServer {
  name: string;
  type: 'stdio' | 'http' | 'sse';
  status: 'connected' | 'failed' | 'active' | 'unknown';
  description: string;
}

interface ParsedServerDetails {
  raw_output: string;
  name?: string;
  type?: string;
  command?: string;
  url?: string;
  parse_error?: string;
}

interface AddServerRequest {
  name: string;
  type?: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  scope?: 'user' | 'local';
  projectPath?: string;
}

interface AddServerJsonRequest {
  name: string;
  jsonConfig: object | string;
  scope?: 'user' | 'local';
  projectPath?: string;
}

// Helper functions to parse Claude CLI output
function parseClaudeListOutput(output: string): McpServer[] {
  const servers: McpServer[] = [];
  const lines = output.split('\n').filter((line) => line.trim());

  for (const line of lines) {
    // Skip the header line
    if (line.includes('Checking MCP server health')) continue;

    // Parse lines like "test: test test - ✗ Failed to connect"
    // or "server-name: command or description - ✓ Connected"
    if (line.includes(':')) {
      const colonIndex = line.indexOf(':');
      const name = line.substring(0, colonIndex).trim();

      // Skip empty names
      if (!name) continue;

      // Extract the rest after the name
      const rest = line.substring(colonIndex + 1).trim();

      // Try to extract description and status
      let description: string = rest;
      let status: 'connected' | 'failed' | 'active' | 'unknown' = 'unknown';
      let type: 'stdio' | 'http' | 'sse' = 'stdio'; // default type

      // Check for status indicators
      if (rest.includes('✓') || rest.includes('✗')) {
        const statusMatch = rest.match(/(.*?)\s*-\s*([✓✗].*)$/);
        if (statusMatch) {
          description = statusMatch[1].trim();
          status = statusMatch[2].includes('✓') ? 'connected' : 'failed';
        }
      }

      // Try to determine type from description
      if (description.startsWith('http://') || description.startsWith('https://')) {
        type = 'http';
      }

      servers.push({
        name,
        type,
        status: status || 'active',
        description,
      });
    }
  }

  console.log('🔍 Parsed Claude CLI servers:', servers);
  return servers;
}

function parseClaudeGetOutput(output: string): ParsedServerDetails {
  // Parse the output from 'claude mcp get <name>' command
  // This is a simple parser - might need adjustment based on actual output format
  try {
    // Try to extract JSON if present
    const jsonMatch = output.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }

    // Otherwise, parse as text
    const server: ParsedServerDetails = { raw_output: output };
    const lines = output.split('\n');

    for (const line of lines) {
      if (line.includes('Name:')) {
        server.name = line.split(':')[1]?.trim();
      } else if (line.includes('Type:')) {
        server.type = line.split(':')[1]?.trim();
      } else if (line.includes('Command:')) {
        server.command = line.split(':')[1]?.trim();
      } else if (line.includes('URL:')) {
        server.url = line.split(':')[1]?.trim();
      }
    }

    return server;
  } catch (error: unknown) {
    return { raw_output: output, parse_error: getErrorMessage(error) };
  }
}

// GET /api/mcp/cli/list - List MCP servers using Claude CLI
router.get('/cli/list', async (req: Request, res: Response) => {
  try {
    console.log('📋 Listing MCP servers using Claude CLI');

    const { spawn } = await import('child_process');

    const process: ChildProcess = spawn('claude', ['mcp', 'list'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    process.stdout?.on('data', (data) => {
      stdout += data.toString();
    });

    process.stderr?.on('data', (data) => {
      stderr += data.toString();
    });

    process.on('close', (code) => {
      if (code === 0) {
        res.json({ success: true, output: stdout, servers: parseClaudeListOutput(stdout) });
      } else {
        console.error('Claude CLI error:', stderr);
        res.status(500).json({ error: 'Claude CLI command failed', details: stderr });
      }
    });

    process.on('error', (error) => {
      console.error('Error running Claude CLI:', error);
      res.status(500).json({ error: 'Failed to run Claude CLI', details: error.message });
    });
  } catch (error: unknown) {
    console.error('Error listing MCP servers via CLI:', getErrorMessage(error));
    res.status(500).json({ error: 'Failed to list MCP servers', details: getErrorMessage(error) });
  }
});

// POST /api/mcp/cli/add - Add MCP server using Claude CLI
router.post(
  '/cli/add',
  async (req: Request<UnknownRecord, UnknownRecord, AddServerRequest>, res: Response) => {
    try {
      const {
        name,
        type = 'stdio',
        command,
        args = [],
        url,
        headers = {},
        env = {},
        scope = 'user',
        projectPath,
      } = req.body;

      console.log(`➕ Adding MCP server using Claude CLI (${scope} scope):`, name);

      const { spawn } = await import('child_process');

      const cliArgs: string[] = ['mcp', 'add'];

      // Add scope flag
      cliArgs.push('--scope', scope);

      if (type === 'http') {
        cliArgs.push('--transport', 'http', name, url || '');
        // Add headers if provided
        Object.entries(headers).forEach(([key, value]) => {
          cliArgs.push('--header', `${key}: ${value}`);
        });
      } else if (type === 'sse') {
        cliArgs.push('--transport', 'sse', name, url || '');
        // Add headers if provided
        Object.entries(headers).forEach(([key, value]) => {
          cliArgs.push('--header', `${key}: ${value}`);
        });
      } else {
        // stdio (default): claude mcp add --scope user <name> <command> [args...]
        cliArgs.push(name);
        // Add environment variables
        Object.entries(env).forEach(([key, value]) => {
          cliArgs.push('-e', `${key}=${value}`);
        });
        cliArgs.push(command || '');
        if (args && args.length > 0) {
          cliArgs.push(...args);
        }
      }

      console.log('🔧 Running Claude CLI command:', 'claude', cliArgs.join(' '));

      // For local scope, we need to run the command in the project directory
      const spawnOptions: SpawnOptions = {
        stdio: ['pipe', 'pipe', 'pipe'],
      };

      if (scope === 'local' && projectPath) {
        spawnOptions.cwd = projectPath;
        console.log('📁 Running in project directory:', projectPath);
      }

      const process = spawn('claude', cliArgs, spawnOptions);

      let stdout = '';
      let stderr = '';

      process.stdout?.on('data', (data) => {
        stdout += data.toString();
      });

      process.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      process.on('close', (code) => {
        if (code === 0) {
          res.json({
            success: true,
            output: stdout,
            message: `MCP server "${name}" added successfully`,
          });
        } else {
          console.error('Claude CLI error:', stderr);
          res.status(400).json({ error: 'Claude CLI command failed', details: stderr });
        }
      });

      process.on('error', (error) => {
        console.error('Error running Claude CLI:', error);
        res.status(500).json({ error: 'Failed to run Claude CLI', details: error.message });
      });
    } catch (error: unknown) {
      console.error('Error adding MCP server via CLI:', getErrorMessage(error));
      res.status(500).json({ error: 'Failed to add MCP server', details: getErrorMessage(error) });
    }
  }
);

// POST /api/mcp/cli/add-json - Add MCP server using JSON format
router.post(
  '/cli/add-json',
  async (req: Request<UnknownRecord, UnknownRecord, AddServerJsonRequest>, res: Response) => {
    try {
      const { name, jsonConfig, scope = 'user', projectPath } = req.body;

      console.log('➕ Adding MCP server using JSON format:', name);

      // Validate and parse JSON config
      let parsedConfig: unknown;
      try {
        parsedConfig = typeof jsonConfig === 'string' ? JSON.parse(jsonConfig) : jsonConfig;
      } catch (parseError: unknown) {
        return res.status(400).json({
          error: 'Invalid JSON configuration',
          details: getErrorMessage(parseError),
        });
      }

      // Validate required fields
      if (!isUnknownRecord(parsedConfig) || typeof parsedConfig.type !== 'string') {
        return res.status(400).json({
          error: 'Invalid configuration',
          details: 'Missing required field: type',
        });
      }

      if (
        parsedConfig.type === 'stdio' &&
        !(typeof parsedConfig.command === 'string' && parsedConfig.command.length > 0)
      ) {
        return res.status(400).json({
          error: 'Invalid configuration',
          details: 'stdio type requires a command field',
        });
      }

      if (
        (parsedConfig.type === 'http' || parsedConfig.type === 'sse') &&
        !(typeof parsedConfig.url === 'string' && parsedConfig.url.length > 0)
      ) {
        return res.status(400).json({
          error: 'Invalid configuration',
          details: `${parsedConfig.type} type requires a url field`,
        });
      }

      const { spawn } = await import('child_process');

      // Build the command: claude mcp add-json --scope <scope> <name> '<json>'
      const cliArgs = ['mcp', 'add-json', '--scope', scope, name];

      // Add the JSON config as a properly formatted string
      const jsonString = JSON.stringify(parsedConfig);
      cliArgs.push(jsonString);

      console.log(
        '🔧 Running Claude CLI command:',
        'claude',
        cliArgs[0],
        cliArgs[1],
        cliArgs[2],
        cliArgs[3],
        cliArgs[4],
        jsonString
      );

      // For local scope, we need to run the command in the project directory
      const spawnOptions: SpawnOptions = {
        stdio: ['pipe', 'pipe', 'pipe'],
      };

      if (scope === 'local' && projectPath) {
        spawnOptions.cwd = projectPath;
        console.log('📁 Running in project directory:', projectPath);
      }

      const process = spawn('claude', cliArgs, spawnOptions);

      let stdout = '';
      let stderr = '';

      process.stdout?.on('data', (data) => {
        stdout += data.toString();
      });

      process.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      process.on('close', (code) => {
        if (code === 0) {
          res.json({
            success: true,
            output: stdout,
            message: `MCP server "${name}" added successfully via JSON`,
          });
        } else {
          console.error('Claude CLI error:', stderr);
          res.status(400).json({ error: 'Claude CLI command failed', details: stderr });
        }
      });

      process.on('error', (error) => {
        console.error('Error running Claude CLI:', error);
        res.status(500).json({ error: 'Failed to run Claude CLI', details: error.message });
      });
    } catch (error: unknown) {
      console.error('Error adding MCP server via JSON:', getErrorMessage(error));
      res.status(500).json({ error: 'Failed to add MCP server', details: getErrorMessage(error) });
    }
  }
);

// DELETE /api/mcp/cli/remove/:name - Remove MCP server using Claude CLI
router.delete('/cli/remove/:name', async (req: Request, res: Response) => {
  try {
    const { name } = req.params;
    const { scope } = req.query; // Get scope from query params

    // Handle the ID format (remove scope prefix if present)
    let actualName: string = name;
    let actualScope: string | undefined = scope as string;

    // If the name includes a scope prefix like "local:test", extract it
    if (name.includes(':')) {
      const [prefix, serverName] = name.split(':');
      actualName = serverName;
      actualScope = actualScope || prefix; // Use prefix as scope if not provided in query
    }

    console.log('🗑️ Removing MCP server using Claude CLI:', actualName, 'scope:', actualScope);

    const { spawn } = await import('child_process');

    // Build command args based on scope
    const cliArgs: string[] = ['mcp', 'remove'];

    // Add scope flag if it's local scope
    if (actualScope === 'local') {
      cliArgs.push('--scope', 'local');
    } else if (actualScope === 'user' || !actualScope) {
      // User scope is default, but we can be explicit
      cliArgs.push('--scope', 'user');
    }

    cliArgs.push(actualName);

    console.log('🔧 Running Claude CLI command:', 'claude', cliArgs.join(' '));

    const process = spawn('claude', cliArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    process.stdout?.on('data', (data) => {
      stdout += data.toString();
    });

    process.stderr?.on('data', (data) => {
      stderr += data.toString();
    });

    process.on('close', (code) => {
      if (code === 0) {
        res.json({
          success: true,
          output: stdout,
          message: `MCP server "${name}" removed successfully`,
        });
      } else {
        console.error('Claude CLI error:', stderr);
        res.status(400).json({ error: 'Claude CLI command failed', details: stderr });
      }
    });

    process.on('error', (error) => {
      console.error('Error running Claude CLI:', error);
      res.status(500).json({ error: 'Failed to run Claude CLI', details: error.message });
    });
  } catch (error: unknown) {
    console.error('Error removing MCP server via CLI:', getErrorMessage(error));
    res.status(500).json({ error: 'Failed to remove MCP server', details: getErrorMessage(error) });
  }
});

// GET /api/mcp/cli/get/:name - Get MCP server details using Claude CLI
router.get('/cli/get/:name', async (req: Request, res: Response) => {
  try {
    const { name } = req.params;

    console.log('📄 Getting MCP server details using Claude CLI:', name);

    const { spawn } = await import('child_process');

    const process = spawn('claude', ['mcp', 'get', name], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    process.stdout?.on('data', (data) => {
      stdout += data.toString();
    });

    process.stderr?.on('data', (data) => {
      stderr += data.toString();
    });

    process.on('close', (code) => {
      if (code === 0) {
        res.json({ success: true, output: stdout, server: parseClaudeGetOutput(stdout) });
      } else {
        console.error('Claude CLI error:', stderr);
        res.status(404).json({ error: 'Claude CLI command failed', details: stderr });
      }
    });

    process.on('error', (error) => {
      console.error('Error running Claude CLI:', error);
      res.status(500).json({ error: 'Failed to run Claude CLI', details: error.message });
    });
  } catch (error: unknown) {
    console.error('Error getting MCP server details via CLI:', getErrorMessage(error));
    res.status(500).json({
      error: 'Failed to get MCP server details',
      details: getErrorMessage(error),
    });
  }
});

export default router;
