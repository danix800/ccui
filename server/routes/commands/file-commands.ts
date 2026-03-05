import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import express from 'express';
import matter from 'gray-matter';

import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { Request, Response } from 'express';

const router = express.Router();

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

// Type definitions
type CommandMetadata = UnknownRecord;

interface Command {
  name: string;
  path: string;
  relativePath: string;
  description: string;
  namespace: string;
  metadata: CommandMetadata;
}

/**
 * Recursively scan directory for command files (.md)
 * @param dir - Directory to scan
 * @param baseDir - Base directory for relative paths
 * @param namespace - Namespace for commands (e.g., 'project', 'user')
 * @returns Array of command objects
 */
export async function scanCommandsDirectory(
  dir: string,
  baseDir: string,
  namespace: string
): Promise<Command[]> {
  const commands: Command[] = [];

  try {
    // Check if directory exists
    await fs.access(dir);

    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        // Recursively scan subdirectories
        const subCommands = await scanCommandsDirectory(fullPath, baseDir, namespace);
        commands.push(...subCommands);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        // Parse markdown file for metadata
        try {
          const content = await fs.readFile(fullPath, 'utf8');
          const { data: rawFrontmatter, content: commandContent } = matter(content);
          const frontmatter: CommandMetadata = isRecord(rawFrontmatter) ? rawFrontmatter : {};

          // Calculate relative path from baseDir for command name
          const relativePath = path.relative(baseDir, fullPath);
          // Remove .md extension and convert to command name
          const commandName = '/' + relativePath.replace(/\.md$/, '').replace(/\\/g, '/');

          // Extract description from frontmatter or first line of content
          let description =
            typeof frontmatter.description === 'string' ? frontmatter.description : '';
          if (!description) {
            const firstLine = commandContent.trim().split('\n')[0];
            description = firstLine.replace(/^#+\s*/, '').trim();
          }

          commands.push({
            name: commandName,
            path: fullPath,
            relativePath,
            description,
            namespace,
            metadata: frontmatter,
          });
        } catch (err: unknown) {
          console.error(`Error parsing command file ${fullPath}:`, getErrorMessage(err));
        }
      }
    }
  } catch (err: unknown) {
    // Directory doesn't exist or can't be accessed - this is okay
    const code = getErrorCode(err);
    if (code !== 'ENOENT' && code !== 'EACCES') {
      console.error(`Error scanning directory ${dir}:`, getErrorMessage(err));
    }
  }

  return commands;
}

/**
 * POST /api/commands/load
 * Load a specific command file and return its content and metadata
 */
router.post('/load', async (req: Request, res: Response): Promise<void> => {
  try {
    const { commandPath } = req.body;

    if (!commandPath) {
      res.status(400).json({
        error: 'Command path is required',
      });
      return;
    }

    // Security: Prevent path traversal
    const resolvedPath = path.resolve(commandPath);
    if (
      !resolvedPath.startsWith(path.resolve(os.homedir())) &&
      !resolvedPath.includes('.claude/commands')
    ) {
      res.status(403).json({
        error: 'Access denied',
        message: 'Command must be in .claude/commands directory',
      });
      return;
    }

    // Read and parse the command file
    const content = await fs.readFile(commandPath, 'utf8');
    const { data: metadata, content: commandContent } = matter(content);

    res.json({
      path: commandPath,
      metadata,
      content: commandContent,
    });
  } catch (error: unknown) {
    if (getErrorCode(error) === 'ENOENT') {
      res.status(404).json({
        error: 'Command not found',
        message: `Command file not found: ${req.body.commandPath}`,
      });
      return;
    }

    console.error('Error loading command:', error);
    res.status(500).json({
      error: 'Failed to load command',
      message: getErrorMessage(error),
    });
  }
});

export default router;
