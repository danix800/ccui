import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import TOML from '@iarna/toml';
import express from 'express';

import { getCodexSessions, getCodexSessionMessages, deleteCodexSession } from '@server/projects';
import appSessionService from '@server/services/app-session-service';
import { CodexOutputParser } from '@server/services/codexOutputParser';
import { CodexCLIWrapper } from '@server/utils/codexCLIWrapper';
import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { CodexProviderSessionMetaDto } from '@shared/models/api/provider-sessions';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

interface CodexConfig {
  model?: string;
  mcp_servers?: UnknownRecord;
  approval_mode?: string;
}

function parseCodexConfig(value: unknown): CodexConfig {
  if (!isRecord(value)) return {};

  const model = value.model;
  const mcpServers = value.mcp_servers;
  const approvalMode = value.approval_mode;

  return {
    model: typeof model === 'string' ? model : undefined,
    mcp_servers: isRecord(mcpServers) ? mcpServers : undefined,
    approval_mode: typeof approvalMode === 'string' ? approvalMode : undefined,
  };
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
  raw: UnknownRecord;
}

type CliResponder = (status: number, payload: unknown) => void;

function createCliResponder(res: Response): CliResponder {
  let responded = false;
  return (status: number, payload: unknown): void => {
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
    const parsed: unknown = TOML.parse(content);
    const config = parseCodexConfig(parsed);

    res.json({
      success: true,
      config: {
        model: config.model || null,
        mcpServers: config.mcp_servers || {},
        approvalMode: config.approval_mode || 'suggest',
      },
    });
  } catch (error: unknown) {
    if (getErrorCode(error) === 'ENOENT') {
      res.json({
        success: true,
        config: {
          model: null,
          mcpServers: {},
          approvalMode: 'suggest',
        },
      });
    } else {
      log.error('Error reading Codex config', { err: error });
      res.status(500).json({ success: false, error: getErrorMessage(error) });
    }
  }
});

router.get(
  '/sessions',
  async (
    req: Request<Record<string, never>, unknown, unknown, SessionsQueryParams>,
    res: Response
  ): Promise<void> => {
    try {
      const { projectPath } = req.query;

      if (!projectPath) {
        res.status(400).json({ success: false, error: 'projectPath query parameter required' });
        return;
      }

      const sessions = await getCodexSessions(projectPath);
      const dtoSessions: CodexProviderSessionMetaDto[] = sessions.map((session) => ({
        ...session,
        lastActivity: session.lastActivity.toISOString(),
      }));
      res.json({ success: true, sessions: dtoSessions });
    } catch (error: unknown) {
      log.error('Error fetching Codex sessions', { err: error });
      res.status(500).json({ success: false, error: getErrorMessage(error) });
    }
  }
);

router.get(
  '/sessions/:sessionId/messages',
  async (
    req: Request<{ sessionId: string }, unknown, unknown, MessagesQueryParams>,
    res: Response
  ): Promise<void> => {
    try {
      const { sessionId } = req.params;
      const { limit, offset } = req.query;

      let effectiveSessionId = sessionId;
      if (sessionId.startsWith('app-')) {
        const appSession = await appSessionService.getAppSessionById(sessionId);
        if (appSession?.provider_session_id) {
          effectiveSessionId = appSession.provider_session_id;
        }
      }

      const result = await getCodexSessionMessages(
        effectiveSessionId,
        limit ? parseInt(limit, 10) : null,
        offset ? parseInt(offset, 10) : 0
      );

      res.json({ success: true, ...result });
    } catch (error: unknown) {
      log.error('Error fetching Codex session messages', { err: error });
      res.status(500).json({ success: false, error: getErrorMessage(error) });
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
    } catch (error: unknown) {
      log.error(`Error deleting Codex session ${req.params.sessionId}`, { err: error });
      res.status(500).json({ success: false, error: getErrorMessage(error) });
    }
  }
);

// MCP Server Management Routes

router.get('/mcp/cli/list', async (req: Request, res: Response): Promise<void> => {
  try {
    const respond = createCliResponder(res);
    CodexCLIWrapper.listMcpServers(respond, CodexOutputParser.parseListOutput);
  } catch (error: unknown) {
    res.status(500).json({ error: 'Failed to list MCP servers', details: getErrorMessage(error) });
  }
});

router.post(
  '/mcp/cli/add',
  async (
    req: Request<Record<string, never>, unknown, AddMcpServerRequestBody>,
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
    } catch (error: unknown) {
      res.status(500).json({ error: 'Failed to add MCP server', details: getErrorMessage(error) });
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
    } catch (error: unknown) {
      res
        .status(500)
        .json({ error: 'Failed to remove MCP server', details: getErrorMessage(error) });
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
    } catch (error: unknown) {
      res
        .status(500)
        .json({ error: 'Failed to get MCP server details', details: getErrorMessage(error) });
    }
  }
);

router.get('/mcp/config/read', async (req: Request, res: Response): Promise<void> => {
  try {
    const configPath = path.join(os.homedir(), '.codex', 'config.toml');

    let configData: CodexConfig = {};

    try {
      const fileContent = await fs.readFile(configPath, 'utf8');
      const parsed: unknown = TOML.parse(fileContent);
      configData = parseCodexConfig(parsed);
    } catch (_error) {
      // Config file doesn't exist
    }

    if (Object.keys(configData).length === 0) {
      res.json({ success: true, configPath, servers: [] });
      return;
    }

    const servers: McpServer[] = [];

    if (configData.mcp_servers && typeof configData.mcp_servers === 'object') {
      for (const [name, config] of Object.entries(configData.mcp_servers)) {
        const configObj: UnknownRecord = isRecord(config) ? config : {};
        const command = typeof configObj.command === 'string' ? configObj.command : '';
        const args = Array.isArray(configObj.args)
          ? configObj.args.filter((arg): arg is string => typeof arg === 'string')
          : [];
        const env: Record<string, string> = {};
        if (isRecord(configObj.env)) {
          for (const [key, value] of Object.entries(configObj.env)) {
            if (typeof value === 'string') {
              env[key] = value;
            }
          }
        }

        servers.push({
          id: name,
          name: name,
          type: 'stdio',
          scope: 'user',
          config: {
            command,
            args,
            env,
          },
          raw: configObj,
        });
      }
    }

    res.json({ success: true, configPath, servers });
  } catch (error: unknown) {
    res
      .status(500)
      .json({ error: 'Failed to read Codex configuration', details: getErrorMessage(error) });
  }
});

export default router;
