import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import TOML from '@iarna/toml';
import express from 'express';

import { getCodexSessions, getCodexSessionMessages, deleteCodexSession } from '../projects.js';
import { CodexOutputParser } from '../services/codexOutputParser.js';
import { CodexCLIWrapper } from '../utils/codexCLIWrapper.js';

import type { Request, Response } from 'express';

const router = express.Router();

interface CodexConfig {
  model?: string;
  mcp_servers?: Record<string, any>;
  approval_mode?: string;
}

interface SessionsQueryParams {
  projectPath: string;
}

interface MessagesQueryParams {
  limit?: string;
  offset?: string;
}

interface AddMcpServerRequestBody {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  [key: string]: any;
}

interface McpServer {
  id: string;
  name: string;
  type: string;
  scope: string;
  config: {
    command: string;
    args: string[];
    env: Record<string, string>;
  };
  raw: McpServerConfig;
}

type CliResponder = (status: number, payload: any) => void;

function createCliResponder(res: Response): CliResponder {
  let responded = false;
  return (status: number, payload: any): void => {
    if (responded || res.headersSent) {
      return;
    }
    responded = true;
    res.status(status).json(payload);
  };
}

router.get('/config', async (req: Request, res: Response): Promise<void> => {
  try {
    const configPath = path.join(os.homedir(), '.codex', 'config.toml');
    const content = await fs.readFile(configPath, 'utf8');
    const config: CodexConfig = TOML.parse(content);

    res.json({
      success: true,
      config: {
        model: config.model || null,
        mcpServers: config.mcp_servers || {},
        approvalMode: config.approval_mode || 'suggest',
      },
    });
  } catch (error: any) {
    if (error.code === 'ENOENT') {
      res.json({
        success: true,
        config: {
          model: null,
          mcpServers: {},
          approvalMode: 'suggest',
        },
      });
    } else {
      console.error('Error reading Codex config:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }
});

router.get(
  '/sessions',
  async (
    req: Request<
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
      SessionsQueryParams
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { projectPath } = req.query;

      if (!projectPath) {
        res.status(400).json({ success: false, error: 'projectPath query parameter required' });
        return;
      }

      const sessions = await getCodexSessions(projectPath);
      res.json({ success: true, sessions });
    } catch (error: any) {
      console.error('Error fetching Codex sessions:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

router.get(
  '/sessions/:sessionId/messages',
  async (
    req: Request<
      { sessionId: string },
      Record<string, unknown>,
      Record<string, unknown>,
      MessagesQueryParams
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const { limit, offset } = req.query;

      const result = await getCodexSessionMessages(
        sessionId,
        limit ? parseInt(limit, 10) : null,
        offset ? parseInt(offset, 10) : 0
      );

      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error('Error fetching Codex session messages:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

router.delete(
  '/sessions/:sessionId',
  async (req: Request<{ sessionId: string }>, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      await deleteCodexSession(sessionId);
      res.json({ success: true });
    } catch (error: any) {
      console.error(`Error deleting Codex session ${req.params.sessionId}:`, error);
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

// MCP Server Management Routes

router.get('/mcp/cli/list', async (req: Request, res: Response): Promise<void> => {
  try {
    const respond = createCliResponder(res);
    CodexCLIWrapper.listMcpServers(respond, CodexOutputParser.parseListOutput);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to list MCP servers', details: error.message });
  }
});

router.post(
  '/mcp/cli/add',
  async (
    req: Request<Record<string, unknown>, Record<string, unknown>, AddMcpServerRequestBody>,
    res: Response
  ): Promise<void> => {
    try {
      const { name, command, args = [], env = {} } = req.body;

      if (!name || !command) {
        res.status(400).json({ error: 'name and command are required' });
        return;
      }

      const respond = createCliResponder(res);
      CodexCLIWrapper.addMcpServer(name, command, args, env, respond);
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to add MCP server', details: error.message });
    }
  }
);

router.delete(
  '/mcp/cli/remove/:name',
  async (req: Request<{ name: string }>, res: Response): Promise<void> => {
    try {
      const { name } = req.params;
      const respond = createCliResponder(res);
      CodexCLIWrapper.removeMcpServer(name, respond);
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to remove MCP server', details: error.message });
    }
  }
);

router.get(
  '/mcp/cli/get/:name',
  async (req: Request<{ name: string }>, res: Response): Promise<void> => {
    try {
      const { name } = req.params;
      const respond = createCliResponder(res);
      CodexCLIWrapper.getMcpServer(name, respond, CodexOutputParser.parseGetOutput);
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to get MCP server details', details: error.message });
    }
  }
);

router.get('/mcp/config/read', async (req: Request, res: Response): Promise<void> => {
  try {
    const configPath = path.join(os.homedir(), '.codex', 'config.toml');

    let configData: CodexConfig | null = null;

    try {
      const fileContent = await fs.readFile(configPath, 'utf8');
      configData = TOML.parse(fileContent);
    } catch (_error) {
      // Config file doesn't exist
    }

    if (!configData) {
      res.json({ success: true, configPath, servers: [] });
      return;
    }

    const servers: McpServer[] = [];

    if (configData.mcp_servers && typeof configData.mcp_servers === 'object') {
      for (const [name, config] of Object.entries(configData.mcp_servers)) {
        servers.push({
          id: name,
          name: name,
          type: 'stdio',
          scope: 'user',
          config: {
            command: config.command || '',
            args: config.args || [],
            env: config.env || {},
          },
          raw: config,
        });
      }
    }

    res.json({ success: true, configPath, servers });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to read Codex configuration', details: error.message });
  }
});

export default router;
