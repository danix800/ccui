/**
 * Code Intelligence — Unit Tests
 *
 * Tests for: Store CRUD, TypeScript parser, PageRank, skeleton generation.
 * Uses in-memory SQLite — no server required.
 */

import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

// ── Store CRUD tests ─────────────────────────────────────────────────────────

describe('CodeIntelligenceStore', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterEach(() => {
    db.close();
  });

  describe('project operations', () => {
    it('creates and retrieves a project', () => {
      const project = store.ensureProject('/test/project', 'test-project');
      expect(project.path).toBe('/test/project');
      expect(project.name).toBe('test-project');
      expect(project.id).toBeGreaterThan(0);
    });

    it('returns existing project on duplicate path', () => {
      const p1 = store.ensureProject('/test/project');
      const p2 = store.ensureProject('/test/project');
      expect(p1.id).toBe(p2.id);
    });

    it('gets project by path', () => {
      store.ensureProject('/test/project');
      const found = store.getProject('/test/project');
      expect(found).toBeDefined();
      expect(found!.path).toBe('/test/project');
    });

    it('returns undefined for missing project', () => {
      expect(store.getProject('/nonexistent')).toBeUndefined();
    });

    it('getAllProjects returns all projects', () => {
      store.ensureProject('/a');
      store.ensureProject('/b');
      const all = store.getAllProjects();
      expect(all.length).toBe(2);
    });
  });

  describe('file operations', () => {
    let projectId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
    });

    it('upserts and retrieves a file', () => {
      const file = store.upsertFile(projectId, 'src/index.ts', 'typescript', 'abc123');
      expect(file.path).toBe('src/index.ts');
      expect(file.hash).toBe('abc123');
    });

    it('updates hash on re-upsert', () => {
      store.upsertFile(projectId, 'src/index.ts', 'typescript', 'hash1');
      const updated = store.upsertFile(projectId, 'src/index.ts', 'typescript', 'hash2');
      expect(updated.hash).toBe('hash2');
    });

    it('isStale returns true for unknown file', () => {
      expect(store.isStale(projectId, 'new.ts', 'anyhash')).toBe(true);
    });

    it('isStale returns false for matching hash', () => {
      store.upsertFile(projectId, 'a.ts', 'typescript', 'myhash');
      expect(store.isStale(projectId, 'a.ts', 'myhash')).toBe(false);
    });

    it('isStale returns true for different hash', () => {
      store.upsertFile(projectId, 'a.ts', 'typescript', 'oldhash');
      expect(store.isStale(projectId, 'a.ts', 'newhash')).toBe(true);
    });

    it('deleteFile removes the file', () => {
      store.upsertFile(projectId, 'a.ts', 'typescript', 'h');
      store.deleteFile(projectId, 'a.ts');
      expect(store.getFile(projectId, 'a.ts')).toBeUndefined();
    });

    it('getFileCount counts files', () => {
      store.upsertFile(projectId, 'a.ts', 'typescript', 'h1');
      store.upsertFile(projectId, 'b.ts', 'typescript', 'h2');
      expect(store.getFileCount(projectId)).toBe(2);
    });
  });

  describe('symbol operations', () => {
    let projectId: number;
    let fileId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
      fileId = store.upsertFile(projectId, 'src/app.ts', 'typescript', 'hash').id;
    });

    it('inserts and queries symbols', () => {
      store.upsertFileSymbols(fileId, [
        {
          name: 'MyClass',
          kind: 'class',
          signature: 'class MyClass',
          lineStart: 1,
          lineEnd: 20,
          exported: true,
          parentName: null,
          docComment: null,
        },
        {
          name: 'doSomething',
          kind: 'method',
          signature: 'doSomething(): void',
          lineStart: 5,
          lineEnd: 10,
          exported: false,
          parentName: 'MyClass',
          docComment: '/** Does something */',
        },
      ]);

      const outline = store.getFileOutline(projectId, 'src/app.ts');
      expect(outline.length).toBe(2);
      expect(outline[0].name).toBe('MyClass');
      expect(outline[0].exported).toBe(true);
      expect(outline[1].name).toBe('doSomething');
      expect(outline[1].parentName).toBe('MyClass');
    });

    it('replaces symbols on re-upsert', () => {
      store.upsertFileSymbols(fileId, [
        {
          name: 'foo',
          kind: 'function',
          signature: null,
          lineStart: 1,
          lineEnd: 3,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);
      store.upsertFileSymbols(fileId, [
        {
          name: 'bar',
          kind: 'function',
          signature: null,
          lineStart: 1,
          lineEnd: 3,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      const outline = store.getFileOutline(projectId, 'src/app.ts');
      expect(outline.length).toBe(1);
      expect(outline[0].name).toBe('bar');
    });
  });

  describe('searchSymbols', () => {
    let projectId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
      const fileId = store.upsertFile(projectId, 'src/models.ts', 'typescript', 'h').id;
      store.upsertFileSymbols(fileId, [
        {
          name: 'UserService',
          kind: 'class',
          signature: 'class UserService',
          lineStart: 1,
          lineEnd: 50,
          exported: true,
          parentName: null,
          docComment: null,
        },
        {
          name: 'UserModel',
          kind: 'interface',
          signature: 'interface UserModel',
          lineStart: 55,
          lineEnd: 60,
          exported: true,
          parentName: null,
          docComment: null,
        },
        {
          name: 'helperFn',
          kind: 'function',
          signature: 'function helperFn()',
          lineStart: 65,
          lineEnd: 70,
          exported: false,
          parentName: null,
          docComment: null,
        },
      ]);
    });

    it('finds symbols by wildcard pattern', () => {
      const results = store.searchSymbols(projectId, 'User%');
      expect(results.length).toBe(2);
      expect(results.map((r) => r.name).sort()).toEqual(['UserModel', 'UserService']);
    });

    it('filters by kind', () => {
      const results = store.searchSymbols(projectId, 'User%', 'class');
      expect(results.length).toBe(1);
      expect(results[0].name).toBe('UserService');
    });

    it('filters exported only', () => {
      const results = store.searchSymbols(projectId, '%', undefined, true);
      expect(results.length).toBe(2); // UserService + UserModel, not helperFn
    });
  });

  describe('file dependency resolution (MEDIUM-6 fix)', () => {
    let projectId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
      store.upsertFile(projectId, 'src/utils.ts', 'typescript', 'h1');
      store.upsertFile(projectId, 'src/index.ts', 'typescript', 'h2');
    });

    it('resolves exact path', () => {
      const fromFile = store.upsertFile(projectId, 'src/app.ts', 'typescript', 'h3');
      store.upsertFileDeps(fromFile.id, [{ source: 'src/utils.ts', isRelative: true }], projectId);

      const deps = store.getFileDeps(projectId, 'src/app.ts', 'imports');
      expect(deps).toContain('src/utils.ts');
    });

    it('resolves path with extension fallback', () => {
      const fromFile = store.upsertFile(projectId, 'src/app.ts', 'typescript', 'h3');
      // Import without extension: './utils' → should resolve to 'src/utils.ts'
      store.upsertFileDeps(fromFile.id, [{ source: 'src/utils', isRelative: true }], projectId);

      const deps = store.getFileDeps(projectId, 'src/app.ts', 'imports');
      expect(deps).toContain('src/utils.ts');
    });
  });

  describe('recursive dependencies (MEDIUM-4 fix)', () => {
    let projectId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
      const a = store.upsertFile(projectId, 'a.ts', 'typescript', 'h1');
      const b = store.upsertFile(projectId, 'b.ts', 'typescript', 'h2');
      const c = store.upsertFile(projectId, 'c.ts', 'typescript', 'h3');

      // a → b → c
      store.upsertFileDeps(a.id, [{ source: 'b.ts', isRelative: true }], projectId);
      store.upsertFileDeps(b.id, [{ source: 'c.ts', isRelative: true }], projectId);
      // c has no deps
      store.upsertFileDeps(c.id, [], projectId);
    });

    it('depth=1 returns only direct imports', () => {
      const deps = store.getFileDepsRecursive(projectId, 'a.ts', 'imports', 1);
      expect(deps).toEqual(['b.ts']);
    });

    it('depth=2 returns transitive imports', () => {
      const deps = store.getFileDepsRecursive(projectId, 'a.ts', 'imports', 2);
      expect(deps.sort()).toEqual(['b.ts', 'c.ts']);
    });

    it('imported_by direction works', () => {
      const deps = store.getFileDepsRecursive(projectId, 'c.ts', 'imported_by', 2);
      expect(deps.sort()).toEqual(['a.ts', 'b.ts']);
    });
  });

  describe('skeleton-related queries', () => {
    let projectId: number;

    beforeEach(() => {
      projectId = store.ensureProject('/test/project').id;
      const fileId = store.upsertFile(projectId, 'main.ts', 'typescript', 'h').id;
      store.upsertFileSymbols(fileId, [
        {
          name: 'App',
          kind: 'class',
          signature: 'class App',
          lineStart: 1,
          lineEnd: 100,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);
    });

    it('getSymbolsWithRefCounts returns exported symbols', () => {
      const syms = store.getSymbolsWithRefCounts(projectId);
      expect(syms.length).toBe(1);
      expect(syms[0].name).toBe('App');
      expect(syms[0].exported).toBe(true);
      expect(syms[0].refCount).toBe(0);
    });

    it('skeleton cache round-trip', () => {
      expect(store.getSkeletonCache(projectId)).toBeNull();
      store.setSkeletonCache(projectId, 'skeleton content', 42);
      const cached = store.getSkeletonCache(projectId);
      expect(cached).toEqual({ content: 'skeleton content', tokenCount: 42 });
    });

    it('invalidateSkeletonCache clears cache', () => {
      store.setSkeletonCache(projectId, 'content', 10);
      store.invalidateSkeletonCache(projectId);
      expect(store.getSkeletonCache(projectId)).toBeNull();
    });

    it('getSkeletonCache respects TTL — returns null for expired cache', () => {
      store.setSkeletonCache(projectId, 'content', 10);

      // Backdate the generated_at to 2 hours ago
      db.prepare(
        `UPDATE ci_skeleton_cache SET generated_at = datetime('now', '-2 hours') WHERE project_id = ?`
      ).run(projectId);

      // TTL = 1 hour → cache should be expired
      const expired = store.getSkeletonCache(projectId, 60 * 60 * 1000);
      expect(expired).toBeNull();

      // TTL = 3 hours → cache should still be valid
      const valid = store.getSkeletonCache(projectId, 3 * 60 * 60 * 1000);
      expect(valid).toEqual({ content: 'content', tokenCount: 10 });

      // No TTL → always returns cache
      const noTtl = store.getSkeletonCache(projectId);
      expect(noTtl).toEqual({ content: 'content', tokenCount: 10 });
    });

    it('getTotalLoc estimates total lines', () => {
      // App goes from L1 to L100
      const loc = store.getTotalLoc(projectId);
      expect(loc).toBe(100);
    });
  });
});

// ── PageRank tests ──────────────────────────────────────────────────────────

// Import the skeleton module to test PageRank indirectly via generateSkeleton
describe('Skeleton generation (includes PageRank)', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let projectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
    projectId = store.ensureProject('/test/project', 'test').id;
  });

  afterEach(() => {
    db.close();
  });

  it('generates skeleton for a project with symbols', async () => {
    // Dynamically import to avoid module init issues
    const { generateSkeleton } = await import('@server/code-intelligence/skeleton');

    const file1 = store.upsertFile(projectId, 'src/core.ts', 'typescript', 'h1');
    const file2 = store.upsertFile(projectId, 'src/utils.ts', 'typescript', 'h2');

    store.upsertFileSymbols(file1.id, [
      {
        name: 'CoreEngine',
        kind: 'class',
        signature: 'class CoreEngine',
        lineStart: 1,
        lineEnd: 50,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    store.upsertFileSymbols(file2.id, [
      {
        name: 'formatDate',
        kind: 'function',
        signature: 'function formatDate(d: Date): string',
        lineStart: 1,
        lineEnd: 5,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Set up dependency: core imports utils
    store.upsertFileDeps(file1.id, [{ source: 'src/utils.ts', isRelative: true }], projectId);

    const result = generateSkeleton(store, projectId, { tokenBudget: 2000 });
    expect(result.content).toContain('test');
    expect(result.content).toContain('CoreEngine');
    expect(result.content).toContain('formatDate');
    expect(result.tokenCount).toBeGreaterThan(0);
    expect(result.tokenCount).toBeLessThanOrEqual(2000);
  });

  it('respects token budget', async () => {
    const { generateSkeleton } = await import('@server/code-intelligence/skeleton');

    const file = store.upsertFile(projectId, 'big.ts', 'typescript', 'h');
    const symbols = Array.from({ length: 50 }, (_, i) => ({
      name: `Symbol${i}`,
      kind: 'function' as const,
      signature: `function Symbol${i}(arg: SomeVeryLongTypeName): AnotherLongReturnType`,
      lineStart: i * 10 + 1,
      lineEnd: i * 10 + 9,
      exported: true,
      parentName: null,
      docComment: null,
    }));
    store.upsertFileSymbols(file.id, symbols);

    const result = generateSkeleton(store, projectId, { tokenBudget: 100 });
    expect(result.tokenCount).toBeLessThanOrEqual(100);
  });

  it('higher-scored symbols appear first in skeleton', async () => {
    const { generateSkeleton } = await import('@server/code-intelligence/skeleton');

    const hubFile = store.upsertFile(projectId, 'hub.ts', 'typescript', 'h1');
    const leafFile = store.upsertFile(projectId, 'leaf.ts', 'typescript', 'h2');

    // Hub: exported class with refs from other files → high score
    store.upsertFileSymbols(hubFile.id, [
      {
        name: 'Hub',
        kind: 'class',
        signature: 'class Hub',
        lineStart: 1,
        lineEnd: 100,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Leaf: unexported variable, no refs → low score
    store.upsertFileSymbols(leafFile.id, [
      {
        name: 'leaf',
        kind: 'variable',
        signature: 'const leaf = 1',
        lineStart: 1,
        lineEnd: 1,
        exported: true, // must be exported to appear in skeleton
        parentName: null,
        docComment: null,
      },
    ]);

    // Create deps: leaf imports hub (hub gets higher centrality)
    store.upsertFileDeps(leafFile.id, [{ source: 'hub.ts', isRelative: true }], projectId);

    const result = generateSkeleton(store, projectId, { tokenBudget: 2000 });
    const hubIdx = result.content.indexOf('Hub');
    const leafIdx = result.content.indexOf('leaf');

    // Hub should appear before leaf in the output
    expect(hubIdx).toBeLessThan(leafIdx);
  });
});

// ── Query engine progress feedback tests (P2-4) ────────────────────────────

describe('QueryEngine indexing progress feedback', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterEach(() => {
    db.close();
  });

  it('returns progress hint when project is not indexed but indexing is in progress', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => ({ indexed: 50, discovered: 200, done: false })
    );

    const result = engine.getOutline('/not/indexed/project', 'src/app.ts');
    expect(result.status).toBe('unavailable');
    expect(result.hint).toContain('50/200');
    expect(result.hint).toContain('25%');
  });

  it('returns default hint when no progress info available', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getSkeleton('/not/indexed/project');
    expect(result.status).toBe('unavailable');
    expect(result.hint).toContain('Project not indexed');
  });
});

// ── Store statistics tests (P2-5) ──────────────────────────────────────────

describe('CodeIntelligenceStore.getProjectStats / getGlobalStats', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterEach(() => {
    db.close();
  });

  it('returns correct per-project stats', () => {
    const project = store.ensureProject('/test/project');
    const file1 = store.upsertFile(project.id, 'a.ts', 'typescript', 'h1');
    const file2 = store.upsertFile(project.id, 'b.ts', 'typescript', 'h2');

    store.upsertFileSymbols(file1.id, [
      {
        name: 'Foo',
        kind: 'class',
        signature: 'class Foo',
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
      {
        name: 'bar',
        kind: 'method',
        signature: 'bar(): void',
        lineStart: 3,
        lineEnd: 5,
        exported: false,
        parentName: 'Foo',
        docComment: null,
      },
    ]);

    store.upsertFileSymbols(file2.id, [
      {
        name: 'baz',
        kind: 'function',
        signature: 'function baz()',
        lineStart: 1,
        lineEnd: 3,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Add a reference from b.ts to Foo
    store.upsertReferences(file2.id, [{ symbolName: 'Foo', line: 2, refKind: 'call' }]);

    // Add file deps
    store.upsertFileDeps(file2.id, [{ source: 'a.ts', isRelative: true }], project.id);

    const stats = store.getProjectStats(project.id);
    expect(stats.fileCount).toBe(2);
    expect(stats.symbolCount).toBe(3);
    expect(stats.referenceCount).toBe(1);
    expect(stats.fileDepCount).toBe(1);
  });

  it('returns correct global stats', () => {
    const p1 = store.ensureProject('/project1');
    const p2 = store.ensureProject('/project2');

    store.upsertFile(p1.id, 'a.ts', 'typescript', 'h1');
    store.upsertFile(p1.id, 'b.ts', 'typescript', 'h2');
    store.upsertFile(p2.id, 'c.ts', 'typescript', 'h3');

    const global = store.getGlobalStats();
    expect(global.projectCount).toBe(2);
    expect(global.totalFiles).toBe(3);
  });
});

// ── Reference kind filtering tests (P1-4) ────────────────────────────────────

describe('CodeIntelligenceStore.getCallers — kind filtering', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let projectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();

    projectId = store.ensureProject('/test/project').id;

    // Define a symbol 'myService' in service.ts
    const serviceFile = store.upsertFile(projectId, 'src/service.ts', 'typescript', 'h1');
    store.upsertFileSymbols(serviceFile.id, [
      {
        name: 'myService',
        kind: 'variable',
        signature: 'const myService = createService()',
        lineStart: 1,
        lineEnd: 1,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Reference 'myService' from app.ts with different ref kinds
    const appFile = store.upsertFile(projectId, 'src/app.ts', 'typescript', 'h2');
    store.upsertReferences(appFile.id, [
      { symbolName: 'myService', line: 5, refKind: 'call' },
      { symbolName: 'myService', line: 10, refKind: 'write' },
      { symbolName: 'myService', line: 15, refKind: 'import' },
    ]);
  });

  afterEach(() => {
    db.close();
  });

  it('returns all references when kind is "all"', () => {
    const refs = store.getCallers(projectId, 'myService', 'all');
    expect(refs.length).toBe(3);
  });

  it('filters by kind=call', () => {
    const refs = store.getCallers(projectId, 'myService', 'call');
    expect(refs.length).toBe(1);
    expect(refs[0].refKind).toBe('call');
    expect(refs[0].fromLine).toBe(5);
  });

  it('filters by kind=write (assignment)', () => {
    const refs = store.getCallers(projectId, 'myService', 'write');
    expect(refs.length).toBe(1);
    expect(refs[0].refKind).toBe('write');
    expect(refs[0].fromLine).toBe(10);
  });

  it('filters by kind=import', () => {
    const refs = store.getCallers(projectId, 'myService', 'import');
    expect(refs.length).toBe(1);
    expect(refs[0].refKind).toBe('import');
    expect(refs[0].fromLine).toBe(15);
  });
});

// ── TypeScript parser call/write extraction tests (P1-4) ──────────────────────
// NOTE: tree-sitter WASM loading is not supported in the jest/vm environment.
// Parser extraction behavior is validated via integration tests (watcher test)
// and by the store-level tests above which confirm ref_kind filtering works.
// The TypeScript parser's extractReferences() handles 'call' (call_expression)
// and 'write' (assignment_expression / augmented_assignment_expression).

// ── QueryEngine references with kind filtering (P1-4) ─────────────────────────

describe('QueryEngine.getReferences — kind filtering end-to-end', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterEach(() => {
    db.close();
  });

  it('filters references by kind=call via QueryEngine', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const project = store.ensureProject('/test/project');
    const defFile = store.upsertFile(project.id, 'src/service.ts', 'typescript', 'h1');
    store.upsertFileSymbols(defFile.id, [
      {
        name: 'fetchData',
        kind: 'function',
        signature: 'function fetchData(): Promise<Data>',
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    const callerFile = store.upsertFile(project.id, 'src/app.ts', 'typescript', 'h2');
    store.upsertReferences(callerFile.id, [
      { symbolName: 'fetchData', line: 3, refKind: 'call' },
      { symbolName: 'fetchData', line: 7, refKind: 'import' },
      { symbolName: 'fetchData', line: 12, refKind: 'write' },
    ]);

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    // Query all
    const allResult = engine.getReferences('/test/project', 'fetchData', 'all');
    expect(allResult.status).toBe('fresh');
    expect(allResult.data!.length).toBe(3);

    // Query calls only
    const callResult = engine.getReferences('/test/project', 'fetchData', 'call');
    expect(callResult.status).toBe('fresh');
    expect(callResult.data!.length).toBe(1);
    expect(callResult.data![0].refKind).toBe('call');
    expect(callResult.data![0].fromLine).toBe(3);

    // Query writes (assignment) only
    const writeResult = engine.getReferences('/test/project', 'fetchData', 'write');
    expect(writeResult.status).toBe('fresh');
    expect(writeResult.data!.length).toBe(1);
    expect(writeResult.data![0].refKind).toBe('write');
    expect(writeResult.data![0].fromLine).toBe(12);
  });
});
