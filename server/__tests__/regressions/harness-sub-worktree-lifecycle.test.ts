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
    '/tmp/sub-worktree-test'
  );
  // Use INSERT OR REPLACE semantics: createHarnessSession throws on duplicate
  // because of PRIMARY KEY, so clear first.
  db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sid);
  harnessDb.createHarnessSession({ sessionId: sid, role: 'generator' });
}

function cleanupSession(sid: string) {
  db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sid);
}

describe('sub-worktree lifecycle', () => {
  let mainRepo: string;

  beforeEach(() => {
    mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'sub-worktree-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: mainRepo, env }
    );
  });

  afterEach(() => {
    fs.rmSync(mainRepo, { recursive: true, force: true });
  });

  it('creates sub, commits in sub, cherry-picks back to main, cleans up', async () => {
    const { createSubWorktree, cherryPickToParentWorktree, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-test12345678';
    seedSession(sid);
    try {
      const { subPath } = await createSubWorktree({
        mainWorkdir: mainRepo,
        sessionId: sid,
      });
      expect(fs.existsSync(subPath)).toBe(true);

      fs.writeFileSync(path.join(subPath, 'hello.txt'), 'world');
      execFileSync('git', ['add', '.'], { cwd: subPath, env });
      execFileSync(
        'git',
        ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'add hello'],
        { cwd: subPath, env }
      );

      const result = await cherryPickToParentWorktree({ sessionId: sid });
      expect(result.status).toBe('success');
      expect(result.pickedCommits.length).toBe(1);
      expect(fs.existsSync(path.join(mainRepo, 'hello.txt'))).toBe(true);

      await removeSubWorktree({ sessionId: sid });
      expect(fs.existsSync(subPath)).toBe(false);
    } finally {
      cleanupSession(sid);
    }
  });

  it('preserves sub on cherry-pick conflict', async () => {
    const { createSubWorktree, cherryPickToParentWorktree } =
      await import('@server/harness/sub-worktree');

    fs.writeFileSync(path.join(mainRepo, 'collide.txt'), 'main version');
    execFileSync('git', ['add', '.'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'main collide'],
      { cwd: mainRepo, env }
    );

    const sid = 'app-collide1234567';
    seedSession(sid);
    try {
      const { subPath } = await createSubWorktree({ mainWorkdir: mainRepo, sessionId: sid });
      fs.writeFileSync(path.join(subPath, 'collide.txt'), 'sub version');
      execFileSync('git', ['add', '.'], { cwd: subPath, env });
      execFileSync(
        'git',
        ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'sub change'],
        { cwd: subPath, env }
      );

      // Diverge main with another change to same file
      fs.writeFileSync(path.join(mainRepo, 'collide.txt'), 'main re-changed');
      execFileSync('git', ['add', '.'], { cwd: mainRepo, env });
      execFileSync(
        'git',
        ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'main re-change'],
        { cwd: mainRepo, env }
      );

      const result = await cherryPickToParentWorktree({ sessionId: sid });
      expect(result.status).toBe('conflict');
      expect(fs.existsSync(subPath)).toBe(true);
    } finally {
      cleanupSession(sid);
    }
  });
});
