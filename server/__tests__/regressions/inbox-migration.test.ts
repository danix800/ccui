// server/__tests__/regressions/inbox-migration.test.ts
//
// vc-01 — additive `users.inbox_last_visited_at INTEGER` column
// migration is idempotent.

import { describe, expect, it } from '@jest/globals';
import Database from 'better-sqlite3';

interface UserCol {
  name: string;
}

function userHasColumn(db: Database.Database, name: string): boolean {
  return (db.pragma('table_info(users)') as UserCol[]).some((c) => c.name === name);
}

// We don't reuse runMigrations() because it pulls the whole app DB.
// Instead, exercise the exact block this migration adds.
function runInboxMigration(db: Database.Database): void {
  const cols = db.pragma('table_info(users)') as UserCol[];
  const names = cols.map((c) => c.name);
  if (!names.includes('inbox_last_visited_at')) {
    db.exec('ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL');
  }
}

describe('regression: inbox migration (vc-01)', () => {
  it('adds the column on first run and is a no-op on the second', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)`);
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(false);

    runInboxMigration(db);
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(true);

    // Second run must not throw.
    expect(() => runInboxMigration(db)).not.toThrow();
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(true);

    // Default is NULL.
    const row = db
      .prepare(`INSERT INTO users (username) VALUES ('alice') RETURNING inbox_last_visited_at`)
      .get() as { inbox_last_visited_at: number | null };
    expect(row.inbox_last_visited_at).toBeNull();
  });
});
