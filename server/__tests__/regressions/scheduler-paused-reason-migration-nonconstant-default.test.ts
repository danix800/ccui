/**
 * Regression test: the scheduled_jobs migration that adds `paused_reason` and
 * `last_resumed_at` must not use a non-constant DEFAULT in ALTER TABLE.
 *
 * Bug: `server/database/connection.ts` introduced (in commit 16b46c86) a
 * migration that ran:
 *
 *   ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;
 *   ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT NOT NULL
 *     DEFAULT (datetime('now'));
 *
 * SQLite forbids non-constant DEFAULT in ALTER TABLE ADD COLUMN — the
 * second ALTER throws `Cannot add a column with non-constant default`,
 * crashing the server at startup. Worse, because `db.exec()` auto-commits
 * each statement, the first ALTER had already committed when the second
 * failed → DB left in a half-migrated state (paused_reason present,
 * last_resumed_at missing). On next startup the gate
 * `if (!schedulerColNames.includes('paused_reason'))` was now false, so the
 * whole migration was silently skipped — the missing column was never added,
 * but the crash also "self-healed" because the gate skipped the bad ALTER.
 *
 * Fix: add columns as nullable (constant default = NULL is allowed) and
 * backfill via UPDATE. Gate must check BOTH columns so a half-migrated DB
 * recovers on next startup.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import Database from 'better-sqlite3';

interface ColInfo {
  name: string;
}

const MIN_SCHEDULED_JOBS_DDL = `
  CREATE TABLE scheduled_jobs (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    project_path    TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    schedule_type   TEXT NOT NULL,
    next_fire_time  TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

/**
 * Replica of the FIXED migration in server/database/connection.ts.
 * Kept in sync manually — if the production migration changes shape, update
 * this and re-run the test to confirm the contract still holds.
 */
function runSchedulerColumnsMigration(db: Database.Database): void {
  const cols = (db.pragma('table_info(scheduled_jobs)') as ColInfo[]).map((c) => c.name);
  const needsPausedReason = !cols.includes('paused_reason');
  const needsLastResumedAt = !cols.includes('last_resumed_at');
  if (!needsPausedReason && !needsLastResumedAt) return;
  if (needsPausedReason) {
    db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;`);
  }
  if (needsLastResumedAt) {
    db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT;`);
  }
  db.exec(`
    UPDATE scheduled_jobs SET paused_reason = 'manual'
      WHERE status = 'paused' AND paused_reason IS NULL;
    UPDATE scheduled_jobs SET last_resumed_at = COALESCE(updated_at, created_at, datetime('now'))
      WHERE last_resumed_at IS NULL OR last_resumed_at = '';
  `);
}

describe('scheduled_jobs migration — non-constant DEFAULT regression', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database.Database;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-mig-test-'));
    dbPath = path.join(tmpDir, 'test.db');
    db = new Database(dbPath);
    db.exec(MIN_SCHEDULED_JOBS_DDL);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('SQLite forbids non-constant DEFAULT in ALTER TABLE on a non-empty table (proves original bug)', () => {
    // SQLite only enforces the constant-default rule when the table has rows;
    // an empty-table ALTER would silently succeed and mask the bug. Production
    // DBs always have rows by the time the migration runs.
    db.prepare(
      `INSERT INTO scheduled_jobs (id, name, project_path, prompt, schedule_type, next_fire_time)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run('seed', 'n', '/p', 'pr', 'cron', '2026-01-01 00:00:00');

    expect(() =>
      db.exec(
        `ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT NOT NULL DEFAULT (datetime('now'));`
      )
    ).toThrow(/non-constant default/i);
  });

  it('fix: fresh table (no columns) → adds both columns + backfills', () => {
    db.prepare(
      `INSERT INTO scheduled_jobs (id, name, project_path, prompt, schedule_type, next_fire_time, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'job-1',
      'n',
      '/p',
      'pr',
      'cron',
      '2026-01-01 00:00:00',
      'paused',
      '2026-01-01 00:00:00',
      '2026-01-02 00:00:00'
    );

    runSchedulerColumnsMigration(db);

    const cols = (db.pragma('table_info(scheduled_jobs)') as ColInfo[]).map((c) => c.name);
    expect(cols).toContain('paused_reason');
    expect(cols).toContain('last_resumed_at');

    const row = db
      .prepare('SELECT paused_reason, last_resumed_at FROM scheduled_jobs WHERE id = ?')
      .get('job-1') as { paused_reason: string; last_resumed_at: string };
    expect(row.paused_reason).toBe('manual'); // status='paused' → backfilled
    expect(row.last_resumed_at).toBe('2026-01-02 00:00:00'); // = updated_at
  });

  it('fix: half-migrated table (paused_reason exists, last_resumed_at missing) → recovers', () => {
    // Simulate the post-crash state: first ALTER succeeded, second failed.
    db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;`);
    db.prepare(
      `INSERT INTO scheduled_jobs (id, name, project_path, prompt, schedule_type, next_fire_time, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'job-2',
      'n',
      '/p',
      'pr',
      'cron',
      '2026-01-01 00:00:00',
      'active',
      '2026-01-01 00:00:00',
      '2026-01-03 00:00:00'
    );

    runSchedulerColumnsMigration(db);

    const cols = (db.pragma('table_info(scheduled_jobs)') as ColInfo[]).map((c) => c.name);
    expect(cols).toContain('paused_reason');
    expect(cols).toContain('last_resumed_at');

    const row = db
      .prepare('SELECT last_resumed_at FROM scheduled_jobs WHERE id = ?')
      .get('job-2') as { last_resumed_at: string };
    expect(row.last_resumed_at).toBe('2026-01-03 00:00:00');
  });

  it('fix: fully-migrated table → migration is a no-op (idempotent)', () => {
    db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;`);
    db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT;`);
    db.prepare(
      `INSERT INTO scheduled_jobs (id, name, project_path, prompt, schedule_type, next_fire_time, status, created_at, updated_at, paused_reason, last_resumed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'job-3',
      'n',
      '/p',
      'pr',
      'cron',
      '2026-01-01 00:00:00',
      'paused',
      '2026-01-01 00:00:00',
      '2026-01-04 00:00:00',
      'consecutive_failures',
      '2026-01-05 00:00:00'
    );

    expect(() => runSchedulerColumnsMigration(db)).not.toThrow();

    const row = db
      .prepare('SELECT paused_reason, last_resumed_at FROM scheduled_jobs WHERE id = ?')
      .get('job-3') as { paused_reason: string; last_resumed_at: string };
    // Existing non-NULL values are NOT clobbered by the backfill.
    expect(row.paused_reason).toBe('consecutive_failures');
    expect(row.last_resumed_at).toBe('2026-01-05 00:00:00');
  });
});
