import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: PGE F-I4 — submit_evaluation must inject an audit-severity
 * info issue into phase2.issues when the dev server (`.claude-code-ui/
 * dev-server.json`) is running on an older commit than the FL worktree's
 * current HEAD. Without this, Evaluator live-HTTP verifications can silently
 * exercise stale source and approve / reject the wrong revision.
 *
 * Test strategy: build a throw-away git repo in a tmpdir with two commits,
 * point a feature_list at it via `project_path`, write a dev-server.json
 * inside that tmpdir whose `headCommit` is the older SHA, then submit an
 * evaluation report. Assert phase2.issues contains exactly the F-I4 audit
 * issue (severity=info, category=audit, message starting with "dev server is
 * <N> commits behind").
 *
 * Also covers the negative path: when the dev server's headCommit matches
 * HEAD (or no dev-server.json exists for the worktree), no audit issue is
 * injected.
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
const GENERATOR_SID = `f-i4-gen-${SUFFIX}`;
const EVALUATOR_SID = `f-i4-eval-${SUFFIX}`;
const STALE_FL_ID = `fl-f-i4-stale-${SUFFIX}`;
const FRESH_FL_ID = `fl-f-i4-fresh-${SUFFIX}`;
const NO_SERVER_FL_ID = `fl-f-i4-noserver-${SUFFIX}`;

function openServerDb(): Database.Database {
  const { dbPath } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const conn = new Database(dbPath);
  conn.pragma('busy_timeout = 5000');
  return conn;
}

function runGit(cwd: string, args: string[]): string {
  // Explicitly strip any inherited GIT_DIR / GIT_WORK_TREE / GIT_INDEX_FILE
  // env vars (husky/lint-staged sets them in the pre-commit hook context,
  // which would otherwise redirect git operations away from `cwd` into the
  // outer repo, producing wrong SHAs for these tmp fixtures).
  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  delete cleanEnv.GIT_DIR;
  delete cleanEnv.GIT_WORK_TREE;
  delete cleanEnv.GIT_INDEX_FILE;
  delete cleanEnv.GIT_OBJECT_DIRECTORY;
  delete cleanEnv.GIT_COMMON_DIR;
  cleanEnv.GIT_OPTIONAL_LOCKS = '0';
  cleanEnv.GIT_AUTHOR_NAME = 'F-I4 Regression';
  cleanEnv.GIT_AUTHOR_EMAIL = 'f-i4@example.com';
  cleanEnv.GIT_COMMITTER_NAME = 'F-I4 Regression';
  cleanEnv.GIT_COMMITTER_EMAIL = 'f-i4@example.com';
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: cleanEnv,
  })
    .toString()
    .trim();
}

function seedThrowAwayRepo(): { root: string; firstSha: string; headSha: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pge-f-i4-stale-'));
  runGit(root, ['init', '-q']);
  runGit(root, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(root, 'README.md'), 'initial\n');
  runGit(root, ['add', 'README.md']);
  runGit(root, ['commit', '-q', '-m', 'first']);
  const firstSha = runGit(root, ['rev-parse', '--short=7', 'HEAD']);

  fs.writeFileSync(path.join(root, 'README.md'), 'initial\nsecond\n');
  runGit(root, ['add', 'README.md']);
  runGit(root, ['commit', '-q', '-m', 'second']);
  const headSha = runGit(root, ['rev-parse', '--short=7', 'HEAD']);

  return { root, firstSha, headSha };
}

function writeDevServerJson(root: string, headCommit: string): void {
  const dir = path.join(root, '.claude-code-ui');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'dev-server.json'),
    JSON.stringify(
      {
        server: {
          pid: 999999,
          port: 0,
          startedAt: new Date('2026-01-01T00:00:00Z').toISOString(),
          worktree: 'f-i4-stale-fixture',
          command: 'npm run dev',
          mode: 'development',
          commitSha: headCommit,
          headCommit,
          headCommitAt: '2026-01-01T00:00:00Z',
        },
      },
      null,
      2
    )
  );
}

describe('Regression: PGE F-I4 dev-server-vs-HEAD audit issue injection', () => {
  let db: Database.Database;
  const cleanupDirs: string[] = [];
  let staleRoot: string;
  let staleFirstSha: string;
  let staleHeadSha: string;
  let freshRoot: string;
  let freshHeadSha: string;
  let noServerRoot: string;

  beforeAll(async () => {
    await testUtils.getAuthToken();
    db = openServerDb();

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(GENERATOR_SID, '/tmp/test-project');
    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(EVALUATOR_SID, '/tmp/test-project');

    // Stale fixture: HEAD is two commits ahead of dev-server.json headCommit
    ({ root: staleRoot, firstSha: staleFirstSha, headSha: staleHeadSha } = seedThrowAwayRepo());
    cleanupDirs.push(staleRoot);
    writeDevServerJson(staleRoot, staleFirstSha);

    // Fresh fixture: HEAD matches dev-server.json headCommit
    const fresh = seedThrowAwayRepo();
    freshRoot = fresh.root;
    freshHeadSha = fresh.headSha;
    cleanupDirs.push(freshRoot);
    writeDevServerJson(freshRoot, freshHeadSha);

    // No-server fixture: a git repo with no dev-server.json
    noServerRoot = seedThrowAwayRepo().root;
    cleanupDirs.push(noServerRoot);

    for (const [flId, projectPath] of [
      [STALE_FL_ID, staleRoot],
      [FRESH_FL_ID, freshRoot],
      [NO_SERVER_FL_ID, noServerRoot],
    ] as const) {
      db.prepare(
        'INSERT OR IGNORE INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, ?)'
      ).run(flId, GENERATOR_SID, projectPath, `F-I4 Regression ${flId}`);
    }

    db.prepare(
      'INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id) VALUES (?, ?, ?, ?)'
    ).run(GENERATOR_SID, 'generator', null, STALE_FL_ID);
    db.prepare(
      'INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id) VALUES (?, ?, ?, ?)'
    ).run(EVALUATOR_SID, 'evaluator', GENERATOR_SID, STALE_FL_ID);
  });

  afterAll(() => {
    if (db) {
      db.prepare(
        'DELETE FROM harness_reports WHERE session_id IN (?, ?) OR related_session_id IN (?, ?)'
      ).run(EVALUATOR_SID, GENERATOR_SID, EVALUATOR_SID, GENERATOR_SID);
      db.prepare('DELETE FROM harness_events WHERE feature_list_id IN (?, ?, ?)').run(
        STALE_FL_ID,
        FRESH_FL_ID,
        NO_SERVER_FL_ID
      );
      db.prepare('DELETE FROM harness_sessions WHERE session_id IN (?, ?)').run(
        GENERATOR_SID,
        EVALUATOR_SID
      );
      db.prepare('DELETE FROM feature_lists WHERE id IN (?, ?, ?)').run(
        STALE_FL_ID,
        FRESH_FL_ID,
        NO_SERVER_FL_ID
      );
      db.prepare('DELETE FROM app_sessions WHERE app_session_id IN (?, ?)').run(
        GENERATOR_SID,
        EVALUATOR_SID
      );
      db.close();
    }
    for (const dir of cleanupDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  });

  it('injects an audit info issue when dev-server.json headCommit is behind worktree HEAD', async () => {
    const reportId = `rpt-f-i4-stale-${SUFFIX}`;
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: GENERATOR_SID,
        featureListId: STALE_FL_ID,
        payload: {
          overall: 'pass',
          phase1: { status: 'pass' },
          phase2: { status: 'pass', issues: [] },
        },
      })
      .expect(201);

    const issues = res.body.data.payload.phase2.issues as Array<Record<string, unknown>>;
    expect(Array.isArray(issues)).toBe(true);
    const audit = issues.find((i) => i.severity === 'info' && i.category === 'audit');
    expect(audit).toBeDefined();
    expect(typeof audit?.message).toBe('string');
    expect(String(audit?.message)).toMatch(/dev server is \d+ commits behind/);
    expect(audit?.serverCommit).toBe(staleFirstSha);
    expect(audit?.branchHead).toBe(staleHeadSha);
    expect(audit?.commitsBehind).toBe(1);
  });

  it('does not inject an audit issue when dev-server.json headCommit matches worktree HEAD', async () => {
    const reportId = `rpt-f-i4-fresh-${SUFFIX}`;
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: GENERATOR_SID,
        featureListId: FRESH_FL_ID,
        payload: {
          overall: 'pass',
          phase1: { status: 'pass' },
          phase2: { status: 'pass', issues: [] },
        },
      })
      .expect(201);

    const issues = res.body.data.payload.phase2.issues as Array<Record<string, unknown>>;
    expect(issues).toEqual([]);
  });

  it('does not inject an audit issue when no dev-server.json exists for the worktree', async () => {
    const reportId = `rpt-f-i4-no-server-${SUFFIX}`;
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: GENERATOR_SID,
        featureListId: NO_SERVER_FL_ID,
        payload: {
          overall: 'pass',
          phase1: { status: 'pass' },
          phase2: { status: 'pass', issues: [] },
        },
      })
      .expect(201);

    const issues = res.body.data.payload.phase2.issues as Array<Record<string, unknown>>;
    expect(issues).toEqual([]);
  });

  it('exposes /harness/dev-server-info with serverCommit / branchHead / commitsBehind', async () => {
    const res = await request(BASE)
      .get(`${HARNESS}/dev-server-info`)
      .query({ feature_list_id: STALE_FL_ID })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.serverRunning).toBe(true);
    expect(res.body.data.serverCommit).toBe(staleFirstSha);
    expect(res.body.data.branchHead).toBe(staleHeadSha);
    expect(res.body.data.commitsBehind).toBe(1);
  });
});
