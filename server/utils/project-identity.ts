import { execSync } from 'child_process';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * Normalize a git remote URL to a canonical project identifier.
 *
 * Examples:
 *   git@github.com:user/repo.git   → github.com/user/repo
 *   https://github.com/user/repo  → github.com/user/repo
 *   https://github.com/user/repo.git → github.com/user/repo
 */
function normalizeGitRemote(remote: string): string {
  // SSH format: git@github.com:user/repo.git
  const sshMatch = /^(?:[a-z]+@)?([^:]+):(.+?)(?:\.git)?$/.exec(remote.trim());
  if (sshMatch) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }

  // HTTPS format: https://github.com/user/repo.git
  try {
    const url = new URL(remote.trim());
    const pathname = url.pathname.replace(/\.git$/, '').replace(/^\//, '');
    return `${url.hostname}/${pathname}`;
  } catch {
    // Not a URL, fall through
  }

  // Fallback: strip .git suffix
  return remote.trim().replace(/\.git$/, '');
}

/**
 * Sanitize a file path for use as a project identifier.
 */
function sanitizePath(p: string): string {
  return p
    .replace(/[\\/:\s~]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Run a git command and return its output, or null on failure.
 */
function gitOutput(args: string, cwd: string): string | null {
  try {
    return execSync(`git ${args}`, {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 3000,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolve the canonical project identifier for a given project path.
 *
 * Resolution order:
 * 1. Git remote URL (normalized) — unifies worktrees AND forks of the same repo
 * 2. Git toplevel path (sanitized) — fallback for repos without a remote
 *    (NOTE: does NOT resolve worktrees to main root; worktree unification relies on step 1)
 * 3. Sanitized path fallback — for non-git directories
 *
 * @param projectPath - Absolute path to the project directory
 * @returns A canonical string identifier for the project
 */
export function resolveProjectId(projectPath: string): string {
  const absPath = path.resolve(projectPath);

  // 1. Try git remote origin URL
  const remote = gitOutput('remote get-url origin', absPath);
  if (remote) {
    const normalized = normalizeGitRemote(remote);
    log.debug('project-identity: resolved via git remote', { projectPath, remote, normalized });
    return normalized;
  }

  // 2. Try git toplevel path as fallback identifier.
  // NOTE: --show-toplevel does NOT resolve worktrees to the main repo root —
  // it returns the worktree's own root. Worktree unification relies on step 1
  // (git remote URL) which will be identical across worktrees of the same repo.
  const toplevel = gitOutput('rev-parse --show-toplevel', absPath);
  if (toplevel) {
    const sanitized = sanitizePath(toplevel);
    log.debug('project-identity: resolved via git toplevel', { projectPath, toplevel, sanitized });
    return sanitized;
  }

  // 3. Fallback to sanitized path
  const sanitized = sanitizePath(absPath);
  log.debug('project-identity: using path fallback', { projectPath, sanitized });
  return sanitized;
}

/**
 * Get the current git branch for a project path.
 * Returns null if not a git repo or on a detached HEAD.
 */
export function getCurrentBranch(projectPath: string): string | null {
  const absPath = path.resolve(projectPath);
  return gitOutput('rev-parse --abbrev-ref HEAD', absPath);
}
