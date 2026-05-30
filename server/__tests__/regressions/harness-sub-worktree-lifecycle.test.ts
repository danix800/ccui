import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';

const env = scrubbedGitEnv();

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
    const { createSubWorktree, cherryPickToMain, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-test12345678';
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

    const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
    expect(result.status).toBe('success');
    expect(result.pickedCommits.length).toBe(1);
    expect(fs.existsSync(path.join(mainRepo, 'hello.txt'))).toBe(true);

    await removeSubWorktree({ mainWorkdir: mainRepo, sessionId: sid });
    expect(fs.existsSync(subPath)).toBe(false);
  });

  it('preserves sub on cherry-pick conflict', async () => {
    const { createSubWorktree, cherryPickToMain } = await import('@server/harness/sub-worktree');

    fs.writeFileSync(path.join(mainRepo, 'collide.txt'), 'main version');
    execFileSync('git', ['add', '.'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'main collide'],
      { cwd: mainRepo, env }
    );

    const sid = 'app-collide1234567';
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

    const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
    expect(result.status).toBe('conflict');
    expect(fs.existsSync(subPath)).toBe(true);
  });
});
