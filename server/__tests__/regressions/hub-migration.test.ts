// server/__tests__/regressions/hub-migration.test.ts
//
// S5b Task 0.3 — confirm runMigrations() creates the 3 hub tables with
// the columns, CHECK constraints, and indexes the spec demands (§4.1-3).

import { db } from '@server/database/connection';

interface ColInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}
interface IdxInfo {
  name: string;
}

describe('regression: conductor_hub migration', () => {
  it('creates conductor_hub_rankings with required columns + CHECK', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_rankings)').all() as ColInfo[];
    const names = cols.map((c) => c.name).sort();
    expect(names).toEqual(
      [
        'id',
        'version',
        'task_ref',
        'task_origin',
        'task_id',
        'session_id',
        'project_path',
        'bucket',
        'rank_in_bucket',
        'rationale',
        'signals_summary',
        'ranked_at',
      ].sort()
    );

    const sql = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='conductor_hub_rankings'")
      .get() as { sql: string };
    expect(sql.sql).toMatch(
      /bucket\s+TEXT\s+NOT NULL\s+CHECK\s*\(bucket\s+IN\s*\('hot','warm','cool'\)\)/
    );
    expect(sql.sql).toMatch(/UNIQUE\s*\(version,\s*task_ref\)/);
  });

  it('creates conductor_hub_history with notes NOT NULL', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_history)').all() as ColInfo[];
    const notesCol = cols.find((c) => c.name === 'notes');
    expect(notesCol).toBeDefined();
    expect(notesCol!.notnull).toBe(1);
  });

  it('creates conductor_hub_user_signals with signal_type CHECK + indexes', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_user_signals)').all() as ColInfo[];
    expect(cols.map((c) => c.name).sort()).toEqual(
      ['id', 'task_ref', 'signal_type', 'payload', 'created_at', 'expires_at'].sort()
    );
    const sql = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='conductor_hub_user_signals'"
      )
      .get() as { sql: string };
    expect(sql.sql).toMatch(/signal_type\s+TEXT\s+NOT NULL\s+CHECK/);

    const idx = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='conductor_hub_user_signals'"
      )
      .all() as IdxInfo[];
    const idxNames = idx.map((i) => i.name);
    expect(idxNames).toEqual(
      expect.arrayContaining(['idx_hub_user_signals_task', 'idx_hub_user_signals_active'])
    );
  });
});
