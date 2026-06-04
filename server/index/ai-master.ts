/**
 * AI Master Module
 *
 * AI Master workspace setup, permission hooks, and configuration.
 */

import { promises as fsPromises } from 'fs';
import http from 'http';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import { AI_MASTER_WORKSPACE } from '@server/index/config';
import { updateProjectConfig } from '@server/projects/config';
import { createLogger } from '@server/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// AI Master template paths
const AI_MASTER_CLAUDE_MD_PATH = path.join(__dirname, '..', 'templates', 'ai-master-claude.md');
const AI_MASTER_AGENT_MD_PATH = path.join(__dirname, '..', 'templates', 'ai-master-agent.md');

// Load AI Master instruction content
let AI_MASTER_CLAUDE_MD = '';
let AI_MASTER_AGENT_MD = '';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/**
 * Probe `http://localhost:${port}/health` with a 1s timeout. Any HTTP response
 * (2xx/3xx/4xx/5xx) counts as "the backend is listening on this port"; only
 * connection errors (ECONNREFUSED, etc.) and timeouts mean "unreachable".
 *
 * Used to gate writes to the shared `.mcp.json` so an aux process bound to a
 * different PORT can't poison the file with a port the main backend isn't on.
 */
async function checkPortReachable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (reachable: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(reachable);
    };

    const req = http.get({ hostname: '127.0.0.1', port, path: '/health', timeout: 1000 }, (res) => {
      // Any HTTP status from the local server means something is listening.
      res.resume(); // drain so the socket can close
      finish(true);
    });
    req.on('timeout', () => {
      req.destroy();
      finish(false);
    });
    req.on('error', () => {
      finish(false);
    });
  });
}

interface MCPConfig {
  mcpServers: Record<
    string,
    {
      command: string;
      args: string[];
      env: Record<string, string>;
    }
  >;
}

interface HookSettings {
  hooks?: {
    PermissionRequest?: Array<{
      matcher: string;
      hooks: Array<{
        type: string;
        command: string;
        timeout: number;
      }>;
    }>;
  };
}

/**
 * Load AI Master CLAUDE.md + AGENT.md templates
 */
export async function loadAIMasterTemplate(): Promise<string> {
  try {
    [AI_MASTER_CLAUDE_MD, AI_MASTER_AGENT_MD] = await Promise.all([
      fsPromises.readFile(AI_MASTER_CLAUDE_MD_PATH, 'utf8'),
      fsPromises.readFile(AI_MASTER_AGENT_MD_PATH, 'utf8'),
    ]);
  } catch (_error) {
    log.error('Failed to read AI Master template:', { err: _error });
    // Fallback to a minimal version if template files are missing
    AI_MASTER_CLAUDE_MD = `# AI Master - Agent Entry

This file is kept as a compatibility entry point for tools or agents that auto-load \`CLAUDE.md\`.

@AGENT.md
`;
    AI_MASTER_AGENT_MD = `# AI Master

You are **AI Master**, the orchestration layer for Claude Code UI.
Please check template files at:
- ${AI_MASTER_CLAUDE_MD_PATH}
- ${AI_MASTER_AGENT_MD_PATH}
`;
  }
  return AI_MASTER_CLAUDE_MD;
}

/**
 * Ensure AI Master workspace directory exists and initialize config
 */
export async function ensureAIMasterWorkspace(_PORT: number): Promise<string | null> {
  const PORT = _PORT;
  try {
    await fsPromises.mkdir(AI_MASTER_WORKSPACE, { recursive: true });

    // Register AI Master in project config so the backend can filter it
    // from the regular projects list. Uses the resolved path from config.ts.
    const aiMasterProjectName = pathToProjectName(AI_MASTER_WORKSPACE);
    await updateProjectConfig((cfg) => {
      cfg[aiMasterProjectName] = {
        ...cfg[aiMasterProjectName],
        originalPath: AI_MASTER_WORKSPACE,
        isAIMaster: true,
      };
      return cfg;
    });
    log.info('AI Master registered in project config', { path: AI_MASTER_WORKSPACE });

    // Create test-sessions directory for testing purposes
    const testSessionsDir = path.join(path.dirname(AI_MASTER_WORKSPACE), 'test-sessions');
    await fsPromises.mkdir(testSessionsDir, { recursive: true });

    // Create CLAUDE.md in test-sessions to explain its purpose
    const testSessionsClaudeMd = path.join(testSessionsDir, 'CLAUDE.md');
    const testSessionsClaudeMdContent = `# Test Sessions Directory

This directory is dedicated for test sessions created by AI Master.

## Purpose

- All test sessions for Claude Code UI should be created here
- Keeps test sessions separate from the main project
- This directory is gitignored

## Usage

When AI Master creates test sessions, it should use this directory as the project path.
`;
    await fsPromises.writeFile(testSessionsClaudeMd, testSessionsClaudeMdContent, 'utf8');

    // Load the template if not already loaded
    if (!AI_MASTER_CLAUDE_MD) {
      await loadAIMasterTemplate();
    }

    // Always overwrite CLAUDE.md + AGENT.md to ensure latest configuration
    const claudeMdPath = path.join(AI_MASTER_WORKSPACE, 'CLAUDE.md');
    const agentMdPath = path.join(AI_MASTER_WORKSPACE, 'AGENT.md');
    await fsPromises.writeFile(claudeMdPath, AI_MASTER_CLAUDE_MD, 'utf8');
    await fsPromises.writeFile(agentMdPath, AI_MASTER_AGENT_MD, 'utf8');
    log.info('AI Master CLAUDE.md updated');
    log.info('AI Master AGENT.md updated');

    // Always overwrite .mcp.json to ensure correct paths and ports
    const mcpJsonPath = path.join(AI_MASTER_WORKSPACE, '.mcp.json');
    // Get the installation directory (where server/index.js is located)
    const installDir = path.resolve(__dirname, '../..');
    const mcpServerPath = path.join(installDir, 'mcp-server', 'server.py');
    const venvPython = path.join(installDir, 'mcp-server', '.venv', 'bin', 'python');

    // Determine which Python to use
    let pythonPath = venvPython;
    try {
      await fsPromises.access(venvPython);
    } catch {
      // Fallback to system python3
      pythonPath = 'python3';
    }

    const mcpConfig: MCPConfig = {
      mcpServers: {
        'claude-code-ui': {
          command: pythonPath,
          args: [mcpServerPath],
          env: {
            CLAUDE_CODE_UI_URL: `http://localhost:${PORT}`,
            AI_MASTER_WORKSPACE: AI_MASTER_WORKSPACE,
          },
        },
      },
    };

    // Defensive: only write .mcp.json if the PORT we're about to embed is
    // actually serving /health. Any aux process (worktree backend on a
    // different PORT, ad-hoc test script) starting in main repo cwd would
    // otherwise poison the shared file with a port the main backend isn't on,
    // and the next MCP child respawn would ECONNREFUSED.
    const portReachable = await checkPortReachable(PORT);
    if (!portReachable) {
      log.warn(
        `AI Master .mcp.json NOT updated: backend not reachable on port ${PORT}. ` +
          `Likely an aux/test process — refusing to poison shared config.`
      );
    } else {
      await fsPromises.writeFile(mcpJsonPath, JSON.stringify(mcpConfig, null, 2), 'utf8');
      log.info('AI Master .mcp.json updated');
    }

    log.info(`AI Master workspace ready: ${AI_MASTER_WORKSPACE}`);
    return AI_MASTER_WORKSPACE;
  } catch (error: unknown) {
    log.warn(`Failed to create AI Master workspace: ${getErrorMessage(error)}`);
    return null;
  }
}

/**
 * Setup permission hook for a project to enable AI Master permission management
 */
export async function setupPermissionHook(_projectPath: string): Promise<boolean> {
  const projectPath = _projectPath;
  try {
    const claudeDir = path.join(projectPath, '.claude');
    await fsPromises.mkdir(claudeDir, { recursive: true });

    // Path to the hook script
    const hookScriptPath = path.join(__dirname, '..', 'hooks', 'ai-master-permission.py');

    // Create or update settings.local.json (not committed to git)
    const settingsFile = path.join(claudeDir, 'settings.local.json');

    let settings: HookSettings = {};
    try {
      const content = await fsPromises.readFile(settingsFile, 'utf8');
      settings = JSON.parse(content);
    } catch {
      // File doesn't exist or invalid JSON, start fresh
    }

    // Configure hooks
    settings.hooks = {
      PermissionRequest: [
        {
          matcher: '*',
          hooks: [
            {
              type: 'command',
              command: `AI_MASTER_WORKSPACE="${AI_MASTER_WORKSPACE}" python3 "${hookScriptPath}"`,
              timeout: 60,
            },
          ],
        },
      ],
    };

    await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');

    // Create marker file for hook script to find workspace
    const markerFile = path.join(claudeDir, '.ai-master-workspace');
    await fsPromises.writeFile(markerFile, AI_MASTER_WORKSPACE, 'utf8');

    log.info(`Permission hook configured for: ${projectPath}`);
    return true;
  } catch (error: unknown) {
    log.warn(`Failed to setup permission hook: ${getErrorMessage(error)}`);
    return false;
  }
}

/**
 * Remove permission hook from a project
 */
export async function removePermissionHook(_projectPath: string): Promise<boolean> {
  const projectPath = _projectPath;
  try {
    const claudeDir = path.join(projectPath, '.claude');

    // Remove marker file
    const markerFile = path.join(claudeDir, '.ai-master-workspace');
    try {
      await fsPromises.unlink(markerFile);
    } catch {
      // File might not exist
    }

    // Remove hooks from settings
    const settingsFile = path.join(claudeDir, 'settings.local.json');
    try {
      const content = await fsPromises.readFile(settingsFile, 'utf8');
      const settings: HookSettings = JSON.parse(content);

      if (settings.hooks) {
        delete settings.hooks;
      }

      if (Object.keys(settings).length > 0) {
        await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
      } else {
        await fsPromises.unlink(settingsFile);
      }
    } catch {
      // File doesn't exist or invalid JSON
    }

    log.info(`Permission hook removed from: ${projectPath}`);
    return true;
  } catch (error: unknown) {
    log.warn(`Failed to remove permission hook: ${getErrorMessage(error)}`);
    return false;
  }
}

// Export the AI Master workspace constant
export { AI_MASTER_WORKSPACE };

// Export Evaluator orchestrator functions
export {
  parseEvaluatorReport,
  buildCreateEvaluatorSessionParams,
  evaluateGeneratorResult,
  type EvaluatorResult,
} from '@server/evaluator/orchestrator';
