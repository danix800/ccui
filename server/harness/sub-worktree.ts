import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { harnessDb } from '@server/harness/database/harness-db';
import { scrubbedGitEnv } from '@server/utils/git-env';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * F-I2-2: scrubbed git env for sub-worktree spawns.
 *
 * The canonical implementation lives in `server/utils/git-env.ts`
 * (Sprint 4 F-U1 consolidation). Husky pre-commit hooks set
 * GIT_INDEX_FILE / GIT_WORK_TREE that, if inherited into a git
 * subprocess targeting a different worktree, will misroute writes back
 * to the outer repo. We MUST strip these before every `git worktree
 * add`, `git cherry-pick`, etc.
 */

function sidShort(sessionId: string): string {
  const stripped = sessionId.startsWith('app-') ? sessionId.slice(4) : sessionId;
  return stripped.slice(0, 8);
}

interface CreateInput {
  /**
   * Parent worktree path. Historically named `mainWorkdir`; kept for HTTP/MCP
   * backward-compat (POST /sub-worktree/create JSON field). NOT necessarily
   * the main repo — for a Generator dispatched from `.worktrees/foo`, this
   * is `.worktrees/foo`. The cherry-pick target is computed from this value
   * (persisted as `parent_worktree_path`) at completion time.
   */
  mainWorkdir: string;
  sessionId: string;
}

interface CreateOutput {
  subPath: string;
  subBranch: string;
}

/**
 * Create an isolated git worktree for one Generator session.
 * Layout: <parentWorktreePath>/.subs/g-<sid8>/ on branch `g-<sid8>` from current HEAD.
 * Persists path+branch+parentWorktreePath on harness_sessions (no row → no-op).
 */
export async function createSubWorktree(input: CreateInput): Promise<CreateOutput> {
  const sid8 = sidShort(input.sessionId);
  const subBranch = `g-${sid8}`;
  // input.mainWorkdir is misnamed at the API boundary (kept for HTTP/MCP
  // back-compat); internally it is the *parent worktree*, which is the
  // cherry-pick target on completion.
  const parentWorktreePath = input.mainWorkdir;
  const subsRoot = path.join(parentWorktreePath, '.subs');
  const subDir = path.join(subsRoot, subBranch);
  fs.mkdirSync(subsRoot, { recursive: true });

  const env = scrubbedGitEnv();
  execFileSync('git', ['worktree', 'add', '-b', subBranch, subDir, 'HEAD'], {
    cwd: parentWorktreePath,
    env,
    stdio: 'pipe',
  });

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, subDir, subBranch, parentWorktreePath);
  } catch (e) {
    log.warn(`setSubWorktreeInfo failed for ${input.sessionId}: ${String(e)}`);
  }
  log.info(`sub-worktree created: ${subDir} (branch ${subBranch}, parent ${parentWorktreePath})`);
  return { subPath: subDir, subBranch };
}

interface CherryPickInput {
  sessionId: string;
}

interface CherryPickResult {
  status: 'success' | 'conflict' | 'empty';
  pickedCommits: string[];
  conflictAt?: string;
  reason?: string;
}

/**
 * Resolve the parent worktree that owns the Generator's sub-worktree.
 *
 * Primary source: persisted `parent_worktree_path` on harness_sessions.
 * Fallback for legacy rows (pre-2026-06-04 fix): derive from layout
 * convention `<parent>/.subs/g-<sid8>/` via `dirname^2`. The fallback can
 * be removed once all pre-fix rows have aged out.
 */
function resolveParentWorktreePath(sessionId: string): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.parentWorktreePath) return info.parentWorktreePath;
  if (info?.subWorktreePath) {
    return path.dirname(path.dirname(info.subWorktreePath));
  }
  return null;
}

/**
 * Per-parent-worktree serializer so concurrent submit_completion calls cannot
 * interleave cherry-picks against the same shared HEAD. Keyed by the resolved
 * parent worktree path (or `sid:<sessionId>` if parent path is unknown).
 */
const cherryPickLocks = new Map<string, Promise<unknown>>();

/**
 * Cherry-pick a Generator's sub-worktree commits onto its **parent worktree**'s
 * branch. The parent path is resolved from `harness_sessions` (primary) or
 * derived via layout convention (fallback). Callers no longer pass a workdir
 * — previously they passed `process.cwd()`, which was always the main repo
 * and silently misrouted commits to `main` regardless of which worktree
 * spawned the Generator.
 */
export async function cherryPickToParentWorktree(
  input: CherryPickInput
): Promise<CherryPickResult> {
  const parent = resolveParentWorktreePath(input.sessionId);
  const key = parent ?? `sid:${input.sessionId}`;
  const prev = cherryPickLocks.get(key) ?? Promise.resolve();
  const run = prev.then(async () => doCherryPick(input, parent));
  cherryPickLocks.set(
    key,
    run.catch(() => undefined)
  );
  return await (run as Promise<CherryPickResult>);
}

function resolveSubBranch(
  parentWorktreePath: string,
  sessionId: string,
  env: NodeJS.ProcessEnv
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subBranchName) return info.subBranchName;
  // Fallback: derive via convention and verify the branch exists.
  const convention = `g-${sidShort(sessionId)}`;
  try {
    execFileSync('git', ['rev-parse', '--verify', `refs/heads/${convention}`], {
      cwd: parentWorktreePath,
      env,
      stdio: 'pipe',
    });
    return convention;
  } catch {
    return null;
  }
}

function resolveSubPath(
  parentWorktreePath: string,
  sessionId: string,
  fallbackBranch: string | null
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subWorktreePath) return info.subWorktreePath;
  if (fallbackBranch) {
    const guess = path.join(parentWorktreePath, '.subs', fallbackBranch);
    if (fs.existsSync(guess)) return guess;
  }
  return null;
}

async function doCherryPick(
  input: CherryPickInput,
  parentWorktreePath: string | null
): Promise<CherryPickResult> {
  if (!parentWorktreePath) {
    return { status: 'empty', pickedCommits: [], reason: 'no parent worktree info' };
  }
  const env = scrubbedGitEnv();
  const subBranch = resolveSubBranch(parentWorktreePath, input.sessionId, env);
  if (!subBranch) {
    return { status: 'empty', pickedCommits: [], reason: 'no sub-worktree info' };
  }

  let mergeBase: string;
  try {
    mergeBase = execFileSync('git', ['merge-base', 'HEAD', subBranch], {
      cwd: parentWorktreePath,
      env,
      encoding: 'utf8',
    }).trim();
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `merge-base failed: ${String(e)}` };
  }

  let revList: string[] = [];
  try {
    const out = execFileSync('git', ['rev-list', '--reverse', `${mergeBase}..${subBranch}`], {
      cwd: parentWorktreePath,
      env,
      encoding: 'utf8',
    });
    revList = out
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `rev-list failed: ${String(e)}` };
  }
  if (revList.length === 0) {
    return { status: 'empty', pickedCommits: [], reason: 'no new commits in sub' };
  }

  const picked: string[] = [];
  for (const sha of revList) {
    try {
      execFileSync('git', ['cherry-pick', sha], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
      picked.push(sha);
    } catch (e) {
      try {
        execFileSync('git', ['cherry-pick', '--abort'], {
          cwd: parentWorktreePath,
          env,
          stdio: 'pipe',
        });
      } catch {
        // ignore — abort might fail if cherry-pick state already cleared
      }
      return {
        status: 'conflict',
        pickedCommits: picked,
        conflictAt: sha,
        reason: String(e),
      };
    }
  }
  return { status: 'success', pickedCommits: picked };
}

interface RemoveInput {
  sessionId: string;
}

export async function removeSubWorktree(input: RemoveInput): Promise<void> {
  const parentWorktreePath = resolveParentWorktreePath(input.sessionId);
  if (!parentWorktreePath) {
    log.warn(`removeSubWorktree: no parent worktree info for ${input.sessionId}`);
    // Still attempt to clear DB row so we don't leak the dangling info.
    try {
      harnessDb.setSubWorktreeInfo(input.sessionId, '', '', '');
    } catch {
      // best-effort
    }
    return;
  }
  const env = scrubbedGitEnv();
  const subBranch = resolveSubBranch(parentWorktreePath, input.sessionId, env);
  const subPath = resolveSubPath(parentWorktreePath, input.sessionId, subBranch);

  if (subPath) {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', subPath], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
    } catch (e) {
      log.warn(`worktree remove failed for ${subPath}: ${String(e)}`);
      // Fall back to filesystem remove in case worktree tracking is stale.
      try {
        fs.rmSync(subPath, { recursive: true, force: true });
      } catch {
        // best-effort
      }
    }
  }

  if (subBranch) {
    try {
      execFileSync('git', ['branch', '-D', subBranch], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
    } catch (e) {
      log.warn(`branch -D failed for ${subBranch}: ${String(e)}`);
    }
  }

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, '', '', '');
  } catch (e) {
    log.warn(`clearing sub-worktree info failed for ${input.sessionId}: ${String(e)}`);
  }
}
