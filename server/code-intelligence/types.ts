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
}

/** Extracted from AST by a language parser */
export interface ExtractedReference {
  symbolName: string;
  line: number;
  refKind: ReferenceKind;
}

/** Import extracted from a file's AST */
export interface ExtractedImport {
  /** The resolved or raw import specifier */
  source: string;
  /** Whether this is a relative import */
  isRelative: boolean;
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
}

export interface CiFileDep {
  id: number;
  from_file_id: number;
  to_file_id: number;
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
