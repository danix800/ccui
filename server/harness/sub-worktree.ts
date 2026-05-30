import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * F-I2-2: scrubbed git env for sub-worktree spawns.
 *
 * Husky pre-commit hooks set GIT_INDEX_FILE / GIT_WORK_TREE that, if inherited
 * into a git subprocess targeting a different worktree, will misroute writes
 * back to the outer repo. We MUST strip these before every `git worktree add`,
 * `git cherry-pick`, etc. Pattern matches F-I6+I7 inline helper (intentionally
 * duplicated until Sprint 4 extracts a shared server-utils module).
 */
function scrubbedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_OBJECT_DIRECTORY;
  delete env.GIT_COMMON_DIR;
  env.GIT_OPTIONAL_LOCKS = '0';
  return env;
}

function sidShort(sessionId: string): string {
  const stripped = sessionId.startsWith('app-') ? sessionId.slice(4) : sessionId;
  return stripped.slice(0, 8);
}

interface CreateInput {
  mainWorkdir: string;
  sessionId: string;
}

interface CreateOutput {
  subPath: string;
  subBranch: string;
}

/**
 * Create an isolated git worktree for one Generator session.
 * Layout: <mainWorkdir>/.subs/g-<sid8>/ on branch `g-<sid8>` from current HEAD.
 * Best-effort persists path+branch on harness_sessions (no row → no-op).
 */
export async function createSubWorktree(input: CreateInput): Promise<CreateOutput> {
  const sid8 = sidShort(input.sessionId);
  const subBranch = `g-${sid8}`;
  const subsRoot = path.join(input.mainWorkdir, '.subs');
  const subDir = path.join(subsRoot, subBranch);
  fs.mkdirSync(subsRoot, { recursive: true });

  const env = scrubbedEnv();
  execFileSync('git', ['worktree', 'add', '-b', subBranch, subDir, 'HEAD'], {
    cwd: input.mainWorkdir,
    env,
    stdio: 'pipe',
  });

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, subDir, subBranch);
  } catch (e) {
    log.warn(`setSubWorktreeInfo failed for ${input.sessionId}: ${String(e)}`);
  }
  log.info(`sub-worktree created: ${subDir} (branch ${subBranch})`);
  return { subPath: subDir, subBranch };
}

interface CherryPickInput {
  mainWorkdir: string;
  sessionId: string;
}

interface CherryPickResult {
  status: 'success' | 'conflict' | 'empty';
  pickedCommits: string[];
  conflictAt?: string;
  reason?: string;
}

/**
 * Per-mainWorkdir serializer so concurrent submit_completion calls cannot
 * interleave cherry-picks against the same shared worktree HEAD. Keyed by
 * absolute main worktree path. Each new caller chains onto the prior promise.
 */
const cherryPickLocks = new Map<string, Promise<unknown>>();

export async function cherryPickToMain(input: CherryPickInput): Promise<CherryPickResult> {
  const key = input.mainWorkdir;
  const prev = cherryPickLocks.get(key) ?? Promise.resolve();
  const run = prev.then(async () => doCherryPick(input));
  cherryPickLocks.set(
    key,
    run.catch(() => undefined)
  );
  return await (run as Promise<CherryPickResult>);
}

function resolveSubBranch(
  mainWorkdir: string,
  sessionId: string,
  env: NodeJS.ProcessEnv
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subBranchName) return info.subBranchName;
  // Fallback: derive via convention and verify the branch exists.
  const convention = `g-${sidShort(sessionId)}`;
  try {
    execFileSync('git', ['rev-parse', '--verify', `refs/heads/${convention}`], {
      cwd: mainWorkdir,
      env,
      stdio: 'pipe',
    });
    return convention;
  } catch {
    return null;
  }
}

function resolveSubPath(
  mainWorkdir: string,
  sessionId: string,
  fallbackBranch: string | null
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subWorktreePath) return info.subWorktreePath;
  if (fallbackBranch) {
    const guess = path.join(mainWorkdir, '.subs', fallbackBranch);
    if (fs.existsSync(guess)) return guess;
  }
  return null;
}

async function doCherryPick(input: CherryPickInput): Promise<CherryPickResult> {
  const env = scrubbedEnv();
  const subBranch = resolveSubBranch(input.mainWorkdir, input.sessionId, env);
  if (!subBranch) {
    return { status: 'empty', pickedCommits: [], reason: 'no sub-worktree info' };
  }

  let mergeBase: string;
  try {
    mergeBase = execFileSync('git', ['merge-base', 'HEAD', subBranch], {
      cwd: input.mainWorkdir,
      env,
      encoding: 'utf8',
    }).trim();
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `merge-base failed: ${String(e)}` };
  }

  let revList: string[] = [];
  try {
    const out = execFileSync('git', ['rev-list', '--reverse', `${mergeBase}..${subBranch}`], {
      cwd: input.mainWorkdir,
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
        cwd: input.mainWorkdir,
        env,
        stdio: 'pipe',
      });
      picked.push(sha);
    } catch (e) {
      try {
        execFileSync('git', ['cherry-pick', '--abort'], {
          cwd: input.mainWorkdir,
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
  mainWorkdir: string;
  sessionId: string;
}

export async function removeSubWorktree(input: RemoveInput): Promise<void> {
  const env = scrubbedEnv();
  const subBranch = resolveSubBranch(input.mainWorkdir, input.sessionId, env);
  const subPath = resolveSubPath(input.mainWorkdir, input.sessionId, subBranch);

  if (subPath) {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', subPath], {
        cwd: input.mainWorkdir,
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
        cwd: input.mainWorkdir,
        env,
        stdio: 'pipe',
      });
    } catch (e) {
      log.warn(`branch -D failed for ${subBranch}: ${String(e)}`);
    }
  }

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, '', '');
  } catch (e) {
    log.warn(`clearing sub-worktree info failed for ${input.sessionId}: ${String(e)}`);
  }
}
