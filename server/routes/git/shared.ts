import { exec } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import { promisify } from 'util';

import { extractProjectDirectory } from '@server/projects';
import { createLogger } from '@server/utils/logger';

const execAsync = promisify(exec);

const log = createLogger(import.meta.url);

/**
 * Environment variables for read-only git operations.
 * GIT_OPTIONAL_LOCKS=0 prevents git from refreshing the index stat cache
 * (which creates index.lock) during read-only commands like `git status`,
 * `git diff`, `git log`, etc. This avoids lock conflicts with concurrent
 * git write operations (e.g., from Claude Code agent sessions).
 *
 * See: https://git-scm.com/docs/git#Documentation/git.txt-codeGITOPTIONALLOCKScode
 */
export const GIT_READONLY_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };

// Helper function to get the actual project path from the encoded project name
export async function getActualProjectPath(projectName: string): Promise<string> {
  try {
    return await extractProjectDirectory(projectName);
  } catch (error) {
    log.error(`Error extracting project directory for ${projectName}:`, { err: error });
    // Fallback to the old method
    return projectName.replace(/-/g, '/');
  }
}

// Helper function to strip git diff headers
export function stripDiffHeaders(diff: string): string {
  if (!diff) return '';

  const lines = diff.split('\n');
  const filteredLines: string[] = [];
  let startIncluding = false;

  for (const line of lines) {
    // Skip all header lines including diff --git, index, file mode, and --- / +++ file paths
    if (
      line.startsWith('diff --git') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode') ||
      line.startsWith('deleted file mode') ||
      line.startsWith('---') ||
      line.startsWith('+++')
    ) {
      continue;
    }

    // Start including lines from @@ hunk headers onwards
    if (line.startsWith('@@') || startIncluding) {
      startIncluding = true;
      filteredLines.push(line);
    }
  }

  return filteredLines.join('\n');
}

// Helper function to validate git repository
export async function validateGitRepository(projectPath: string): Promise<void> {
  try {
    // Check if directory exists
    await fs.access(projectPath);
  } catch {
    throw new Error(`Project path not found: ${projectPath}`);
  }

  try {
    // Use --show-toplevel to get the root of the git repository
    const { stdout: gitRoot } = await execAsync('git rev-parse --show-toplevel', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const normalizedGitRoot = path.resolve(gitRoot.trim());
    const normalizedProjectPath = path.resolve(projectPath);

    // Ensure the git root matches our project path (prevent using parent git repos)
    if (normalizedGitRoot !== normalizedProjectPath) {
      throw new Error(
        `Project directory is not a git repository. This directory is inside a git repository at ${normalizedGitRoot}, but git operations should be run from the repository root.`
      );
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('Project directory is not a git repository')
    ) {
      throw error;
    }
    throw new Error(
      'Not a git repository. This directory does not contain a .git folder. Initialize a git repository with "git init" to use source control features.'
    );
  }
}

export { execAsync };
