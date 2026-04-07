import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import express from 'express';

import { scanCommandsDirectory } from '@server/routes/commands/file-commands';
import { getProviderCommands } from '@server/routes/commands/provider-registry';
import { createLogger } from '@server/utils/logger';
import { CLAUDE_MODELS, CURSOR_MODELS, CODEX_MODELS } from '@shared/modelConstants';

import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const log = createLogger(import.meta.url);

const router = express.Router();

// Type definitions
type CommandMetadata = { type?: string } & UnknownRecord;

interface Command {
  name: string;
  description: string;
  namespace: string;
  metadata: CommandMetadata;
  path?: string;
  relativePath?: string;
}

type CommandContext = {
  projectPath?: string;
  provider?: string;
  model?: string;
} & UnknownRecord;

interface CommandResult {
  type: string;
  action: string;
  data: UnknownRecord;
}

interface CommandHandler {
  (args: string[], context: CommandContext): Promise<CommandResult>;
}

interface BuiltInHandlers {
  [commandName: string]: CommandHandler;
}

/**
 * Built-in commands that are always available
 */
export const builtInCommands: Command[] = [
  {
    name: '/help',
    description: 'Show help documentation for Claude Code',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/clear',
    description: 'Clear the conversation history',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/model',
    description: 'Switch or view the current AI model',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/cost',
    description: 'Display token usage and cost information',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/memory',
    description: 'Open CLAUDE.md memory file for editing',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/config',
    description: 'Open settings and configuration',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/status',
    description: 'Show system status and version information',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/rewind',
    description: 'Rewind the conversation to a previous state',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/export',
    description: 'Export the current conversation as text',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/fast',
    description: 'Toggle fast mode on or off',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/effort',
    description: 'Set the model effort level (low/medium/high/max)',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
];

/**
 * Built-in command handlers
 * Each handler returns { type: 'builtin', action: string, data: UnknownRecord }
 */
export const builtInHandlers: BuiltInHandlers = {
  '/help': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    const helpText = `# Claude Code Commands

## Built-in Commands

${builtInCommands
  .map(
    (cmd) => `### ${cmd.name}
${cmd.description}
`
  )
  .join('\n')}

## Custom Commands

Custom commands can be created in:
- Project: \`.claude/commands/\` (project-specific)
- User: \`~/.claude/commands/\` (available in all projects)

### Command Syntax

- **Arguments**: Use \`$ARGUMENTS\` for all args or \`$1\`, \`$2\`, etc. for positional
- **File Includes**: Use \`@filename\` to include file contents
- **Bash Commands**: Use \`!command\` to execute bash commands

### Examples

\`\`\`markdown
/mycommand arg1 arg2
\`\`\`
`;

    return {
      type: 'builtin',
      action: 'help',
      data: {
        content: helpText,
        format: 'markdown',
      },
    };
  },

  '/clear': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    return {
      type: 'builtin',
      action: 'clear',
      data: {
        message: 'Conversation history cleared',
      },
    };
  },

  '/model': async (args: string[], context: CommandContext): Promise<CommandResult> => {
    // Read available models from centralized constants
    const availableModels = {
      claude: CLAUDE_MODELS.OPTIONS.map((o) => o.value),
      cursor: CURSOR_MODELS.OPTIONS.map((o) => o.value),
      codex: CODEX_MODELS.OPTIONS.map((o) => o.value),
    };

    const currentProvider = context?.provider || 'claude';
    const defaultModel = process.env.CLAUDE_DEFAULT_MODEL || CLAUDE_MODELS.DEFAULT;
    const currentModel = context?.model || defaultModel;

    // If user requested a model switch, resolve it
    let requestedModel: string | undefined;
    if (args.length > 0) {
      const query = args[0].toLowerCase();
      const providerModels =
        availableModels[currentProvider as keyof typeof availableModels] || availableModels.claude;
      // Exact match first, then substring match
      requestedModel =
        providerModels.find((m) => m.toLowerCase() === query) ||
        providerModels.find((m) => m.toLowerCase().includes(query));
    }

    return {
      type: 'builtin',
      action: 'model',
      data: {
        current: {
          provider: currentProvider,
          model: currentModel,
        },
        available: availableModels,
        requestedModel,
        message: requestedModel
          ? `Switching to model: ${requestedModel}`
          : args.length > 0
            ? `Unknown model: ${args[0]}. Available: ${(availableModels[currentProvider as keyof typeof availableModels] || availableModels.claude).join(', ')}`
            : `Current model: ${currentModel}`,
      },
    };
  },

  '/status': async (args: string[], context: CommandContext): Promise<CommandResult> => {
    // Read version from package.json
    const packageJsonPath = path.join(path.dirname(__dirname), '..', '..', 'package.json');
    let version = 'unknown';
    let packageName = 'claude-code-ui';

    try {
      const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
      version = packageJson.version;
      packageName = packageJson.name;
    } catch (_err) {
      log.error('Error reading package.json:', { err: _err });
    }

    const uptime = process.uptime();
    const uptimeMinutes = Math.floor(uptime / 60);
    const uptimeHours = Math.floor(uptimeMinutes / 60);
    const uptimeFormatted =
      uptimeHours > 0 ? `${uptimeHours}h ${uptimeMinutes % 60}m` : `${uptimeMinutes}m`;

    return {
      type: 'builtin',
      action: 'status',
      data: {
        version,
        packageName,
        uptime: uptimeFormatted,
        uptimeSeconds: Math.floor(uptime),
        model: context?.model || 'claude-sonnet-4.6',
        provider: context?.provider || 'claude',
        nodeVersion: process.version,
        platform: process.platform,
      },
    };
  },

  '/memory': async (_args: string[], context: CommandContext): Promise<CommandResult> => {
    const projectPath = context?.projectPath;

    if (!projectPath) {
      return {
        type: 'builtin',
        action: 'memory',
        data: {
          error: 'No project selected',
          message: 'Please select a project to access its CLAUDE.md file',
        },
      };
    }

    const claudeMdPath = path.join(projectPath, 'CLAUDE.md');

    // Check if CLAUDE.md exists
    let exists = false;
    try {
      await fs.access(claudeMdPath);
      exists = true;
    } catch (_err) {
      // File doesn't exist
    }

    return {
      type: 'builtin',
      action: 'memory',
      data: {
        path: claudeMdPath,
        exists,
        message: exists
          ? `Opening CLAUDE.md at ${claudeMdPath}`
          : `CLAUDE.md not found at ${claudeMdPath}. Create it to store project-specific instructions.`,
      },
    };
  },

  '/config': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    return {
      type: 'builtin',
      action: 'config',
      data: {
        message: 'Opening settings...',
      },
    };
  },

  '/cost': async (_args: string[], context: CommandContext): Promise<CommandResult> => {
    const tokenUsage = context?.tokenUsage as UnknownRecord | undefined;
    const used = typeof tokenUsage?.['used'] === 'number' ? tokenUsage['used'] : 0;
    const total = typeof tokenUsage?.['total'] === 'number' ? tokenUsage['total'] : 0;
    const percentage =
      typeof tokenUsage?.['percentage'] === 'string'
        ? tokenUsage['percentage']
        : total > 0
          ? ((used / total) * 100).toFixed(1)
          : '0';

    return {
      type: 'builtin',
      action: 'cost',
      data: {
        tokenUsage: { used, total, percentage },
        cost: { input: '0.00', output: '0.00', total: '0.00' },
        model: (context?.model as string) || 'unknown',
      },
    };
  },

  '/rewind': async (args: string[], _context: CommandContext): Promise<CommandResult> => {
    // No args: trigger message selection mode in the frontend
    if (args.length === 0) {
      return {
        type: 'builtin',
        action: 'rewind',
        data: {
          mode: 'select',
          message: 'Select a message to rewind to',
        },
      };
    }

    const steps = parseInt(args[0]);

    if (isNaN(steps) || steps < 1) {
      return {
        type: 'builtin',
        action: 'rewind',
        data: {
          error: 'Invalid steps parameter',
          message: 'Usage: /rewind [number] - Rewind conversation by N steps (default: 1)',
        },
      };
    }

    return {
      type: 'builtin',
      action: 'rewind',
      data: {
        mode: 'steps',
        steps,
        message: `Rewinding conversation by ${steps} step${steps > 1 ? 's' : ''}...`,
      },
    };
  },

  '/export': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    return {
      type: 'builtin',
      action: 'export',
      data: {},
    };
  },

  '/fast': async (args: string[], _context: CommandContext): Promise<CommandResult> => {
    const mode = args[0]; // 'on' or 'off' or undefined (toggle)
    return {
      type: 'builtin',
      action: 'fast',
      data: { mode: mode || 'toggle' },
    };
  },

  '/effort': async (args: string[], _context: CommandContext): Promise<CommandResult> => {
    const level = args[0]; // 'low', 'medium', 'high', 'max', 'auto'
    return {
      type: 'builtin',
      action: 'effort',
      data: { level: level || 'show' },
    };
  },
};

/**
 * POST /api/commands/list
 * List all available commands from project and user directories
 */
router.post('/list', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectPath, provider } = req.body;
    const allCommands: Command[] = [...builtInCommands];

    // Get provider-specific commands
    const providerCmds = provider ? getProviderCommands(provider) : [];

    // Scan project-level commands (.claude/commands/)
    if (projectPath) {
      const projectCommandsDir = path.join(projectPath, '.claude', 'commands');
      const projectCommands = await scanCommandsDirectory(
        projectCommandsDir,
        projectCommandsDir,
        'project'
      );
      allCommands.push(...projectCommands);
    }

    // Scan user-level commands (~/.claude/commands/)
    const homeDir = os.homedir();
    const userCommandsDir = path.join(homeDir, '.claude', 'commands');
    const userCommands = await scanCommandsDirectory(userCommandsDir, userCommandsDir, 'user');
    allCommands.push(...userCommands);

    // Separate built-in and custom commands
    const customCommands = allCommands.filter((cmd) => cmd.namespace !== 'builtin');

    // Sort commands alphabetically by name
    customCommands.sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      builtIn: builtInCommands,
      provider: providerCmds,
      custom: customCommands,
      count: allCommands.length + providerCmds.length,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Error listing commands:', { message });
    res.status(500).json({
      error: 'Failed to list commands',
      message,
    });
  }
});

export default router;
