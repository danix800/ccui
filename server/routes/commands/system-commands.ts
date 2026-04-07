import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import express from 'express';
import matter from 'gray-matter';

import { builtInHandlers } from '@server/routes/commands/claude-commands';
import { getProviderCommands } from '@server/routes/commands/provider-registry';
import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response } from 'express';

const router = express.Router();

const log = createLogger(import.meta.url);

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isPlainRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isPlainRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

// Type definitions
interface CommandContext {
  projectPath?: string;
}

type CommandContextWithExtras = CommandContext & UnknownRecord;

interface CommandExecuteRequestBody {
  commandName: string;
  commandPath?: string;
  args?: string[];
  context?: CommandContextWithExtras;
}

/**
 * POST /api/commands/execute
 * Execute a command with argument replacement
 * This endpoint prepares the command content but doesn't execute bash commands yet
 * (that will be handled in the command parser utility)
 */
router.post('/execute', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      commandName,
      commandPath,
      args = [],
      context = {},
    }: CommandExecuteRequestBody = req.body;

    if (!commandName) {
      res.status(400).json({
        error: 'Command name is required',
      });
      return;
    }

    // Handle built-in commands
    const handler = builtInHandlers[commandName];
    if (handler) {
      try {
        const result = await handler(args, context);
        res.json({
          ...result,
          command: commandName,
        });
        return;
      } catch (error: unknown) {
        const message = getErrorMessage(error);
        log.error(`Error executing built-in command ${commandName}:`, { message });
        res.status(500).json({
          error: 'Command execution failed',
          message,
          command: commandName,
        });
        return;
      }
    }

    // Handle provider-specific commands (passthrough to CLI session)
    const allRegisteredProviders = ['claude', 'opencode', 'cursor', 'codex'];
    const allProviderCmds = allRegisteredProviders.flatMap((p) => getProviderCommands(p));
    if (allProviderCmds.find((c) => c.name === commandName)) {
      res.json({
        type: 'provider',
        action: 'passthrough',
        data: { commandName, args },
        command: commandName,
      });
      return;
    }

    // Handle custom commands
    if (!commandPath) {
      res.status(400).json({
        error: 'Command path is required for custom commands',
      });
      return;
    }

    // Load command content
    // Security: validate commandPath is within allowed directories
    {
      const resolvedPath = path.resolve(commandPath);
      const userBase = path.resolve(path.join(os.homedir(), '.claude', 'commands'));
      const projectBase = context?.projectPath
        ? path.resolve(path.join(context.projectPath, '.claude', 'commands'))
        : null;
      const isUnder = (base: string) => {
        const rel = path.relative(base, resolvedPath);
        return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
      };
      if (!(isUnder(userBase) || (projectBase && isUnder(projectBase)))) {
        res.status(403).json({
          error: 'Access denied',
          message: 'Command must be in .claude/commands directory',
        });
        return;
      }
    }
    const content = await fs.readFile(commandPath, 'utf8');
    const { data: metadata, content: commandContent } = matter(content);
    // Basic argument replacement (will be enhanced in command parser utility)
    let processedContent = commandContent;

    // Replace $ARGUMENTS with all arguments joined
    const argsString = args.join(' ');
    processedContent = processedContent.replace(/\$ARGUMENTS/g, argsString);

    // Replace $1, $2, etc. with positional arguments
    args.forEach((arg, index) => {
      const placeholder = `$${index + 1}`;
      processedContent = processedContent.replace(new RegExp(`\\${placeholder}\\b`, 'g'), arg);
    });

    res.json({
      type: 'custom',
      command: commandName,
      content: processedContent,
      metadata,
      hasFileIncludes: processedContent.includes('@'),
      hasBashCommands: processedContent.includes('!'),
    });
  } catch (error: unknown) {
    if (getErrorCode(error) === 'ENOENT') {
      res.status(404).json({
        error: 'Command not found',
        message: `Command file not found: ${req.body.commandPath}`,
      });
      return;
    }

    log.error('Error executing command:', { err: error });
    res.status(500).json({
      error: 'Failed to execute command',
      message: getErrorMessage(error),
    });
  }
});

export default router;
