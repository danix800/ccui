/**
 * Rename — Unit Tests
 *
 * Tests reference collection, conflict detection, edit plan generation.
 * Uses in-memory SQLite. Does NOT test actual file writes (dry_run only).
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { planRename } from '@server/code-intelligence/analysis/rename';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('planRename', () => {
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

    const f1 = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'h1');
    const f2 = store.upsertFile(projectId, 'src/user.ts', 'typescript', 'h2');

    store.upsertFileSymbols(f1.id, [
      {
        name: 'getUserName',
        kind: 'function',
        signature: '(id: string): string',
        lineStart: 10,
        lineEnd: 20,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertFileSymbols(f2.id, [
      {
        name: 'formatUser',
        kind: 'function',
        signature: '(u: User): string',
        lineStart: 5,
        lineEnd: 15,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // formatUser calls getUserName at line 10
    store.upsertReferences(f2.id, [{ symbolName: 'getUserName', line: 10, refKind: 'call' }]);
  });

  afterEach(() => {
    db.close();
  });

  it('generates edit plan for a simple rename', () => {
    const result = planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
      dryRun: true,
      includeTextSearch: false,
    });

    expect(result.symbol).toBe('getUserName');
    expect(result.newName).toBe('fetchUserName');
    expect(result.dryRun).toBe(true);
    expect(result.definition.file).toBe('src/main.ts');
    expect(result.edits.length).toBeGreaterThanOrEqual(2); // definition + call site
    expect(result.summary.filesAffected).toBeGreaterThanOrEqual(2);
  });

  it('detects shadowing conflict', () => {
    // Add a symbol with the new name in the same file
    const f1 = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'h1-v2');
    store.upsertFileSymbols(f1.id, [
      {
        name: 'getUserName',
        kind: 'function',
        signature: '(id: string): string',
        lineStart: 10,
        lineEnd: 20,
        exported: true,
        parentName: null,
        docComment: null,
      },
      {
        name: 'fetchUserName',
        kind: 'function',
        signature: '(): string',
        lineStart: 25,
        lineEnd: 30,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    const result = planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
      dryRun: true,
      includeTextSearch: false,
    });

    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings.some((w) => w.type === 'shadowing' || w.type === 'name_conflict')).toBe(
      true
    );
  });

  it('returns error for ambiguous symbol (multiple definitions)', () => {
    // Add a second definition of getUserName in a different file
    const f3 = store.upsertFile(projectId, 'src/other.ts', 'typescript', 'h3');
    store.upsertFileSymbols(f3.id, [
      {
        name: 'getUserName',
        kind: 'function',
        signature: '(): void',
        lineStart: 1,
        lineEnd: 5,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    expect(() => {
      planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
        dryRun: true,
        includeTextSearch: false,
      });
    }).toThrow(/ambiguous|multiple/i);
  });

  it('resolves ambiguity when file parameter is provided', () => {
    // Add a second definition of getUserName in a different file
    const f3 = store.upsertFile(projectId, 'src/other.ts', 'typescript', 'h3');
    store.upsertFileSymbols(f3.id, [
      {
        name: 'getUserName',
        kind: 'function',
        signature: '(): void',
        lineStart: 1,
        lineEnd: 5,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Without file → ambiguous
    expect(() => {
      planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
        dryRun: true,
        includeTextSearch: false,
      });
    }).toThrow(/ambiguous/i);

    // With file → resolves to the specified file
    const result = planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
      dryRun: true,
      includeTextSearch: false,
      file: 'src/main.ts',
    });
    expect(result.definition.file).toBe('src/main.ts');
    expect(result.edits.length).toBeGreaterThanOrEqual(1);
  });

  it('returns error when file parameter does not match any definition', () => {
    expect(() => {
      planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
        dryRun: true,
        includeTextSearch: false,
        file: 'src/nonexistent.ts',
      });
    }).toThrow(/not found in file/i);
  });

  it('returns error for unknown symbol', () => {
    expect(() => {
      planRename(store, projectId, '/test', 'nonExistent', 'newName', {
        dryRun: true,
        includeTextSearch: false,
      });
    }).toThrow(/not found/i);
  });

  it('includes definition edit in edit list', () => {
    const result = planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
      dryRun: true,
      includeTextSearch: false,
    });

    const defEdit = result.edits.find((e) => e.file === 'src/main.ts' && e.line === 10);
    expect(defEdit).toBeDefined();
    expect(defEdit!.oldText).toBe('getUserName');
    expect(defEdit!.newText).toBe('fetchUserName');
    expect(defEdit!.source).toBe('graph');
    expect(defEdit!.confidence).toBe(1.0);
  });

  it('detects ambiguity when same name exists in multiple files (exported or not)', () => {
    // Regression: ambiguity check should fire on cross-file same name regardless of export status
    const f3 = store.upsertFile(projectId, 'src/other.ts', 'typescript', 'h3');
    store.upsertFileSymbols(f3.id, [
      {
        name: 'getUserName',
        kind: 'function',
        signature: '(): void',
        lineStart: 1,
        lineEnd: 5,
        exported: false, // NOT exported — old code would not detect this as ambiguous
        parentName: null,
        docComment: null,
      },
    ]);

    expect(() => {
      planRename(store, projectId, '/test', 'getUserName', 'fetchUserName', {
        dryRun: true,
        includeTextSearch: false,
      });
    }).toThrow(/ambiguous/i);
  });
});
