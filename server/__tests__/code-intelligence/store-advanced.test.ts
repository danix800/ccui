/**
 * Store — Advanced query methods for graph traversal
 * Tests for: getSymbolCallersById, getSymbolCalleesById, getSymbolsByLineRange
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('Store advanced query methods', () => {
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

    // Set up test data: fileA has funcA which calls funcB in fileB
    const fileA = store.upsertFile(projectId, 'src/a.ts', 'typescript', 'hash-a');
    const fileB = store.upsertFile(projectId, 'src/b.ts', 'typescript', 'hash-b');

    store.upsertFileSymbols(fileA.id, [
      {
        name: 'funcA',
        kind: 'function',
        signature: '(): void',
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
        signature: '(): void',
        lineStart: 1,
        lineEnd: 5,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // funcA calls funcB at line 5
    store.upsertReferences(fileA.id, [{ symbolName: 'funcB', line: 5, refKind: 'call' }]);
  });

  afterEach(() => {
    db.close();
  });

  describe('getSymbolCallersById', () => {
    it('returns callers of a symbol by ID', () => {
      // Get funcB's symbol ID from DB
      const sym = db.prepare("SELECT id FROM ci_symbols WHERE name = 'funcB'").get() as {
        id: number;
      };
      const callers = store.getSymbolCallersById(projectId, sym.id);

      expect(callers.length).toBeGreaterThan(0);
      expect(callers[0]).toMatchObject({
        name: expect.any(String),
        file: 'src/a.ts',
        refKind: 'call',
      });
    });

    it('filters by ref_kind when specified', () => {
      const sym = db.prepare("SELECT id FROM ci_symbols WHERE name = 'funcB'").get() as {
        id: number;
      };
      const callers = store.getSymbolCallersById(projectId, sym.id, ['import']);
      expect(callers).toHaveLength(0);
    });
  });

  describe('getSymbolCalleesById', () => {
    it('returns callees of a symbol by ID', () => {
      const sym = db.prepare("SELECT id FROM ci_symbols WHERE name = 'funcA'").get() as {
        id: number;
      };
      const callees = store.getSymbolCalleesById(projectId, sym.id);

      expect(callees.length).toBeGreaterThan(0);
      expect(callees[0]).toMatchObject({
        name: 'funcB',
        file: 'src/b.ts',
      });
    });
  });

  describe('getSymbolsByLineRange', () => {
    it('returns symbols overlapping a line range', () => {
      const symbols = store.getSymbolsByLineRange(projectId, 'src/a.ts', 3, 7);
      expect(symbols.length).toBeGreaterThan(0);
      expect(symbols[0]).toMatchObject({ name: 'funcA' });
    });

    it('returns empty for non-overlapping range', () => {
      const symbols = store.getSymbolsByLineRange(projectId, 'src/a.ts', 100, 200);
      expect(symbols).toHaveLength(0);
    });
  });
});
