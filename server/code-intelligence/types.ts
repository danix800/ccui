// Code Intelligence — shared types

export type SymbolKind =
  // top-level declarations
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'variable'
  | 'namespace'
  // class members
  | 'method'
  | 'property'
  | 'constructor'
  | 'getter'
  | 'setter'
  // function-body internals (full index)
  | 'local_var'
  | 'parameter'
  | 'call'
  | 'assignment';

export type ReferenceKind =
  | 'usage'
  | 'import'
  | 'call'
  | 'type_ref'
  | 'extends'
  | 'instantiate'
  | 'write';

/** Extracted from AST by a language parser */
export interface ExtractedSymbol {
  name: string;
  kind: SymbolKind;
  signature: string | null;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
  parentName: string | null; // for nesting (method -> class)
  docComment: string | null;
  isDefaultExport?: boolean; // true if `export default`
}

/** Extracted from AST by a language parser */
export interface ExtractedReference {
  symbolName: string;
  line: number;
  refKind: ReferenceKind;
  /** Qualifier for member expressions, e.g. 'fs' for fs.readFile() */
  qualifier?: string;
}

/** Individual import specifier (default, named, or namespace) */
export interface ImportSpecifier {
  /** Local name used in the importing file */
  localName: string;
  /** Original exported name (undefined for default imports) */
  originalName?: string;
  /** Whether this is a default import */
  isDefault: boolean;
  /** Line number of the import */
  line: number;
}

/** Import extracted from a file's AST */
export interface ExtractedImport {
  /** The resolved or raw import specifier */
  source: string;
  /** Whether this is a relative import */
  isRelative: boolean;
  /** Individual specifiers from this import statement */
  specifiers?: ImportSpecifier[];
}

// ── Database row types ──────────────────────────────────────────────────────

export interface CiProject {
  id: number;
  path: string;
  name: string | null;
  created_at: string;
  updated_at: string;
}

export interface CiFile {
  id: number;
  project_id: number;
  path: string;
  language: string | null;
  hash: string | null;
  mtime_ms: number | null;
  indexed_at: string;
}

export interface CiSymbol {
  id: number;
  file_id: number;
  name: string;
  kind: SymbolKind;
  signature: string | null;
  line_start: number;
  line_end: number;
  exported: number; // SQLite boolean
  parent_id: number | null;
  doc_comment: string | null;
}

export interface CiReference {
  id: number;
  symbol_id: number;
  from_file_id: number;
  from_line: number;
  ref_kind: ReferenceKind;
  qualifier: string | null;
}

export interface CiFileDep {
  id: number;
  from_file_id: number;
  to_file_id: number;
}

export interface CiImportSpec {
  id: number;
  from_file_id: number;
  to_file_id: number | null;
  local_name: string;
  original_name: string | null;
  is_default: number; // SQLite boolean
  import_line: number;
}

export interface CiSkeletonCache {
  id: number;
  project_id: number;
  content: string;
  token_count: number | null;
  generated_at: string;
}

// ── Query result types ──────────────────────────────────────────────────────

export interface SymbolOutline {
  name: string;
  kind: SymbolKind;
  signature: string | null;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
  parentName: string | null;
  docComment: string | null;
}

export interface CallerInfo {
  fromFile: string;
  fromLine: number;
  refKind: ReferenceKind;
  symbolName: string;
}

export interface DefinitionInfo {
  file: string;
  name: string;
  kind: SymbolKind;
  signature: string | null;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
}

export type IndexStatus = 'fresh' | 'stale' | 'unavailable';

export interface QueryResult<T> {
  status: IndexStatus;
  data?: T;
  hint?: string;
}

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
  warnings?: string[];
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
  warnings?: string[];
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
    type: 'shadowing' | 'name_conflict' | 'uncertain_match' | 'homonym_exists';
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
