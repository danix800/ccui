/**
 * Detect Changes — Unit Tests
 *
 * Tests diff parsing, symbol mapping, impact expansion.
 * Uses mocked git output + in-memory SQLite.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import {
  parseDiffHunks,
  mapHunksToSymbols,
} from '@server/code-intelligence/analysis/detect-changes';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('parseDiffHunks', () => {
  it('parses unified diff into file+hunk list', () => {
    const diff = `diff --git a/src/foo.ts b/src/foo.ts
index abc..def 100644
--- a/src/foo.ts
+++ b/src/foo.ts
@@ -10,3 +10,5 @@ function foo() {
+  const x = 1;
+  const y = 2;
@@ -30,0 +32,2 @@
+function newFunc() {}
`;
    const hunks = parseDiffHunks(diff);
    expect(hunks).toHaveLength(2);
    expect(hunks[0]).toMatchObject({
      file: 'src/foo.ts',
      newStart: 10,
      newCount: 5,
    });
    expect(hunks[1]).toMatchObject({
      file: 'src/foo.ts',
      newStart: 32,
      newCount: 2,
    });
  });

  it('derives changeType correctly', () => {
    const diff = `diff --git a/src/bar.ts b/src/bar.ts
--- a/src/bar.ts
+++ b/src/bar.ts
@@ -5,0 +5,3 @@
+new lines
@@ -20,2 +23,0 @@
-deleted lines
@@ -30,2 +31,3 @@
 modified lines
`;
    const hunks = parseDiffHunks(diff);
    expect(hunks[0].changeType).toBe('add');
    expect(hunks[1].changeType).toBe('delete');
    expect(hunks[2].changeType).toBe('modify');
  });

  it('returns empty for empty diff', () => {
    expect(parseDiffHunks('')).toEqual([]);
  });

  it('handles multiple files in one diff', () => {
    const diff = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,2 +1,3 @@
+added line
diff --git a/src/b.ts b/src/b.ts
--- a/src/b.ts
+++ b/src/b.ts
@@ -5,1 +5,2 @@
+another line
`;
    const hunks = parseDiffHunks(diff);
    expect(hunks).toHaveLength(2);
    expect(hunks[0].file).toBe('src/a.ts');
    expect(hunks[1].file).toBe('src/b.ts');
  });
});

describe('mapHunksToSymbols', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let projectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
    const project = store.ensureProject('/test', 'test');
    projectId = project.id;

    const file = store.upsertFile(projectId, 'src/foo.ts', 'typescript', 'h1');
    store.upsertFileSymbols(file.id, [
      {
        name: 'funcFoo',
        kind: 'function',
        signature: null,
        lineStart: 5,
        lineEnd: 20,
        exported: true,
        parentName: null,
        docComment: null,
      },
      {
        name: 'funcBar',
        kind: 'function',
        signature: null,
        lineStart: 25,
        lineEnd: 40,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
  });

  afterEach(() => {
    db.close();
  });

  it('maps hunks to overlapping symbols', () => {
    const hunks = [
      {
        file: 'src/foo.ts',
        oldStart: 10,
        oldCount: 3,
        newStart: 10,
        newCount: 5,
        changeType: 'modify' as const,
      },
    ];

    const result = mapHunksToSymbols(store, projectId, hunks);
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('src/foo.ts');
    expect(result[0].directSymbols[0].name).toBe('funcFoo');
    expect(result[0].directSymbols[0].changeType).toBe('modify');
  });

  it('returns empty directSymbols for hunks with no symbol overlap', () => {
    const hunks = [
      {
        file: 'src/foo.ts',
        oldStart: 50,
        oldCount: 2,
        newStart: 50,
        newCount: 2,
        changeType: 'modify' as const,
      },
    ];

    const result = mapHunksToSymbols(store, projectId, hunks);
    expect(result[0]?.directSymbols ?? []).toHaveLength(0);
  });

  it('deduplicates symbols when multiple hunks overlap the same symbol', () => {
    const hunks = [
      {
        file: 'src/foo.ts',
        oldStart: 6,
        oldCount: 1,
        newStart: 6,
        newCount: 2,
        changeType: 'modify' as const,
      },
      {
        file: 'src/foo.ts',
        oldStart: 15,
        oldCount: 1,
        newStart: 16,
        newCount: 2,
        changeType: 'modify' as const,
      },
    ];

    const result = mapHunksToSymbols(store, projectId, hunks);
    expect(result).toHaveLength(1);
    // funcFoo should appear only once despite two hunks overlapping it
    const fooSymbols = result[0].directSymbols.filter((s) => s.name === 'funcFoo');
    expect(fooSymbols).toHaveLength(1);
  });

  it('maps hunks to multiple symbols when applicable', () => {
    const hunks = [
      {
        file: 'src/foo.ts',
        oldStart: 10,
        oldCount: 20,
        newStart: 10,
        newCount: 25,
        changeType: 'modify' as const,
      },
    ];

    const result = mapHunksToSymbols(store, projectId, hunks);
    expect(result).toHaveLength(1);
    // Both funcFoo (5-20) and funcBar (25-40) overlap 10-34
    expect(result[0].directSymbols).toHaveLength(2);
    expect(result[0].directSymbols.map((s) => s.name)).toContain('funcFoo');
    expect(result[0].directSymbols.map((s) => s.name)).toContain('funcBar');
  });

  it('labels existing symbol as modify when hunk is add-type inside symbol range', () => {
    // Regression: hunk with oldCount=0 (add) inside existing symbol should be "modify", not "add"
    const hunks = [
      {
        file: 'src/foo.ts',
        oldStart: 10,
        oldCount: 0, // pure insertion
        newStart: 10,
        newCount: 2, // 2 new lines
        changeType: 'add' as const, // hunk-level is "add"
      },
    ];

    const result = mapHunksToSymbols(store, projectId, hunks);
    expect(result).toHaveLength(1);
    expect(result[0].directSymbols[0].name).toBe('funcFoo');
    // funcFoo spans 5-20, hunk inserts at 10 — symbol exists, so it's "modify" not "add"
    expect(result[0].directSymbols[0].changeType).toBe('modify');
  });
});
