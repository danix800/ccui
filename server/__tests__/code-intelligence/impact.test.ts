/**
 * Impact Analysis — Unit Tests
 *
 * Tests BFS traversal, confidence decay, depth grouping, truncation.
 * Uses in-memory SQLite with a small call graph.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { analyzeImpact } from '@server/code-intelligence/analysis/impact';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('analyzeImpact', () => {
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

    // Build a chain: funcA → funcB → funcC (each calls the next)
    const fileA = store.upsertFile(projectId, 'src/a.ts', 'typescript', 'h1');
    const fileB = store.upsertFile(projectId, 'src/b.ts', 'typescript', 'h2');
    const fileC = store.upsertFile(projectId, 'src/c.ts', 'typescript', 'h3');

    store.upsertFileSymbols(fileA.id, [
      {
        name: 'funcA',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertFileSymbols(fileB.id, [
      {
        name: 'funcB',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertFileSymbols(fileC.id, [
      {
        name: 'funcC',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // funcA calls funcB, funcB calls funcC
    store.upsertReferences(fileA.id, [{ symbolName: 'funcB', line: 5, refKind: 'call' }]);
    store.upsertReferences(fileB.id, [{ symbolName: 'funcC', line: 5, refKind: 'call' }]);
  });

  afterEach(() => {
    db.close();
  });

  it('finds downstream impact (who depends on funcC)', () => {
    const result = analyzeImpact(store, projectId, 'funcC', {
      direction: 'downstream',
      maxDepth: 3,
      minConfidence: 0.5,
    });

    expect(result.target.name).toBe('funcC');
    expect(result.direction).toBe('downstream');
    // funcB calls funcC (depth 1), funcA calls funcB (depth 2)
    expect(result.byDepth[1]?.symbols.length).toBeGreaterThan(0);
    expect(result.byDepth[1].symbols[0].name).toBe('funcB');
    expect(result.totalAffected).toBeGreaterThanOrEqual(1);
  });

  it('finds upstream impact (what funcA depends on)', () => {
    const result = analyzeImpact(store, projectId, 'funcA', {
      direction: 'upstream',
      maxDepth: 3,
      minConfidence: 0.5,
    });

    expect(result.direction).toBe('upstream');
    // funcA calls funcB (depth 1)
    expect(result.byDepth[1]?.symbols.length).toBeGreaterThan(0);
    expect(result.byDepth[1].symbols[0].name).toBe('funcB');
  });

  it('applies confidence decay across depth', () => {
    const result = analyzeImpact(store, projectId, 'funcC', {
      direction: 'downstream',
      maxDepth: 3,
      minConfidence: 0.1,
    });

    if (result.byDepth[1] && result.byDepth[2]) {
      const depth1Conf = result.byDepth[1].symbols[0].confidence;
      const depth2Conf = result.byDepth[2].symbols[0].confidence;
      expect(depth2Conf).toBeLessThan(depth1Conf);
    }
  });

  it('respects minConfidence threshold', () => {
    const result = analyzeImpact(store, projectId, 'funcC', {
      direction: 'downstream',
      maxDepth: 3,
      minConfidence: 0.99,
    });

    // With 0.99 threshold, depth-2 nodes (confidence < 0.95*0.95=0.9025) should be excluded
    expect(result.byDepth[2]).toBeUndefined();
  });

  it('returns empty result for unknown symbol', () => {
    const result = analyzeImpact(store, projectId, 'nonExistent', {
      direction: 'downstream',
      maxDepth: 3,
      minConfidence: 0.5,
    });

    expect(result.totalAffected).toBe(0);
  });

  it('collects affectedFiles list', () => {
    const result = analyzeImpact(store, projectId, 'funcC', {
      direction: 'downstream',
      maxDepth: 3,
      minConfidence: 0.1,
    });

    expect(result.affectedFiles).toContain('src/b.ts');
  });
});
