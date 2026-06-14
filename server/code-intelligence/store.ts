import { createLogger } from '@server/utils/logger';

import type {
  CiFile,
  CiProject,
  CiSymbol,
  CallerInfo,
  DefinitionInfo,
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  ReferenceKind,
  SymbolKind,
  SymbolNode,
  SymbolOutline,
} from '@server/code-intelligence/types';
import type Database from 'better-sqlite3';

const log = createLogger(import.meta.url);

// SQLite default SQLITE_MAX_VARIABLE_NUMBER is 999. Stay well under to leave
// room for any other bound parameters in the prepared statement.
const DELETE_CHUNK_SIZE = 500;

/** Split an array into fixed-size chunks. Returns [] for empty input. */
function chunked<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

// ── Schema DDL ──────────────────────────────────────────────────────────────

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS ci_projects (
  id          INTEGER PRIMARY KEY,
  path        TEXT NOT NULL UNIQUE,
  name        TEXT,
  created_at  TEXT DEFAULT (datetime('now')),
  updated_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ci_files (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES ci_projects(id),
  path        TEXT NOT NULL,
  language    TEXT,
  hash        TEXT,
  mtime_ms    REAL,
  indexed_at  TEXT DEFAULT (datetime('now')),
  UNIQUE(project_id, path)
);

CREATE TABLE IF NOT EXISTS ci_symbols (
  id          INTEGER PRIMARY KEY,
  file_id     INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  signature   TEXT,
  line_start  INTEGER NOT NULL,
  line_end    INTEGER NOT NULL,
  exported    INTEGER DEFAULT 0,
  parent_id   INTEGER REFERENCES ci_symbols(id),
  doc_comment TEXT,
  is_default_export INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ci_symbols_file ON ci_symbols(file_id);
CREATE INDEX IF NOT EXISTS idx_ci_symbols_name ON ci_symbols(name);
CREATE INDEX IF NOT EXISTS idx_ci_symbols_kind ON ci_symbols(kind);

CREATE TABLE IF NOT EXISTS ci_references (
  id          INTEGER PRIMARY KEY,
  symbol_id   INTEGER NOT NULL REFERENCES ci_symbols(id) ON DELETE CASCADE,
  from_file_id INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  from_line   INTEGER NOT NULL,
  ref_kind    TEXT DEFAULT 'usage',
  qualifier   TEXT
);

CREATE INDEX IF NOT EXISTS idx_ci_refs_symbol ON ci_references(symbol_id);
CREATE INDEX IF NOT EXISTS idx_ci_refs_from_file ON ci_references(from_file_id);

CREATE TABLE IF NOT EXISTS ci_file_deps (
  id          INTEGER PRIMARY KEY,
  from_file_id INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  to_file_id  INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  UNIQUE(from_file_id, to_file_id)
);
-- Without this index, FK CASCADE on ci_files deletion does a FULL SCAN of
-- ci_file_deps per file: the UNIQUE(from_file_id, to_file_id) composite only
-- covers from_file_id as a prefix, so the cascade's child-side lookup on
-- to_file_id has no usable index. Pruning a stale project with N files
-- becomes O(N x rows_in_ci_file_deps) and can hang the CI worker for hours
-- on a production-sized index.
CREATE INDEX IF NOT EXISTS idx_ci_file_deps_to ON ci_file_deps(to_file_id);

CREATE TABLE IF NOT EXISTS ci_import_specs (
  id           INTEGER PRIMARY KEY,
  from_file_id INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  to_file_id   INTEGER REFERENCES ci_files(id) ON DELETE SET NULL,
  local_name   TEXT NOT NULL,
  original_name TEXT,
  is_default   INTEGER DEFAULT 0,
  import_line  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ci_import_specs_from ON ci_import_specs(from_file_id);
CREATE INDEX IF NOT EXISTS idx_ci_import_specs_local ON ci_import_specs(local_name);
CREATE INDEX IF NOT EXISTS idx_ci_import_specs_to ON ci_import_specs(to_file_id);

CREATE TABLE IF NOT EXISTS ci_skeleton_cache (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES ci_projects(id) UNIQUE,
  content     TEXT NOT NULL,
  token_count INTEGER,
  generated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ci_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ci_symbol_cache (
  hash            TEXT PRIMARY KEY,
  symbols_json    TEXT NOT NULL,
  language        TEXT NOT NULL,
  indexed_version TEXT NOT NULL,
  created_at      TEXT DEFAULT (datetime('now'))
);
`;

// ── Store class ─────────────────────────────────────────────────────────────

export class CodeIntelligenceStore {
  constructor(private db: Database.Database) {}

  /** Initialize schema (idempotent) */
  initSchema(): void {
    this.db.exec(SCHEMA_SQL);

    // Migrate: add mtime_ms column if missing (for existing databases)
    const fileColumns = this.db.prepare("PRAGMA table_info('ci_files')").all() as Array<{
      name: string;
    }>;
    if (!fileColumns.some((c) => c.name === 'mtime_ms')) {
      this.db.exec('ALTER TABLE ci_files ADD COLUMN mtime_ms REAL');
    }

    // Migrate: add is_default_export column to ci_symbols if missing
    const symbolColumns = this.db.prepare("PRAGMA table_info('ci_symbols')").all() as Array<{
      name: string;
    }>;
    if (!symbolColumns.some((c) => c.name === 'is_default_export')) {
      this.db.exec('ALTER TABLE ci_symbols ADD COLUMN is_default_export INTEGER DEFAULT 0');
    }

    // Migrate: add qualifier column to ci_references if missing
    const refColumns = this.db.prepare("PRAGMA table_info('ci_references')").all() as Array<{
      name: string;
    }>;
    if (!refColumns.some((c) => c.name === 'qualifier')) {
      this.db.exec('ALTER TABLE ci_references ADD COLUMN qualifier TEXT');
    }

    log.info('Code intelligence schema initialized');
  }

  // ── Project operations ──────────────────────────────────────────────────

  ensureProject(projectPath: string, name?: string): CiProject {
    const existing = this.db
      .prepare('SELECT * FROM ci_projects WHERE path = ?')
      .get(projectPath) as CiProject | undefined;
    if (existing) return existing;

    const displayName = name || projectPath.split('/').pop() || projectPath;
    this.db
      .prepare('INSERT INTO ci_projects (path, name) VALUES (?, ?)')
      .run(projectPath, displayName);
    return this.db
      .prepare('SELECT * FROM ci_projects WHERE path = ?')
      .get(projectPath) as CiProject;
  }

  getProject(projectPath: string): CiProject | undefined {
    return this.db.prepare('SELECT * FROM ci_projects WHERE path = ?').get(projectPath) as
      | CiProject
      | undefined;
  }

  getProjectById(id: number): CiProject | undefined {
    return this.db.prepare('SELECT * FROM ci_projects WHERE id = ?').get(id) as
      | CiProject
      | undefined;
  }

  getAllProjects(): CiProject[] {
    return this.db.prepare('SELECT * FROM ci_projects ORDER BY path').all() as CiProject[];
  }

  /**
   * Remove a project and all its associated data (files, symbols, references,
   * file deps, import specs, skeleton cache).
   *
   * Bypasses per-row FK CASCADE dispatch by issuing chunked `WHERE ... IN (...)`
   * deletes inside a single transaction. CASCADE-on-`ci_files` still fires when
   * we delete the parent rows, but every child row is already gone, so each
   * cascade lookup is an indexed no-op instead of a per-row delete.
   *
   * File ids are chunked to stay under SQLITE_MAX_VARIABLE_NUMBER (~999).
   */
  removeProject(projectPath: string): boolean {
    const project = this.getProject(projectPath);
    if (!project) return false;

    const projectId = project.id;
    const t0 = process.hrtime.bigint();

    // Collect ids upfront so the transaction body does not interleave
    // reads with the deletes that would invalidate the cursor.
    const fileIds = (
      this.db.prepare('SELECT id FROM ci_files WHERE project_id = ?').all(projectId) as Array<{
        id: number;
      }>
    ).map((r) => r.id);

    const symbolIds = fileIds.length
      ? chunked(fileIds, DELETE_CHUNK_SIZE).flatMap((chunk) =>
          (
            this.db
              .prepare(
                `SELECT id FROM ci_symbols WHERE file_id IN (${chunk.map(() => '?').join(',')})`
              )
              .all(...chunk) as Array<{ id: number }>
          ).map((r) => r.id)
        )
      : [];

    let referencesDeleted = 0;
    let depsDeleted = 0;
    let importSpecsDeleted = 0;
    let symbolsDeleted = 0;
    let filesDeleted = 0;

    const tx = this.db.transaction(() => {
      // 1. Delete references — by symbol_id (cross-file callers) first, then
      //    by from_file_id (catches any rows whose symbol_id pointed outside
      //    this project's symbol set).
      for (const chunk of chunked(symbolIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const res = this.db
          .prepare(`DELETE FROM ci_references WHERE symbol_id IN (${ph})`)
          .run(...chunk);
        referencesDeleted += res.changes;
      }
      for (const chunk of chunked(fileIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const res = this.db
          .prepare(`DELETE FROM ci_references WHERE from_file_id IN (${ph})`)
          .run(...chunk);
        referencesDeleted += res.changes;
      }

      // 2. Delete file dependency edges — both directions.
      for (const chunk of chunked(fileIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const r1 = this.db
          .prepare(`DELETE FROM ci_file_deps WHERE from_file_id IN (${ph})`)
          .run(...chunk);
        const r2 = this.db
          .prepare(`DELETE FROM ci_file_deps WHERE to_file_id IN (${ph})`)
          .run(...chunk);
        depsDeleted += r1.changes + r2.changes;
      }

      // 3. Import specs — DELETE rows owned by our files, then NULL out any
      //    cross-project specs whose to_file_id pointed into our files (FK
      //    is `ON DELETE SET NULL`; doing it in bulk avoids per-row trigger
      //    dispatch when we delete ci_files below).
      for (const chunk of chunked(fileIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const r1 = this.db
          .prepare(`DELETE FROM ci_import_specs WHERE from_file_id IN (${ph})`)
          .run(...chunk);
        this.db
          .prepare(`UPDATE ci_import_specs SET to_file_id = NULL WHERE to_file_id IN (${ph})`)
          .run(...chunk);
        importSpecsDeleted += r1.changes;
      }

      // 4. Symbols.
      for (const chunk of chunked(fileIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const res = this.db
          .prepare(`DELETE FROM ci_symbols WHERE file_id IN (${ph})`)
          .run(...chunk);
        symbolsDeleted += res.changes;
      }

      // 5. Skeleton cache (1 row per project).
      this.db.prepare('DELETE FROM ci_skeleton_cache WHERE project_id = ?').run(projectId);

      // 6. Files. FK CASCADEs fire but find nothing left to delete.
      for (const chunk of chunked(fileIds, DELETE_CHUNK_SIZE)) {
        const ph = chunk.map(() => '?').join(',');
        const res = this.db.prepare(`DELETE FROM ci_files WHERE id IN (${ph})`).run(...chunk);
        filesDeleted += res.changes;
      }

      // 7. Project record.
      this.db.prepare('DELETE FROM ci_projects WHERE id = ?').run(projectId);
    });

    tx();

    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1_000_000;
    log.info('Removed project from code intelligence store', {
      projectPath,
      projectId,
      filesDeleted,
      symbolsDeleted,
      referencesDeleted,
      depsDeleted,
      importSpecsDeleted,
      elapsedMs,
    });
    return true;
  }

  // ── File operations ─────────────────────────────────────────────────────

  upsertFile(
    projectId: number,
    filePath: string,
    language: string | null,
    hash: string,
    mtimeMs?: number
  ): CiFile {
    this.db
      .prepare(
        `INSERT INTO ci_files (project_id, path, language, hash, mtime_ms, indexed_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(project_id, path)
         DO UPDATE SET language = excluded.language, hash = excluded.hash,
                       mtime_ms = excluded.mtime_ms, indexed_at = datetime('now')`
      )
      .run(projectId, filePath, language, hash, mtimeMs ?? null);
    return this.db
      .prepare('SELECT * FROM ci_files WHERE project_id = ? AND path = ?')
      .get(projectId, filePath) as CiFile;
  }

  getFile(projectId: number, filePath: string): CiFile | undefined {
    return this.db
      .prepare('SELECT * FROM ci_files WHERE project_id = ? AND path = ?')
      .get(projectId, filePath) as CiFile | undefined;
  }

  getFileMtime(projectId: number, filePath: string): number | null {
    const row = this.db
      .prepare('SELECT mtime_ms FROM ci_files WHERE project_id = ? AND path = ?')
      .get(projectId, filePath) as { mtime_ms: number | null } | undefined;
    return row?.mtime_ms ?? null;
  }

  deleteFile(projectId: number, filePath: string): void {
    const file = this.getFile(projectId, filePath);
    if (file) {
      this.db.prepare('DELETE FROM ci_files WHERE id = ?').run(file.id);
    }
  }

  isStale(projectId: number, filePath: string, currentHash: string): boolean {
    const file = this.getFile(projectId, filePath);
    if (!file) return true;
    return file.hash !== currentHash;
  }

  getFileCount(projectId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM ci_files WHERE project_id = ?')
      .get(projectId) as { count: number };
    return row.count;
  }

  // ── Symbol operations ───────────────────────────────────────────────────

  /** Replace all symbols for a file (delete old, insert new) */
  upsertFileSymbols(fileId: number, symbols: ExtractedSymbol[]): void {
    const deleteStmt = this.db.prepare('DELETE FROM ci_symbols WHERE file_id = ?');
    const insertStmt = this.db.prepare(
      `INSERT INTO ci_symbols (file_id, name, kind, signature, line_start, line_end, exported, parent_id, doc_comment, is_default_export)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const tx = this.db.transaction(() => {
      deleteStmt.run(fileId);

      // First pass: insert top-level symbols (no parent)
      const parentMap = new Map<string, number>(); // name -> id
      for (const sym of symbols) {
        if (!sym.parentName) {
          const result = insertStmt.run(
            fileId,
            sym.name,
            sym.kind,
            sym.signature,
            sym.lineStart,
            sym.lineEnd,
            sym.exported ? 1 : 0,
            null,
            sym.docComment,
            sym.isDefaultExport ? 1 : 0
          );
          parentMap.set(sym.name, Number(result.lastInsertRowid));
        }
      }

      // Second pass: insert child symbols (with parent)
      for (const sym of symbols) {
        if (sym.parentName) {
          const parentId = parentMap.get(sym.parentName) ?? null;
          insertStmt.run(
            fileId,
            sym.name,
            sym.kind,
            sym.signature,
            sym.lineStart,
            sym.lineEnd,
            sym.exported ? 1 : 0,
            parentId,
            sym.docComment,
            sym.isDefaultExport ? 1 : 0
          );
        }
      }
    });

    tx();
  }

  // ── Reference operations ────────────────────────────────────────────────

  /** Replace all references from a file, using qualifier + import specs for disambiguation */
  upsertReferences(fileId: number, refs: ExtractedReference[]): void {
    const deleteStmt = this.db.prepare('DELETE FROM ci_references WHERE from_file_id = ?');
    const insertStmt = this.db.prepare(
      `INSERT INTO ci_references (symbol_id, from_file_id, from_line, ref_kind, qualifier)
       VALUES (?, ?, ?, ?, ?)`
    );

    // Build a lookup of symbol name -> id scoped to only the names we need
    const file = this.db.prepare('SELECT project_id FROM ci_files WHERE id = ?').get(fileId) as
      | { project_id: number }
      | undefined;
    if (!file) return;

    const uniqueNames = [...new Set(refs.map((r) => r.symbolName))];
    if (uniqueNames.length === 0) {
      // No references to resolve — just clear existing
      deleteStmt.run(fileId);
      return;
    }

    // Query all symbols with parent info for disambiguation
    const placeholders = uniqueNames.map(() => '?').join(',');
    const symbolRows = this.db
      .prepare(
        `SELECT s.id, s.name, s.file_id, p.name as parent_name
         FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id
         LEFT JOIN ci_symbols p ON s.parent_id = p.id
         WHERE f.project_id = ? AND s.name IN (${placeholders})`
      )
      .all(file.project_id, ...uniqueNames) as Array<{
      id: number;
      name: string;
      file_id: number;
      parent_name: string | null;
    }>;

    // Build map: name -> candidates (multiple possible targets)
    const symbolCandidates = new Map<
      string,
      Array<{ id: number; parentName: string | null; fileId: number }>
    >();
    for (const row of symbolRows) {
      const list = symbolCandidates.get(row.name) ?? [];
      list.push({ id: row.id, parentName: row.parent_name, fileId: row.file_id });
      symbolCandidates.set(row.name, list);
    }

    // Load import specs for this file to help resolve qualifiers
    const importSpecs = this.db
      .prepare(
        'SELECT local_name, to_file_id, is_default FROM ci_import_specs WHERE from_file_id = ?'
      )
      .all(fileId) as Array<{ local_name: string; to_file_id: number | null; is_default: number }>;
    const importNameToFileId = new Map<string, number>();
    const defaultImportNames = new Set<string>();
    for (const spec of importSpecs) {
      if (spec.to_file_id) importNameToFileId.set(spec.local_name, spec.to_file_id);
      if (spec.is_default) defaultImportNames.add(spec.local_name);
    }

    const tx = this.db.transaction(() => {
      deleteStmt.run(fileId);
      for (const ref of refs) {
        const candidates = symbolCandidates.get(ref.symbolName);

        let symbolId: number | undefined;

        if (candidates && candidates.length > 0) {
          if (candidates.length === 1) {
            symbolId = candidates[0].id;
          } else {
            symbolId = this.disambiguateSymbol(ref, candidates, importNameToFileId);
          }
        } else if (defaultImportNames.has(ref.symbolName)) {
          // No direct candidate — check if this is a default import alias (L3)
          const targetFileId = importNameToFileId.get(ref.symbolName);
          if (targetFileId) {
            const defaultExport = this.getDefaultExportSymbol(targetFileId);
            if (defaultExport) {
              symbolId = defaultExport.id;
            }
          }
        }

        if (symbolId !== undefined) {
          insertStmt.run(symbolId, fileId, ref.line, ref.refKind, ref.qualifier ?? null);
        }
      }
    });

    tx();
  }

  /** Disambiguate when multiple symbols share the same name */
  private disambiguateSymbol(
    ref: ExtractedReference,
    candidates: Array<{ id: number; parentName: string | null; fileId: number }>,
    importNameToFileId: Map<string, number>
  ): number {
    if (ref.qualifier) {
      // Strategy 1: qualifier matches a parent class/object name
      const byParent = candidates.find((c) => c.parentName === ref.qualifier);
      if (byParent) return byParent.id;

      // Strategy 2: qualifier matches an import alias → prefer symbol from that file
      const targetFileId = importNameToFileId.get(ref.qualifier);
      if (targetFileId) {
        const byFile = candidates.find((c) => c.fileId === targetFileId);
        if (byFile) return byFile.id;
      }

      // Strategy 3: qualifier substring match against parent class name.
      // e.g. qualifier "repository" matches parentName "KubeconfigRepository" (case-insensitive).
      const qualifierLower = ref.qualifier.toLowerCase();
      const classMethodCandidates = candidates.filter((c) => c.parentName !== null);
      if (classMethodCandidates.length > 0) {
        const bySubstring = classMethodCandidates.find((c) =>
          c.parentName!.toLowerCase().includes(qualifierLower)
        );
        if (bySubstring) return bySubstring.id;
        // No substring match — still prefer class methods over standalone functions
        return classMethodCandidates[0].id;
      }
    } else {
      // No qualifier — bare function call like `funcName()`.
      // Strategy 4: If the symbol name itself is an import, prefer the candidate from that file.
      const importedFromFileId = importNameToFileId.get(ref.symbolName);
      if (importedFromFileId) {
        const fromImport = candidates.find((c) => c.fileId === importedFromFileId);
        if (fromImport) return fromImport.id;
      }

      // Strategy 5: Prefer module-level functions (no parent) over class methods.
      // A bare call is much more likely to target a standalone exported function.
      const moduleLevelCandidates = candidates.filter((c) => c.parentName === null);
      if (moduleLevelCandidates.length > 0) {
        return moduleLevelCandidates[0].id;
      }
    }

    // Fallback: first match (existing behavior)
    return candidates[0].id;
  }

  // ── File dependency operations ──────────────────────────────────────────

  /** Replace file deps for a source file */
  upsertFileDeps(fromFileId: number, imports: ExtractedImport[], projectId: number): void {
    const deleteStmt = this.db.prepare('DELETE FROM ci_file_deps WHERE from_file_id = ?');
    const insertStmt = this.db.prepare(
      'INSERT OR IGNORE INTO ci_file_deps (from_file_id, to_file_id) VALUES (?, ?)'
    );
    const findFileStmt = this.db.prepare(
      'SELECT id FROM ci_files WHERE project_id = ? AND path = ?'
    );

    // Common extensions to try when resolving bare imports
    const RESOLVE_EXTENSIONS = [
      '', // exact match first
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.py',
      '.go',
      '.rs',
      '/index.ts',
      '/index.tsx',
      '/index.js',
      '/index.jsx',
      '/__init__.py',
    ];

    const tx = this.db.transaction(() => {
      deleteStmt.run(fromFileId);
      for (const imp of imports) {
        let resolved: { id: number } | undefined;

        // Try each extension candidate
        for (const ext of RESOLVE_EXTENSIONS) {
          resolved = findFileStmt.get(projectId, imp.source + ext) as { id: number } | undefined;
          if (resolved) break;
        }

        if (resolved) {
          insertStmt.run(fromFileId, resolved.id);
        }
      }
    });

    tx();
  }

  // ── Import spec operations ─────────────────────────────────────────────

  /** Replace import specifiers for a file (used for qualifier disambiguation + default export chain) */
  upsertImportSpecs(
    fromFileId: number,
    specs: Array<{
      localName: string;
      originalName?: string;
      isDefault: boolean;
      line: number;
      toFileId: number | null;
    }>
  ): void {
    const deleteStmt = this.db.prepare('DELETE FROM ci_import_specs WHERE from_file_id = ?');
    const insertStmt = this.db.prepare(
      `INSERT INTO ci_import_specs (from_file_id, to_file_id, local_name, original_name, is_default, import_line)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const tx = this.db.transaction(() => {
      deleteStmt.run(fromFileId);
      for (const spec of specs) {
        insertStmt.run(
          fromFileId,
          spec.toFileId,
          spec.localName,
          spec.originalName ?? null,
          spec.isDefault ? 1 : 0,
          spec.line
        );
      }
    });

    tx();
  }

  /** Resolve an import source path to a file ID, trying common extensions. Returns null if not found. */
  resolveFileId(projectId: number, sourcePath: string): number | null {
    const RESOLVE_EXTENSIONS = [
      '',
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.py',
      '.go',
      '.rs',
      '/index.ts',
      '/index.tsx',
      '/index.js',
      '/index.jsx',
      '/__init__.py',
    ];
    const findFileStmt = this.db.prepare(
      'SELECT id FROM ci_files WHERE project_id = ? AND path = ?'
    );
    for (const ext of RESOLVE_EXTENSIONS) {
      const row = findFileStmt.get(projectId, sourcePath + ext) as { id: number } | undefined;
      if (row) return row.id;
    }
    return null;
  }

  /** Find the default export symbol in a file */
  getDefaultExportSymbol(fileId: number): { id: number; name: string } | null {
    const row = this.db
      .prepare(
        `SELECT id, name FROM ci_symbols
         WHERE file_id = ? AND is_default_export = 1
         LIMIT 1`
      )
      .get(fileId) as { id: number; name: string } | undefined;
    return row ?? null;
  }

  // ── Query: File outline ─────────────────────────────────────────────────

  getFileOutline(projectId: number, filePath: string): SymbolOutline[] {
    const rows = this.db
      .prepare(
        `SELECT s.name, s.kind, s.signature, s.line_start, s.line_end,
                s.exported, s.doc_comment, p.name as parent_name
         FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id
         LEFT JOIN ci_symbols p ON s.parent_id = p.id
         WHERE f.project_id = ? AND f.path = ?
         ORDER BY s.line_start`
      )
      .all(projectId, filePath) as Array<CiSymbol & { parent_name: string | null }>;

    return rows.map((row) => ({
      name: row.name,
      kind: row.kind,
      signature: row.signature,
      lineStart: row.line_start,
      lineEnd: row.line_end,
      exported: !!row.exported,
      parentName: row.parent_name,
      docComment: row.doc_comment,
    }));
  }

  // ── Query: Symbol callers ───────────────────────────────────────────────

  getCallers(projectId: number, symbolName: string, kind?: string, limit = 20): CallerInfo[] {
    let sql = `
      SELECT f.path as from_file, r.from_line, r.ref_kind, s.name as symbol_name
      FROM ci_references r
      JOIN ci_symbols s ON r.symbol_id = s.id
      JOIN ci_files f ON r.from_file_id = f.id
      WHERE f.project_id = ? AND s.name = ?
    `;
    const params: (string | number)[] = [projectId, symbolName];

    if (kind && kind !== 'all') {
      sql += ' AND r.ref_kind = ?';
      params.push(kind);
    }

    sql += ' ORDER BY f.path, r.from_line LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as Array<{
      from_file: string;
      from_line: number;
      ref_kind: string;
      symbol_name: string;
    }>;

    return rows.map((row) => ({
      fromFile: row.from_file,
      fromLine: row.from_line,
      refKind: row.ref_kind as CallerInfo['refKind'],
      symbolName: row.symbol_name,
    }));
  }

  // ── Query: Symbol definition ────────────────────────────────────────────

  getDefinition(projectId: number, symbolName: string): DefinitionInfo[] {
    const rows = this.db
      .prepare(
        `SELECT f.path as file, s.name, s.kind, s.signature,
                s.line_start, s.line_end, s.exported
         FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id
         WHERE f.project_id = ? AND s.name = ?
         ORDER BY s.exported DESC, f.path`
      )
      .all(projectId, symbolName) as Array<{
      file: string;
      name: string;
      kind: string;
      signature: string | null;
      line_start: number;
      line_end: number;
      exported: number;
    }>;

    return rows.map((row) => ({
      file: row.file,
      name: row.name,
      kind: row.kind as DefinitionInfo['kind'],
      signature: row.signature,
      lineStart: row.line_start,
      lineEnd: row.line_end,
      exported: !!row.exported,
    }));
  }

  // ── Query: File dependencies ────────────────────────────────────────────

  getFileDeps(projectId: number, filePath: string, direction: 'imports' | 'imported_by'): string[] {
    if (direction === 'imports') {
      return (
        this.db
          .prepare(
            `SELECT tf.path FROM ci_file_deps d
           JOIN ci_files ff ON d.from_file_id = ff.id
           JOIN ci_files tf ON d.to_file_id = tf.id
           WHERE ff.project_id = ? AND ff.path = ?`
          )
          .all(projectId, filePath) as Array<{ path: string }>
      ).map((r) => r.path);
    } else {
      return (
        this.db
          .prepare(
            `SELECT ff.path FROM ci_file_deps d
           JOIN ci_files ff ON d.from_file_id = ff.id
           JOIN ci_files tf ON d.to_file_id = tf.id
           WHERE tf.project_id = ? AND tf.path = ?`
          )
          .all(projectId, filePath) as Array<{ path: string }>
      ).map((r) => r.path);
    }
  }

  /** Get file dependencies recursively up to a given depth */
  getFileDepsRecursive(
    projectId: number,
    filePath: string,
    direction: 'imports' | 'imported_by',
    maxDepth: number
  ): string[] {
    const visited = new Set<string>();
    const queue: Array<{ path: string; depth: number }> = [{ path: filePath, depth: 0 }];
    const results: string[] = [];

    while (queue.length > 0) {
      const item = queue.shift()!;
      if (item.depth >= maxDepth) continue;

      const deps = this.getFileDeps(projectId, item.path, direction);
      for (const dep of deps) {
        if (!visited.has(dep) && dep !== filePath) {
          visited.add(dep);
          results.push(dep);
          queue.push({ path: dep, depth: item.depth + 1 });
        }
      }
    }

    return results;
  }

  // ── Query: Symbol search ────────────────────────────────────────────────

  searchSymbols(
    projectId: number,
    query: string,
    kind?: string,
    exportedOnly = false,
    limit = 20
  ): DefinitionInfo[] {
    // Convert wildcard * to SQL LIKE %
    const likePattern = query.replace(/\*/g, '%');

    let sql = `
      SELECT f.path as file, s.name, s.kind, s.signature,
             s.line_start, s.line_end, s.exported
      FROM ci_symbols s
      JOIN ci_files f ON s.file_id = f.id
      WHERE f.project_id = ? AND s.name LIKE ?
    `;
    const params: (string | number)[] = [projectId, likePattern];

    if (kind && kind !== 'all') {
      sql += ' AND s.kind = ?';
      params.push(kind);
    }

    if (exportedOnly) {
      sql += ' AND s.exported = 1';
    }

    sql += ' ORDER BY s.exported DESC, s.name LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as Array<{
      file: string;
      name: string;
      kind: string;
      signature: string | null;
      line_start: number;
      line_end: number;
      exported: number;
    }>;

    return rows.map((row) => ({
      file: row.file,
      name: row.name,
      kind: row.kind as DefinitionInfo['kind'],
      signature: row.signature,
      lineStart: row.line_start,
      lineEnd: row.line_end,
      exported: !!row.exported,
    }));
  }

  // ── Skeleton cache ──────────────────────────────────────────────────────

  getSkeletonCache(
    projectId: number,
    ttlMs?: number
  ): { content: string; tokenCount: number | null } | null {
    const row = this.db
      .prepare(
        'SELECT content, token_count, generated_at FROM ci_skeleton_cache WHERE project_id = ?'
      )
      .get(projectId) as
      | { content: string; token_count: number | null; generated_at: string }
      | undefined;
    if (!row) return null;

    // TTL check: if ttlMs is provided and cache is older than TTL, treat as expired
    if (ttlMs !== undefined && ttlMs > 0 && row.generated_at) {
      const generatedTime = new Date(row.generated_at + 'Z').getTime(); // SQLite datetime is UTC
      if (Date.now() - generatedTime > ttlMs) {
        return null; // Cache expired
      }
    }

    return { content: row.content, tokenCount: row.token_count };
  }

  setSkeletonCache(projectId: number, content: string, tokenCount: number | null): void {
    this.db
      .prepare(
        `INSERT INTO ci_skeleton_cache (project_id, content, token_count, generated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(project_id)
         DO UPDATE SET content = excluded.content, token_count = excluded.token_count,
                       generated_at = datetime('now')`
      )
      .run(projectId, content, tokenCount);
  }

  invalidateSkeletonCache(projectId: number): void {
    this.db.prepare('DELETE FROM ci_skeleton_cache WHERE project_id = ?').run(projectId);
  }

  // ── Aggregation queries (for skeleton generation) ───────────────────────

  /** Get all exported/cross-file-referenced symbols with ref counts */
  getSymbolsWithRefCounts(projectId: number): Array<{
    symbolId: number;
    name: string;
    kind: string;
    signature: string | null;
    lineStart: number;
    lineEnd: number;
    exported: boolean;
    filePath: string;
    refCount: number;
  }> {
    return (
      this.db
        .prepare(
          `SELECT s.id as symbol_id, s.name, s.kind, s.signature,
                s.line_start, s.line_end, s.exported, f.path as file_path,
                COALESCE(rc.ref_count, 0) as ref_count
         FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id
         LEFT JOIN (
           SELECT symbol_id, COUNT(*) as ref_count
           FROM ci_references
           GROUP BY symbol_id
         ) rc ON rc.symbol_id = s.id
         WHERE f.project_id = ?
           AND (s.exported = 1 OR rc.ref_count > 0)
           AND s.kind NOT IN ('local_var', 'parameter', 'call', 'assignment')
         ORDER BY f.path, s.line_start`
        )
        .all(projectId) as Array<{
        symbol_id: number;
        name: string;
        kind: string;
        signature: string | null;
        line_start: number;
        line_end: number;
        exported: number;
        file_path: string;
        ref_count: number;
      }>
    ).map((row) => ({
      symbolId: row.symbol_id,
      name: row.name,
      kind: row.kind,
      signature: row.signature,
      lineStart: row.line_start,
      lineEnd: row.line_end,
      exported: !!row.exported,
      filePath: row.file_path,
      refCount: row.ref_count,
    }));
  }

  /** Get the file dependency graph as adjacency list (for PageRank) */
  getFileDependencyGraph(projectId: number): Map<string, string[]> {
    const rows = this.db
      .prepare(
        `SELECT ff.path as from_path, tf.path as to_path
         FROM ci_file_deps d
         JOIN ci_files ff ON d.from_file_id = ff.id
         JOIN ci_files tf ON d.to_file_id = tf.id
         WHERE ff.project_id = ?`
      )
      .all(projectId) as Array<{ from_path: string; to_path: string }>;

    const graph = new Map<string, string[]>();
    for (const row of rows) {
      const edges = graph.get(row.from_path) || [];
      edges.push(row.to_path);
      graph.set(row.from_path, edges);
    }
    return graph;
  }

  /** Get total LOC estimate (sum of max line_end per file) */
  getTotalLoc(projectId: number): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(max_line), 0) as total_loc
         FROM (
           SELECT MAX(s.line_end) as max_line
           FROM ci_symbols s
           JOIN ci_files f ON s.file_id = f.id
           WHERE f.project_id = ?
           GROUP BY s.file_id
         )`
      )
      .get(projectId) as { total_loc: number };
    return row.total_loc;
  }

  /** Get the oldest indexed_at timestamp for a project's files (ISO string) */
  getOldestIndexedAt(projectId: number): string | null {
    const row = this.db
      .prepare('SELECT MIN(indexed_at) as oldest FROM ci_files WHERE project_id = ?')
      .get(projectId) as { oldest: string | null };
    return row.oldest;
  }

  /** Get indexed_at for a specific file (ISO string) */
  getFileIndexedAt(projectId: number, filePath: string): string | null {
    const row = this.db
      .prepare('SELECT indexed_at FROM ci_files WHERE project_id = ? AND path = ?')
      .get(projectId, filePath) as { indexed_at: string } | undefined;
    return row?.indexed_at ?? null;
  }

  // ── Statistics ─────────────────────────────────────────────────────────────

  /** P2-5: Get index statistics for a project */
  getProjectStats(projectId: number): {
    fileCount: number;
    symbolCount: number;
    referenceCount: number;
    fileDepCount: number;
  } {
    const files = this.db
      .prepare('SELECT COUNT(*) as count FROM ci_files WHERE project_id = ?')
      .get(projectId) as { count: number };

    const symbols = this.db
      .prepare(
        `SELECT COUNT(*) as count FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id WHERE f.project_id = ?`
      )
      .get(projectId) as { count: number };

    const refs = this.db
      .prepare(
        `SELECT COUNT(*) as count FROM ci_references r
         JOIN ci_files f ON r.from_file_id = f.id WHERE f.project_id = ?`
      )
      .get(projectId) as { count: number };

    const deps = this.db
      .prepare(
        `SELECT COUNT(*) as count FROM ci_file_deps d
         JOIN ci_files f ON d.from_file_id = f.id WHERE f.project_id = ?`
      )
      .get(projectId) as { count: number };

    return {
      fileCount: files.count,
      symbolCount: symbols.count,
      referenceCount: refs.count,
      fileDepCount: deps.count,
    };
  }

  /** P2-5: Get global index statistics (all projects) */
  getGlobalStats(): {
    projectCount: number;
    totalFiles: number;
    totalSymbols: number;
    totalReferences: number;
  } {
    const projects = this.db.prepare('SELECT COUNT(*) as count FROM ci_projects').get() as {
      count: number;
    };
    const files = this.db.prepare('SELECT COUNT(*) as count FROM ci_files').get() as {
      count: number;
    };
    const symbols = this.db.prepare('SELECT COUNT(*) as count FROM ci_symbols').get() as {
      count: number;
    };
    const refs = this.db.prepare('SELECT COUNT(*) as count FROM ci_references').get() as {
      count: number;
    };

    return {
      projectCount: projects.count,
      totalFiles: files.count,
      totalSymbols: symbols.count,
      totalReferences: refs.count,
    };
  }

  // ── Worktree COW copy ─────────────────────────────────────────────────────

  /**
   * Copy-on-write: duplicate the entire index from one project to another.
   * Used when a worktree is first indexed — copies the main repo's index
   * so the worktree starts with a complete snapshot, then evolves independently.
   *
   * Copies: ci_files, ci_symbols, ci_references, ci_file_deps.
   * Does NOT copy: ci_skeleton_cache (regenerated on demand).
   *
   * All operations run inside a single transaction.
   */
  copyProjectIndex(sourceProjectId: number, targetProjectId: number): void {
    const tx = this.db.transaction(() => {
      // 1. Copy files and build old→new file_id mapping
      const sourceFiles = this.db
        .prepare('SELECT * FROM ci_files WHERE project_id = ?')
        .all(sourceProjectId) as CiFile[];

      if (sourceFiles.length === 0) {
        log.info('Source project has no files to copy', { sourceProjectId, targetProjectId });
        return;
      }

      const fileIdMap = new Map<number, number>(); // old file_id → new file_id

      const insertFile = this.db.prepare(
        `INSERT INTO ci_files (project_id, path, language, hash, mtime_ms, indexed_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const file of sourceFiles) {
        const result = insertFile.run(
          targetProjectId,
          file.path,
          file.language,
          file.hash,
          file.mtime_ms,
          file.indexed_at
        );
        fileIdMap.set(file.id, Number(result.lastInsertRowid));
      }

      // 2. Copy symbols and build old→new symbol_id mapping
      const symbolIdMap = new Map<number, number>();

      const insertSymbol = this.db.prepare(
        `INSERT INTO ci_symbols (file_id, name, kind, signature, line_start, line_end, exported, parent_id, doc_comment, is_default_export)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const [oldFileId, newFileId] of fileIdMap) {
        // First pass: symbols without parent
        const symbols = this.db
          .prepare('SELECT * FROM ci_symbols WHERE file_id = ?')
          .all(oldFileId) as Array<{
          id: number;
          file_id: number;
          name: string;
          kind: string;
          signature: string | null;
          line_start: number;
          line_end: number;
          exported: number;
          parent_id: number | null;
          doc_comment: string | null;
          is_default_export: number;
        }>;

        // Insert non-parent symbols first, then children
        const topLevel = symbols.filter((s) => s.parent_id === null);
        const children = symbols.filter((s) => s.parent_id !== null);

        for (const sym of topLevel) {
          const result = insertSymbol.run(
            newFileId,
            sym.name,
            sym.kind,
            sym.signature,
            sym.line_start,
            sym.line_end,
            sym.exported,
            null,
            sym.doc_comment,
            sym.is_default_export
          );
          symbolIdMap.set(sym.id, Number(result.lastInsertRowid));
        }

        for (const sym of children) {
          const newParentId =
            sym.parent_id !== null ? (symbolIdMap.get(sym.parent_id) ?? null) : null;
          const result = insertSymbol.run(
            newFileId,
            sym.name,
            sym.kind,
            sym.signature,
            sym.line_start,
            sym.line_end,
            sym.exported,
            newParentId,
            sym.doc_comment,
            sym.is_default_export
          );
          symbolIdMap.set(sym.id, Number(result.lastInsertRowid));
        }
      }

      // 3. Copy references (map both symbol_id and from_file_id)
      const insertRef = this.db.prepare(
        `INSERT INTO ci_references (symbol_id, from_file_id, from_line, ref_kind, qualifier)
         VALUES (?, ?, ?, ?, ?)`
      );

      for (const [oldFileId, newFileId] of fileIdMap) {
        const refs = this.db
          .prepare('SELECT * FROM ci_references WHERE from_file_id = ?')
          .all(oldFileId) as Array<{
          id: number;
          symbol_id: number;
          from_file_id: number;
          from_line: number;
          ref_kind: string;
          qualifier: string | null;
        }>;

        for (const ref of refs) {
          const newSymbolId = symbolIdMap.get(ref.symbol_id);
          if (newSymbolId !== undefined) {
            insertRef.run(newSymbolId, newFileId, ref.from_line, ref.ref_kind, ref.qualifier);
          }
        }
      }

      // 4. Copy file dependencies (map both from_file_id and to_file_id)
      const insertDep = this.db.prepare(
        'INSERT OR IGNORE INTO ci_file_deps (from_file_id, to_file_id) VALUES (?, ?)'
      );

      for (const [oldFromId, newFromId] of fileIdMap) {
        const deps = this.db
          .prepare('SELECT * FROM ci_file_deps WHERE from_file_id = ?')
          .all(oldFromId) as Array<{
          id: number;
          from_file_id: number;
          to_file_id: number;
        }>;

        for (const dep of deps) {
          const newToId = fileIdMap.get(dep.to_file_id);
          if (newToId !== undefined) {
            insertDep.run(newFromId, newToId);
          }
        }
      }

      // 5. Copy import specs (map from_file_id and to_file_id)
      const insertSpec = this.db.prepare(
        `INSERT INTO ci_import_specs (from_file_id, to_file_id, local_name, original_name, is_default, import_line)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const [oldFromId, newFromId] of fileIdMap) {
        const specs = this.db
          .prepare('SELECT * FROM ci_import_specs WHERE from_file_id = ?')
          .all(oldFromId) as Array<{
          id: number;
          from_file_id: number;
          to_file_id: number | null;
          local_name: string;
          original_name: string | null;
          is_default: number;
          import_line: number;
        }>;

        for (const spec of specs) {
          const newToId = spec.to_file_id ? (fileIdMap.get(spec.to_file_id) ?? null) : null;
          insertSpec.run(
            newFromId,
            newToId,
            spec.local_name,
            spec.original_name,
            spec.is_default,
            spec.import_line
          );
        }
      }

      log.info('COW copy complete', {
        sourceProjectId,
        targetProjectId,
        files: fileIdMap.size,
        symbols: symbolIdMap.size,
      });
    });

    tx();
  }

  // ── Symbol cache (content-addressable) ───────────────────────────────────

  getSymbolCache(hash: string): { symbolsJson: string; language: string } | null {
    const row = this.db
      .prepare('SELECT symbols_json, language FROM ci_symbol_cache WHERE hash = ?')
      .get(hash) as { symbols_json: string; language: string } | undefined;
    if (!row) return null;
    return { symbolsJson: row.symbols_json, language: row.language };
  }

  setSymbolCache(hash: string, symbolsJson: string, language: string, version: string): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ci_symbol_cache (hash, symbols_json, language, indexed_version, created_at)
         VALUES (?, ?, ?, ?, datetime('now'))`
      )
      .run(hash, symbolsJson, language, version);
  }

  clearSymbolCache(): void {
    this.db.prepare('DELETE FROM ci_symbol_cache').run();
  }

  // ── Meta / versioning ────────────────────────────────────────────────────

  getMetaValue(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM ci_meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  setMetaValue(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO ci_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(key, value);
  }

  // ── Query: Symbol callers by ID (for graph traversal) ───────────────────

  getSymbolCallersById(projectId: number, symbolId: number, kinds?: string[]): SymbolNode[] {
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
      symbol_id: number;
      name: string;
      kind: string;
      file: string;
      line: number;
      ref_kind: string;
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

  // ── Query: Symbol callees by ID (for graph traversal) ──────────────────

  getSymbolCalleesById(projectId: number, symbolId: number, kinds?: string[]): SymbolNode[] {
    // Find the source symbol's line range, then find all references FROM that range
    const srcSym = this.db
      .prepare(
        `
      SELECT s.line_start, s.line_end, s.file_id
      FROM ci_symbols s
      WHERE s.id = ?
    `
      )
      .get(symbolId) as { line_start: number; line_end: number; file_id: number } | undefined;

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
      srcSym.file_id,
      srcSym.line_start,
      srcSym.line_end,
      projectId,
    ];

    if (kinds && kinds.length > 0) {
      sql += ` AND r.ref_kind IN (${kinds.map(() => '?').join(',')})`;
      params.push(...kinds);
    }

    sql += ' ORDER BY f2.path, r.from_line';

    const rows = this.db.prepare(sql).all(...params) as Array<{
      symbol_id: number;
      name: string;
      kind: string;
      file: string;
      line: number;
      ref_kind: string;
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

  // ── Query: Symbols overlapping a line range ──────────────────────────────

  getSymbolsByLineRange(
    projectId: number,
    filePath: string,
    startLine: number,
    endLine: number
  ): Array<{
    id: number;
    name: string;
    kind: SymbolKind;
    lineStart: number;
    lineEnd: number;
    exported: boolean;
  }> {
    const rows = this.db
      .prepare(
        `
      SELECT s.id, s.name, s.kind, s.line_start, s.line_end, s.exported
      FROM ci_symbols s
      JOIN ci_files f ON s.file_id = f.id
      WHERE f.project_id = ? AND f.path = ?
        AND s.line_start <= ? AND s.line_end >= ?
      ORDER BY s.line_start
    `
      )
      .all(projectId, filePath, endLine, startLine) as Array<{
      id: number;
      name: string;
      kind: string;
      line_start: number;
      line_end: number;
      exported: number;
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

  /** Look up a symbol's internal ID by name and file path. Returns null if not found. */
  getSymbolId(projectId: number, symbolName: string, filePath: string): number | null {
    const row = this.db
      .prepare(
        `SELECT s.id FROM ci_symbols s
         JOIN ci_files f ON s.file_id = f.id
         WHERE f.project_id = ? AND s.name = ? AND f.path = ?
         ORDER BY s.exported DESC LIMIT 1`
      )
      .get(projectId, symbolName, filePath) as { id: number } | undefined;
    return row?.id ?? null;
  }

  /** Reset all file hashes and mtimes to NULL so every file is treated as stale on next index pass. */
  resetAllFileHashes(): void {
    const result = this.db.prepare('UPDATE ci_files SET hash = NULL, mtime_ms = NULL').run();
    log.info('Reset all file hashes for re-indexing', { count: result.changes });
  }
}
