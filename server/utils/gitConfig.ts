import { exec, execSync } from 'child_process';
import { lstat } from 'fs/promises';
import { join } from 'path';
import { promisify } from 'util';

import type { GitInfo, GitStatus } from '@shared/models/core/project';

const execAsync = promisify(exec);

/**
 * Environment variables for read-only git operations.
 * Prevents index.lock creation during status/rev-parse calls.
 */
const GIT_READONLY_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };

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
 * Synchronously get the short SHA of the current HEAD commit.
 * Returns 'unknown' if not in a git repo or git is unavailable.
 */
export function getHeadCommitShort(): string {
  try {
    return execSync('git rev-parse --short=7 HEAD', {
      encoding: 'utf8',
      env: GIT_READONLY_ENV,
    }).trim();
  } catch {
    return 'unknown';
  }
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
 * Get comprehensive git information for a project directory.
 * Returns branch name, worktree status, and U/M/A/D change markers.
 *
 * @returns GitInfo object, or undefined if the directory is not a git repo.
 */
export async function getGitInfo(dirPath: string): Promise<GitInfo | undefined> {
  // .git exists as a file (linked worktree) or directory (main worktree)
  let dotGitStat;
  try {
    dotGitStat = await lstat(join(dirPath, '.git'));
  } catch {
    return undefined; // Not a git repo
  }

  // A linked worktree has .git as a *file* (content: "gitdir: …");
  // the main worktree has .git as a *directory*.
  const isWorktree = dotGitStat.isFile();

  const execOpts = { cwd: dirPath, timeout: 5000, env: GIT_READONLY_ENV };

  try {
    const [branchResult, statusResult, shaResult] = await Promise.all([
      execAsync('git rev-parse --abbrev-ref HEAD', execOpts).catch(() => null),
      execAsync('git status --porcelain', execOpts).catch(() => null),
      execAsync('git rev-parse --short HEAD', execOpts).catch(() => null),
    ]);

    const branch = branchResult?.stdout.trim() || 'HEAD';
    const commitSha = shaResult?.stdout.trim() || undefined;

    // Parse change markers
    let markers: GitStatus | undefined;
    const statusOutput = statusResult?.stdout.trim();
    if (statusOutput) {
      const status: GitStatus = {};
      for (const line of statusOutput.split('\n')) {
        if (line.length < 2) continue;
        const x = line[0];
        const y = line[1];

        if (x === '?' && y === '?') {
          status.U = true;
          continue;
        }
        if (x === 'A') status.A = true;
        if (x === 'D') {
          status.D = true;
        }
        if (y === 'M') status.M = true;
        if (y === 'D') status.D = true;
      }
      if (status.U || status.M || status.A || status.D) {
        markers = status;
      }
    }

    return {
      branch,
      isWorktree,
      ...(markers ? { markers } : {}),
      ...(commitSha ? { commitSha } : {}),
    };
  } catch {
    return undefined;
  }
}
