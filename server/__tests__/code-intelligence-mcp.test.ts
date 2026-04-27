/**
 * Code Intelligence — MCP Endpoint + Fail-Safe Tests (P3-3)
 *
 * Tests:
 * 1. The 5 MCP API endpoints (skeleton, outline, references, dependencies, search)
 *    via mocked QueryEngine
 * 2. The FailSafeWrapper status propagation (fresh/stale/unavailable)
 */

import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

import type { QueryResult } from '@server/code-intelligence/types';

// ── FailSafeWrapper Tests ───────────────────────────────────────────────────

describe('FailSafeWrapper — status propagation', () => {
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

  it('preQueryCheck returns unavailable when watcher is degraded', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(
      store,
      () => ({ status: 'degraded' as const, reason: 'EMFILE: too many open files' }),
      () => null
    );

    const result = wrapper.preQueryCheck('/some/project');
    expect(wrapper.isFailure(result)).toBe(true);
    const qr = result as QueryResult<never>;
    expect(qr.status).toBe('unavailable');
    expect(qr.hint).toContain('Watcher degraded');
    expect(qr.hint).toContain('EMFILE');
  });

  it('preQueryCheck returns unavailable when project is not indexed', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = wrapper.preQueryCheck('/not/indexed');
    expect(wrapper.isFailure(result)).toBe(true);
    const qr = result as QueryResult<never>;
    expect(qr.status).toBe('unavailable');
    expect(qr.hint).toContain('Project not indexed');
  });

  it('preQueryCheck returns project when both checks pass', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    // Ensure a project exists in store
    store.ensureProject('/test/project');

    const wrapper = new FailSafeWrapper(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = wrapper.preQueryCheck('/test/project');
    expect(wrapper.isFailure(result)).toBe(false);
    expect((result as any).id).toBeGreaterThan(0);
    expect((result as any).path).toBe('/test/project');
  });

  it('preQueryCheck returns unavailable with progress hint during indexing', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => ({ indexed: 30, discovered: 100, done: false })
    );

    const result = wrapper.preQueryCheck('/not/yet/indexed');
    expect(wrapper.isFailure(result)).toBe(true);
    const qr = result as QueryResult<never>;
    expect(qr.status).toBe('unavailable');
    expect(qr.hint).toContain('30/100');
    expect(qr.hint).toContain('30%');
  });

  it('wrapWithFreshness returns fresh status for up-to-date file', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const project = store.ensureProject('/test/project');
    // Index a file (creates file entry with indexed_at = now)
    store.upsertFile(project.id, 'src/app.ts', 'typescript', 'hash123');

    const wrapper = new FailSafeWrapper(store);

    const result = wrapper.wrapWithFreshness(project, 'src/app.ts', [{ name: 'Foo' }]);
    expect(result.status).toBe('fresh');
    expect(result.data).toEqual([{ name: 'Foo' }]);
    expect(result.hint).toBeUndefined();
  });

  it('handleQueryError returns unavailable with fallback hint', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(store);

    const result = wrapper.handleQueryError(
      'testMethod',
      { error: 'something went wrong' },
      'Use grep instead.'
    );
    expect(result.status).toBe('unavailable');
    expect(result.hint).toBe('Use grep instead.');
  });

  it('buildProgressHint returns null when no progress function is provided', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(store);
    expect(wrapper.buildProgressHint('/any/path')).toBeNull();
  });

  it('buildProgressHint returns null when indexing is done', async () => {
    const { FailSafeWrapper } = await import('@server/code-intelligence/fail-safe');

    const wrapper = new FailSafeWrapper(store, undefined, () => ({
      indexed: 100,
      discovered: 100,
      done: true,
    }));

    expect(wrapper.buildProgressHint('/test/project')).toBeNull();
  });
});

// ── QueryEngine MCP endpoint-level tests ────────────────────────────────────

describe('QueryEngine — MCP endpoint methods', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let projectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();

    const project = store.ensureProject('/test/mcp-project');
    projectId = project.id;

    // Set up test data
    const file1 = store.upsertFile(projectId, 'src/service.ts', 'typescript', 'h1');
    const file2 = store.upsertFile(projectId, 'src/app.ts', 'typescript', 'h2');

    store.upsertFileSymbols(file1.id, [
      {
        name: 'UserService',
        kind: 'class',
        signature: 'class UserService',
        lineStart: 1,
        lineEnd: 50,
        exported: true,
        parentName: null,
        docComment: '/** Manages users */',
      },
      {
        name: 'getUser',
        kind: 'method',
        signature: 'getUser(id: string): User',
        lineStart: 10,
        lineEnd: 20,
        exported: false,
        parentName: 'UserService',
        docComment: null,
      },
    ]);

    store.upsertFileSymbols(file2.id, [
      {
        name: 'main',
        kind: 'function',
        signature: 'function main()',
        lineStart: 1,
        lineEnd: 10,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    store.upsertReferences(file2.id, [
      { symbolName: 'UserService', line: 3, refKind: 'import' },
      { symbolName: 'UserService', line: 5, refKind: 'instantiate' },
    ]);

    store.upsertFileDeps(file2.id, [{ source: 'src/service.ts', isRelative: true }], projectId);
  });

  afterEach(() => {
    db.close();
  });

  it('getOutline returns file symbols with fresh status', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getOutline('/test/mcp-project', 'src/service.ts', true);
    expect(result.status).toBe('fresh');
    expect(result.data).toBeDefined();
    expect(result.data!.length).toBe(2);
    expect(result.data![0].name).toBe('UserService');
    expect(result.data![1].name).toBe('getUser');
  });

  it('getOutline without includePrivate filters by exported/parent', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getOutline('/test/mcp-project', 'src/service.ts', false);
    expect(result.status).toBe('fresh');
    // Both should appear: UserService (exported) and getUser (has parentName)
    expect(result.data!.length).toBe(2);
  });

  it('getReferences returns callers with fresh status', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getReferences('/test/mcp-project', 'UserService', 'all');
    expect(result.status).toBe('fresh');
    expect(result.data!.length).toBe(2);
  });

  it('getDependencies returns imports and importedBy', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getDependencies('/test/mcp-project', 'src/app.ts', 'both', 1);
    expect(result.status).toBe('fresh');
    expect(result.data!.imports).toContain('src/service.ts');

    // importedBy for service.ts
    const result2 = engine.getDependencies('/test/mcp-project', 'src/service.ts', 'imported_by', 1);
    expect(result2.status).toBe('fresh');
    expect(result2.data!.importedBy).toContain('src/app.ts');
  });

  it('searchSymbols finds symbols by pattern', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.searchSymbols('/test/mcp-project', 'User%');
    expect(result.status).toBe('fresh');
    expect(result.data!.length).toBe(1);
    expect(result.data![0].name).toBe('UserService');
  });

  it('getSkeleton returns skeleton content', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    const result = engine.getSkeleton('/test/mcp-project', { tokenBudget: 2000 });
    expect(result.status).toBe('fresh');
    expect(result.data).toBeDefined();
    expect(result.data!.content).toContain('UserService');
    expect(result.data!.tokenCount).toBeGreaterThan(0);
  });

  it('all endpoints return unavailable when watcher is degraded', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'degraded' as const, reason: 'EMFILE' }),
      () => null
    );

    const outline = engine.getOutline('/test/mcp-project', 'src/service.ts');
    expect(outline.status).toBe('unavailable');
    expect(outline.hint).toContain('Watcher degraded');

    const refs = engine.getReferences('/test/mcp-project', 'UserService');
    expect(refs.status).toBe('unavailable');

    const deps = engine.getDependencies('/test/mcp-project', 'src/app.ts', 'both');
    expect(deps.status).toBe('unavailable');

    const search = engine.searchSymbols('/test/mcp-project', 'User%');
    expect(search.status).toBe('unavailable');

    const skeleton = engine.getSkeleton('/test/mcp-project');
    expect(skeleton.status).toBe('unavailable');
  });

  it('all endpoints return unavailable when project not indexed', async () => {
    const { QueryEngine } = await import('@server/code-intelligence/query');

    const engine = new QueryEngine(
      store,
      () => ({ status: 'running' as const, reason: null }),
      () => null
    );

    // Query a path that doesn't exist in the store
    const outline = engine.getOutline('/nonexistent/project', 'foo.ts');
    expect(outline.status).toBe('unavailable');

    const refs = engine.getReferences('/nonexistent/project', 'Foo');
    expect(refs.status).toBe('unavailable');

    const deps = engine.getDependencies('/nonexistent/project', 'foo.ts', 'imports');
    expect(deps.status).toBe('unavailable');

    const search = engine.searchSymbols('/nonexistent/project', 'Foo');
    expect(search.status).toBe('unavailable');

    const skeleton = engine.getSkeleton('/nonexistent/project');
    expect(skeleton.status).toBe('unavailable');
  });
});
