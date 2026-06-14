/**
 * Regression test: `removeProject` must use batched DELETEs to stay fast at
 * production scale.
 *
 * Earlier fix `4f4b1cb9` added `idx_ci_file_deps_to`, which made FK CASCADE
 * survivable for small-to-medium projects. But the CASCADE path is still
 * O(files × child_tables) — every parent row dispatches a separate child-side
 * DELETE statement, and SQLite has to walk the index per row even when nothing
 * matches. With 1000+ files across all child tables the per-row dispatch
 * dominates, and `pruneStaleProjects` at startup can still stall the CI
 * worker.
 *
 * Fix: bypass per-row CASCADE by doing chunked `WHERE file_id IN (...)` /
 * `WHERE symbol_id IN (...)` deletes inside a single transaction. Chunk size
 * stays below SQLITE_MAX_VARIABLE_NUMBER (≈999).
 *
 * Asserted invariants:
 *   1. Fixture of 1000 files × 5 symbols × 5 deps × 5 refs is removed in
 *      < 500 ms on commodity CI hardware.
 *   2. Every batched DELETE/UPDATE uses a covering index (no full scans).
 *      Plan check fails deterministically if a future migration drops an
 *      index, instead of relying on flaky wall-clock thresholds.
 *
 * The smaller `code-intelligence-cascade-perf.test.ts` (100 files smoke test)
 * stays in place; it guards the original FK CASCADE index. This test guards
 * the batched-delete path.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('CI store — removeProject scale (batched delete)', () => {
  let dbPath: string;
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    dbPath = path.join(os.tmpdir(), `ci-removeproject-scale-${Date.now()}-${process.pid}.db`);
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
        // ignore — WAL/SHM may not exist
      }
    }
  });

  it('removeProject with 1000 files × 5 symbols × 5 deps × 5 refs completes in < 500ms', () => {
    const projectPath = '/scale-fixture';
    const project = store.ensureProject(projectPath, 'scale-fixture');

    // 1000 files
    const fileIds: number[] = [];
    const insertFile = db.prepare(
      `INSERT INTO ci_files (project_id, path, language, hash, indexed_at)
       VALUES (?, ?, ?, ?, datetime('now'))`
    );
    const fillFiles = db.transaction(() => {
      for (let i = 0; i < 1000; i++) {
        const r = insertFile.run(project.id, `src/file${i}.ts`, 'typescript', `hash-${i}`);
        fileIds.push(Number(r.lastInsertRowid));
      }
    });
    fillFiles();

    // 5 symbols per file = 5000 symbols
    const symbolIds: number[] = [];
    const insertSymbol = db.prepare(
      `INSERT INTO ci_symbols (file_id, name, kind, line_start, line_end)
       VALUES (?, ?, ?, ?, ?)`
    );
    const fillSymbols = db.transaction(() => {
      for (const fid of fileIds) {
        for (let j = 0; j < 5; j++) {
          const r = insertSymbol.run(fid, `sym_${fid}_${j}`, 'function', 1, 10);
          symbolIds.push(Number(r.lastInsertRowid));
        }
      }
    });
    fillSymbols();

    // 5 deps per file (wrap-around) = 5000 deps
    const insertDep = db.prepare(
      'INSERT INTO ci_file_deps (from_file_id, to_file_id) VALUES (?, ?)'
    );
    const fillDeps = db.transaction(() => {
      for (let i = 0; i < fileIds.length; i++) {
        for (let j = 1; j <= 5; j++) {
          insertDep.run(fileIds[i], fileIds[(i + j) % fileIds.length]);
        }
      }
    });
    fillDeps();

    // 5 references per file = 5000 refs
    const insertRef = db.prepare(
      `INSERT INTO ci_references (symbol_id, from_file_id, from_line, ref_kind)
       VALUES (?, ?, ?, 'usage')`
    );
    const fillRefs = db.transaction(() => {
      for (let i = 0; i < fileIds.length; i++) {
        for (let j = 0; j < 5; j++) {
          insertRef.run(symbolIds[(i * 5 + j) % symbolIds.length], fileIds[i], j + 1);
        }
      }
    });
    fillRefs();

    // Sanity-check fixture
    expect((db.prepare('SELECT COUNT(*) n FROM ci_files').get() as { n: number }).n).toBe(1000);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_symbols').get() as { n: number }).n).toBe(5000);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_file_deps').get() as { n: number }).n).toBe(5000);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_references').get() as { n: number }).n).toBe(
      5000
    );

    // Time the removal
    const t0 = process.hrtime.bigint();
    const removed = store.removeProject(projectPath);
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1_000_000;

    expect(removed).toBe(true);
    expect(elapsedMs).toBeLessThan(500);

    // Everything must be gone
    expect((db.prepare('SELECT COUNT(*) n FROM ci_projects').get() as { n: number }).n).toBe(0);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_files').get() as { n: number }).n).toBe(0);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_symbols').get() as { n: number }).n).toBe(0);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_references').get() as { n: number }).n).toBe(0);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_file_deps').get() as { n: number }).n).toBe(0);
  });

  it('removeProject handles an empty project (no files) without errors', () => {
    const projectPath = '/empty-fixture';
    store.ensureProject(projectPath, 'empty-fixture');

    const removed = store.removeProject(projectPath);
    expect(removed).toBe(true);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_projects').get() as { n: number }).n).toBe(0);
  });

  it('removeProject is a no-op when project does not exist', () => {
    const removed = store.removeProject('/does-not-exist');
    expect(removed).toBe(false);
  });

  it('removeProject scales past SQLITE_MAX_VARIABLE_NUMBER (>999 file ids)', () => {
    // Chunking bug guard: if the implementation forgets to chunk, this 1500-id
    // case would throw `too many SQL variables` (SQLite limit ~999).
    const projectPath = '/chunk-fixture';
    const project = store.ensureProject(projectPath, 'chunk-fixture');
    const insertFile = db.prepare(
      `INSERT INTO ci_files (project_id, path, language, hash, indexed_at)
       VALUES (?, ?, ?, ?, datetime('now'))`
    );
    const fill = db.transaction(() => {
      for (let i = 0; i < 1500; i++) {
        insertFile.run(project.id, `src/file${i}.ts`, 'typescript', `hash-${i}`);
      }
    });
    fill();

    const removed = store.removeProject(projectPath);
    expect(removed).toBe(true);
    expect((db.prepare('SELECT COUNT(*) n FROM ci_files').get() as { n: number }).n).toBe(0);
  });

  it('every batched DELETE/UPDATE primary access path hits the expected index', () => {
    // Verify the primary access path of each statement removeProject issues
    // uses the expected covering index. Cascade aftermath (e.g. the implicit
    // `SCAN ci_symbols` triggered when a self-referential `parent_id` NO
    // ACTION FK validates) is out of scope here — that's a pre-existing
    // schema quirk this fix does not change.
    //
    // Use an IN-list with one placeholder — SQLite plan output is the same
    // shape as a multi-placeholder IN-list.
    const probes: Array<{ label: string; sql: string; expectedIndex: RegExp }> = [
      {
        label: 'ci_symbols by file_id',
        sql: 'DELETE FROM ci_symbols WHERE file_id IN (?)',
        expectedIndex: /idx_ci_symbols_file/,
      },
      {
        label: 'ci_references by symbol_id',
        sql: 'DELETE FROM ci_references WHERE symbol_id IN (?)',
        expectedIndex: /idx_ci_refs_symbol/,
      },
      {
        label: 'ci_references by from_file_id',
        sql: 'DELETE FROM ci_references WHERE from_file_id IN (?)',
        expectedIndex: /idx_ci_refs_from_file/,
      },
      {
        label: 'ci_file_deps by from_file_id',
        sql: 'DELETE FROM ci_file_deps WHERE from_file_id IN (?)',
        expectedIndex: /sqlite_autoindex_ci_file_deps_1|idx_ci_file_deps/,
      },
      {
        label: 'ci_file_deps by to_file_id',
        sql: 'DELETE FROM ci_file_deps WHERE to_file_id IN (?)',
        expectedIndex: /idx_ci_file_deps_to/,
      },
      {
        label: 'ci_import_specs by from_file_id',
        sql: 'DELETE FROM ci_import_specs WHERE from_file_id IN (?)',
        expectedIndex: /idx_ci_import_specs_from/,
      },
      {
        label: 'ci_import_specs by to_file_id (UPDATE)',
        sql: 'UPDATE ci_import_specs SET to_file_id = NULL WHERE to_file_id IN (?)',
        expectedIndex: /idx_ci_import_specs_to/,
      },
      {
        label: 'ci_files by id',
        sql: 'DELETE FROM ci_files WHERE id IN (?)',
        expectedIndex: /USING INTEGER PRIMARY KEY|sqlite_autoindex/,
      },
    ];

    for (const probe of probes) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${probe.sql}`).all(1) as Array<{
        detail: string;
      }>;
      const planText = plan.map((r) => r.detail).join('\n');
      expect({ probe: probe.label, planText }).toMatchObject({
        probe: probe.label,
        planText: expect.stringMatching(probe.expectedIndex),
      });
    }
  });
});
