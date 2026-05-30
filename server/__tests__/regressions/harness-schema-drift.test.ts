import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

/**
 * Regression: PGE Sprint 3 F-N4 — `detectSchemaDrift` is the second built-in
 * `cmd_template` for fl_validate (after Sprint 3 F-I6+I7's spec-drift).
 *
 * It diffs columns declared by `CREATE TABLE` in `server/database/init.sql`
 * against the runtime ALTER TABLE migration arrays in
 * `server/harness/database/harness-db.ts`. Any column declared in init.sql
 * but missing from the runtime ALTER (or vice-versa) on the same table is
 * reported as drift. Common framework columns (id / created_at /
 * updated_at / deleted_at) are filtered to avoid false positives — those
 * are present in init.sql but typically not re-applied by runtime ALTER
 * (they exist from initial CREATE).
 *
 * The detector is plain filesystem parsing — no git spawn, so unlike
 * F-N3 fixtures it does not need scrubbedGitEnv().
 */

describe('vc-schema-drift detector', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-drift-'));
    fs.mkdirSync(path.join(tmpRoot, 'server', 'database'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'server', 'harness', 'database'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('detects drift when init.sql defines a column missing from runtime ALTER', async () => {
    fs.writeFileSync(
      path.join(tmpRoot, 'server/database/init.sql'),
      `CREATE TABLE foo (\n  id TEXT PRIMARY KEY,\n  alpha TEXT,\n  beta INTEGER,\n  gamma TEXT\n);\n`
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'server/harness/database/harness-db.ts'),
      `for (const { column, type } of [\n  { column: 'alpha', type: 'TEXT' },\n  { column: 'beta', type: 'INTEGER' },\n  // gamma is missing\n]) {\n  db.prepare(\`ALTER TABLE foo ADD COLUMN \${column} \${type}\`).run();\n}\n`
    );
    const { detectSchemaDrift } = await import('@server/harness/schema-drift');
    const drifts = await detectSchemaDrift({ workdir: tmpRoot });
    expect(drifts.length).toBeGreaterThan(0);
    expect(drifts[0].table).toBe('foo');
    expect(drifts[0].missingInRuntime).toContain('gamma');
  });

  it('returns empty when init.sql and runtime ALTER agree (with framework columns filtered)', async () => {
    fs.writeFileSync(
      path.join(tmpRoot, 'server/database/init.sql'),
      `CREATE TABLE foo (\n  id TEXT PRIMARY KEY,\n  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n  updated_at DATETIME DEFAULT NULL,\n  deleted_at DATETIME DEFAULT NULL,\n  alpha TEXT,\n  beta INTEGER\n);\n`
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'server/harness/database/harness-db.ts'),
      `for (const { column, type } of [\n  { column: 'alpha', type: 'TEXT' },\n  { column: 'beta', type: 'INTEGER' },\n]) {\n  db.prepare(\`ALTER TABLE foo ADD COLUMN \${column} \${type}\`).run();\n}\n`
    );
    const { detectSchemaDrift } = await import('@server/harness/schema-drift');
    expect(await detectSchemaDrift({ workdir: tmpRoot })).toEqual([]);
  });
});
