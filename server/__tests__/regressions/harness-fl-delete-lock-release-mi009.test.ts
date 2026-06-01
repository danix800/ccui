/**
 * Regression: MI-009 — fl_delete left feature_items.locked_by /
 * locked_at / assigned_session_id set, so owner Generators perpetually
 * thought they held the lock. Now softDeleteFeatureList clears those
 * fields in the same transaction.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { harnessDb } = await import('@server/harness/database/harness-db');
const { db } = await import('@server/database/connection');

describe('MI-009: fl_delete cascades lock release', () => {
  it('clears locked_by/locked_at/assigned_session_id on all items', () => {
    const flId = `fl-mi009-locks-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'sess-parent',
      projectPath: '/tmp/proj',
      name: 'fl-mi009-locks',
      maxIterations: 3,
      features: [
        { name: 'i1', acceptanceCriteria: 'a' },
        { name: 'i2', acceptanceCriteria: 'a' },
      ],
    });
    const fl = harnessDb.getFeatureList(flId)!;
    const items = fl.items;

    // Simulate items locked by some Generator session.
    db.prepare(
      "UPDATE feature_items SET locked_by = 'app-gen-x', locked_at = CURRENT_TIMESTAMP, assigned_session_id = 'app-gen-x' WHERE id = ?"
    ).run(items[0].id);
    db.prepare(
      "UPDATE feature_items SET locked_by = 'app-gen-x', locked_at = CURRENT_TIMESTAMP, assigned_session_id = 'app-gen-x' WHERE id = ?"
    ).run(items[1].id);

    harnessDb.softDeleteFeatureList(flId);

    const rows = db
      .prepare(
        'SELECT locked_by, locked_at, assigned_session_id FROM feature_items WHERE feature_list_id = ?'
      )
      .all(flId) as Array<{
      locked_by: string | null;
      locked_at: string | null;
      assigned_session_id: string | null;
    }>;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.locked_by).toBeNull();
      expect(row.locked_at).toBeNull();
      expect(row.assigned_session_id).toBeNull();
    }
  });
});
