// server/__tests__/regressions/hub-agent-summary-column.test.ts
//
// Regression: hub-agent's loadRecentTriage() SELECTed a non-existent
// `content` column from master_messages (real column is `summary`).
// The SqliteError was swallowed by batch-router, producing a silent
// no-op every hub.router tick.

import { db } from '@server/database/connection';
import { loadRecentTriage } from '@server/services/hub-agent/agent';

const TAG = `hub-agent-summary-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

beforeEach(() => {
  db.prepare(`DELETE FROM master_messages WHERE from_session_id = ?`).run(TAG);
});
afterEach(() => {
  db.prepare(`DELETE FROM master_messages WHERE from_session_id = ?`).run(TAG);
});

describe('regression: hub-agent loadRecentTriage column name', () => {
  it('reads triage:* rows without throwing SqliteError on missing `content` column', () => {
    db.prepare(
      `
      INSERT INTO master_messages
        (from_session_id, from_project_path, type, summary, details)
      VALUES (?, ?, ?, ?, ?)
      `
    ).run(TAG, '/tmp/x', 'triage:investigate', 'sample summary text', JSON.stringify({ k: 'v' }));

    const rows = loadRecentTriage();
    const ours = rows.filter((r) => r.type === 'triage:investigate');
    expect(ours.length).toBeGreaterThanOrEqual(1);
    expect(ours.some((r) => r.summary === 'sample summary text')).toBe(true);
  });
});
