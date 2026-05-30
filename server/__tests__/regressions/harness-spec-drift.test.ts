import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';

/**
 * Regression: PGE Sprint 3 F-I6+I7 — `detectSpecDrift` is a best-effort
 * heuristic that flags ENUM-shape drift between a spec doc and a recent
 * commit's TS/Py source. Spec snippets like
 *   `group_by enum: \`overall | project | month\``
 * are parsed for their literal set. Implementation diffs scanned for
 *   `Set(['x','y','z'])`
 * literals are bucketed; when a spec enum and an impl Set have the SAME
 * arity but ZERO overlap, that's flagged as `enum_mismatch`. The detector
 * is intentionally heuristic — false negatives are acceptable, and false
 * positives surface as Evaluator review items.
 *
 * The git fixtures use scrubbedGitEnv() so husky-injected
 * GIT_INDEX_FILE / GIT_WORK_TREE can't bleed in (F-N3 hard-fails ESLint
 * if a `git` spawn omits `env:`).
 */

const env = scrubbedGitEnv({
  GIT_AUTHOR_NAME: 'spec-drift test',
  GIT_AUTHOR_EMAIL: 'spec-drift@example.com',
  GIT_COMMITTER_NAME: 'spec-drift test',
  GIT_COMMITTER_EMAIL: 'spec-drift@example.com',
});

describe('vc-spec-drift detector', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-drift-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: tmpDir, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: tmpDir, env }
    );
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('flags drift when spec enum says a|b|c but impl uses x|y|z', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'spec.md'),
      '# Spec\n\ngroup_by enum: `overall | project | month`\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'impl.ts'),
      "const VALID = new Set(['session','day','week']);\n"
    );
    execFileSync('git', ['add', '.'], { cwd: tmpDir, env });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'impl'], {
      cwd: tmpDir,
      env,
    });

    const { detectSpecDrift } = await import('@server/harness/spec-drift');
    const drifts = await detectSpecDrift({
      workdir: tmpDir,
      specRef: 'spec.md',
      sinceRef: 'HEAD~1',
    });
    expect(drifts.length).toBeGreaterThan(0);
    expect(drifts[0]).toMatchObject({
      specRef: expect.stringContaining('spec.md'),
      mismatchType: expect.any(String),
    });
  });

  it('returns empty when spec and impl agree', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'spec.md'),
      '# Spec\n\ngroup_by enum: `session | day | week`\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'impl.ts'),
      "const VALID = new Set(['session','day','week']);\n"
    );
    execFileSync('git', ['add', '.'], { cwd: tmpDir, env });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'impl'], {
      cwd: tmpDir,
      env,
    });

    const { detectSpecDrift } = await import('@server/harness/spec-drift');
    expect(
      await detectSpecDrift({ workdir: tmpDir, specRef: 'spec.md', sinceRef: 'HEAD~1' })
    ).toEqual([]);
  });
});
