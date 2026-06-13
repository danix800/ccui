/**
 * Regression test: ci_files.removeProject FK CASCADE must use an index.
 *
 * Production incident (2026-06-11): the CI worker hung for hours because
 * `removeProject` performed a FULL SCAN of ci_file_deps once per file via FK
 * CASCADE. The composite `UNIQUE(from_file_id, to_file_id)` index only covers
 * `from_file_id` as a prefix, so the cascade's implicit
 * `DELETE FROM ci_file_deps WHERE to_file_id = ?` had no usable index. With
 * ~200k rows in ci_file_deps and dozens of stale projects to prune at startup,
 * pruning a single project became O(N × rows_in_ci_file_deps) and blocked all
 * code-intelligence indexing.
 *
 * Fix: add `idx_ci_file_deps_to ON ci_file_deps(to_file_id)`.
 *
 * This test fixes the regression on two axes:
 *   1. Performance — removing a project with 5k file deps completes < 100 ms.
 *   2. Structural — `EXPLAIN QUERY PLAN` for the cascade's child-side delete
 *      reports a covering index search, not a full scan. The plan assertion
 *      protects against future schema edits that silently drop the index.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('CI store — removeProject FK CASCADE performance', () => {
  let dbPath: string;
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    // Use a real on-disk SQLite file — same engine path / WAL behavior as prod.
    // FK CASCADE semantics are identical for :memory: in better-sqlite3, but
    // using a file makes the test mirror production exactly.
    dbPath = path.join(os.tmpdir(), `ci-cascade-perf-${Date.now()}-${process.pid}.db`);
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterEach(() => {
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(dbPath + suffix);
      } catch {
        // Ignore — WAL/SHM may not exist if no checkpoint occurred.
      }
    }
  });

  it('removeProject with 100 files × 50 deps completes in < 100ms', () => {
    const projectPath = '/perf-fixture';
    const project = store.ensureProject(projectPath, 'perf-fixture');

    // Insert 100 files in a single transaction.
    const fileIds: number[] = [];
    const insertFiles = db.transaction(() => {
      for (let i = 0; i < 100; i++) {
        const f = store.upsertFile(project.id, `src/file${i}.ts`, 'typescript', `hash-${i}`);
        fileIds.push(f.id);
      }
    });
    insertFiles();

    // Insert 50 deps per file = 5000 rows. Each file imports the next 50
    // files (wrap-around) so every file appears as both `from` and `to`.
    const insertDep = db.prepare(
      'INSERT INTO ci_file_deps (from_file_id, to_file_id) VALUES (?, ?)'
    );
    const insertDeps = db.transaction(() => {
      for (let i = 0; i < fileIds.length; i++) {
        for (let j = 1; j <= 50; j++) {
          const toId = fileIds[(i + j) % fileIds.length];
          insertDep.run(fileIds[i], toId);
        }
      }
    });
    insertDeps();

    // Sanity-check the fixture before benchmarking.
    const depsBefore = db.prepare('SELECT COUNT(*) AS n FROM ci_file_deps').get() as { n: number };
    expect(depsBefore.n).toBe(5000);

    // Time the cascade.
    const t0 = process.hrtime.bigint();
    const removed = store.removeProject(projectPath);
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1_000_000;

    expect(removed).toBe(true);
    expect(elapsedMs).toBeLessThan(100);

    // Verify the cascade actually ran — both ci_files and ci_file_deps must
    // be empty. (FK CASCADE silently no-ops if `foreign_keys = OFF`; this
    // assertion guards against accidentally disabling pragmas.)
    const filesAfter = db.prepare('SELECT COUNT(*) AS n FROM ci_files').get() as { n: number };
    const depsAfter = db.prepare('SELECT COUNT(*) AS n FROM ci_file_deps').get() as {
      n: number;
    };
    expect(filesAfter.n).toBe(0);
    expect(depsAfter.n).toBe(0);
  });

  it('cascade child-side delete uses idx_ci_file_deps_to (not a full scan)', () => {
    // The cascade's implicit child-side delete is equivalent to
    // `DELETE FROM ci_file_deps WHERE to_file_id = ?`. Run EXPLAIN QUERY PLAN
    // on that exact form and assert SQLite chose an index, not a scan.
    //
    // Why this matters: a future migration that drops the index would make
    // the performance test above flake on slow machines but pass on fast
    // ones. The plan check fails deterministically.
    const plan = db
      .prepare('EXPLAIN QUERY PLAN DELETE FROM ci_file_deps WHERE to_file_id = ?')
      .all(1) as Array<{ detail: string }>;
    const planText = plan.map((row) => row.detail).join('\n');

    expect(planText).toMatch(/idx_ci_file_deps_to/);
    expect(planText).not.toMatch(/SCAN ci_file_deps\b(?!.*USING)/);
  });
});
