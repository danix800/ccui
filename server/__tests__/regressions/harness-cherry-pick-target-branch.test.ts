import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';
import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

const env = scrubbedGitEnv();
const _filename = fileURLToPath(import.meta.url);
const _dirname = path.dirname(_filename);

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

  it('falls back to dirname^2 of sub path when parent_worktree_path is NULL (legacy row)', async () => {
    const { createSubWorktree, cherryPickToParentWorktree, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-legacynull1234';
    seedSession(sid);
    try {
      const featHeadBefore = git(['rev-parse', 'feature/feat'], mainRepo);

      const { subPath } = await createSubWorktree({
        mainWorkdir: parentWorktree,
        sessionId: sid,
      });

      // Simulate a legacy row written before the fix: clear the
      // parent_worktree_path column so the resolver must fall back to
      // dirname^2(subPath) = parentWorktree.
      db.prepare(
        'UPDATE harness_sessions SET parent_worktree_path = NULL WHERE session_id = ?'
      ).run(sid);

      fs.writeFileSync(path.join(subPath, 'legacy.txt'), 'legacy fallback content');
      execFileSync('git', ['add', '.'], { cwd: subPath, env });
      commit(subPath, 'gen: add legacy.txt');

      const result = await cherryPickToParentWorktree({ sessionId: sid });
      expect(result.status).toBe('success');
      expect(result.pickedCommits.length).toBe(1);

      // Must have landed on feature/feat (the dirname^2 of subPath), not main.
      expect(git(['rev-parse', 'feature/feat'], mainRepo)).not.toBe(featHeadBefore);
      expect(fs.existsSync(path.join(parentWorktree, 'legacy.txt'))).toBe(true);
      expect(fs.existsSync(path.join(mainRepo, 'legacy.txt'))).toBe(false);

      await removeSubWorktree({ sessionId: sid });
      expect(fs.existsSync(subPath)).toBe(false);
    } finally {
      cleanupSession(sid);
    }
  });

  it('MCP finalize endpoint targets parent worktree, not main', async () => {
    // Covers the second call site of cherryPickToParentWorktree: the
    // POST /api/internal/harness/sub-worktree/finalize endpoint used by
    // the finalize_sub_worktree MCP tool. Before the fix, this endpoint
    // also passed `mainWorkdir: process.cwd()`, misrouting commits to
    // main. Now it must route to the parent worktree resolved from the
    // DB row, exactly like the completion handler.
    const supertest = (await import('supertest')).default;
    const { createSubWorktree } = await import('@server/harness/sub-worktree');

    // Read the test server port from the state file written by global setup
    // (mirror of getTestPort() in server/__tests__/setup.ts).
    const stateFile = path.join(_dirname, '..', '..', '..', '.test-server-state.json');
    const { port } = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { port: number };
    const baseUrl = `http://localhost:${port}`;

    const sid = 'app-finalize1234567';
    seedSession(sid);
    try {
      const mainHeadBefore = git(['rev-parse', 'main'], mainRepo);
      const featHeadBefore = git(['rev-parse', 'feature/feat'], mainRepo);

      const { subPath } = await createSubWorktree({
        mainWorkdir: parentWorktree,
        sessionId: sid,
      });

      fs.writeFileSync(path.join(subPath, 'finalize.txt'), 'via finalize endpoint');
      execFileSync('git', ['add', '.'], { cwd: subPath, env });
      commit(subPath, 'gen: add finalize.txt');

      const res = await supertest(baseUrl)
        .post('/api/internal/harness/sub-worktree/finalize')
        .send({ generatorSessionId: sid })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('success');
      expect(res.body.data.pickedCommits.length).toBe(1);

      // Commits MUST land on feature/feat, NOT on main.
      expect(git(['rev-parse', 'main'], mainRepo)).toBe(mainHeadBefore);
      expect(git(['rev-parse', 'feature/feat'], mainRepo)).not.toBe(featHeadBefore);
      expect(fs.existsSync(path.join(parentWorktree, 'finalize.txt'))).toBe(true);
      expect(fs.existsSync(path.join(mainRepo, 'finalize.txt'))).toBe(false);
    } finally {
      cleanupSession(sid);
    }
  });
});
