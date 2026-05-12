# Code Intelligence Advanced Tools — Design Spec

**Date**: 2026-05-12
**Status**: Approved
**Approach**: A (lightweight — reuse existing data, new query algorithms + MCP tools)

## Overview

Add 4 new code intelligence capabilities to the existing Tree-sitter + SQLite architecture:

1. **Impact Analysis** (`code_impact`) — BFS blast radius with confidence decay
2. **Detect Changes** (`code_detect_changes`) — git diff → symbol → impact mapping
3. **Call Graph** (`code_callgraph`) — symbol-level call chain extraction
4. **Rename** (`code_rename`) — coordinated multi-file rename with conflict detection

All features reuse existing indexed data (`ci_references`, `ci_file_deps`, `ci_symbols`) — no indexer pipeline changes, no new tables.

## Architecture

```
MCP Tool (Python) → HTTP → API Route (Express) → QueryEngine → Store → SQLite
                                                              ↗
                                        analysis/*.ts (algorithms)
```

### New Files

| Layer     | File                                                  | Purpose                                                         |
| --------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| Algorithm | `server/code-intelligence/analysis/impact.ts`         | BFS + confidence + depth grouping                               |
| Algorithm | `server/code-intelligence/analysis/detect-changes.ts` | Diff parsing + symbol mapping                                   |
| Algorithm | `server/code-intelligence/analysis/callgraph.ts`      | Call chain traversal                                            |
| Algorithm | `server/code-intelligence/analysis/rename.ts`         | Reference collection + conflict detection                       |
| Store     | `store.ts` (new methods)                              | `getSymbolCallers`, `getSymbolCallees`, `getSymbolsByLineRange` |
| Query     | `query.ts` (new methods)                              | 4 new engine methods                                            |
| Route     | `code-intelligence.ts` (new endpoints)                | 4 new API endpoints                                             |
| MCP       | `code_intelligence_tools.py` (new tools)              | 4 new tool definitions                                          |

### Unchanged

- Indexer pipeline (`indexer.ts`)
- Parsers (`parsers/*.ts`)
- Watcher (`watcher.ts`)
- Database schema (no new tables)

---

## Feature 1: Impact Analysis (`code_impact`)

### MCP Interface

```typescript
{
  symbol: string;            // Target symbol name
  project_path?: string;
  direction: 'upstream' | 'downstream';  // upstream=what I depend on, downstream=what depends on me
  max_depth?: number;        // 1-10, default 3
  min_confidence?: number;   // 0-1, default 0.5
  include_tests?: boolean;   // default false
}
```

### Algorithm

**BFS with multiplicative confidence decay and depth grouping.**

```
Input: symbol S, direction D, max_depth N, min_confidence T

1. Resolve S → symbol_id (prefer exported definition)
2. BFS: queue = [(symbol_id, depth=0, confidence=1.0)]
3. While queue non-empty && depth < N:
     node = queue.dequeue()

     if D == 'downstream':
       neighbors = getSymbolCallers(node.id)  // who references me
     else:
       neighbors = getSymbolCallees(node.id)  // what I reference

     for each neighbor:
       edge_confidence = CONFIDENCE_MAP[neighbor.ref_kind]
       path_confidence = node.confidence × edge_confidence

       if path_confidence >= T && !visited:
         result[depth+1].push(neighbor + confidence)
         queue.push(neighbor, depth+1, path_confidence)

4. Return grouped by depth
```

**Confidence floor values per ref_kind:**

| ref_kind    | confidence | rationale                        |
| ----------- | ---------- | -------------------------------- |
| call        | 0.95       | Direct invocation, most certain  |
| extends     | 0.90       | Inheritance, high certainty      |
| instantiate | 0.90       | Constructor call                 |
| import      | 0.85       | Import doesn't guarantee usage   |
| write       | 0.80       | Assignment/mutation              |
| type_ref    | 0.70       | Type reference, may be weak      |
| usage       | 0.60       | Generic reference, least certain |

**Design advantage over GitNexus**: GitNexus uses edge confidence without depth decay. Our multiplicative model naturally reduces confidence at greater distances, giving more actionable results.

### Return Format

```typescript
interface ImpactResult {
  target: { name: string; file: string; line: number };
  direction: 'upstream' | 'downstream';
  byDepth: {
    [depth: number]: {
      symbols: Array<{
        name: string;
        file: string;
        line: number;
        kind: string;
        confidence: number;
        via: string; // ref_kind that connects
      }>;
    };
  };
  affectedFiles: string[];
  totalAffected: number;
  truncated: boolean; // >200 results
}
```

### Store Methods

```typescript
// Get all symbols that reference a given symbol (downstream — who calls me)
getSymbolCallers(projectId: number, symbolId: number, kinds?: string[]): Array<{
  callerSymbolId: number; name: string; file: string; line: number; kind: string; refKind: string;
}>

// Get all symbols that a given symbol references (upstream — what I call)
getSymbolCallees(projectId: number, symbolId: number, kinds?: string[]): Array<{
  calleeSymbolId: number; name: string; file: string; line: number; kind: string; refKind: string;
}>
```

**Core SQL (downstream — who references me):**

```sql
-- Find the enclosing symbol at each reference site
SELECT s2.id, s2.name, s2.kind, f.path, r.from_line, r.ref_kind
FROM ci_references r
JOIN ci_symbols s2 ON s2.file_id = r.from_file_id
  AND s2.line_start <= r.from_line
  AND s2.line_end >= r.from_line
JOIN ci_files f ON f.id = r.from_file_id
WHERE r.symbol_id = ?
  AND (?1 IS NULL OR r.ref_kind IN (?2))
```

**Core SQL (upstream — what I reference):**

```sql
-- Find all symbols referenced from within a given symbol's line range
SELECT s_target.id, s_target.name, s_target.kind, f2.path, r.from_line, r.ref_kind
FROM ci_references r
JOIN ci_symbols s_source ON s_source.file_id = r.from_file_id
  AND s_source.line_start <= r.from_line
  AND s_source.line_end >= r.from_line
JOIN ci_symbols s_target ON s_target.id = r.symbol_id
JOIN ci_files f2 ON f2.id = s_target.file_id
WHERE s_source.id = ?
  AND (?1 IS NULL OR r.ref_kind IN (?2))
```

### API Endpoint

```
GET /api/internal/code-intelligence/impact
  ?project_path=...&symbol=...&direction=downstream&max_depth=3&min_confidence=0.5&include_tests=false
```

---

## Feature 2: Detect Changes (`code_detect_changes`)

### MCP Interface

```typescript
{
  project_path?: string;
  scope: 'unstaged' | 'staged' | 'all' | 'compare';  // default 'all'
  base_ref?: string;          // required when scope='compare'
  expand_impact?: boolean;    // expand via Impact BFS, default true
  impact_depth?: number;      // depth for expansion, default 1
}
```

### Algorithm

```
1. Get diff output
   scope → git args:
     'unstaged' → git diff -U0
     'staged'   → git diff --staged -U0
     'all'      → git diff HEAD -U0
     'compare'  → git diff <base_ref> -U0

   Execute: execFileSync('git', args, { cwd, maxBuffer: 64MB })

2. Parse diff → hunk list
   For each @@ header: extract { file, startLine, lineCount, changeType }
   changeType derivation:
     oldCount=0        → 'add'
     newCount=0        → 'delete'
     both > 0          → 'modify'

3. Line range → symbol mapping
   For each hunk:
     getSymbolsByLineRange(projectId, file, startLine, endLine)
     → directlyChanged symbols

4. (Optional) Impact expansion
   if expand_impact:
     For each directlyChanged symbol:
       run Impact BFS (direction='downstream', depth=impact_depth)
     → indirectlyAffected symbols

5. Aggregate by file, deduplicate, return
```

### Diff Parser

```typescript
// Parse "@@ -12,3 +14,5 @@" → { oldStart: 12, oldCount: 3, newStart: 14, newCount: 5 }
const HUNK_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/gm;
const FILE_RE = /^diff --git a\/(.*) b\/(.*)/gm;
```

### Return Format

```typescript
interface DetectChangesResult {
  scope: string;
  baseRef?: string;
  changedFiles: Array<{
    path: string;
    directSymbols: Array<{
      name: string;
      kind: string;
      line: number;
      changeType: 'add' | 'delete' | 'modify';
      confidence: number; // 1.0 for direct changes
    }>;
    indirectSymbols?: Array<{
      name: string;
      kind: string;
      file: string;
      line: number;
      confidence: number; // < 1.0, decayed
      via: string; // which direct symbol caused propagation
    }>;
  }>;
  summary: {
    filesChanged: number;
    directSymbolsAffected: number;
    indirectSymbolsAffected: number;
  };
}
```

### Store Methods

```typescript
// Find symbols overlapping a line range
getSymbolsByLineRange(projectId: number, filePath: string, startLine: number, endLine: number): Array<{
  id: number; name: string; kind: string; lineStart: number; lineEnd: number; exported: boolean;
}>
```

**SQL:**

```sql
SELECT s.id, s.name, s.kind, s.line_start, s.line_end, s.exported
FROM ci_symbols s
JOIN ci_files f ON s.file_id = f.id
WHERE f.project_id = ? AND f.path = ?
  AND s.line_start <= ? AND s.line_end >= ?
ORDER BY s.line_start
```

### Design Decisions

| Decision         | Choice               | Rationale                                                 |
| ---------------- | -------------------- | --------------------------------------------------------- |
| `-U0` context    | No context lines     | Precise hunk boundaries                                   |
| `execFileSync`   | Not shell            | Injection prevention                                      |
| `maxBuffer`      | 64MB                 | Conservative vs GitNexus 256MB, sufficient for most repos |
| changeType       | add/delete/modify    | Improvement over GitNexus ('touched' only)                |
| Impact expansion | Optional, default on | Most useful when AI sees indirect effects                 |

### API Endpoint

```
GET /api/internal/code-intelligence/detect-changes
  ?project_path=...&scope=all&base_ref=main&expand_impact=true&impact_depth=1
```

---

## Feature 3: Call Graph (`code_callgraph`)

### MCP Interface

```typescript
{
  symbol: string;
  project_path?: string;
  direction: 'callers' | 'callees' | 'both';  // default 'both'
  depth?: number;            // 1-5, default 2
  include_tests?: boolean;   // default false
}
```

### Algorithm

Simpler than Impact — no confidence decay, only `ref_kind='call'`:

```
1. Resolve symbol → symbol_id

2. BFS collection (reuses Impact's store methods with kind=['call'] filter):
   if direction == 'callers' || 'both':
     traverse upstream: getSymbolCallers(id, kinds=['call']) recursively to depth
   if direction == 'callees' || 'both':
     traverse downstream: getSymbolCallees(id, kinds=['call']) recursively to depth

3. Build graph (nodes + edges)
   Detect cycles (visited set prevents infinite loops)
```

### Return Format

```typescript
interface CallGraphResult {
  root: { name: string; file: string; line: number; kind: string };
  nodes: Array<{
    id: string; // "file:name" unique identifier
    name: string;
    file: string;
    line: number;
    kind: string;
  }>;
  edges: Array<{
    from: string; // caller node id
    to: string; // callee node id
    line: number; // call site line number
  }>;
  depth: number;
  truncated: boolean; // > 100 nodes
}
```

**Returns graph (nodes + edges), not tree** — call relations may have cycles (A→B→C→A). Frontend can render as DAG directly.

### Relationship to Impact

Call Graph reuses Impact's store methods (`getSymbolCallers`/`getSymbolCallees`) with:

- Filter: only `ref_kind='call'`
- No confidence computation
- Output: graph structure (nodes+edges) vs depth-grouped list

### API Endpoint

```
GET /api/internal/code-intelligence/callgraph
  ?project_path=...&symbol=...&direction=both&depth=2&include_tests=false
```

---

## Feature 4: Rename (`code_rename`)

### MCP Interface

```typescript
{
  symbol: string;            // Current symbol name
  new_name: string;          // Desired new name
  project_path?: string;
  dry_run?: boolean;         // default true — return plan only
  include_text_search?: boolean;  // ripgrep fallback, default true
}
```

### Algorithm

```
1. Symbol resolution
   getDefinition(symbol) → all definitions
   If multiple definitions → return ambiguity error (user must specify file)

2. Reference collection (two-phase)
   Phase 1 — Graph references (high confidence):
     getCallers(symbol_id) → all ref_kinds
     Mark each: source='graph', confidence=1.0

   Phase 2 — Text search fallback (optional):
     ripgrep: \b{symbol}\b across project, exclude known graph locations
     Filter out comments and strings (heuristic)
     Mark each: source='text_search', confidence=0.7

3. Conflict detection (improvement over GitNexus)
   a. Shadowing: does new_name already exist in same scope?
      searchSymbols(new_name) → check same file + same parent
   b. Cross-file conflict: does new_name exist in affected files?
      For each affected file: check for existing new_name imports/symbols

   If conflicts → add warnings (don't block, show in dry_run)

4. Generate edit plan
   edits: Array<{ file, line, column, oldText, newText, source, confidence }>

5. Execute (only when dry_run=false)
   Group by file → replace back-to-front (avoid line offset) → write files
```

### Return Format

```typescript
interface RenameResult {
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

  applied?: boolean; // present when dry_run=false
}
```

### Design Decisions

| Decision             | Choice                       | Rationale                                     |
| -------------------- | ---------------------------- | --------------------------------------------- |
| Default dry-run      | `true`                       | Safety first — AI reviews plan then executes  |
| Text search fallback | ripgrep `\b`                 | Index may miss dynamic references             |
| Conflict detection   | Yes (unlike GitNexus)        | Prevent introducing naming conflicts          |
| Multi-definition     | Error, require specification | Avoid renaming wrong homonymous symbol        |
| Write order          | Back-to-front                | Prevent line offset cascading                 |
| API method           | POST                         | Has side effects (dry_run=false writes files) |

### API Endpoint

```
POST /api/internal/code-intelligence/rename
Body: { projectPath, symbol, newName, dryRun, includeTextSearch }
```

---

## Shared Infrastructure

### Store Methods (new, added to existing store.ts)

| Method                                               | Used by                   | Purpose                        |
| ---------------------------------------------------- | ------------------------- | ------------------------------ |
| `getSymbolCallers(projectId, symbolId, kinds?)`      | Impact, CallGraph, Rename | Who references this symbol     |
| `getSymbolCallees(projectId, symbolId, kinds?)`      | Impact, CallGraph         | What this symbol references    |
| `getSymbolsByLineRange(projectId, file, start, end)` | DetectChanges             | Symbols overlapping line range |

### Error Handling

All new tools follow existing fail-safe patterns:

- `preQueryCheck()` validates project indexed + watcher healthy
- `wrapWithFreshness()` marks stale if file modified after indexing
- 503 response when service not initialized
- Fallback hints: "Use Grep/Read/Glob tools as alternatives"

### Limits & Truncation

| Tool          | Max results   | Truncation behavior               |
| ------------- | ------------- | --------------------------------- |
| Impact        | 200 symbols   | `truncated: true`, stop BFS       |
| DetectChanges | No hard limit | Bounded by diff size              |
| CallGraph     | 100 nodes     | `truncated: true`, stop expansion |
| Rename        | No limit      | All references must be found      |

---

## Future: Frontend Visualization (Phase 2, not in this spec)

These APIs are designed to support future visualization:

- **Impact**: Concentric circle diagram (depth rings)
- **CallGraph**: Interactive DAG with expand/collapse
- **DetectChanges**: File tree with impact highlights
- **Rename**: Diff preview with confidence coloring

API response formats are already structured for direct rendering.
