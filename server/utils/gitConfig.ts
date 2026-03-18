import { exec } from 'child_process';
import { access } from 'fs/promises';
import { join } from 'path';
import { promisify } from 'util';

import type { GitStatus } from '@shared/models/core/project';

const execAsync = promisify(exec);

// Type definitions
interface GitConfig {
  git_name: string | null;
  git_email: string | null;
}

interface ExecResult {
  stdout: string;
  stderr: string;
}

/**
 * Read git configuration from system's global git config
 * @returns Promise that resolves to git configuration
 */
export async function getSystemGitConfig(): Promise<GitConfig> {
  try {
    const [nameResult, emailResult]: ExecResult[] = await Promise.all([
      execAsync('git config --global user.name').catch(
        (): ExecResult => ({ stdout: '', stderr: '' })
      ),
      execAsync('git config --global user.email').catch(
        (): ExecResult => ({ stdout: '', stderr: '' })
      ),
    ]);

    return {
      git_name: nameResult.stdout.trim() || null,
      git_email: emailResult.stdout.trim() || null,
    };
  } catch (_error) {
    return { git_name: null, git_email: null };
  }
}

/**
 * Check if a directory is a git repository.
 */
export async function isGitRepo(dirPath: string): Promise<boolean> {
  try {
    await access(join(dirPath, '.git'));
    return true;
  } catch {
    return false;
  }
}

/**
 * Get git status markers for a project directory.
 * Parses `git status --porcelain` output to determine U/M/A/D flags.
 *
 * @returns GitStatus object or undefined if not a git repo or on error
 */
export async function getGitStatus(dirPath: string): Promise<GitStatus | undefined> {
  if (!(await isGitRepo(dirPath))) {
    return undefined;
  }

  try {
    const { stdout } = await execAsync('git status --porcelain', {
      cwd: dirPath,
      timeout: 5000,
    });

    if (!stdout.trim()) {
      return undefined; // Clean working tree — no markers
    }

    const status: GitStatus = {};
    const lines = stdout.trim().split('\n');

    for (const line of lines) {
      if (line.length < 2) continue;
      const x = line[0]; // Index (staging area)
      const y = line[1]; // Working tree

      // Untracked files: XY = '??'
      if (x === '?' && y === '?') {
        status.U = true;
        continue;
      }

      // Staged changes (index column): A, M, D, R, C
      if (x === 'A' || x === 'M' || x === 'R' || x === 'C') {
        status.A = true;
      }
      if (x === 'D') {
        status.A = true;
        status.D = true;
      }

      // Unstaged changes (working tree column): M, D
      if (y === 'M') {
        status.M = true;
      }
      if (y === 'D') {
        status.D = true;
      }
    }

    // Only return if there's at least one flag set
    if (status.U || status.M || status.A || status.D) {
      return status;
    }
    return undefined;
  } catch {
    return undefined;
  }
}
