import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface WorktreeInfo {
  /** Whether the project path is a git worktree (not the main repo) */
  isWorktree: boolean;
  /** Absolute path to the main repository root, or null if not a worktree */
  mainRepoPath: string | null;
  /** Name of the worktree directory, or null if not a worktree */
  worktreeName: string | null;
}

/**
 * Detect whether a project path is a git worktree.
 *
 * A git worktree has a `.git` **file** (not directory) containing a `gitdir:` pointer.
 * The main repo has a `.git` **directory**.
 *
 * For a worktree at `/repo/.worktrees/my-feature`, the `.git` file contains:
 *   gitdir: /repo/.git/worktrees/my-feature
 *
 * We follow this pointer back to find the main repo root.
 */
export function detectWorktree(projectPath: string): WorktreeInfo {
  const gitPath = path.join(projectPath, '.git');

  let stat: fs.Stats;
  try {
    stat = fs.statSync(gitPath);
  } catch {
    // No .git at all — not a git repo
    log.debug('No .git found, not a git repo', { projectPath });
    return { isWorktree: false, mainRepoPath: null, worktreeName: null };
  }

  if (stat.isDirectory()) {
    // Normal repo — .git is a directory
    log.debug('.git is a directory — main repo, not a worktree', { projectPath });
    return { isWorktree: false, mainRepoPath: null, worktreeName: null };
  }

  if (!stat.isFile()) {
    log.warn('.git exists but is neither file nor directory', { projectPath });
    return { isWorktree: false, mainRepoPath: null, worktreeName: null };
  }

  // .git is a file — this is a worktree. Parse the gitdir pointer.
  let gitFileContent: string;
  try {
    gitFileContent = fs.readFileSync(gitPath, 'utf-8').trim();
  } catch (err) {
    log.warn('Failed to read .git file', { projectPath, err });
    return { isWorktree: false, mainRepoPath: null, worktreeName: null };
  }

  const match = /^gitdir:\s*(.+)$/.exec(gitFileContent);
  if (!match) {
    log.warn('.git file does not contain expected gitdir: line', { projectPath, gitFileContent });
    return { isWorktree: false, mainRepoPath: null, worktreeName: null };
  }

  // Resolve the gitdir path (may be relative to the worktree root)
  const gitdirRaw = match[1].trim();
  const gitdir = path.isAbsolute(gitdirRaw) ? gitdirRaw : path.resolve(projectPath, gitdirRaw);

  // The gitdir typically looks like: /path/to/main-repo/.git/worktrees/<name>
  // We need to find the main repo root by going up from the .git directory.
  const mainRepoPath = resolveMainRepoFromGitdir(gitdir);
  const worktreeName = path.basename(projectPath);

  log.debug('Detected git worktree', { projectPath, mainRepoPath, worktreeName, gitdir });
  return { isWorktree: true, mainRepoPath, worktreeName };
}

/**
 * Given a gitdir path like `/repo/.git/worktrees/my-feature`,
 * resolve back to the main repo root `/repo`.
 *
 * Strategy: walk up from gitdir looking for a path that ends with `.git/worktrees/<name>`,
 * then the main repo root is two levels above `.git`.
 */
function resolveMainRepoFromGitdir(gitdir: string): string | null {
  // Normalize to remove trailing slashes
  const normalized = path.normalize(gitdir);

  // Expected pattern: .../.git/worktrees/<name>
  // Split and check if the pattern matches
  const parts = normalized.split(path.sep);

  // Find the .git segment from the end
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i] === '.git') {
      // The main repo root is everything before .git
      const mainRoot = parts.slice(0, i).join(path.sep) || '/';
      return mainRoot;
    }
  }

  // Fallback: try the commondir file inside the gitdir
  // .git/worktrees/<name>/commondir contains a relative path to the shared .git dir
  const commondirPath = path.join(gitdir, 'commondir');
  try {
    const commondir = fs.readFileSync(commondirPath, 'utf-8').trim();
    const resolvedCommon = path.resolve(gitdir, commondir);
    // resolvedCommon should be the .git directory of the main repo
    const mainRoot = path.dirname(resolvedCommon);
    return mainRoot;
  } catch {
    log.warn('Could not resolve main repo from gitdir', { gitdir });
    return null;
  }
}
