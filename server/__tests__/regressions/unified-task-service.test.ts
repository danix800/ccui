/**
 * Regression: Unified Task Layer S1 — unified-task-service skeleton.
 *
 * unifiedTaskService.listAll / getBySession / getByFeatureList return UnifiedTask
 * rows merged across feature_items, session_tasks, and scheduler.job_runs.
 *
 * This file covers the skeleton (Task 2.1): empty-DB and unknown-id behaviors.
 * Task 2.2 adds the three-source aggregation tests below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { unifiedTaskService } = await import('@server/services/unified-task-service');

describe('unified-task-service skeleton (S1)', () => {
  it('listAll returns array (may be empty) for empty filters', async () => {
    const rows = await unifiedTaskService.listAll({});
    expect(Array.isArray(rows)).toBe(true);
  });

  it('getBySession returns empty array for unknown session', async () => {
    const rows = await unifiedTaskService.getBySession('does-not-exist-' + Date.now());
    expect(rows).toEqual([]);
  });

  it('getByFeatureList returns empty array for unknown feature list', async () => {
    const rows = await unifiedTaskService.getByFeatureList('does-not-exist-fl-' + Date.now());
    expect(rows).toEqual([]);
  });
});
