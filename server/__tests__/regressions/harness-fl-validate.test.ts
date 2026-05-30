import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';
import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: PGE F-I7 — POST /harness/feature-lists/:id/validate must
 * iterate the FL's validation_criteria and dispatch each by type:
 *   - automated + cmd: run as `bash -c <cmd>` in the FL's projectPath
 *     with exit code 0 → pass / anything else → fail.
 *   - automated + diff_filter='scope_files': run git diff vs merge-base and
 *     pass when every changed file ∈ FL.scope_files; fail when any file is
 *     outside that set.
 *   - behavioral: skip with a human-review evidence line.
 *
 * Each branch is exercised here against a throw-away git repo in tmpdir.
 * Git env is scrubbed (GIT_DIR / GIT_WORK_TREE / GIT_INDEX_FILE etc.) so
 * husky/lint-staged hook contexts cannot redirect the diff back into the
 * outer repo — the F-I4 incident (stomped on the outer README) taught this
 * lesson the hard way.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const SUFFIX = uniqueSuffix();
const PLANNER_SID = `f-i7-planner-${SUFFIX}`;
const FL_ID = `fl-f-i7-${SUFFIX}`;

function openServerDb(): Database.Database {
  const { dbPath } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const conn = new Database(dbPath);
  conn.pragma('busy_timeout = 5000');
  return conn;
}

function cleanGitEnv(): NodeJS.ProcessEnv {
  // Sprint 3 F-N3: scrubbedGitEnv() centralises GIT_* stripping. Identity
  // env vars stay test-local here so commit author lines remain stable.
  return scrubbedGitEnv({
    GIT_OPTIONAL_LOCKS: '0',
    GIT_AUTHOR_NAME: 'F-I7 Regression',
    GIT_AUTHOR_EMAIL: 'f-i7@example.com',
    GIT_COMMITTER_NAME: 'F-I7 Regression',
    GIT_COMMITTER_EMAIL: 'f-i7@example.com',
  });
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: cleanGitEnv(),
  })
    .toString()
    .trim();
}

/**
 * Build a throw-away repo where `main` and `HEAD` diverge:
 *   1. seed commit on `main`
 *   2. checkout new branch and add a divergent commit with `scoped/file.ts`
 *      AND `unscoped/file.md` so the test can prove that scope_files
 *      enforcement catches the unscoped path.
 *
 * Returns the root dir.
 */
function seedRepoWithDiff(): { root: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pge-f-i7-'));
  runGit(root, ['init', '-q', '--initial-branch=main']);
  runGit(root, ['config', 'commit.gpgsign', 'false']);
  runGit(root, ['config', 'core.hooksPath', '/dev/null']);

  fs.writeFileSync(path.join(root, 'README.md'), 'seed\n');
  runGit(root, ['add', 'README.md']);
  runGit(root, ['commit', '-q', '-m', 'seed']);

  // Branch off so `main` and `HEAD` actually diverge (else merge-base == HEAD
  // and `git diff merge-base..HEAD` is empty, which would yield a vacuous
  // pass for the scope_files check).
  runGit(root, ['checkout', '-q', '-b', 'feature/f-i7']);

  // Diverge: add two files, only one of which is in scope.
  fs.mkdirSync(path.join(root, 'scoped'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scoped', 'file.ts'), 'export const x = 1;\n');
  fs.mkdirSync(path.join(root, 'unscoped'), { recursive: true });
  fs.writeFileSync(path.join(root, 'unscoped', 'file.md'), '# not in scope\n');
  runGit(root, ['add', 'scoped/file.ts', 'unscoped/file.md']);
  runGit(root, ['commit', '-q', '-m', 'feature: add scoped + unscoped files']);

  return { root };
}

describe('Regression: PGE F-I7 fl_validate dispatches vc-* criteria', () => {
  let db: Database.Database;
  let repoRoot: string;

  beforeAll(async () => {
    await testUtils.getAuthToken();
    db = openServerDb();

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(PLANNER_SID, '/tmp/test-project');

    ({ root: repoRoot } = seedRepoWithDiff());

    // Insert FL with mixed criteria: cmd-pass, cmd-fail, diff-pass,
    // diff-fail, behavioral-skip.
    const criteria = [
      {
        id: 'vc-cmd-pass',
        description: 'echo true exits 0',
        type: 'automated',
        cmd: "echo 'all good' && true",
      },
      {
        id: 'vc-cmd-fail',
        description: 'false exits 1',
        type: 'automated',
        cmd: "echo 'bad bad bad' >&2; false",
      },
      {
        id: 'vc-diff-in-scope',
        description:
          'only scoped files changed (this one will FAIL because we also added unscoped/file.md)',
        type: 'automated',
        diffFilter: 'scope_files',
      },
      {
        id: 'vc-behavioral',
        description: 'human reviews UX',
        type: 'behavioral',
      },
      {
        id: 'vc-no-hook',
        description: 'automated criterion with no executable definition',
        type: 'automated',
      },
    ];

    db.prepare(
      'INSERT INTO feature_lists (id, session_id, project_path, name, scope_files, validation_criteria) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      FL_ID,
      PLANNER_SID,
      repoRoot,
      'F-I7 Regression',
      JSON.stringify(['scoped/file.ts']),
      JSON.stringify(criteria)
    );
  });

  afterAll(() => {
    if (db) {
      db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(FL_ID);
      db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(FL_ID);
      db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
      db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(PLANNER_SID);
      db.close();
    }
    if (repoRoot) {
      try {
        fs.rmSync(repoRoot, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  });

  it('returns per-criterion results covering cmd / diff_filter / behavioral / skip', async () => {
    const res = await request(BASE)
      .post(`${HARNESS}/feature-lists/${FL_ID}/validate`)
      .send({})
      .expect(200);

    expect(res.body.success).toBe(true);
    const results = res.body.data.results as Array<Record<string, unknown>>;
    expect(Array.isArray(results)).toBe(true);
    expect(results).toHaveLength(5);

    const byId = new Map(results.map((r) => [r.criterionId as string, r]));

    // 1. cmd that exits 0 → pass
    const cmdPass = byId.get('vc-cmd-pass');
    expect(cmdPass).toBeDefined();
    expect(cmdPass?.status).toBe('pass');
    expect(cmdPass?.type).toBe('automated');
    expect(String(cmdPass?.evidence)).toContain('exit=0');
    expect(String(cmdPass?.evidence)).toContain('all good');

    // 2. cmd that exits 1 → fail
    const cmdFail = byId.get('vc-cmd-fail');
    expect(cmdFail).toBeDefined();
    expect(cmdFail?.status).toBe('fail');
    expect(cmdFail?.type).toBe('automated');
    expect(String(cmdFail?.evidence)).toContain('exit=1');
    expect(String(cmdFail?.evidence)).toContain('bad bad bad');

    // 3. diff_filter=scope_files: we changed scoped/file.ts AND unscoped/file.md
    //    → fail because unscoped/file.md is out of scope.
    const diffFail = byId.get('vc-diff-in-scope');
    expect(diffFail).toBeDefined();
    expect(diffFail?.status).toBe('fail');
    expect(diffFail?.type).toBe('automated');
    expect(String(diffFail?.evidence)).toContain('unscoped/file.md');
    expect(String(diffFail?.evidence)).toContain('out-of-scope files: 1');

    // 4. behavioral → skip
    const behavioral = byId.get('vc-behavioral');
    expect(behavioral).toBeDefined();
    expect(behavioral?.status).toBe('skip');
    expect(behavioral?.type).toBe('behavioral');
    expect(String(behavioral?.evidence)).toContain('human');

    // 5. automated with no cmd / diff_filter → skip with explanatory message
    const noHook = byId.get('vc-no-hook');
    expect(noHook).toBeDefined();
    expect(noHook?.status).toBe('skip');
    expect(String(noHook?.evidence)).toContain('nothing to execute');

    // Summary tallies must match.
    const summary = res.body.data.summary as Record<string, number>;
    expect(summary.pass).toBe(1);
    expect(summary.fail).toBe(2);
    expect(summary.skip).toBe(2);
    expect(summary.total).toBe(5);

    // projectPath echoed back so caller knows which worktree was used.
    expect(res.body.data.projectPath).toBe(repoRoot);
  });

  it('honours projectPath override in the request body', async () => {
    // Use a fresh tmpdir with no commits — diff_filter must produce a different
    // result than the default run because there's no `main` to compare against.
    const overrideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pge-f-i7-override-'));
    try {
      runGit(overrideRoot, ['init', '-q', '--initial-branch=main']);
      runGit(overrideRoot, ['config', 'commit.gpgsign', 'false']);
      runGit(overrideRoot, ['config', 'core.hooksPath', '/dev/null']);
      fs.writeFileSync(path.join(overrideRoot, 'seed.txt'), 'x');
      runGit(overrideRoot, ['add', 'seed.txt']);
      runGit(overrideRoot, ['commit', '-q', '-m', 'seed']);

      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists/${FL_ID}/validate`)
        .send({ projectPath: overrideRoot })
        .expect(200);

      expect(res.body.data.projectPath).toBe(overrideRoot);
      // Diff filter on a single-commit repo: merge-base main HEAD == HEAD,
      // so no changed files → pass (in-scope by vacuous truth).
      const results = res.body.data.results as Array<Record<string, unknown>>;
      const diffResult = results.find((r) => r.criterionId === 'vc-diff-in-scope');
      expect(diffResult?.status).toBe('pass');
    } finally {
      try {
        fs.rmSync(overrideRoot, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  });

  it('returns 404 when the feature list does not exist', async () => {
    const res = await request(BASE)
      .post(`${HARNESS}/feature-lists/fl-does-not-exist-${SUFFIX}/validate`)
      .send({})
      .expect(404);

    expect(res.body.error).toContain('not found');
  });
});
