/**
 * Call Graph — Unit Tests
 *
 * Tests call chain traversal, cycle detection, graph output format.
 * Uses in-memory SQLite.
 */
import Database from 'better-sqlite3';

import { buildCallGraph } from '@server/code-intelligence/analysis/callgraph';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('buildCallGraph', () => {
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

    // Chain: main → helperA → helperB
    const f1 = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'h1');
    const f2 = store.upsertFile(projectId, 'src/helper-a.ts', 'typescript', 'h2');
    const f3 = store.upsertFile(projectId, 'src/helper-b.ts', 'typescript', 'h3');

    store.upsertFileSymbols(f1.id, [
      {
        name: 'main',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 20,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertFileSymbols(f2.id, [
      {
        name: 'helperA',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 15,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertFileSymbols(f3.id, [
      {
        name: 'helperB',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // main calls helperA, helperA calls helperB
    store.upsertReferences(f1.id, [{ symbolName: 'helperA', line: 5, refKind: 'call' }]);
    store.upsertReferences(f2.id, [{ symbolName: 'helperB', line: 3, refKind: 'call' }]);
  });

  afterEach(() => db.close());

  it('builds callee graph from root', () => {
    const result = buildCallGraph(store, projectId, 'main', {
      direction: 'callees',
      depth: 3,
    });

    expect(result.root.name).toBe('main');
    expect(result.nodes.length).toBeGreaterThanOrEqual(3);
    expect(result.edges.length).toBeGreaterThanOrEqual(2);

    // Verify edge from main → helperA exists
    const mainId = result.nodes.find((n) => n.name === 'main')?.id;
    const helperAId = result.nodes.find((n) => n.name === 'helperA')?.id;
    expect(result.edges.some((e) => e.from === mainId && e.to === helperAId)).toBe(true);
  });

  it('builds caller graph from leaf', () => {
    const result = buildCallGraph(store, projectId, 'helperB', {
      direction: 'callers',
      depth: 3,
    });

    expect(result.root.name).toBe('helperB');
    // helperA calls helperB, main calls helperA
    expect(result.nodes.length).toBeGreaterThanOrEqual(2);
  });

  it('builds both-direction graph', () => {
    const result = buildCallGraph(store, projectId, 'helperA', {
      direction: 'both',
      depth: 2,
    });

    expect(result.root.name).toBe('helperA');
    // Should have nodes for main (caller) and helperB (callee)
    const names = result.nodes.map((n) => n.name);
    expect(names).toContain('main');
    expect(names).toContain('helperB');
  });

  it('returns empty graph for unknown symbol', () => {
    const result = buildCallGraph(store, projectId, 'nonExistent', {
      direction: 'both',
      depth: 2,
    });

    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it('respects depth limit', () => {
    const result = buildCallGraph(store, projectId, 'main', {
      direction: 'callees',
      depth: 1,
    });

    // Only depth 1: main + helperA, not helperB
    expect(result.depth).toBe(1);
    const names = result.nodes.map((n) => n.name);
    expect(names).toContain('helperA');
    expect(names).not.toContain('helperB');
  });

  it('detects cycles without infinite loop', () => {
    // Add a cycle: helperB calls main
    const f1 = store.upsertFile(projectId, 'src/helper-b.ts', 'typescript', 'h3-v2');
    store.upsertFileSymbols(f1.id, [
      {
        name: 'helperB',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertReferences(f1.id, [
      { symbolName: 'helperB', line: 3, refKind: 'call' },
      { symbolName: 'main', line: 7, refKind: 'call' },
    ]);

    // Should not hang
    const result = buildCallGraph(store, projectId, 'main', {
      direction: 'callees',
      depth: 5,
    });

    expect(result.nodes.length).toBeGreaterThanOrEqual(1);
    expect(result.truncated).toBe(false);
  });

  it('truncates when MAX_NODES exceeded', () => {
    // Create 110 target symbols in separate files
    for (let i = 0; i < 110; i++) {
      const f = store.upsertFile(projectId, `src/gen-${i}.ts`, 'typescript', `gen-${i}`);
      store.upsertFileSymbols(f.id, [
        {
          name: `gen${i}`,
          kind: 'function',
          signature: null,
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);
    }

    // Re-create main with all references in one go
    const mainFile = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'h1-many');
    store.upsertFileSymbols(mainFile.id, [
      {
        name: 'main',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 200,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);
    // main calls all 110 gen functions
    const refs = Array.from({ length: 110 }, (_, i) => ({
      symbolName: `gen${i}`,
      line: i + 10,
      refKind: 'call' as const,
    }));
    store.upsertReferences(mainFile.id, refs);

    const result = buildCallGraph(store, projectId, 'main', {
      direction: 'callees',
      depth: 3,
    });

    expect(result.nodes.length).toBeLessThanOrEqual(100);
    expect(result.truncated).toBe(true);
  });

  it('filters test files by default', () => {
    // Add a test file that calls helperB
    const testFile = store.upsertFile(
      projectId,
      'src/__tests__/helper-b.test.ts',
      'typescript',
      'test-h'
    );
    store.upsertFileSymbols(testFile.id, [
      {
        name: 'testHelperB',
        kind: 'function',
        signature: null,
        lineStart: 1,
        lineEnd: 10,
        exported: false,
        parentName: null,
        docComment: null,
      },
    ]);
    store.upsertReferences(testFile.id, [{ symbolName: 'helperB', line: 5, refKind: 'call' }]);

    // Default (includeTests=false) should NOT include test callers
    const result = buildCallGraph(store, projectId, 'helperB', {
      direction: 'callers',
      depth: 3,
    });
    const names = result.nodes.map((n) => n.name);
    expect(names).not.toContain('testHelperB');

    // With includeTests=true should include test callers
    const resultWithTests = buildCallGraph(store, projectId, 'helperB', {
      direction: 'callers',
      depth: 3,
      includeTests: true,
    });
    const namesWithTests = resultWithTests.nodes.map((n) => n.name);
    expect(namesWithTests).toContain('testHelperB');
  });

  describe('file parameter disambiguation', () => {
    beforeEach(() => {
      // Add a second file with a same-named symbol "helperA"
      const f4 = store.upsertFile(projectId, 'src/alt.ts', 'typescript', 'h4');
      store.upsertFileSymbols(f4.id, [
        {
          name: 'helperA',
          kind: 'function',
          signature: null,
          lineStart: 1,
          lineEnd: 8,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);
    });

    it('selects the definition in the specified file', () => {
      const result = buildCallGraph(store, projectId, 'helperA', {
        direction: 'callees',
        depth: 2,
        file: 'src/helper-a.ts',
      });

      expect(result.root.file).toBe('src/helper-a.ts');
      expect(result.warnings).toBeUndefined();
    });

    it('returns empty graph with warning when file does not match any definition', () => {
      const result = buildCallGraph(store, projectId, 'helperA', {
        direction: 'callees',
        depth: 2,
        file: 'src/nonexistent.ts',
      });

      expect(result.nodes).toHaveLength(0);
      expect(result.edges).toHaveLength(0);
      expect(result.warnings).toBeDefined();
      expect(result.warnings![0]).toContain('not found in file');
    });

    it('emits homonym warning when file not specified and multiple definitions exist', () => {
      const result = buildCallGraph(store, projectId, 'helperA', {
        direction: 'callees',
        depth: 2,
      });

      expect(result.warnings).toBeDefined();
      expect(result.warnings!.some((w) => w.includes('also exists at'))).toBe(true);
    });
  });
});
