# Code Intelligence Advanced Tools — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 4 new code intelligence capabilities — Impact Analysis, Detect Changes, Call Graph, and Rename — all reusing the existing Tree-sitter + SQLite indexed data.

**Architecture:** New algorithm modules in `server/code-intelligence/analysis/`, exposed through QueryEngine methods, Express routes, and MCP tools. No schema changes, no indexer changes.

**Tech Stack:** TypeScript (analysis + query + routes), Python (MCP tools), SQLite (existing `ci_references`, `ci_symbols`, `ci_files`, `ci_file_deps` tables)

**Spec:** `docs/superpowers/specs/2026-05-12-code-intelligence-advanced-tools-design.md`

---

## File Structure

| Action | File                                                        | Responsibility                                                                               |
| ------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Modify | `server/code-intelligence/types.ts`                         | New type definitions for all 4 features                                                      |
| Modify | `server/code-intelligence/store.ts`                         | 3 new query methods: `getSymbolCallersById`, `getSymbolCalleesById`, `getSymbolsByLineRange` |
| Create | `server/code-intelligence/analysis/impact.ts`               | BFS + confidence decay algorithm                                                             |
| Create | `server/code-intelligence/analysis/detect-changes.ts`       | Git diff parsing + symbol mapping                                                            |
| Create | `server/code-intelligence/analysis/callgraph.ts`            | Call chain traversal → graph output                                                          |
| Create | `server/code-intelligence/analysis/rename.ts`               | Reference collection + conflict detection                                                    |
| Modify | `server/code-intelligence/query.ts`                         | 4 new engine methods delegating to analysis modules                                          |
| Modify | `server/routes/internal/code-intelligence.ts`               | 4 new API endpoints (3 GET + 1 POST)                                                         |
| Modify | `mcp-server/code_intelligence_tools.py`                     | 4 new MCP tool definitions                                                                   |
| Create | `server/__tests__/code-intelligence/impact.test.ts`         | Unit tests for impact analysis                                                               |
| Create | `server/__tests__/code-intelligence/detect-changes.test.ts` | Unit tests for detect changes                                                                |
| Create | `server/__tests__/code-intelligence/callgraph.test.ts`      | Unit tests for call graph                                                                    |
| Create | `server/__tests__/code-intelligence/rename.test.ts`         | Unit tests for rename                                                                        |

---

### Task 1: Shared Types

**Files:** Modify `server/code-intelligence/types.ts` (append after L151)

- [ ] **Step 1.1: Add new types to `types.ts`**

Append after the existing `QueryResult` type (L147-151):

```typescript
// ── Advanced tool types ───────────────────────────────────────────────────

/** Symbol node in graph traversals (Impact, CallGraph) */
export interface SymbolNode {
  symbolId: number;
  name: string;
  file: string;
  line: number;
  kind: SymbolKind;
  refKind: ReferenceKind;
}

/** Impact analysis result */
export interface ImpactResult {
  target: { name: string; file: string; line: number };
  direction: 'upstream' | 'downstream';
  byDepth: Record<
    number,
    {
      symbols: Array<{
        name: string;
        file: string;
        line: number;
        kind: string;
        confidence: number;
        via: string;
      }>;
    }
  >;
  affectedFiles: string[];
  totalAffected: number;
  truncated: boolean;
}

/** Detect changes result */
export interface DetectChangesResult {
  scope: string;
  baseRef?: string;
  changedFiles: Array<{
    path: string;
    directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number;
    }>;
    indirectSymbols?: Array<{
      name: string;
      kind: string;
      file: string;
      line: number;
      confidence: number;
      via: string;
    }>;
  }>;
  summary: {
    filesChanged: number;
    directSymbolsAffected: number;
    indirectSymbolsAffected: number;
  };
}

/** Call graph result */
export interface CallGraphResult {
  root: { name: string; file: string; line: number; kind: string };
  nodes: Array<{
    id: string;
    name: string;
    file: string;
    line: number;
    kind: string;
  }>;
  edges: Array<{
    from: string;
    to: string;
    line: number;
  }>;
  depth: number;
  truncated: boolean;
}

/** Rename result */
export interface RenameResult {
  symbol: string;
  newName: string;
  dryRun: boolean;
  definition: { file: string; line: number; kind: string };
  edits: Array<{
    file: string;
    line: number;
    oldText: string;
    newText: string;
    source: 'graph' | 'text_search';
    confidence: number;
  }>;
  warnings: Array<{
    type: 'shadowing' | 'name_conflict' | 'uncertain_match';
    message: string;
    file: string;
    line: number;
  }>;
  summary: {
    filesAffected: number;
    graphEdits: number;
    textSearchEdits: number;
    warningCount: number;
  };
  applied?: boolean;
}
```

- [ ] **Step 1.2: Run typecheck**

```bash
npx tsc --noEmit
```

- [ ] **Step 1.3: Commit**

```
feat(ci): add advanced tool types (Impact, DetectChanges, CallGraph, Rename)
```

---

### Task 2: Shared Store Methods

**Files:** Modify `server/code-intelligence/store.ts` (insert before `resetAllFileHashes` at L1012)

The existing `getCallers` (L410) takes `symbolName: string` and does name-based lookup. The new methods take `symbolId: number` for efficient graph traversal by ID.

- [ ] **Step 2.1: Write failing test for `getSymbolCallersById`**

Create `server/__tests__/code-intelligence/store-advanced.test.ts`:

```typescript
/**
 * Store — Advanced query methods for graph traversal
 * Tests for: getSymbolCallersById, getSymbolCalleesById, getSymbolsByLineRange
 */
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

  afterEach(() => db.close());

  describe('getSymbolCallersById', () => {
    it('returns callers of a symbol by ID', () => {
      // Get funcB's ID
      const defs = store.getDefinition(projectId, 'funcB');
      expect(defs.length).toBeGreaterThan(0);

      // Need to get symbolId from DB directly for now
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
```

- [ ] **Step 2.2: Run test, confirm it fails**

```bash
npx vitest run server/__tests__/code-intelligence/store-advanced.test.ts
```

Expected: fails because `getSymbolCallersById`, `getSymbolCalleesById`, `getSymbolsByLineRange` don't exist yet.

- [ ] **Step 2.3: Implement `getSymbolCallersById` in `store.ts`**

Insert before `resetAllFileHashes()` (L1012). This method finds the enclosing symbol at each reference site:

```typescript
  // ── Query: Symbol callers by ID (for graph traversal) ───────────────────

  getSymbolCallersById(
    projectId: number,
    symbolId: number,
    kinds?: string[]
  ): SymbolNode[] {
    let sql = `
      SELECT s2.id as symbol_id, s2.name, s2.kind, f.path as file,
             r.from_line as line, r.ref_kind
      FROM ci_references r
      JOIN ci_symbols s2 ON s2.file_id = r.from_file_id
        AND s2.line_start <= r.from_line
        AND s2.line_end >= r.from_line
      JOIN ci_files f ON f.id = r.from_file_id
      WHERE r.symbol_id = ? AND f.project_id = ?
    `;
    const params: (string | number)[] = [symbolId, projectId];

    if (kinds && kinds.length > 0) {
      sql += ` AND r.ref_kind IN (${kinds.map(() => '?').join(',')})`;
      params.push(...kinds);
    }

    sql += ' ORDER BY f.path, r.from_line';

    const rows = this.db.prepare(sql).all(...params) as Array<{
      symbol_id: number; name: string; kind: string; file: string; line: number; ref_kind: string;
    }>;

    return rows.map((r) => ({
      symbolId: r.symbol_id,
      name: r.name,
      file: r.file,
      line: r.line,
      kind: r.kind as SymbolKind,
      refKind: r.ref_kind as ReferenceKind,
    }));
  }
```

Add `SymbolNode` to the type import at the top of `store.ts` (L5-13).

- [ ] **Step 2.4: Implement `getSymbolCalleesById` in `store.ts`**

Insert right after `getSymbolCallersById`:

```typescript
  // ── Query: Symbol callees by ID (for graph traversal) ──────────────────

  getSymbolCalleesById(
    projectId: number,
    symbolId: number,
    kinds?: string[]
  ): SymbolNode[] {
    // Find the source symbol's line range, then find all references FROM that range
    const srcSym = this.db.prepare(`
      SELECT s.line_start, s.line_end, s.file_id
      FROM ci_symbols s
      WHERE s.id = ?
    `).get(symbolId) as { line_start: number; line_end: number; file_id: number } | undefined;

    if (!srcSym) return [];

    let sql = `
      SELECT s_target.id as symbol_id, s_target.name, s_target.kind,
             f2.path as file, r.from_line as line, r.ref_kind
      FROM ci_references r
      JOIN ci_symbols s_target ON s_target.id = r.symbol_id
      JOIN ci_files f2 ON f2.id = s_target.file_id
      WHERE r.from_file_id = ?
        AND r.from_line >= ? AND r.from_line <= ?
        AND f2.project_id = ?
    `;
    const params: (string | number)[] = [
      srcSym.file_id, srcSym.line_start, srcSym.line_end, projectId,
    ];

    if (kinds && kinds.length > 0) {
      sql += ` AND r.ref_kind IN (${kinds.map(() => '?').join(',')})`;
      params.push(...kinds);
    }

    sql += ' ORDER BY f2.path, r.from_line';

    const rows = this.db.prepare(sql).all(...params) as Array<{
      symbol_id: number; name: string; kind: string; file: string; line: number; ref_kind: string;
    }>;

    return rows.map((r) => ({
      symbolId: r.symbol_id,
      name: r.name,
      file: r.file,
      line: r.line,
      kind: r.kind as SymbolKind,
      refKind: r.ref_kind as ReferenceKind,
    }));
  }
```

- [ ] **Step 2.5: Implement `getSymbolsByLineRange` in `store.ts`**

Insert right after `getSymbolCalleesById`:

```typescript
  // ── Query: Symbols overlapping a line range ──────────────────────────────

  getSymbolsByLineRange(
    projectId: number,
    filePath: string,
    startLine: number,
    endLine: number
  ): Array<{
    id: number; name: string; kind: SymbolKind;
    lineStart: number; lineEnd: number; exported: boolean;
  }> {
    const rows = this.db.prepare(`
      SELECT s.id, s.name, s.kind, s.line_start, s.line_end, s.exported
      FROM ci_symbols s
      JOIN ci_files f ON s.file_id = f.id
      WHERE f.project_id = ? AND f.path = ?
        AND s.line_start <= ? AND s.line_end >= ?
      ORDER BY s.line_start
    `).all(projectId, filePath, endLine, startLine) as Array<{
      id: number; name: string; kind: string;
      line_start: number; line_end: number; exported: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind as SymbolKind,
      lineStart: r.line_start,
      lineEnd: r.line_end,
      exported: !!r.exported,
    }));
  }
```

- [ ] **Step 2.6: Run tests, confirm all pass**

```bash
npx vitest run server/__tests__/code-intelligence/store-advanced.test.ts
```

- [ ] **Step 2.7: Commit**

```
feat(ci): add store methods for graph traversal (getSymbolCallersById, getSymbolCalleesById, getSymbolsByLineRange)
```

---

### Task 3: Impact Analysis Algorithm

**Files:** Create `server/code-intelligence/analysis/impact.ts`

**Dependencies:** Task 1 (types), Task 2 (store methods)

This implements BFS with multiplicative confidence decay per the spec. The confidence floor map assigns edge weights by `ref_kind`, and path confidence = product of all edge weights along the path.

- [ ] **Step 3.1: Write failing test for impact analysis**

Create `server/__tests__/code-intelligence/impact.test.ts`:

```typescript
/**
 * Impact Analysis — Unit Tests
 *
 * Tests BFS traversal, confidence decay, depth grouping, truncation.
 * Uses in-memory SQLite with a small call graph.
 */
import Database from 'better-sqlite3';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import { analyzeImpact } from '@server/code-intelligence/analysis/impact';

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

  afterEach(() => db.close());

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
```

- [ ] **Step 3.2: Run test, confirm it fails**

```bash
npx vitest run server/__tests__/code-intelligence/impact.test.ts
```

- [ ] **Step 3.3: Create `analysis/` directory and implement `impact.ts`**

Create `server/code-intelligence/analysis/impact.ts`:

```typescript
import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { ImpactResult, ReferenceKind } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

/** Confidence floor per ref_kind — see spec for rationale */
const CONFIDENCE_MAP: Record<string, number> = {
  call: 0.95,
  extends: 0.9,
  instantiate: 0.9,
  import: 0.85,
  write: 0.8,
  type_ref: 0.7,
  usage: 0.6,
};

const MAX_RESULTS = 200;

export interface ImpactOptions {
  direction: 'upstream' | 'downstream';
  maxDepth?: number; // 1-10, default 3
  minConfidence?: number; // 0-1, default 0.5
  includeTests?: boolean; // default false
}

/**
 * BFS impact analysis with multiplicative confidence decay.
 *
 * For 'downstream': finds who depends on the target symbol (callers).
 * For 'upstream': finds what the target symbol depends on (callees).
 */
export function analyzeImpact(
  store: CodeIntelligenceStore,
  projectId: number,
  symbolName: string,
  options: ImpactOptions
): ImpactResult {
  const maxDepth = Math.max(1, Math.min(options.maxDepth ?? 3, 10));
  const minConfidence = options.minConfidence ?? 0.5;
  const includeTests = options.includeTests ?? false;

  // 1. Resolve symbol → definition (prefer exported)
  const defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    log.debug('Impact: symbol not found', { symbolName });
    return emptyResult(symbolName, options.direction);
  }

  const target = defs[0]; // First match (exported first due to ORDER BY)

  // Get symbol ID from DB
  const symRow = store['db']
    .prepare(
      `SELECT s.id FROM ci_symbols s
     JOIN ci_files f ON s.file_id = f.id
     WHERE f.project_id = ? AND s.name = ? AND f.path = ?
     ORDER BY s.exported DESC LIMIT 1`
    )
    .get(projectId, symbolName, target.file) as { id: number } | undefined;

  if (!symRow) return emptyResult(symbolName, options.direction);

  // 2. BFS
  const visited = new Set<number>();
  const byDepth: ImpactResult['byDepth'] = {};
  const affectedFilesSet = new Set<string>();
  let totalAffected = 0;
  let truncated = false;

  type QueueItem = { symbolId: number; depth: number; confidence: number };
  const queue: QueueItem[] = [{ symbolId: symRow.id, depth: 0, confidence: 1.0 }];
  visited.add(symRow.id);

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.depth >= maxDepth) continue;

    // Get neighbors based on direction
    const neighbors =
      options.direction === 'downstream'
        ? store.getSymbolCallersById(projectId, item.symbolId)
        : store.getSymbolCalleesById(projectId, item.symbolId);

    for (const neighbor of neighbors) {
      if (visited.has(neighbor.symbolId)) continue;
      if (!includeTests && isTestFile(neighbor.file)) continue;

      const edgeConfidence = CONFIDENCE_MAP[neighbor.refKind] ?? 0.6;
      const pathConfidence = item.confidence * edgeConfidence;

      if (pathConfidence < minConfidence) continue;

      visited.add(neighbor.symbolId);

      if (totalAffected >= MAX_RESULTS) {
        truncated = true;
        break;
      }

      const nextDepth = item.depth + 1;
      if (!byDepth[nextDepth]) byDepth[nextDepth] = { symbols: [] };

      byDepth[nextDepth].symbols.push({
        name: neighbor.name,
        file: neighbor.file,
        line: neighbor.line,
        kind: neighbor.kind,
        confidence: Math.round(pathConfidence * 1000) / 1000,
        via: neighbor.refKind,
      });

      affectedFilesSet.add(neighbor.file);
      totalAffected++;

      queue.push({ symbolId: neighbor.symbolId, depth: nextDepth, confidence: pathConfidence });
    }

    if (truncated) break;
  }

  return {
    target: { name: target.name, file: target.file, line: target.lineStart },
    direction: options.direction,
    byDepth,
    affectedFiles: [...affectedFilesSet].sort(),
    totalAffected,
    truncated,
  };
}

function emptyResult(symbolName: string, direction: 'upstream' | 'downstream'): ImpactResult {
  return {
    target: { name: symbolName, file: '', line: 0 },
    direction,
    byDepth: {},
    affectedFiles: [],
    totalAffected: 0,
    truncated: false,
  };
}

function isTestFile(filePath: string): boolean {
  return (
    /[._](?:test|spec)\.[jt]sx?$/.test(filePath) ||
    filePath.includes('__tests__/') ||
    filePath.includes('/test/')
  );
}
```

- [ ] **Step 3.4: Run test, confirm all pass**

```bash
npx vitest run server/__tests__/code-intelligence/impact.test.ts
```

- [ ] **Step 3.5: Commit**

```
feat(ci): add impact analysis algorithm (BFS + confidence decay)
```

---

### Task 4: Detect Changes Algorithm

**Files:** Create `server/code-intelligence/analysis/detect-changes.ts`

**Dependencies:** Task 1 (types), Task 2 (store methods), Task 3 (impact — for optional expansion)

- [ ] **Step 4.1: Write failing test for detect-changes**

Create `server/__tests__/code-intelligence/detect-changes.test.ts`:

```typescript
/**
 * Detect Changes — Unit Tests
 *
 * Tests diff parsing, symbol mapping, impact expansion.
 * Uses mocked git output + in-memory SQLite.
 */
import Database from 'better-sqlite3';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import {
  parseDiffHunks,
  mapHunksToSymbols,
} from '@server/code-intelligence/analysis/detect-changes';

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

  afterEach(() => db.close());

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

  it('returns empty for hunks with no symbol overlap', () => {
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
    // File is returned but with empty directSymbols
    expect(result[0]?.directSymbols ?? []).toHaveLength(0);
  });
});
```

- [ ] **Step 4.2: Run test, confirm it fails**

```bash
npx vitest run server/__tests__/code-intelligence/detect-changes.test.ts
```

- [ ] **Step 4.3: Implement `detect-changes.ts`**

Create `server/code-intelligence/analysis/detect-changes.ts`:

```typescript
import { execFileSync } from 'child_process';

import { createLogger } from '@server/utils/logger';

import { analyzeImpact } from '@server/code-intelligence/analysis/impact';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { DetectChangesResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

const HUNK_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/gm;
const FILE_RE = /^diff --git a\/(.*) b\/(.*)/gm;

export interface DiffHunk {
  file: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  changeType: 'add' | 'delete' | 'modify';
}

/**
 * Parse unified diff output into structured hunks.
 */
export function parseDiffHunks(diffOutput: string): DiffHunk[] {
  if (!diffOutput.trim()) return [];

  const hunks: DiffHunk[] = [];
  let currentFile = '';

  // Split by lines and process
  const lines = diffOutput.split('\n');
  for (const line of lines) {
    // Track current file
    const fileMatch = /^diff --git a\/(.*) b\/(.*)/.exec(line);
    if (fileMatch) {
      currentFile = fileMatch[2];
      continue;
    }

    // Parse hunk headers
    const hunkMatch = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line);
    if (hunkMatch && currentFile) {
      const oldStart = parseInt(hunkMatch[1]);
      const oldCount = parseInt(hunkMatch[2] ?? '1');
      const newStart = parseInt(hunkMatch[3]);
      const newCount = parseInt(hunkMatch[4] ?? '1');

      let changeType: DiffHunk['changeType'];
      if (oldCount === 0) changeType = 'add';
      else if (newCount === 0) changeType = 'delete';
      else changeType = 'modify';

      hunks.push({ file: currentFile, oldStart, oldCount, newStart, newCount, changeType });
    }
  }

  return hunks;
}

/**
 * Map diff hunks to overlapping symbols in the index.
 */
export function mapHunksToSymbols(
  store: CodeIntelligenceStore,
  projectId: number,
  hunks: DiffHunk[]
): Array<{
  path: string;
  directSymbols: Array<{
    name: string;
    kind: string;
    line: number;
    changeType: 'add' | 'delete' | 'modify';
    confidence: number;
  }>;
}> {
  // Group hunks by file
  const byFile = new Map<string, DiffHunk[]>();
  for (const h of hunks) {
    const list = byFile.get(h.file) ?? [];
    list.push(h);
    byFile.set(h.file, list);
  }

  const results: Array<{
    path: string;
    directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number;
    }>;
  }> = [];

  for (const [file, fileHunks] of byFile) {
    const seenSymbols = new Set<string>();
    const directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number;
    }> = [];

    for (const hunk of fileHunks) {
      const startLine = hunk.newStart;
      const endLine = hunk.newStart + Math.max(hunk.newCount - 1, 0);
      const overlapping = store.getSymbolsByLineRange(projectId, file, startLine, endLine);

      for (const sym of overlapping) {
        const key = `${file}:${sym.name}:${sym.lineStart}`;
        if (seenSymbols.has(key)) continue;
        seenSymbols.add(key);

        directSymbols.push({
          name: sym.name,
          kind: sym.kind,
          line: sym.lineStart,
          changeType: hunk.changeType,
          confidence: 1.0,
        });
      }
    }

    results.push({ path: file, directSymbols });
  }

  return results;
}

export type DetectChangesScope = 'unstaged' | 'staged' | 'all' | 'compare';

export interface DetectChangesOptions {
  scope?: DetectChangesScope; // default 'all'
  baseRef?: string; // required when scope='compare'
  expandImpact?: boolean; // default true
  impactDepth?: number; // default 1
}

/**
 * Full detect-changes pipeline: git diff → parse → symbol map → optional impact expansion.
 */
export function detectChanges(
  store: CodeIntelligenceStore,
  projectId: number,
  projectPath: string,
  options: DetectChangesOptions
): DetectChangesResult {
  const scope = options.scope ?? 'all';
  const expandImpact = options.expandImpact ?? true;
  const impactDepth = options.impactDepth ?? 1;

  // 1. Build git diff args
  const args = ['diff', '-U0', '--no-color'];
  switch (scope) {
    case 'unstaged':
      break; // default: working tree vs index
    case 'staged':
      args.push('--staged');
      break;
    case 'all':
      args.push('HEAD');
      break;
    case 'compare':
      if (!options.baseRef) throw new Error('baseRef is required when scope=compare');
      args.push(options.baseRef);
      break;
  }

  // 2. Execute git diff
  let diffOutput: string;
  try {
    diffOutput = execFileSync('git', args, {
      cwd: projectPath,
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf-8',
    });
  } catch (err: unknown) {
    log.warn('git diff failed', { scope, err });
    diffOutput = '';
  }

  // 3. Parse + map
  const hunks = parseDiffHunks(diffOutput);
  const fileResults = mapHunksToSymbols(store, projectId, hunks);

  // 4. Optional impact expansion
  const changedFiles: DetectChangesResult['changedFiles'] = fileResults.map((fr) => {
    const entry: DetectChangesResult['changedFiles'][number] = {
      path: fr.path,
      directSymbols: fr.directSymbols,
    };

    if (expandImpact && fr.directSymbols.length > 0) {
      const indirectSymbols: Array<{
        name: string;
        kind: string;
        file: string;
        line: number;
        confidence: number;
        via: string;
      }> = [];
      const seen = new Set<string>();

      for (const ds of fr.directSymbols) {
        const impact = analyzeImpact(store, projectId, ds.name, {
          direction: 'downstream',
          maxDepth: impactDepth,
          minConfidence: 0.5,
        });

        for (const [, group] of Object.entries(impact.byDepth)) {
          for (const sym of group.symbols) {
            const key = `${sym.file}:${sym.name}:${sym.line}`;
            if (!seen.has(key)) {
              seen.add(key);
              indirectSymbols.push({ ...sym, via: ds.name });
            }
          }
        }
      }

      if (indirectSymbols.length > 0) {
        entry.indirectSymbols = indirectSymbols;
      }
    }

    return entry;
  });

  // 5. Summary
  let directCount = 0;
  let indirectCount = 0;
  for (const cf of changedFiles) {
    directCount += cf.directSymbols.length;
    indirectCount += cf.indirectSymbols?.length ?? 0;
  }

  return {
    scope,
    baseRef: options.baseRef,
    changedFiles,
    summary: {
      filesChanged: changedFiles.length,
      directSymbolsAffected: directCount,
      indirectSymbolsAffected: indirectCount,
    },
  };
}
```

- [ ] **Step 4.4: Run tests, confirm all pass**

```bash
npx vitest run server/__tests__/code-intelligence/detect-changes.test.ts
```

- [ ] **Step 4.5: Commit**

```
feat(ci): add detect-changes algorithm (diff parsing + symbol mapping + impact expansion)
```

---

### Task 5: Call Graph Algorithm

**Files:** Create `server/code-intelligence/analysis/callgraph.ts`

**Dependencies:** Task 1 (types), Task 2 (store methods)

Simpler than Impact — no confidence, only `ref_kind='call'`, outputs a graph (nodes + edges) instead of a depth-grouped list.

- [ ] **Step 5.1: Write failing test for call graph**

Create `server/__tests__/code-intelligence/callgraph.test.ts`:

```typescript
/**
 * Call Graph — Unit Tests
 *
 * Tests call chain traversal, cycle detection, graph output format.
 * Uses in-memory SQLite.
 */
import Database from 'better-sqlite3';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import { buildCallGraph } from '@server/code-intelligence/analysis/callgraph';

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
});
```

- [ ] **Step 5.2: Run test, confirm it fails**

```bash
npx vitest run server/__tests__/code-intelligence/callgraph.test.ts
```

- [ ] **Step 5.3: Implement `callgraph.ts`**

Create `server/code-intelligence/analysis/callgraph.ts`:

```typescript
import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { CallGraphResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

const MAX_NODES = 100;

export interface CallGraphOptions {
  direction: 'callers' | 'callees' | 'both';
  depth?: number; // 1-5, default 2
  includeTests?: boolean; // default false
}

/**
 * Build a call graph rooted at a symbol.
 *
 * Unlike Impact, this only follows `ref_kind='call'` edges
 * and outputs a graph (nodes + edges) structure.
 */
export function buildCallGraph(
  store: CodeIntelligenceStore,
  projectId: number,
  symbolName: string,
  options: CallGraphOptions
): CallGraphResult {
  const maxDepth = Math.max(1, Math.min(options.depth ?? 2, 5));
  const includeTests = options.includeTests ?? false;

  // Resolve symbol
  const defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    log.debug('CallGraph: symbol not found', { symbolName });
    return {
      root: { name: symbolName, file: '', line: 0, kind: '' },
      nodes: [],
      edges: [],
      depth: maxDepth,
      truncated: false,
    };
  }

  const target = defs[0];
  const symRow = store['db']
    .prepare(
      `SELECT s.id FROM ci_symbols s
     JOIN ci_files f ON s.file_id = f.id
     WHERE f.project_id = ? AND s.name = ? AND f.path = ?
     ORDER BY s.exported DESC LIMIT 1`
    )
    .get(projectId, symbolName, target.file) as { id: number } | undefined;

  if (!symRow) {
    return {
      root: { name: symbolName, file: '', line: 0, kind: '' },
      nodes: [],
      edges: [],
      depth: maxDepth,
      truncated: false,
    };
  }

  const nodeMap = new Map<
    number,
    { id: string; name: string; file: string; line: number; kind: string }
  >();
  const edges: CallGraphResult['edges'] = [];
  let truncated = false;

  function makeNodeId(file: string, name: string): string {
    return `${file}:${name}`;
  }

  // Add root node
  const rootNodeId = makeNodeId(target.file, target.name);
  nodeMap.set(symRow.id, {
    id: rootNodeId,
    name: target.name,
    file: target.file,
    line: target.lineStart,
    kind: target.kind,
  });

  type QueueItem = { symbolId: number; depth: number; traverseDirection: 'callers' | 'callees' };
  const visited = new Map<string, Set<number>>(); // direction → visited IDs
  visited.set('callers', new Set([symRow.id]));
  visited.set('callees', new Set([symRow.id]));

  const queue: QueueItem[] = [];

  if (options.direction === 'callers' || options.direction === 'both') {
    queue.push({ symbolId: symRow.id, depth: 0, traverseDirection: 'callers' });
  }
  if (options.direction === 'callees' || options.direction === 'both') {
    queue.push({ symbolId: symRow.id, depth: 0, traverseDirection: 'callees' });
  }

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.depth >= maxDepth) continue;

    const neighbors =
      item.traverseDirection === 'callers'
        ? store.getSymbolCallersById(projectId, item.symbolId, ['call'])
        : store.getSymbolCalleesById(projectId, item.symbolId, ['call']);

    const dirVisited = visited.get(item.traverseDirection)!;

    for (const neighbor of neighbors) {
      if (dirVisited.has(neighbor.symbolId)) continue;
      if (!includeTests && isTestFile(neighbor.file)) continue;

      if (nodeMap.size >= MAX_NODES) {
        truncated = true;
        break;
      }

      dirVisited.add(neighbor.symbolId);

      const neighborNodeId = makeNodeId(neighbor.file, neighbor.name);
      if (!nodeMap.has(neighbor.symbolId)) {
        nodeMap.set(neighbor.symbolId, {
          id: neighborNodeId,
          name: neighbor.name,
          file: neighbor.file,
          line: neighbor.line,
          kind: neighbor.kind,
        });
      }

      const existingNode = nodeMap.get(item.symbolId)!;
      const newNode = nodeMap.get(neighbor.symbolId)!;

      // Edge direction: caller → callee
      if (item.traverseDirection === 'callers') {
        edges.push({ from: newNode.id, to: existingNode.id, line: neighbor.line });
      } else {
        edges.push({ from: existingNode.id, to: newNode.id, line: neighbor.line });
      }

      queue.push({
        symbolId: neighbor.symbolId,
        depth: item.depth + 1,
        traverseDirection: item.traverseDirection,
      });
    }

    if (truncated) break;
  }

  return {
    root: { name: target.name, file: target.file, line: target.lineStart, kind: target.kind },
    nodes: [...nodeMap.values()],
    edges,
    depth: maxDepth,
    truncated,
  };
}

function isTestFile(filePath: string): boolean {
  return (
    /[._](?:test|spec)\.[jt]sx?$/.test(filePath) ||
    filePath.includes('__tests__/') ||
    filePath.includes('/test/')
  );
}
```

- [ ] **Step 5.4: Run tests, confirm all pass**

```bash
npx vitest run server/__tests__/code-intelligence/callgraph.test.ts
```

- [ ] **Step 5.5: Commit**

```
feat(ci): add call graph algorithm (BFS call chain traversal → graph output)
```

---

### Task 6: Rename Algorithm

**Files:** Create `server/code-intelligence/analysis/rename.ts`

**Dependencies:** Task 1 (types), Task 2 (store methods)

Most complex algorithm — two-phase reference collection (graph + ripgrep fallback), conflict detection, and optional file writing.

- [ ] **Step 6.1: Write failing test for rename**

Create `server/__tests__/code-intelligence/rename.test.ts`:

```typescript
/**
 * Rename — Unit Tests
 *
 * Tests reference collection, conflict detection, edit plan generation.
 * Uses in-memory SQLite. Does NOT test actual file writes (dry_run only).
 */
import Database from 'better-sqlite3';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import { planRename } from '@server/code-intelligence/analysis/rename';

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

  afterEach(() => db.close());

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
});
```

- [ ] **Step 6.2: Run test, confirm it fails**

```bash
npx vitest run server/__tests__/code-intelligence/rename.test.ts
```

- [ ] **Step 6.3: Implement `rename.ts`**

Create `server/code-intelligence/analysis/rename.ts`:

```typescript
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { CodeIntelligenceStore } from '@server/code-intelligence/store';
import type { RenameResult } from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

export interface RenameOptions {
  dryRun?: boolean; // default true
  includeTextSearch?: boolean; // default true
}

/**
 * Plan (and optionally execute) a coordinated rename across the project.
 *
 * Phase 1: Graph-based reference collection (high confidence).
 * Phase 2: ripgrep text search fallback (optional, lower confidence).
 * Conflict detection: shadowing and cross-file name conflicts.
 */
export function planRename(
  store: CodeIntelligenceStore,
  projectId: number,
  projectPath: string,
  symbolName: string,
  newName: string,
  options: RenameOptions
): RenameResult {
  const dryRun = options.dryRun ?? true;
  const includeTextSearch = options.includeTextSearch ?? true;

  // 1. Symbol resolution
  const defs = store.getDefinition(projectId, symbolName);
  if (defs.length === 0) {
    throw new Error(`Symbol not found: ${symbolName}`);
  }
  if (
    defs.filter((d) => d.exported).length > 1 ||
    (defs.length > 1 && defs.every((d) => d.exported))
  ) {
    throw new Error(
      `Ambiguous: multiple exported definitions for "${symbolName}" in files: ${defs.map((d) => d.file).join(', ')}. Specify the file to disambiguate.`
    );
  }

  const def = defs[0];

  // Get symbol ID
  const symRow = store['db']
    .prepare(
      `SELECT s.id FROM ci_symbols s
     JOIN ci_files f ON s.file_id = f.id
     WHERE f.project_id = ? AND s.name = ? AND f.path = ?
     ORDER BY s.exported DESC LIMIT 1`
    )
    .get(projectId, symbolName, def.file) as { id: number } | undefined;

  if (!symRow) throw new Error(`Symbol not found in index: ${symbolName}`);

  // 2. Reference collection — Phase 1: graph references
  const edits: RenameResult['edits'] = [];
  const graphLocations = new Set<string>(); // "file:line" for dedup with text search

  // Add the definition itself
  edits.push({
    file: def.file,
    line: def.lineStart,
    oldText: symbolName,
    newText: newName,
    source: 'graph',
    confidence: 1.0,
  });
  graphLocations.add(`${def.file}:${def.lineStart}`);

  // Get all references to this symbol
  const callers = store.getSymbolCallersById(projectId, symRow.id);
  for (const caller of callers) {
    const locKey = `${caller.file}:${caller.line}`;
    if (!graphLocations.has(locKey)) {
      graphLocations.add(locKey);
      edits.push({
        file: caller.file,
        line: caller.line,
        oldText: symbolName,
        newText: newName,
        source: 'graph',
        confidence: 1.0,
      });
    }
  }

  // Phase 2: Text search fallback (ripgrep)
  let textSearchEdits = 0;
  if (includeTextSearch) {
    try {
      const rgOutput = execFileSync(
        'rg',
        [
          '--line-number',
          '--no-heading',
          '--no-filename',
          `\\b${symbolName}\\b`,
          projectPath,
          '--type',
          'ts',
          '--type',
          'js',
          '--type',
          'py',
          '--glob',
          '!node_modules',
          '--glob',
          '!dist',
          '--glob',
          '!.git',
        ],
        { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }
      ).trim();

      if (rgOutput) {
        for (const line of rgOutput.split('\n')) {
          const match = /^(\d+):(.*)$/.exec(line);
          if (!match) continue;

          // ripgrep output doesn't include file path in --no-filename mode
          // We need to re-run with filenames
        }
      }
    } catch {
      // ripgrep not found or no matches — skip silently
      log.debug('Text search fallback skipped (ripgrep error or no matches)');
    }

    // Re-run with file paths
    try {
      const rgOutput = execFileSync(
        'rg',
        [
          '--line-number',
          '--no-heading',
          '--with-filename',
          `\\b${symbolName}\\b`,
          projectPath,
          '--type',
          'ts',
          '--type',
          'js',
          '--type',
          'py',
          '--glob',
          '!node_modules',
          '--glob',
          '!dist',
          '--glob',
          '!.git',
        ],
        { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }
      ).trim();

      if (rgOutput) {
        for (const line of rgOutput.split('\n')) {
          const match = /^(.+):(\d+):(.*)$/.exec(line);
          if (!match) continue;

          const filePath = path.relative(projectPath, match[1]);
          const lineNum = parseInt(match[2]);
          const locKey = `${filePath}:${lineNum}`;

          if (!graphLocations.has(locKey)) {
            // Skip comments and strings (basic heuristic)
            const content = match[3].trim();
            if (content.startsWith('//') || content.startsWith('*') || content.startsWith('#'))
              continue;

            edits.push({
              file: filePath,
              line: lineNum,
              oldText: symbolName,
              newText: newName,
              source: 'text_search',
              confidence: 0.7,
            });
            textSearchEdits++;
          }
        }
      }
    } catch {
      log.debug('Text search fallback skipped');
    }
  }

  // 3. Conflict detection
  const warnings: RenameResult['warnings'] = [];

  // a. Shadowing: does new_name already exist in same scope?
  const existingNewName = store.searchSymbols(projectId, newName, undefined, false, 10);
  for (const existing of existingNewName) {
    if (existing.file === def.file) {
      warnings.push({
        type: 'shadowing',
        message: `"${newName}" already exists in ${existing.file} at line ${existing.lineStart}`,
        file: existing.file,
        line: existing.lineStart,
      });
    } else {
      // Check if it's in an affected file
      const affectedFiles = new Set(edits.map((e) => e.file));
      if (affectedFiles.has(existing.file)) {
        warnings.push({
          type: 'name_conflict',
          message: `"${newName}" already exists in affected file ${existing.file} at line ${existing.lineStart}`,
          file: existing.file,
          line: existing.lineStart,
        });
      }
    }
  }

  // 4. Summary
  const affectedFiles = new Set(edits.map((e) => e.file));
  const graphEdits = edits.filter((e) => e.source === 'graph').length;

  const result: RenameResult = {
    symbol: symbolName,
    newName,
    dryRun,
    definition: { file: def.file, line: def.lineStart, kind: def.kind },
    edits: edits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    warnings,
    summary: {
      filesAffected: affectedFiles.size,
      graphEdits,
      textSearchEdits,
      warningCount: warnings.length,
    },
  };

  // 5. Execute if not dry run
  if (!dryRun) {
    applyEdits(projectPath, edits);
    result.applied = true;
  }

  return result;
}

/**
 * Apply rename edits to files. Processes back-to-front to avoid line offset cascading.
 */
function applyEdits(projectPath: string, edits: RenameResult['edits']): void {
  // Group by file
  const byFile = new Map<string, RenameResult['edits']>();
  for (const edit of edits) {
    const list = byFile.get(edit.file) ?? [];
    list.push(edit);
    byFile.set(edit.file, list);
  }

  for (const [filePath, fileEdits] of byFile) {
    const absPath = path.join(projectPath, filePath);
    if (!fs.existsSync(absPath)) {
      log.warn('Rename: file not found, skipping', { filePath });
      continue;
    }

    let content = fs.readFileSync(absPath, 'utf-8');
    const lines = content.split('\n');

    // Sort by line descending (back-to-front) to avoid offset issues
    const sorted = [...fileEdits].sort((a, b) => b.line - a.line);
    for (const edit of sorted) {
      const lineIdx = edit.line - 1;
      if (lineIdx >= 0 && lineIdx < lines.length) {
        lines[lineIdx] = lines[lineIdx].replace(edit.oldText, edit.newText);
      }
    }

    fs.writeFileSync(absPath, lines.join('\n'), 'utf-8');
    log.info('Rename: applied edits', { filePath, count: fileEdits.length });
  }
}
```

- [ ] **Step 6.4: Run tests, confirm all pass**

```bash
npx vitest run server/__tests__/code-intelligence/rename.test.ts
```

- [ ] **Step 6.5: Commit**

```
feat(ci): add rename algorithm (graph refs + text search + conflict detection)
```

---

### Task 7: Query Engine Methods

**Files:** Modify `server/code-intelligence/query.ts` (insert before closing `}` at L183)

Each method follows the existing pattern: `preQueryCheck` → delegate to algorithm → `handleQueryError`. Add imports for the 4 algorithm modules at the top.

- [ ] **Step 7.1: Add imports to `query.ts`**

At the top of `query.ts`, add imports for the analysis modules and new types:

```typescript
import { analyzeImpact } from '@server/code-intelligence/analysis/impact';
import { detectChanges } from '@server/code-intelligence/analysis/detect-changes';
import { buildCallGraph } from '@server/code-intelligence/analysis/callgraph';
import { planRename } from '@server/code-intelligence/analysis/rename';

import type { ImpactOptions } from '@server/code-intelligence/analysis/impact';
import type { DetectChangesOptions } from '@server/code-intelligence/analysis/detect-changes';
import type { CallGraphOptions } from '@server/code-intelligence/analysis/callgraph';
import type { RenameOptions } from '@server/code-intelligence/analysis/rename';
import type {
  ImpactResult,
  DetectChangesResult,
  CallGraphResult,
  RenameResult,
} from '@server/code-intelligence/types';
```

- [ ] **Step 7.2: Add `getImpact` method**

Insert before the closing `}` of `QueryEngine` class (L183):

```typescript
  /** Impact / blast radius analysis */
  getImpact(
    projectPath: string,
    symbolName: string,
    options: ImpactOptions
  ): QueryResult<ImpactResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = analyzeImpact(this.store, project.id, symbolName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getImpact',
        { projectPath, symbolName, err },
        'Impact analysis unavailable. Use code_refs to find direct references.'
      );
    }
  }
```

- [ ] **Step 7.3: Add `getDetectChanges` method**

```typescript
  /** Detect changed symbols from git diff */
  getDetectChanges(
    projectPath: string,
    options: DetectChangesOptions
  ): QueryResult<DetectChangesResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = detectChanges(this.store, project.id, projectPath, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getDetectChanges',
        { projectPath, err },
        'Detect changes unavailable. Use git diff and Grep tools as alternatives.'
      );
    }
  }
```

- [ ] **Step 7.4: Add `getCallGraph` method**

```typescript
  /** Call graph traversal */
  getCallGraph(
    projectPath: string,
    symbolName: string,
    options: CallGraphOptions
  ): QueryResult<CallGraphResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = buildCallGraph(this.store, project.id, symbolName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getCallGraph',
        { projectPath, symbolName, err },
        'Call graph unavailable. Use code_refs to find direct callers.'
      );
    }
  }
```

- [ ] **Step 7.5: Add `getRename` method**

```typescript
  /** Coordinated rename with conflict detection */
  getRename(
    projectPath: string,
    symbolName: string,
    newName: string,
    options: RenameOptions
  ): QueryResult<RenameResult> {
    try {
      const check = this.failSafe.preQueryCheck(projectPath);
      if (this.failSafe.isFailure(check)) return check;
      const project = check;

      const result = planRename(this.store, project.id, projectPath, symbolName, newName, options);
      return { status: 'fresh', data: result };
    } catch (err) {
      return this.failSafe.handleQueryError(
        'getRename',
        { projectPath, symbolName, err },
        'Rename unavailable. Use Grep and Edit tools for manual rename.'
      );
    }
  }
```

- [ ] **Step 7.6: Run typecheck**

```bash
npx tsc --noEmit
```

- [ ] **Step 7.7: Commit**

```
feat(ci): add query engine methods for impact, detect-changes, callgraph, rename
```

---

### Task 8: API Routes

**Files:** Modify `server/routes/internal/code-intelligence.ts` (insert before `return router;` at L256)

All 3 GET endpoints follow the existing pattern. Rename is POST because `dry_run=false` has side effects.

- [ ] **Step 8.1: Add `/impact` endpoint**

Insert before `return router;` (L256):

```typescript
// ── GET /api/internal/code-intelligence/impact ────────────────────────────

router.get('/code-intelligence/impact', localhostOnly, (req: Request, res: Response): void => {
  if (!ensureReady(res)) return;

  const projectPath = (req.query.project_path as string) || '';
  const symbol = (req.query.symbol as string) || '';
  const direction = (req.query.direction as string) || 'downstream';
  const maxDepth = Math.max(1, Math.min(parseInt(req.query.max_depth as string) || 3, 10));
  const minConfidence = Math.max(
    0,
    Math.min(parseFloat(req.query.min_confidence as string) || 0.5, 1)
  );
  const includeTests = req.query.include_tests === 'true';

  if (!projectPath || !symbol) {
    res.status(400).json({ error: 'project_path and symbol are required' });
    return;
  }

  const validDirections = ['upstream', 'downstream'] as const;
  const dir = validDirections.includes(direction as 'upstream' | 'downstream')
    ? (direction as 'upstream' | 'downstream')
    : 'downstream';

  ensureProjectWatched(projectPath);
  const result = queryEngine!.getImpact(projectPath, symbol, {
    direction: dir,
    maxDepth,
    minConfidence,
    includeTests,
  });
  res.json(result);
});
```

- [ ] **Step 8.2: Add `/detect-changes` endpoint**

```typescript
// ── GET /api/internal/code-intelligence/detect-changes ────────────────────

router.get(
  '/code-intelligence/detect-changes',
  localhostOnly,
  (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const scope = (req.query.scope as string) || 'all';
    const baseRef = (req.query.base_ref as string) || undefined;
    const expandImpact = req.query.expand_impact !== 'false'; // default true
    const impactDepth = Math.max(1, Math.min(parseInt(req.query.impact_depth as string) || 1, 5));

    if (!projectPath) {
      res.status(400).json({ error: 'project_path is required' });
      return;
    }

    if (scope === 'compare' && !baseRef) {
      res.status(400).json({ error: 'base_ref is required when scope=compare' });
      return;
    }

    const validScopes = ['unstaged', 'staged', 'all', 'compare'] as const;
    const validScope = validScopes.includes(scope as (typeof validScopes)[number])
      ? (scope as 'unstaged' | 'staged' | 'all' | 'compare')
      : 'all';

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getDetectChanges(projectPath, {
      scope: validScope,
      baseRef,
      expandImpact,
      impactDepth,
    });
    res.json(result);
  }
);
```

- [ ] **Step 8.3: Add `/callgraph` endpoint**

```typescript
// ── GET /api/internal/code-intelligence/callgraph ─────────────────────────

router.get('/code-intelligence/callgraph', localhostOnly, (req: Request, res: Response): void => {
  if (!ensureReady(res)) return;

  const projectPath = (req.query.project_path as string) || '';
  const symbol = (req.query.symbol as string) || '';
  const direction = (req.query.direction as string) || 'both';
  const depth = Math.max(1, Math.min(parseInt(req.query.depth as string) || 2, 5));
  const includeTests = req.query.include_tests === 'true';

  if (!projectPath || !symbol) {
    res.status(400).json({ error: 'project_path and symbol are required' });
    return;
  }

  const validDirections = ['callers', 'callees', 'both'] as const;
  const dir = validDirections.includes(direction as (typeof validDirections)[number])
    ? (direction as 'callers' | 'callees' | 'both')
    : 'both';

  ensureProjectWatched(projectPath);
  const result = queryEngine!.getCallGraph(projectPath, symbol, {
    direction: dir,
    depth,
    includeTests,
  });
  res.json(result);
});
```

- [ ] **Step 8.4: Add `/rename` POST endpoint**

```typescript
// ── POST /api/internal/code-intelligence/rename ───────────────────────────

router.post(
  '/code-intelligence/rename',
  localhostOnly,
  express.json(),
  (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const { projectPath, symbol, newName, dryRun, includeTextSearch } = req.body ?? {};

    if (!projectPath || !symbol || !newName) {
      res.status(400).json({ error: 'projectPath, symbol, and newName are required' });
      return;
    }

    if (typeof symbol !== 'string' || typeof newName !== 'string') {
      res.status(400).json({ error: 'symbol and newName must be strings' });
      return;
    }

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getRename(projectPath, symbol, newName, {
      dryRun: dryRun !== false, // default true
      includeTextSearch: includeTextSearch !== false, // default true
    });
    res.json(result);
  }
);
```

- [ ] **Step 8.5: Run typecheck and existing tests**

```bash
npx tsc --noEmit
npx vitest run server/__tests__/code-intelligence
```

- [ ] **Step 8.6: Commit**

```
feat(ci): add API routes for impact, detect-changes, callgraph, rename
```

---

### Task 9: MCP Tool Definitions

**Files:** Modify `mcp-server/code_intelligence_tools.py` (add 4 new tool functions inside `get_tools()`, before the return statement)

Each tool follows the existing pattern: build params dict → `httpx.AsyncClient.get/post` → parse response → return formatted text.

- [ ] **Step 9.1: Add `code_impact` MCP tool**

Inside `get_tools()` function, before the `return` dict at the end:

```python
    async def code_intelligence_impact(
        symbol: str,
        project_path: Optional[str] = None,
        direction: str = "downstream",
        max_depth: int = 3,
        min_confidence: float = 0.5,
        include_tests: bool = False,
    ) -> str:
        """
        Analyze the blast radius of a symbol: what depends on it (downstream) or what it depends on (upstream).

        Returns affected symbols grouped by distance, with confidence scores that decay with depth.
        Use this to understand the impact of changing a function, class, or variable.

        Args:
            symbol: The symbol name to analyze
            project_path: Project root path (defaults to caller's project)
            direction: "downstream" (what depends on me) or "upstream" (what I depend on)
            max_depth: Maximum traversal depth, 1-10 (default 3)
            min_confidence: Minimum confidence threshold, 0-1 (default 0.5)
            include_tests: Include test files in results (default false)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/impact",
                    params={
                        "project_path": proj,
                        "symbol": symbol,
                        "direction": direction,
                        "max_depth": str(max_depth),
                        "min_confidence": str(min_confidence),
                        "include_tests": str(include_tests).lower(),
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_impact(data["data"])
                    return data.get("hint", "Impact analysis not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Impact analysis unavailable: {str(e)}. Use code_refs to find direct references."
```

- [ ] **Step 9.2: Add `code_detect_changes` MCP tool**

```python
    async def code_intelligence_detect_changes(
        project_path: Optional[str] = None,
        scope: str = "all",
        base_ref: Optional[str] = None,
        expand_impact: bool = True,
        impact_depth: int = 1,
    ) -> str:
        """
        Detect which symbols were affected by git changes and optionally expand their impact.

        Maps git diff hunks to code symbols, showing what functions/classes changed and what depends on them.

        Args:
            project_path: Project root path (defaults to caller's project)
            scope: "unstaged", "staged", "all" (default), or "compare" (requires base_ref)
            base_ref: Git ref for comparison (required when scope="compare", e.g. "main")
            expand_impact: Expand indirect impact via dependency graph (default true)
            impact_depth: Depth for impact expansion, 1-5 (default 1)
        """
        proj = project_path or from_project_path
        try:
            params = {
                "project_path": proj,
                "scope": scope,
                "expand_impact": str(expand_impact).lower(),
                "impact_depth": str(impact_depth),
            }
            if base_ref:
                params["base_ref"] = base_ref

            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/detect-changes",
                    params=params,
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_detect_changes(data["data"])
                    return data.get("hint", "Detect changes not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Detect changes unavailable: {str(e)}. Use git diff and Grep as alternatives."
```

- [ ] **Step 9.3: Add `code_callgraph` MCP tool**

```python
    async def code_intelligence_callgraph(
        symbol: str,
        project_path: Optional[str] = None,
        direction: str = "both",
        depth: int = 2,
        include_tests: bool = False,
    ) -> str:
        """
        Build a call graph centered on a symbol: who calls it and what it calls.

        Returns a graph of nodes and edges representing the call chain. Use this to understand execution flow.

        Args:
            symbol: The symbol name to trace calls for
            project_path: Project root path (defaults to caller's project)
            direction: "callers", "callees", or "both" (default)
            depth: Maximum traversal depth, 1-5 (default 2)
            include_tests: Include test files in results (default false)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/callgraph",
                    params={
                        "project_path": proj,
                        "symbol": symbol,
                        "direction": direction,
                        "depth": str(depth),
                        "include_tests": str(include_tests).lower(),
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_callgraph(data["data"])
                    return data.get("hint", "Call graph not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Call graph unavailable: {str(e)}. Use code_refs to find direct callers."
```

- [ ] **Step 9.4: Add `code_rename` MCP tool**

```python
    async def code_intelligence_rename(
        symbol: str,
        new_name: str,
        project_path: Optional[str] = None,
        dry_run: bool = True,
        include_text_search: bool = True,
    ) -> str:
        """
        Plan or execute a coordinated multi-file rename for a symbol.

        Finds all references (graph-based + text search), detects conflicts, and generates an edit plan.
        Default is dry_run=true (plan only). Set dry_run=false to apply changes.

        Args:
            symbol: Current symbol name to rename
            new_name: Desired new name
            project_path: Project root path (defaults to caller's project)
            dry_run: If true (default), return plan only. If false, apply the rename.
            include_text_search: Include ripgrep text search for references not in the index (default true)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/code-intelligence/rename",
                    json={
                        "projectPath": proj,
                        "symbol": symbol,
                        "newName": new_name,
                        "dryRun": dry_run,
                        "includeTextSearch": include_text_search,
                    },
                    headers=headers_fn(),
                    timeout=60.0,  # Longer timeout for text search + file writes
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_rename(data["data"])
                    return data.get("hint", "Rename not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Rename unavailable: {str(e)}. Use Grep and Edit tools for manual rename."
```

- [ ] **Step 9.5: Add formatter helper functions**

Add these after the tool functions but before the `return` dict:

```python
    def _format_impact(data: dict) -> str:
        """Format impact result as readable text."""
        target = data.get("target", {})
        lines = [f"Impact analysis for `{target.get('name', '?')}` ({data.get('direction', '?')})", ""]

        by_depth = data.get("byDepth", {})
        for depth_str in sorted(by_depth.keys(), key=int):
            group = by_depth[depth_str]
            lines.append(f"### Depth {depth_str}")
            for sym in group.get("symbols", []):
                conf = f"{sym['confidence']:.0%}"
                lines.append(f"  - `{sym['name']}` ({sym['kind']}) in {sym['file']}:{sym['line']} [{conf} via {sym['via']}]")
            lines.append("")

        lines.append(f"**Total affected:** {data.get('totalAffected', 0)} symbols across {len(data.get('affectedFiles', []))} files")
        if data.get("truncated"):
            lines.append("⚠️ Results truncated at 200 symbols")
        return "\n".join(lines)

    def _format_detect_changes(data: dict) -> str:
        """Format detect-changes result as readable text."""
        summary = data.get("summary", {})
        lines = [f"Changes detected ({data.get('scope', '?')})", ""]

        for cf in data.get("changedFiles", []):
            lines.append(f"### {cf['path']}")
            for ds in cf.get("directSymbols", []):
                lines.append(f"  ▸ `{ds['name']}` ({ds['kind']}) — {ds['changeType']}")
            for ids in cf.get("indirectSymbols", []):
                conf = f"{ids['confidence']:.0%}"
                lines.append(f"  ↳ `{ids['name']}` ({ids['kind']}) in {ids['file']}:{ids['line']} [{conf} via {ids['via']}]")
            lines.append("")

        lines.append(f"**Summary:** {summary.get('filesChanged', 0)} files, {summary.get('directSymbolsAffected', 0)} direct + {summary.get('indirectSymbolsAffected', 0)} indirect symbols")
        return "\n".join(lines)

    def _format_callgraph(data: dict) -> str:
        """Format call graph result as readable text."""
        root = data.get("root", {})
        lines = [f"Call graph for `{root.get('name', '?')}` (depth {data.get('depth', '?')})", ""]

        lines.append(f"**Nodes:** {len(data.get('nodes', []))}")
        for node in data.get("nodes", []):
            lines.append(f"  - `{node['name']}` ({node['kind']}) in {node['file']}:{node['line']}")
        lines.append("")

        lines.append(f"**Edges:** {len(data.get('edges', []))}")
        for edge in data.get("edges", []):
            lines.append(f"  - {edge['from']} → {edge['to']} (line {edge['line']})")

        if data.get("truncated"):
            lines.append("\n⚠️ Graph truncated at 100 nodes")
        return "\n".join(lines)

    def _format_rename(data: dict) -> str:
        """Format rename result as readable text."""
        summary = data.get("summary", {})
        mode = "DRY RUN" if data.get("dryRun") else "APPLIED"
        lines = [f"Rename `{data.get('symbol', '?')}` → `{data.get('newName', '?')}` [{mode}]", ""]

        defn = data.get("definition", {})
        lines.append(f"**Definition:** {defn.get('file', '?')}:{defn.get('line', '?')} ({defn.get('kind', '?')})")
        lines.append("")

        lines.append(f"**Edits ({len(data.get('edits', []))}):**")
        for edit in data.get("edits", []):
            conf_tag = f" [{edit['confidence']:.0%}]" if edit['confidence'] < 1.0 else ""
            lines.append(f"  {edit['file']}:{edit['line']} — `{edit['oldText']}` → `{edit['newText']}` ({edit['source']}{conf_tag})")

        if data.get("warnings"):
            lines.append("")
            lines.append(f"**Warnings ({len(data['warnings'])}):**")
            for w in data["warnings"]:
                lines.append(f"  ⚠️ [{w['type']}] {w['message']}")

        lines.append("")
        lines.append(f"**Summary:** {summary.get('filesAffected', 0)} files, {summary.get('graphEdits', 0)} graph edits + {summary.get('textSearchEdits', 0)} text search edits, {summary.get('warningCount', 0)} warnings")
        return "\n".join(lines)
```

- [ ] **Step 9.6: Update the return dict in `get_tools()`**

Add the 4 new tools to the return dict:

```python
    return {
        # ... existing tools ...
        "code_impact": code_intelligence_impact,
        "code_detect_changes": code_intelligence_detect_changes,
        "code_callgraph": code_intelligence_callgraph,
        "code_rename": code_intelligence_rename,
    }
```

- [ ] **Step 9.7: Run MCP tool tests**

```bash
npx vitest run server/__tests__/code-intelligence-mcp.test.ts
```

- [ ] **Step 9.8: Commit**

```
feat(ci): add MCP tools for impact, detect-changes, callgraph, rename
```

---

### Task 10: Integration Test + Final Verification

**Dependencies:** All previous tasks

- [ ] **Step 10.1: Run full test suite**

```bash
npx vitest run server/__tests__/code-intelligence
```

- [ ] **Step 10.2: Run typecheck + lint + format**

```bash
npm run check
```

- [ ] **Step 10.3: Manual smoke test — start server and call each endpoint**

```bash
# Impact
curl "http://localhost:PORT/api/internal/code-intelligence/impact?project_path=/path&symbol=QueryEngine&direction=downstream"

# Detect changes
curl "http://localhost:PORT/api/internal/code-intelligence/detect-changes?project_path=/path&scope=all"

# Call graph
curl "http://localhost:PORT/api/internal/code-intelligence/callgraph?project_path=/path&symbol=QueryEngine&direction=both"

# Rename (dry run)
curl -X POST "http://localhost:PORT/api/internal/code-intelligence/rename" \
  -H "Content-Type: application/json" \
  -d '{"projectPath":"/path","symbol":"oldName","newName":"newName","dryRun":true}'
```

- [ ] **Step 10.4: Final commit if any fixes needed**

```
fix(ci): address integration test findings
```
