import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';
import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

const env = scrubbedGitEnv();

function seedSession(sid: string) {
  db.prepare('INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)').run(
    sid,
    '/tmp/cp-target-test'
  );
  db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sid);
  harnessDb.createHarnessSession({ sessionId: sid, role: 'generator' });
}

function cleanupSession(sid: string) {
  db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sid);
}

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function commit(cwd: string, msg: string) {
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', msg], {
    cwd,
    env,
  });
}

describe('cherry-pick targets the parent worktree (not main)', () => {
  let mainRepo: string;
  let parentWorktree: string;

  beforeEach(() => {
    mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-target-main-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: mainRepo, env }
    );
    // Create a sibling worktree on a feature branch — this is the Generator's parent.
    parentWorktree = path.join(mainRepo, '.worktrees', 'feat');
    fs.mkdirSync(path.dirname(parentWorktree), { recursive: true });
    execFileSync('git', ['worktree', 'add', '-b', 'feature/feat', parentWorktree, 'HEAD'], {
      cwd: mainRepo,
      env,
    });
    // Diverge: add a commit on feature/feat so its HEAD ≠ main's HEAD.
    fs.writeFileSync(path.join(parentWorktree, 'feat-pre.txt'), 'pre');
    execFileSync('git', ['add', '.'], { cwd: parentWorktree, env });
    commit(parentWorktree, 'feat pre-existing');
  });

  afterEach(() => {
    fs.rmSync(mainRepo, { recursive: true, force: true });
  });

  it('cherry-picks Generator commits onto the parent worktree branch, not main', async () => {
    const { createSubWorktree, cherryPickToParentWorktree, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-cptarget12345678';
    seedSession(sid);
    try {
      const mainHeadBefore = git(['rev-parse', 'main'], mainRepo);
      const featHeadBefore = git(['rev-parse', 'feature/feat'], mainRepo);

      const { subPath } = await createSubWorktree({
        mainWorkdir: parentWorktree,
        sessionId: sid,
      });
      expect(fs.existsSync(subPath)).toBe(true);

      fs.writeFileSync(path.join(subPath, 'gen-output.txt'), 'generator wrote this');
      execFileSync('git', ['add', '.'], { cwd: subPath, env });
      commit(subPath, 'gen: add gen-output.txt');

      const result = await cherryPickToParentWorktree({ sessionId: sid });
      expect(result.status).toBe('success');
      expect(result.pickedCommits.length).toBe(1);

      // Commits MUST land on feature/feat, NOT on main.
      expect(git(['rev-parse', 'main'], mainRepo)).toBe(mainHeadBefore);
      expect(git(['rev-parse', 'feature/feat'], mainRepo)).not.toBe(featHeadBefore);
      // File should exist in parent worktree checkout.
      expect(fs.existsSync(path.join(parentWorktree, 'gen-output.txt'))).toBe(true);
      // File should NOT exist in main repo checkout.
      expect(fs.existsSync(path.join(mainRepo, 'gen-output.txt'))).toBe(false);

      await removeSubWorktree({ sessionId: sid });
      expect(fs.existsSync(subPath)).toBe(false);
    } finally {
      cleanupSession(sid);
    }
  });
});
