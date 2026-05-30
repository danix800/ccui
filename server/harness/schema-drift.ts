import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface SchemaDrift {
  table: string;
  missingInRuntime: string[];
  missingInInitSql: string[];
}

interface Input {
  workdir: string;
}

// Framework columns present in init.sql CREATE TABLE but not re-applied by
// runtime ALTER (they exist from the initial CREATE itself). Filtering them
// suppresses false-positive drift on baseline columns.
const COMMON_COLUMNS = new Set(['id', 'created_at', 'updated_at', 'deleted_at']);

const RESERVED_FIRST_TOKEN = new Set([
  'PRIMARY',
  'FOREIGN',
  'UNIQUE',
  'CHECK',
  'CONSTRAINT',
  'INDEX',
  'KEY',
]);

function stripSqlComments(sql: string): string {
  // Drop line comments (-- ...) so values like `-- Status: pending, active`
  // don't become spurious column names after comma-splitting.
  return sql
    .split('\n')
    .map((line) => {
      const idx = line.indexOf('--');
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join('\n');
}

function splitTopLevelCommas(body: string): string[] {
  const segments: string[] = [];
  let depth = 0;
  let buf = '';
  let inString: string | null = null;
  for (const ch of body) {
    if (inString) {
      buf += ch;
      if (ch === inString) inString = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      inString = ch;
      buf += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      segments.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) segments.push(buf);
  return segments;
}

const CREATE_TABLE_RE = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(\w+)\s*\(([^;]+)\);/gi;

interface InitTableInfo {
  // All declared columns (incl. baseline) — for missingInInitSql detection.
  allCols: Set<string>;
  // Non-baseline columns: candidates that runtime ALTER should also apply.
  // A column is considered "baseline" if its definition mentions PRIMARY
  // KEY / REFERENCES (FK) / NOT NULL without DEFAULT — these typically
  // live in the initial CREATE only and runtime ALTER doesn't re-apply.
  nonBaselineCols: Set<string>;
}

function isBaselineColumnDef(rest: string): boolean {
  const upper = rest.toUpperCase();
  if (upper.includes('PRIMARY KEY')) return true;
  if (upper.includes('REFERENCES ')) return true;
  // NOT NULL without DEFAULT — required from row insert, usually baseline.
  if (upper.includes('NOT NULL') && !upper.includes('DEFAULT')) return true;
  return false;
}

function parseInitSqlTables(initSql: string): Map<string, InitTableInfo> {
  const stripped = stripSqlComments(initSql);
  const tables = new Map<string, InitTableInfo>();
  let m: RegExpExecArray | null;
  while ((m = CREATE_TABLE_RE.exec(stripped)) !== null) {
    const table = m[1];
    const body = m[2];
    const allCols = new Set<string>();
    const nonBaselineCols = new Set<string>();
    for (const seg of splitTopLevelCommas(body)) {
      const trimmed = seg.trim();
      if (!trimmed) continue;
      const tokens = trimmed.split(/\s+/);
      const firstToken = tokens[0];
      if (!firstToken) continue;
      if (RESERVED_FIRST_TOKEN.has(firstToken.toUpperCase())) continue;
      if (!/^\w+$/.test(firstToken)) continue;
      allCols.add(firstToken);
      const rest = tokens.slice(1).join(' ');
      if (!isBaselineColumnDef(rest)) {
        nonBaselineCols.add(firstToken);
      }
    }
    tables.set(table, { allCols, nonBaselineCols });
  }
  return tables;
}

const ALTER_BLOCK_RE =
  /for\s*\(\s*const\s*\{\s*column[^}]*\}\s+of\s*\[([\s\S]*?)\][\s\S]{0,800}?ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+\$\{column\}/g;

const ALTER_INLINE_RE = /ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)\s+[A-Z][A-Z_]*/gi;

function parseRuntimeAlterTables(dbTs: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();

  let bm: RegExpExecArray | null;
  while ((bm = ALTER_BLOCK_RE.exec(dbTs)) !== null) {
    const arrLit = bm[1];
    const table = bm[2];
    const cols = tables.get(table) ?? new Set<string>();
    const colRe = /column:\s*['"](\w+)['"]/g;
    let cm: RegExpExecArray | null;
    while ((cm = colRe.exec(arrLit)) !== null) cols.add(cm[1]);
    tables.set(table, cols);
  }

  // Single-statement ALTER (no for-loop): db.prepare('ALTER TABLE x ADD COLUMN y TYPE')
  let inline: RegExpExecArray | null;
  while ((inline = ALTER_INLINE_RE.exec(dbTs)) !== null) {
    const table = inline[1];
    const col = inline[2];
    const cols = tables.get(table) ?? new Set<string>();
    cols.add(col);
    tables.set(table, cols);
  }

  return tables;
}

/**
 * Best-effort schema-drift detector. Compares column names declared by
 * `CREATE TABLE` blocks in `server/database/init.sql` against the columns
 * added by runtime ALTER TABLE migrations in
 * `server/harness/database/harness-db.ts` (both for-loop migration arrays
 * and single inline `ALTER TABLE ... ADD COLUMN` statements).
 *
 * Per-table contract (the Sprint 1/2/3 double-write rule):
 *   every column the runtime ALTERs onto a table must also live in the
 *   matching CREATE TABLE in init.sql, and every non-baseline column in
 *   init.sql must be re-applied by runtime ALTER for existing DBs.
 *
 * Only tables that runtime ALTERs at least one column on are checked —
 * baseline tables with no runtime migration are exempt by design
 * (their schema lives entirely in init.sql).
 *
 * Framework columns (id / created_at / updated_at / deleted_at) are
 * filtered to avoid false-positive drift; they typically live in the
 * initial CREATE only and runtime ALTER doesn't re-apply them.
 */
export async function detectSchemaDrift(input: Input): Promise<SchemaDrift[]> {
  const initSqlPath = path.join(input.workdir, 'server/database/init.sql');
  const dbTsPath = path.join(input.workdir, 'server/harness/database/harness-db.ts');
  if (!fs.existsSync(initSqlPath) || !fs.existsSync(dbTsPath)) {
    log.warn(
      `schema-drift: missing input files (init.sql=${fs.existsSync(initSqlPath)} ts=${fs.existsSync(dbTsPath)})`
    );
    return [];
  }

  const initSql = fs.readFileSync(initSqlPath, 'utf8');
  const dbTs = fs.readFileSync(dbTsPath, 'utf8');

  const initTables = parseInitSqlTables(initSql);
  const runtimeTables = parseRuntimeAlterTables(dbTs);

  const drifts: SchemaDrift[] = [];
  for (const [table, runtimeCols] of runtimeTables.entries()) {
    const initInfo = initTables.get(table);
    const initAll = initInfo?.allCols ?? new Set<string>();
    const initNonBaseline = initInfo?.nonBaselineCols ?? new Set<string>();
    const missingInRuntime: string[] = [];
    const missingInInitSql: string[] = [];
    // Forward: every non-baseline init col should be re-applied by runtime ALTER
    // (baseline cols — PK/FK/NOT NULL — live in the initial CREATE only).
    for (const c of initNonBaseline) {
      if (COMMON_COLUMNS.has(c)) continue;
      if (!runtimeCols.has(c)) missingInRuntime.push(c);
    }
    // Reverse: every runtime-ALTER'd col must also be declared in init.sql
    // (Sprint 2 F-I4 incident: dev added runtime migration but forgot init.sql).
    for (const c of runtimeCols) {
      if (COMMON_COLUMNS.has(c)) continue;
      if (!initAll.has(c)) missingInInitSql.push(c);
    }
    if (missingInRuntime.length || missingInInitSql.length) {
      drifts.push({ table, missingInRuntime, missingInInitSql });
    }
  }
  return drifts;
}
