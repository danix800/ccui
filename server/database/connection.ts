import fs from 'fs';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';

import { createLogger } from '@server/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Use DATABASE_PATH environment variable if set, otherwise use default location
export const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'auth.db');
const INIT_SQL_PATH = path.join(__dirname, 'init.sql');

// Ensure database directory exists if custom path is provided
if (process.env.DATABASE_PATH) {
  const dbDir = path.dirname(DB_PATH);
  try {
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
      log.info(`Created database directory: ${dbDir}`);
    }
  } catch (error) {
    const err = error as Error;
    log.error(`Failed to create database directory ${dbDir}`, { err });
    throw error;
  }
}

// Create database connection
const db = new Database(DB_PATH);

// Show app installation path prominently
const appInstallPath = path.join(__dirname, '../..');
log.info('═'.repeat(60));
log.info(`App Installation: ${appInstallPath}`);
log.info(`Database: ${path.relative(appInstallPath, DB_PATH)}`);
if (process.env.DATABASE_PATH) {
  log.info('(Using custom DATABASE_PATH from environment)');
}
log.info('═'.repeat(60));

// ── FTS5 tokenizer detection ─────────────────────────────────────────────────
let ftsTokenizer: 'simple' | 'trigram' = 'trigram';
let jiebaReady = false;

export function getFtsTokenizer(): 'simple' | 'trigram' {
  return ftsTokenizer;
}

function getSimpleExtensionPath(): string | null {
  if (process.env.FTS5_SIMPLE_PATH) return process.env.FTS5_SIMPLE_PATH;
  const platform = `${process.platform}-${process.arch}`;
  const ext = process.platform === 'darwin' ? 'dylib' : 'so';
  const extDir = path.join(__dirname, '..', 'extensions', 'fts5-simple', platform);
  // wangfenjin/simple release ships as libsimple.dylib / libsimple.so
  const libPath = path.join(extDir, `libsimple.${ext}`);
  if (fs.existsSync(libPath)) return libPath.replace(/\.(dylib|so)$/, '');
  return null;
}

function detectFtsTokenizer(database: Database.Database): void {
  const extPath = getSimpleExtensionPath();
  if (extPath) {
    try {
      database.loadExtension(extPath);
      // Initialize jieba dictionary for jieba_query() word-level segmentation
      const dictDir = path.join(
        path.dirname(extPath.replace(/$/, `.${process.platform === 'darwin' ? 'dylib' : 'so'}`)),
        'dict'
      );
      if (fs.existsSync(dictDir)) {
        try {
          database.exec(`SELECT jieba_dict('${dictDir.replace(/'/g, "''")}')`);
          log.info(`jieba dict loaded from ${dictDir}`);
          jiebaReady = true;
        } catch (e) {
          log.warn(`Failed to load jieba dict: ${e}`);
        }
      }
      ftsTokenizer = 'simple';
      log.info(`FTS5 simple extension loaded from ${extPath}`);
      return;
    } catch (e) {
      log.warn(`Failed to load FTS5 simple extension: ${e}`);
    }
  }
  ftsTokenizer = 'trigram';
  log.info('Using FTS5 trigram tokenizer (fallback)');
}

// Detect FTS tokenizer at module load time
detectFtsTokenizer(db);

/**
 * Check if jieba_query() is available (simple extension loaded + dict initialized).
 */
export function isJiebaAvailable(): boolean {
  return jiebaReady;
}

/**
 * Tokenize text using jieba_query() and parse the output into word-level tokens.
 *
 * jieba_query() returns FTS5 match syntax like:
 *   "修复" AND "知识" AND "注入" AND "的" AND "中文" AND "分词" AND "问题"
 *
 * This function extracts the meaningful tokens:
 * - Quoted CJK tokens: "修复", "知识", etc.
 * - English words from OR groups: websocket, react, etc.
 * - Filters out punctuation-only tokens
 *
 * Returns null if jieba is not available.
 */
export function tokenizeWithJieba(text: string): string[] | null {
  if (!jiebaReady) return null;

  try {
    const row = db.prepare('SELECT jieba_query(?) as q').get(text) as { q: string };
    const tokens: string[] = [];

    // Extract quoted tokens: "修复", "知识", etc.
    for (const m of row.q.matchAll(/"([^"]+)"/g)) {
      const t = m[1];
      // Skip punctuation-only tokens (e.g., "，", "？")
      if (!/^[\p{P}\p{S}]+$/u.test(t)) {
        tokens.push(t);
      }
    }

    // Extract English words: the last alternative in each OR group is the raw word
    // Pattern: ( w+e+b+s+o+c+k+e+t* OR websocket* ) → extract "websocket"
    for (const m of row.q.matchAll(/\b([a-z][a-z0-9]+)\*\s*\)/g)) {
      if (!tokens.includes(m[1])) {
        tokens.push(m[1]);
      }
    }

    log.debug('tokenizeWithJieba', { input: text.slice(0, 60), tokens });
    return tokens;
  } catch (e) {
    log.warn('tokenizeWithJieba failed', { err: e });
    return null;
  }
}

// ── FTS table migration ─────────────────────────────────────────────────────
function migrateFtsTables(database: Database.Database): void {
  const targetTokenize = ftsTokenizer === 'simple' ? 'simple' : 'trigram';

  const needsMigration = (tableName: string): boolean => {
    try {
      const row = database
        .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name=?`)
        .get(tableName) as { sql: string } | undefined;
      if (!row) return true; // Table doesn't exist, will be created fresh
      const sql = row.sql.toLowerCase();
      const hasTarget =
        sql.includes(`tokenize='${targetTokenize}'`) ||
        sql.includes(`tokenize = '${targetTokenize}'`);
      if (!hasTarget) return true; // tokenizer mismatch
      // Also check for missing columns (e.g. title added later)
      if (tableName === 'knowledge_fts' && !sql.includes('title')) return true;
      return false;
    } catch {
      return false;
    }
  };

  if (
    !needsMigration('knowledge_fts') &&
    !needsMigration('messages_fts') &&
    !needsMigration('archived_messages_fts')
  ) {
    return;
  }

  log.info(`Migrating FTS tables to tokenizer: ${targetTokenize}`);

  database.exec('BEGIN TRANSACTION');
  try {
    // --- knowledge_fts ---
    if (needsMigration('knowledge_fts')) {
      database.exec(`
        DROP TRIGGER IF EXISTS knowledge_ai;
        DROP TRIGGER IF EXISTS knowledge_ad;
        DROP TRIGGER IF EXISTS knowledge_au;
        DROP TRIGGER IF EXISTS knowledge_fts_insert;
        DROP TRIGGER IF EXISTS knowledge_fts_delete;
        DROP TRIGGER IF EXISTS knowledge_fts_update;
        DROP TABLE IF EXISTS knowledge_fts;

        CREATE VIRTUAL TABLE knowledge_fts USING fts5(
          title, content, tags, category,
          content='knowledge_entries',
          content_rowid='rowid',
          tokenize='${targetTokenize}'
        );

        INSERT INTO knowledge_fts(rowid, title, content, tags, category)
          SELECT rowid, title, content, tags, category FROM knowledge_entries;

        CREATE TRIGGER knowledge_ai AFTER INSERT ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(rowid, title, content, tags, category)
            VALUES (new.rowid, new.title, new.content, new.tags, new.category);
        END;
        CREATE TRIGGER knowledge_ad AFTER DELETE ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
            VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
        END;
        CREATE TRIGGER knowledge_au AFTER UPDATE ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
            VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
          INSERT INTO knowledge_fts(rowid, title, content, tags, category)
            VALUES (new.rowid, new.title, new.content, new.tags, new.category);
        END;
      `);
      log.info('Migrated knowledge_fts');
    }

    // --- messages_fts ---
    if (needsMigration('messages_fts')) {
      database.exec(`
        DROP TRIGGER IF EXISTS message_index_ai;
        DROP TRIGGER IF EXISTS message_index_ad;
        DROP TRIGGER IF EXISTS message_index_au;
        DROP TABLE IF EXISTS messages_fts;

        CREATE VIRTUAL TABLE messages_fts USING fts5(
          session_id UNINDEXED,
          project_path UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize='${targetTokenize}'
        );

        INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
          SELECT rowid, session_id, project_path, message_id, role, content FROM message_index;

        CREATE TRIGGER message_index_ai AFTER INSERT ON message_index BEGIN
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
            VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;
        CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
          DELETE FROM messages_fts WHERE rowid = old.rowid;
        END;
        CREATE TRIGGER message_index_au AFTER UPDATE ON message_index BEGIN
          DELETE FROM messages_fts WHERE rowid = old.rowid;
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
            VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;
      `);
      log.info('Migrated messages_fts');
    }

    // --- archived_messages_fts ---
    if (needsMigration('archived_messages_fts')) {
      database.exec(`
        DROP TRIGGER IF EXISTS archived_messages_ai;
        DROP TRIGGER IF EXISTS archived_messages_ad;
        DROP TABLE IF EXISTS archived_messages_fts;

        CREATE VIRTUAL TABLE archived_messages_fts USING fts5(
          session_id UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize='${targetTokenize}'
        );

        INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
          SELECT rowid, session_id, message_id, role, COALESCE(content, '') FROM archived_messages;

        CREATE TRIGGER archived_messages_ai AFTER INSERT ON archived_messages BEGIN
          INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
            VALUES (new.rowid, COALESCE(new.session_id, ''), COALESCE(new.message_id, ''), COALESCE(new.role, ''), COALESCE(new.content, ''));
        END;
        CREATE TRIGGER archived_messages_ad AFTER DELETE ON archived_messages BEGIN
          DELETE FROM archived_messages_fts WHERE rowid = old.rowid;
        END;
      `);
      log.info('Migrated archived_messages_fts');
    }

    database.exec('COMMIT');
    log.info('FTS table migration complete');
  } catch (e) {
    database.exec('ROLLBACK');
    log.error('FTS table migration failed, keeping old tokenizer', { err: e });
  }
}

type ColumnInfo = { name: string } & UnknownRecord;

type TableInfo = { name: string } & UnknownRecord;

// ── Schema version tracking ─────────────────────────────────────────────────

/**
 * The current schema version represented by this codebase.
 * Increment this when adding new migrations that require a pre-migration backup.
 */
export const LATEST_SCHEMA_VERSION = 1;

function ensureSchemaVersionTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      description TEXT
    )
  `);
}

/**
 * Returns the highest schema version recorded in the database, or 0 if none.
 */
export function getSchemaVersion(): number {
  ensureSchemaVersionTable();
  const row = db.prepare('SELECT version FROM schema_version ORDER BY id DESC LIMIT 1').get() as
    | { version: number }
    | undefined;
  return row?.version ?? 0;
}

function recordSchemaVersion(version: number, description: string): void {
  db.prepare('INSERT INTO schema_version (version, description) VALUES (?, ?)').run(
    version,
    description
  );
}

const runMigrations = (): void => {
  try {
    const tableInfo = db.prepare('PRAGMA table_info(users)').all() as ColumnInfo[];
    const columnNames = tableInfo.map((col) => col.name);

    if (!columnNames.includes('git_name')) {
      log.info('Running migration: Adding git_name column');
      db.exec('ALTER TABLE users ADD COLUMN git_name TEXT');
    }

    if (!columnNames.includes('git_email')) {
      log.info('Running migration: Adding git_email column');
      db.exec('ALTER TABLE users ADD COLUMN git_email TEXT');
    }

    if (!columnNames.includes('has_completed_onboarding')) {
      log.info('Running migration: Adding has_completed_onboarding column');
      db.exec('ALTER TABLE users ADD COLUMN has_completed_onboarding BOOLEAN DEFAULT 0');
    }

    // Check if master_messages table exists, create if not
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='master_messages'")
      .all() as TableInfo[];
    if (tables.length === 0) {
      log.info('Running migration: Creating master_messages table');
      db.exec(`
        CREATE TABLE IF NOT EXISTS master_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          from_session_id TEXT NOT NULL,
          from_project_path TEXT NOT NULL,
          type TEXT NOT NULL,
          priority TEXT DEFAULT 'normal',
          summary TEXT NOT NULL,
          details TEXT,
          suggested_target TEXT,
          status TEXT DEFAULT 'pending',
          handled_by TEXT,
          handled_at DATETIME,
          response TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_master_messages_status ON master_messages(status);
        CREATE INDEX IF NOT EXISTS idx_master_messages_priority ON master_messages(priority);
        CREATE INDEX IF NOT EXISTS idx_master_messages_type ON master_messages(type);
        CREATE INDEX IF NOT EXISTS idx_master_messages_from_session ON master_messages(from_session_id);
        CREATE INDEX IF NOT EXISTS idx_master_messages_created_at ON master_messages(created_at);
      `);
    }

    // Check if orchestration_tasks table exists, create if not
    const orchTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orchestration_tasks'")
      .all() as TableInfo[];
    if (orchTables.length === 0) {
      log.info('Running migration: Creating orchestration_tasks table');
      db.exec(`
        CREATE TABLE IF NOT EXISTS orchestration_tasks (
          id TEXT PRIMARY KEY,
          parent_id TEXT,
          title TEXT NOT NULL,
          description TEXT,
          status TEXT DEFAULT 'pending',
          priority TEXT DEFAULT 'normal',
          assigned_session_id TEXT,
          assigned_project_path TEXT,
          phase INTEGER DEFAULT 1,
          depends_on TEXT,
          result TEXT,
          error TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          started_at DATETIME,
          completed_at DATETIME,
          FOREIGN KEY (parent_id) REFERENCES orchestration_tasks(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_status ON orchestration_tasks(status);
        CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_parent ON orchestration_tasks(parent_id);
        CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_phase ON orchestration_tasks(phase);
        CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_session ON orchestration_tasks(assigned_session_id);
        CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_priority ON orchestration_tasks(priority);
      `);
    }

    // Check if session_metadata table exists, create if not
    const sessionMetaTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='session_metadata'")
      .all() as TableInfo[];
    if (sessionMetaTables.length === 0) {
      log.info('Running migration: Creating session_metadata table');
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_metadata (
          session_id TEXT PRIMARY KEY,
          project_path TEXT NOT NULL,
          permission_policy TEXT,
          model TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_session_metadata_project ON session_metadata(project_path);
      `);
    }

    // Add tools_settings column to session_metadata if not present
    const sessionMetaInfo = db.prepare('PRAGMA table_info(session_metadata)').all() as ColumnInfo[];
    const sessionMetaCols = sessionMetaInfo.map((col) => col.name);
    if (!sessionMetaCols.includes('tools_settings')) {
      log.info('Running migration: Adding tools_settings column to session_metadata');
      db.exec('ALTER TABLE session_metadata ADD COLUMN tools_settings TEXT');
    }

    // Check if app_sessions table exists, create if not
    const appSessionTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_sessions'")
      .all() as TableInfo[];
    if (appSessionTables.length === 0) {
      log.info('Running migration: Creating app_sessions table');
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_sessions (
          app_session_id TEXT PRIMARY KEY,
          project_path TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'claude',
          provider_session_id TEXT,
          title TEXT,
          summary TEXT,
          status TEXT,
          message_count INTEGER DEFAULT 0,
          last_activity DATETIME DEFAULT CURRENT_TIMESTAMP,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_app_sessions_project ON app_sessions(project_path);
        CREATE INDEX IF NOT EXISTS idx_app_sessions_provider_session ON app_sessions(provider_session_id);
      `);
    }

    // Check if message_index table exists, create if not
    const messageIndexTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='message_index'")
      .all() as TableInfo[];
    if (messageIndexTables.length === 0) {
      log.info('Running migration: Creating message_index and FTS tables');
      db.exec(`
        CREATE TABLE IF NOT EXISTS message_index (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          project_path TEXT NOT NULL,
          message_id TEXT NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          tool_calls TEXT,
          created_at DATETIME NOT NULL,
          indexed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(session_id, message_id)
        );
        CREATE INDEX IF NOT EXISTS idx_message_index_session ON message_index(session_id);
        CREATE INDEX IF NOT EXISTS idx_message_index_project ON message_index(project_path);
        CREATE INDEX IF NOT EXISTS idx_message_index_created ON message_index(created_at);

        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
          session_id UNINDEXED,
          project_path UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize = '${ftsTokenizer}'
        );

        CREATE TRIGGER IF NOT EXISTS message_index_ai AFTER INSERT ON message_index BEGIN
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
          VALUES (new.id, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;

        CREATE TRIGGER IF NOT EXISTS message_index_ad AFTER DELETE ON message_index BEGIN
          DELETE FROM messages_fts WHERE rowid = old.id;
        END;

        CREATE TRIGGER IF NOT EXISTS message_index_au AFTER UPDATE ON message_index BEGIN
          DELETE FROM messages_fts WHERE rowid = old.id;
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
          VALUES (new.id, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;

        CREATE TABLE IF NOT EXISTS index_status (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_path TEXT NOT NULL,
          session_id TEXT NOT NULL,
          last_indexed_at DATETIME,
          last_message_id TEXT,
          message_count INTEGER DEFAULT 0,
          status TEXT DEFAULT 'pending',
          error TEXT,
          UNIQUE(project_path, session_id)
        );
        CREATE INDEX IF NOT EXISTS idx_index_status_project ON index_status(project_path);
        CREATE INDEX IF NOT EXISTS idx_index_status_status ON index_status(status);
      `);
    }

    // Check if archived_sessions table exists, create if not
    const archiveTableExists = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='archived_sessions'")
      .get();

    if (!archiveTableExists) {
      log.info('Running migration: Creating archive tables');
      db.exec(`
        CREATE TABLE IF NOT EXISTS archived_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          original_session_id TEXT NOT NULL,
          project_path TEXT NOT NULL,
          project_name TEXT,
          branch_name TEXT,
          provider TEXT DEFAULT 'claude',
          title TEXT,
          summary TEXT,
          model TEXT,
          message_count INTEGER DEFAULT 0,
          created_at DATETIME,
          last_activity DATETIME,
          archived_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(original_session_id)
        );
        CREATE INDEX IF NOT EXISTS idx_archived_sessions_project ON archived_sessions(project_path);
        CREATE INDEX IF NOT EXISTS idx_archived_sessions_archived_at ON archived_sessions(archived_at);

        CREATE TABLE IF NOT EXISTS archived_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          message_id TEXT,
          role TEXT,
          content TEXT,
          tool_calls TEXT,
          created_at DATETIME,
          FOREIGN KEY (session_id) REFERENCES archived_sessions(original_session_id)
        );
        CREATE INDEX IF NOT EXISTS idx_archived_messages_session ON archived_messages(session_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS archived_messages_fts USING fts5(
          session_id UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize = '${ftsTokenizer}'
        );

        CREATE TRIGGER IF NOT EXISTS archived_messages_ai AFTER INSERT ON archived_messages BEGIN
          INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
          VALUES (new.id, COALESCE(new.session_id, ''), COALESCE(new.message_id, ''), COALESCE(new.role, ''), COALESCE(new.content, ''));
        END;

        CREATE TRIGGER IF NOT EXISTS archived_messages_ad AFTER DELETE ON archived_messages BEGIN
          DELETE FROM archived_messages_fts WHERE rowid = old.id;
        END;
      `);
    }

    // Migration: Fix FTS delete trigger (standalone FTS5 uses regular DELETE, not INSERT...'delete')
    // Also rebuild the FTS index so existing data uses COALESCE'd values
    {
      db.exec(`
        DROP TRIGGER IF EXISTS archived_messages_ai;
        DROP TRIGGER IF EXISTS archived_messages_ad;

        CREATE TRIGGER archived_messages_ai AFTER INSERT ON archived_messages BEGIN
          INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
          VALUES (new.id, COALESCE(new.session_id, ''), COALESCE(new.message_id, ''), COALESCE(new.role, ''), COALESCE(new.content, ''));
        END;

        CREATE TRIGGER archived_messages_ad AFTER DELETE ON archived_messages BEGIN
          DELETE FROM archived_messages_fts WHERE rowid = old.id;
        END;
      `);

      // Rebuild FTS: clear and re-populate with COALESCE'd values
      db.exec(`DELETE FROM archived_messages_fts`);
      db.exec(`
        INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
        SELECT id, COALESCE(session_id, ''), COALESCE(message_id, ''), COALESCE(role, ''), COALESCE(content, '')
        FROM archived_messages
      `);
    }

    // Migration: Add notebooks table
    {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='notebooks'")
        .all();
      if (tables.length === 0) {
        log.info('Running migration: Creating notebooks table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS notebooks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL DEFAULT 'Untitled',
            content TEXT NOT NULL DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_notebooks_user_id ON notebooks(user_id);
          CREATE INDEX IF NOT EXISTS idx_notebooks_updated_at ON notebooks(updated_at);
        `);
      }
    }

    // Migration: Add token usage columns to app_sessions
    {
      const appSessionCols = db.pragma('table_info(app_sessions)') as ColumnInfo[];
      const appSessionColNames = appSessionCols.map((col) => col.name);
      if (!appSessionColNames.includes('input_tokens')) {
        log.info('Running migration: Adding token usage columns to app_sessions');
        db.exec(`
          ALTER TABLE app_sessions ADD COLUMN input_tokens INTEGER DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN output_tokens INTEGER DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN cache_read_tokens INTEGER DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN total_tokens INTEGER DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN cost_usd REAL DEFAULT 0;
          ALTER TABLE app_sessions ADD COLUMN model TEXT;
        `);
      }
    }

    // Migration: Add token usage columns to archived_sessions
    {
      const archivedCols = db.pragma('table_info(archived_sessions)') as ColumnInfo[];
      const archivedColNames = archivedCols.map((col) => col.name);
      if (!archivedColNames.includes('input_tokens')) {
        log.info('Running migration: Adding token usage columns to archived_sessions');
        db.exec(`
          ALTER TABLE archived_sessions ADD COLUMN input_tokens INTEGER DEFAULT 0;
          ALTER TABLE archived_sessions ADD COLUMN output_tokens INTEGER DEFAULT 0;
          ALTER TABLE archived_sessions ADD COLUMN cache_read_tokens INTEGER DEFAULT 0;
          ALTER TABLE archived_sessions ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0;
          ALTER TABLE archived_sessions ADD COLUMN total_tokens INTEGER DEFAULT 0;
          ALTER TABLE archived_sessions ADD COLUMN cost_usd REAL DEFAULT 0;
        `);
      }
    }

    // Migration: Create token_usage_daily table (permanent, never deleted)
    {
      const tokenUsageTables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='token_usage_daily'")
        .all() as TableInfo[];
      if (tokenUsageTables.length === 0) {
        log.info('Running migration: Creating token_usage_daily table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS token_usage_daily (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            model TEXT NOT NULL,
            project_path TEXT,
            input_tokens INTEGER DEFAULT 0,
            output_tokens INTEGER DEFAULT 0,
            cache_read_tokens INTEGER DEFAULT 0,
            cache_creation_tokens INTEGER DEFAULT 0,
            total_tokens INTEGER DEFAULT 0,
            cost_usd REAL DEFAULT 0,
            request_count INTEGER DEFAULT 0,
            UNIQUE(date, model, project_path)
          );
          CREATE INDEX IF NOT EXISTS idx_token_usage_daily_date ON token_usage_daily(date);
          CREATE INDEX IF NOT EXISTS idx_token_usage_daily_project ON token_usage_daily(project_path);
        `);
      }
    }

    // Migration: Add ntfy notification columns to users table
    {
      const userCols = db.pragma('table_info(users)') as ColumnInfo[];
      const userColNames = userCols.map((col) => col.name);
      if (!userColNames.includes('ntfy_server_url')) {
        log.info('Running migration: Adding ntfy notification columns to users');
        db.exec(`
          ALTER TABLE users ADD COLUMN ntfy_server_url TEXT;
          ALTER TABLE users ADD COLUMN ntfy_topic TEXT;
          ALTER TABLE users ADD COLUMN ntfy_auth_token TEXT;
          ALTER TABLE users ADD COLUMN ntfy_events TEXT DEFAULT '{"permission_request":true,"session_completed":true,"session_error":true}';
        `);
      }
      if (!userColNames.includes('ntfy_enabled')) {
        log.info('Running migration: Adding ntfy_enabled column to users');
        db.exec(`ALTER TABLE users ADD COLUMN ntfy_enabled INTEGER DEFAULT 0`);
      }
    }

    // Migration: Add DingTalk notification columns to users table
    {
      const userCols2 = db.pragma('table_info(users)') as ColumnInfo[];
      const userColNames2 = userCols2.map((col) => col.name);
      if (!userColNames2.includes('dingtalk_webhook_url')) {
        log.info('Running migration: Adding DingTalk notification columns to users');
        db.exec(`
          ALTER TABLE users ADD COLUMN dingtalk_webhook_url TEXT;
          ALTER TABLE users ADD COLUMN dingtalk_secret TEXT;
          ALTER TABLE users ADD COLUMN dingtalk_events TEXT DEFAULT '{"permission_request":true,"session_completed":true,"session_error":true}';
          ALTER TABLE users ADD COLUMN dingtalk_enabled INTEGER DEFAULT 0;
        `);
      }
    }

    // Migration: Add DingTalk Stream columns to users table
    {
      const userCols3 = db.pragma('table_info(users)') as ColumnInfo[];
      const userColNames3 = userCols3.map((col) => col.name);
      if (!userColNames3.includes('dingtalk_app_key')) {
        log.info('Running migration: Adding DingTalk Stream columns to users');
        db.exec(`
          ALTER TABLE users ADD COLUMN dingtalk_app_key TEXT;
          ALTER TABLE users ADD COLUMN dingtalk_app_secret TEXT;
          ALTER TABLE users ADD COLUMN dingtalk_stream_enabled INTEGER DEFAULT 0;
        `);
      }
      if (!userColNames3.includes('dingtalk_card_template_id')) {
        log.info('Running migration: Adding DingTalk card template ID column');
        db.exec(`ALTER TABLE users ADD COLUMN dingtalk_card_template_id TEXT;`);
      }
      if (!userColNames3.includes('dingtalk_conversation_id')) {
        log.info('Running migration: Adding DingTalk conversation ID column');
        db.exec(`ALTER TABLE users ADD COLUMN dingtalk_conversation_id TEXT;`);
      }
      if (!userColNames3.includes('dingtalk_stream_events')) {
        log.info('Running migration: Adding DingTalk Stream events column');
        db.exec(
          `ALTER TABLE users ADD COLUMN dingtalk_stream_events TEXT DEFAULT '{"session_completed":true,"session_error":true,"permission_request":false,"permission_card":true}';`
        );
      }
    }

    // Migration: Add inbox_last_visited_at column to users (S6 §3.3)
    {
      const userColsInbox = db.pragma('table_info(users)') as ColumnInfo[];
      const userColNamesInbox = userColsInbox.map((col) => col.name);
      if (!userColNamesInbox.includes('inbox_last_visited_at')) {
        log.info('Running migration: Adding inbox_last_visited_at column to users');
        db.exec(`ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL`);
      }
    }

    // Migration: Add provider_settings column to users table (JSON blob for permission settings)
    {
      const userCols4 = db.pragma('table_info(users)') as ColumnInfo[];
      const userColNames4 = userCols4.map((col) => col.name);
      if (!userColNames4.includes('provider_settings')) {
        log.info('Running migration: Adding provider_settings column to users');
        db.exec(`ALTER TABLE users ADD COLUMN provider_settings TEXT`);
      }
    }

    // Migration: Remove leftover is_pinned/pinned_at columns from app_sessions (feature reverted)
    {
      const appSessionCols = db.pragma('table_info(app_sessions)') as ColumnInfo[];
      const appSessionColNames = appSessionCols.map((col) => col.name);
      if (appSessionColNames.includes('is_pinned')) {
        log.info('Running migration: Removing is_pinned/pinned_at columns from app_sessions');
        db.exec(`ALTER TABLE app_sessions DROP COLUMN is_pinned`);
        if (appSessionColNames.includes('pinned_at')) {
          db.exec(`ALTER TABLE app_sessions DROP COLUMN pinned_at`);
        }
      }
    }

    log.info('Database migrations completed successfully');

    // Migration: Create knowledge_entries table and FTS index
    {
      const knowledgeTables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_entries'")
        .all() as TableInfo[];
      if (knowledgeTables.length === 0) {
        log.info('Running migration: Creating knowledge_entries table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS knowledge_entries (
            id            TEXT PRIMARY KEY,
            content       TEXT NOT NULL,
            title         TEXT DEFAULT '',
            scope         TEXT NOT NULL DEFAULT 'global',
            project_id    TEXT,
            branch        TEXT,
            category      TEXT NOT NULL,
            tags          TEXT,
            confidence    REAL DEFAULT 0.7,
            source_type   TEXT NOT NULL DEFAULT 'session',
            source_id     TEXT,
            source_tool   TEXT,
            evidence      TEXT,
            created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_used_at  DATETIME,
            use_count     INTEGER DEFAULT 0,
            supersedes    TEXT,
            status        TEXT DEFAULT 'active'
          );

          CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
            title,
            content,
            tags,
            category,
            content='knowledge_entries',
            content_rowid='rowid',
            tokenize='${ftsTokenizer}'
          );

          CREATE INDEX IF NOT EXISTS idx_knowledge_scope ON knowledge_entries(scope);
          CREATE INDEX IF NOT EXISTS idx_knowledge_project ON knowledge_entries(project_id);
          CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge_entries(category);
          CREATE INDEX IF NOT EXISTS idx_knowledge_status ON knowledge_entries(status);
          CREATE INDEX IF NOT EXISTS idx_knowledge_confidence ON knowledge_entries(confidence DESC);
          CREATE INDEX IF NOT EXISTS idx_knowledge_updated ON knowledge_entries(updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_knowledge_source_type ON knowledge_entries(source_type);

          CREATE TRIGGER IF NOT EXISTS knowledge_ai AFTER INSERT ON knowledge_entries BEGIN
            INSERT INTO knowledge_fts(rowid, title, content, tags, category)
            VALUES (new.rowid, new.title, new.content, new.tags, new.category);
          END;

          CREATE TRIGGER IF NOT EXISTS knowledge_ad AFTER DELETE ON knowledge_entries BEGIN
            INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
            VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
          END;

          CREATE TRIGGER IF NOT EXISTS knowledge_au AFTER UPDATE ON knowledge_entries BEGIN
            INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
            VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
            INSERT INTO knowledge_fts(rowid, title, content, tags, category)
            VALUES (new.rowid, new.title, new.content, new.tags, new.category);
          END;
        `);
      }

      // session_knowledge_refs — tracks which entries are associated with a session
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_knowledge_refs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          entry_id TEXT NOT NULL,
          ref_type TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          cleared_at DATETIME,
          UNIQUE(session_id, entry_id, ref_type)
        );
        CREATE INDEX IF NOT EXISTS idx_skr_session ON session_knowledge_refs(session_id);
        CREATE INDEX IF NOT EXISTS idx_skr_entry ON session_knowledge_refs(entry_id);

        CREATE TABLE IF NOT EXISTS knowledge_feedback (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_id TEXT NOT NULL,
          session_id TEXT NOT NULL,
          rating TEXT NOT NULL,
          ref_type TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_kf_entry ON knowledge_feedback(entry_id);
      `);

      // Migration: drop UNIQUE(entry_id, session_id) to allow append-only feedback logs
      const tableInfo = db
        .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='knowledge_feedback'`)
        .get() as { sql: string } | undefined;
      if (tableInfo?.sql?.includes('UNIQUE(entry_id, session_id)')) {
        db.exec(`
          ALTER TABLE knowledge_feedback RENAME TO knowledge_feedback_old;
          CREATE TABLE knowledge_feedback (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_id TEXT NOT NULL,
            session_id TEXT NOT NULL,
            rating TEXT NOT NULL,
            ref_type TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          INSERT INTO knowledge_feedback SELECT * FROM knowledge_feedback_old;
          DROP TABLE knowledge_feedback_old;
          CREATE INDEX IF NOT EXISTS idx_kf_entry ON knowledge_feedback(entry_id);
        `);
      }

      // Migration: Create knowledge_events table for observability
      {
        const eventsTables = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_events'")
          .all() as TableInfo[];
        if (eventsTables.length === 0) {
          log.info('Running migration: Creating knowledge_events table');
          db.exec(`
            CREATE TABLE IF NOT EXISTS knowledge_events (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              event_type TEXT NOT NULL,
              session_id TEXT,
              project_path TEXT,
              keywords TEXT,
              fts_query TEXT,
              candidates_count INTEGER,
              filtered_count INTEGER,
              injected_count INTEGER,
              injected_ids TEXT,
              dropped TEXT,
              entry_id TEXT,
              extraction_method TEXT,
              dedup_matched_id TEXT,
              rating_type TEXT,
              rating TEXT,
              feedback_source TEXT,
              config_key TEXT,
              old_value REAL,
              new_value REAL,
              metadata TEXT,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_ke_type ON knowledge_events(event_type);
            CREATE INDEX IF NOT EXISTS idx_ke_session ON knowledge_events(session_id);
            CREATE INDEX IF NOT EXISTS idx_ke_created ON knowledge_events(created_at);
            CREATE INDEX IF NOT EXISTS idx_ke_entry ON knowledge_events(entry_id);
          `);
        }
      }

      // Migration: Add per-entry observability columns to knowledge_entries
      {
        const cols = db.prepare("PRAGMA table_info('knowledge_entries')").all() as Array<{
          name: string;
        }>;
        const colNames = cols.map((c) => c.name);
        if (!colNames.includes('injection_count')) {
          log.info('Running migration: Adding per-entry observability columns');
          db.exec(`
            ALTER TABLE knowledge_entries ADD COLUMN injection_count INTEGER DEFAULT 0;
            ALTER TABLE knowledge_entries ADD COLUMN drop_count INTEGER DEFAULT 0;
            ALTER TABLE knowledge_entries ADD COLUMN last_injected_at DATETIME;
            ALTER TABLE knowledge_entries ADD COLUMN feedback_positive INTEGER DEFAULT 0;
            ALTER TABLE knowledge_entries ADD COLUMN feedback_negative INTEGER DEFAULT 0;
          `);
        }
      }

      // Migration: Create knowledge_config table for tunable parameters
      {
        const configTables = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_config'")
          .all() as TableInfo[];
        if (configTables.length === 0) {
          log.info('Running migration: Creating knowledge_config table');
          db.exec(`
            CREATE TABLE IF NOT EXISTS knowledge_config (
              key TEXT PRIMARY KEY,
              value REAL NOT NULL,
              min_bound REAL,
              max_bound REAL,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_by TEXT
            );
          `);
          // Note: knowledge_config table is used by seed_checksum (reseedIfChanged).
          // Score threshold seeds were removed — calibration system no longer applies
          // in catalog-based injection mode.
        }
      }

      // Migration: Repair injection.llm_model that still references the dated
      // claude-sonnet-4-6-20250514 ID. The upstream Anthropic-compatible endpoint
      // returns HTTP 503 model_not_found for the dated ID; the dateless
      // claude-sonnet-4-6 succeeds. Idempotent — only rewrites the exact stale value.
      {
        const configTables = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_config'")
          .all() as TableInfo[];
        if (configTables.length > 0) {
          const result = db
            .prepare(
              `UPDATE knowledge_config
               SET value = 'claude-sonnet-4-6',
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = 'system-migration'
               WHERE key = 'injection.llm_model'
                 AND value = 'claude-sonnet-4-6-20250514'`
            )
            .run();
          if (result.changes > 0) {
            log.info(
              'Running migration: rewrote stale injection.llm_model value to claude-sonnet-4-6',
              { changes: result.changes }
            );
          }
        }
      }

      // Migration: Add rating_type and source columns to knowledge_feedback
      {
        const kfCols = db.pragma('table_info(knowledge_feedback)') as ColumnInfo[];
        const kfColNames = kfCols.map((col) => col.name);
        if (!kfColNames.includes('rating_type')) {
          log.info('Running migration: Adding rating_type and source to knowledge_feedback');
          db.exec(`
            ALTER TABLE knowledge_feedback ADD COLUMN rating_type TEXT DEFAULT 'relevance';
            ALTER TABLE knowledge_feedback ADD COLUMN source TEXT DEFAULT 'human';
          `);
        }
      }

      // Migration: Add title column to knowledge_entries
      {
        const keCols = db.pragma('table_info(knowledge_entries)') as ColumnInfo[];
        const keColNames = keCols.map((col) => col.name);
        if (!keColNames.includes('title')) {
          log.info('Running migration: Adding title column to knowledge_entries');
          db.exec(`ALTER TABLE knowledge_entries ADD COLUMN title TEXT DEFAULT ''`);
        }
      }

      // Migration: Add client_message_id column to session_knowledge_refs
      {
        const skrCols = db.pragma('table_info(session_knowledge_refs)') as ColumnInfo[];
        const skrColNames = skrCols.map((col) => col.name);
        if (!skrColNames.includes('client_message_id')) {
          log.info('Running migration: Adding client_message_id to session_knowledge_refs');
          db.exec(`ALTER TABLE session_knowledge_refs ADD COLUMN client_message_id TEXT`);
        }
      }

      // Migration: Add cleared_at column to session_knowledge_refs (soft-delete for compaction)
      {
        const skrCols = db.pragma('table_info(session_knowledge_refs)') as ColumnInfo[];
        const skrColNames = skrCols.map((col) => col.name);
        if (!skrColNames.includes('cleared_at')) {
          log.info('Running migration: Adding cleared_at to session_knowledge_refs');
          db.exec(`ALTER TABLE session_knowledge_refs ADD COLUMN cleared_at DATETIME`);
        }
        // Create partial index after cleared_at column is guaranteed to exist
        db.exec(
          `CREATE INDEX IF NOT EXISTS idx_skr_entry_active ON session_knowledge_refs(entry_id) WHERE cleared_at IS NULL`
        );
      }

      // session_links — tracks cross-session knowledge sharing relationships
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_links (
          id TEXT PRIMARY KEY,
          source_session_id TEXT NOT NULL,
          target_session_id TEXT NOT NULL,
          link_type TEXT NOT NULL DEFAULT 'manual',
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(source_session_id, target_session_id)
        );
        CREATE INDEX IF NOT EXISTS idx_session_links_target ON session_links(target_session_id);
        CREATE INDEX IF NOT EXISTS idx_session_links_source ON session_links(source_session_id);
      `);

      // ── extraction_progress table ──
      {
        const tables = db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='extraction_progress'"
          )
          .all() as TableInfo[];
        if (tables.length === 0) {
          log.info('Running migration: Creating extraction_progress table');
          db.exec(`
            CREATE TABLE IF NOT EXISTS extraction_progress (
              session_id TEXT NOT NULL PRIMARY KEY,
              project_name TEXT NOT NULL,
              processed_up_to INTEGER NOT NULL DEFAULT 0,
              total_messages INTEGER DEFAULT 0,
              last_processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              extracted_count INTEGER DEFAULT 0,
              skipped_count INTEGER DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_ep_project ON extraction_progress(project_name);
            CREATE INDEX IF NOT EXISTS idx_ep_last ON extraction_progress(last_processed_at);
          `);
        }
      }

      // ── session_tasks table (Unified Task Layer S0) ──
      {
        try {
          const tables = db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='session_tasks'")
            .all() as TableInfo[];
          if (tables.length === 0) {
            log.info('Running migration: Creating session_tasks table');
            db.exec(`
              CREATE TABLE IF NOT EXISTS session_tasks (
                id              TEXT PRIMARY KEY,
                session_id      TEXT NOT NULL,
                project_path    TEXT NOT NULL,
                source          TEXT NOT NULL CHECK (source IN ('todowrite','archaeology','manual')),
                external_ref    TEXT,
                content         TEXT NOT NULL,
                active_form     TEXT,
                status          TEXT NOT NULL CHECK (status IN ('pending','in_progress','completed','abandoned')),
                parent_task_id  TEXT,
                feature_item_id TEXT,
                ordinal         INTEGER NOT NULL DEFAULT 0,
                created_at      INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
                updated_at      INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
                completed_at    INTEGER,
                FOREIGN KEY (parent_task_id) REFERENCES session_tasks(id) ON DELETE SET NULL
              );
              CREATE INDEX IF NOT EXISTS idx_session_tasks_session_id ON session_tasks(session_id);
              CREATE INDEX IF NOT EXISTS idx_session_tasks_status ON session_tasks(status);
              CREATE INDEX IF NOT EXISTS idx_session_tasks_source_session ON session_tasks(source, session_id);
            `);
          }
        } catch (e) {
          // Non-fatal: existing-table races / sqlite quirks should not block server startup.
          log.warn('session_tasks migration failed (non-fatal)', { err: e });
        }
      }

      // ── events table (S3 Event Bus) ──
      // Append-only event log; idempotent via CREATE TABLE IF NOT EXISTS.
      // Failure is non-fatal so a botched migration cannot prevent server
      // startup — emitEvent will surface a clear error on first use instead.
      {
        try {
          const tables = db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='events'")
            .all() as TableInfo[];
          if (tables.length === 0) {
            log.info('Running migration: Creating events table (S3 Event Bus)');
            db.exec(`
              CREATE TABLE IF NOT EXISTS events (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                source       TEXT    NOT NULL CHECK (source IN (
                                'harness','scheduler','tasks','messages','session','feature_item'
                              )),
                event_type   TEXT    NOT NULL,
                session_id   TEXT,
                project_path TEXT,
                source_pk    TEXT,
                payload      TEXT,
                created_at   INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
              );
              CREATE INDEX IF NOT EXISTS idx_events_id_source  ON events(id, source);
              CREATE INDEX IF NOT EXISTS idx_events_session    ON events(session_id, id);
              CREATE INDEX IF NOT EXISTS idx_events_project    ON events(project_path, id);
              CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at);
            `);
          }
        } catch (e) {
          log.warn('events table migration failed (non-fatal)', { err: e });
        }
      }

      // ── task_extraction_runs table (Unified Task Layer S2 — per-session throttle) ──
      {
        try {
          const tables = db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='task_extraction_runs'"
            )
            .all() as TableInfo[];
          if (tables.length === 0) {
            log.info('Running migration: Creating task_extraction_runs table');
            db.exec(`
              CREATE TABLE IF NOT EXISTS task_extraction_runs (
                session_id   TEXT PRIMARY KEY,
                project_path TEXT NOT NULL,
                last_run_at  INTEGER NOT NULL
              );
              CREATE INDEX IF NOT EXISTS idx_task_extraction_runs_last
                ON task_extraction_runs(last_run_at);
            `);
          }
        } catch (e) {
          log.warn('task_extraction_runs migration failed (non-fatal)', { err: e });
        }
      }

      // ── knowledge_metrics_snapshots table ──
      {
        const tables = db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_metrics_snapshots'"
          )
          .all() as TableInfo[];
        if (tables.length === 0) {
          log.info('Running migration: Creating knowledge_metrics_snapshots table');
          db.exec(`
            CREATE TABLE IF NOT EXISTS knowledge_metrics_snapshots (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              snapshot_date TEXT NOT NULL,
              metric_key TEXT NOT NULL,
              value REAL NOT NULL,
              created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_kms_date_key
            ON knowledge_metrics_snapshots(snapshot_date, metric_key);
          `);
        }
      }

      // Migration: Remove valid_scope CHECK constraint from knowledge_entries
      // to allow session:<id> scope (and future scope types) without schema changes.
      // Scope validation is handled at the application layer (isValidScope).
      {
        const tableSQL = db
          .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='knowledge_entries'")
          .get() as { sql: string } | undefined;
        if (tableSQL?.sql?.includes('valid_scope')) {
          log.info('Running migration: Removing valid_scope CHECK constraint');
          db.exec(`
            ALTER TABLE knowledge_entries RENAME TO knowledge_entries_old;
            CREATE TABLE knowledge_entries (
              id            TEXT PRIMARY KEY,
              content       TEXT NOT NULL,
              title         TEXT DEFAULT '',
              scope         TEXT NOT NULL DEFAULT 'global',
              project_id    TEXT,
              branch        TEXT,
              category      TEXT NOT NULL,
              tags          TEXT,
              confidence    REAL DEFAULT 0.7,
              source_type   TEXT NOT NULL DEFAULT 'session',
              source_id     TEXT,
              source_tool   TEXT,
              evidence      TEXT,
              created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
              last_used_at  DATETIME,
              use_count     INTEGER DEFAULT 0,
              supersedes    TEXT,
              status        TEXT DEFAULT 'active',
              injection_count  INTEGER DEFAULT 0,
              drop_count       INTEGER DEFAULT 0,
              last_injected_at DATETIME,
              feedback_positive INTEGER DEFAULT 0,
              feedback_negative INTEGER DEFAULT 0
            );
            INSERT INTO knowledge_entries
              (id, content, title, scope, project_id, branch, category, tags,
               confidence, source_type, source_id, source_tool, evidence,
               created_at, updated_at, last_used_at, use_count, supersedes, status,
               injection_count, drop_count, last_injected_at,
               feedback_positive, feedback_negative)
            SELECT id, content, title, scope, project_id, branch, category, tags,
               confidence, source_type, source_id, source_tool, evidence,
               created_at, updated_at, last_used_at, use_count, supersedes, status,
               injection_count, drop_count, last_injected_at,
               feedback_positive, feedback_negative
            FROM knowledge_entries_old;
            DROP TABLE knowledge_entries_old;
          `);
          // Recreate indexes
          db.exec(`
            CREATE INDEX IF NOT EXISTS idx_knowledge_scope ON knowledge_entries(scope);
            CREATE INDEX IF NOT EXISTS idx_knowledge_project ON knowledge_entries(project_id);
            CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge_entries(category);
            CREATE INDEX IF NOT EXISTS idx_knowledge_status ON knowledge_entries(status);
            CREATE INDEX IF NOT EXISTS idx_knowledge_confidence ON knowledge_entries(confidence DESC);
            CREATE INDEX IF NOT EXISTS idx_knowledge_updated ON knowledge_entries(updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_knowledge_source_type ON knowledge_entries(source_type);
          `);
          // Recreate FTS triggers (table reference changed)
          db.exec(`
            DROP TRIGGER IF EXISTS knowledge_ai;
            DROP TRIGGER IF EXISTS knowledge_ad;
            DROP TRIGGER IF EXISTS knowledge_au;
            CREATE TRIGGER knowledge_ai AFTER INSERT ON knowledge_entries BEGIN
              INSERT INTO knowledge_fts(rowid, title, content, tags, category)
              VALUES (new.rowid, new.title, new.content, new.tags, new.category);
            END;
            CREATE TRIGGER knowledge_ad AFTER DELETE ON knowledge_entries BEGIN
              INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
              VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
            END;
            CREATE TRIGGER knowledge_au AFTER UPDATE ON knowledge_entries BEGIN
              INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
              VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
              INSERT INTO knowledge_fts(rowid, title, content, tags, category)
              VALUES (new.rowid, new.title, new.content, new.tags, new.category);
            END;
          `);
        }
      }
    }

    // Migration: Create compaction_events table for context efficiency observability
    {
      const compactionTables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='compaction_events'")
        .all() as TableInfo[];
      if (compactionTables.length === 0) {
        log.info('Running migration: Creating compaction_events table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS compaction_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            segment_index INTEGER,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            trigger_type TEXT,
            pre_tokens INTEGER,
            segment_message_count INTEGER,
            segment_turn_count INTEGER,
            segment_duration_sec REAL,
            UNIQUE(session_id, segment_index)
          );
          CREATE INDEX IF NOT EXISTS idx_ce_session ON compaction_events(session_id);
          CREATE INDEX IF NOT EXISTS idx_ce_timestamp ON compaction_events(timestamp);
        `);
      }
    }

    // Migration: Create turn_metrics table for context efficiency observability
    {
      const turnTables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='turn_metrics'")
        .all() as TableInfo[];
      if (turnTables.length === 0) {
        log.info('Running migration: Creating turn_metrics table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS turn_metrics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            segment_index INTEGER DEFAULT 0,
            turn_index INTEGER,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            input_tokens INTEGER,
            output_tokens INTEGER,
            cache_read_tokens INTEGER,
            cache_creation_tokens INTEGER,
            tool_call_count INTEGER DEFAULT 0,
            has_file_read INTEGER DEFAULT 0,
            has_agent_call INTEGER DEFAULT 0,
            UNIQUE(session_id, turn_index)
          );
          CREATE INDEX IF NOT EXISTS idx_tm_session_segment ON turn_metrics(session_id, segment_index);
          CREATE INDEX IF NOT EXISTS idx_tm_session_turn ON turn_metrics(session_id, turn_index);
        `);
      }
    }

    // Migration: Clean up compaction_events data quality issues (idempotent)
    // - Delete ghost events with zero counts (from sessions like AI Master)
    // - Normalize historical messageCount to match turnCount (turnCount is authoritative)
    {
      const ghostRows = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM compaction_events
           WHERE segment_message_count = 0 AND segment_turn_count = 0`
        )
        .get() as { cnt: number };
      const inflatedRows = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM compaction_events
           WHERE segment_message_count != segment_turn_count`
        )
        .get() as { cnt: number };

      if (ghostRows.cnt > 0 || inflatedRows.cnt > 0) {
        log.info('Running migration: Cleaning compaction_events data quality', {
          ghostRows: ghostRows.cnt,
          inflatedRows: inflatedRows.cnt,
        });
        db.exec(`
          DELETE FROM compaction_events
          WHERE segment_message_count = 0 AND segment_turn_count = 0;

          UPDATE compaction_events SET segment_message_count = segment_turn_count
          WHERE segment_message_count != segment_turn_count;
        `);
      }
    }

    // Migration: Drop redundant cumulative_*_tokens columns from compaction_events
    // These were always 0 in recent data (redundant aggregates of turn_metrics).
    {
      const ceCols = db.pragma('table_info(compaction_events)') as ColumnInfo[];
      const ceColNames = ceCols.map((col) => col.name);
      if (ceColNames.includes('cumulative_input_tokens')) {
        log.info('Running migration: Dropping cumulative_*_tokens columns from compaction_events');
        db.exec(`
          ALTER TABLE compaction_events DROP COLUMN cumulative_input_tokens;
          ALTER TABLE compaction_events DROP COLUMN cumulative_output_tokens;
          ALTER TABLE compaction_events DROP COLUMN cumulative_cache_read_tokens;
          ALTER TABLE compaction_events DROP COLUMN cumulative_cache_creation_tokens;
        `);
      }
    }

    // Migration: Replace action_usage with action_call_log (per-call recording)
    {
      const hasOldTable =
        (
          db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='action_usage'")
            .all() as TableInfo[]
        ).length > 0;

      const hasNewTable =
        (
          db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='action_call_log'")
            .all() as TableInfo[]
        ).length > 0;

      if (!hasNewTable) {
        log.info('Running migration: Creating action_call_log table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS action_call_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action_name TEXT NOT NULL,
            response_bytes INTEGER NOT NULL DEFAULT 0,
            is_error INTEGER NOT NULL DEFAULT 0,
            error_message TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_acl_action ON action_call_log(action_name);
          CREATE INDEX IF NOT EXISTS idx_acl_created ON action_call_log(created_at);
        `);
      }

      if (hasOldTable) {
        log.info('Dropping legacy action_usage table');
        db.exec('DROP TABLE action_usage');
      }
    }

    // Migration: Create response_metrics table for model speed observability
    {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='response_metrics'")
        .all() as TableInfo[];
      if (tables.length === 0) {
        log.info('Running migration: Creating response_metrics table');
        db.exec(`
          CREATE TABLE IF NOT EXISTS response_metrics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            model TEXT NOT NULL,
            ttft_ms REAL NOT NULL,
            tps REAL NOT NULL,
            total_latency_ms REAL NOT NULL,
            output_tokens INTEGER DEFAULT 0,
            input_tokens INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_response_metrics_session ON response_metrics(session_id);
          CREATE INDEX IF NOT EXISTS idx_response_metrics_model ON response_metrics(model);
          CREATE INDEX IF NOT EXISTS idx_response_metrics_created ON response_metrics(created_at);
        `);
      }
    }

    // Migration: Add paused_reason and last_resumed_at columns to scheduled_jobs.
    //
    // SQLite forbids non-constant DEFAULT in ALTER TABLE ADD COLUMN on a
    // non-empty table — `DEFAULT (datetime('now'))` throws
    // "Cannot add a column with non-constant default". The first ALTER would
    // commit before the second failed (db.exec auto-commits per statement),
    // leaving the DB half-migrated (paused_reason present, last_resumed_at
    // missing). The old gate `if (!includes('paused_reason'))` then skipped
    // the migration forever on next boot — masking the missing column.
    //
    // Fix: add each column as nullable (constant default = NULL is allowed),
    // then backfill via UPDATE. Gate per-column so a half-migrated DB heals
    // on next startup. Regression:
    //   server/__tests__/regressions/scheduler-paused-reason-migration-nonconstant-default.test.ts
    {
      const schedulerCols = db.pragma('table_info(scheduled_jobs)') as ColumnInfo[];
      const schedulerColNames = schedulerCols.map((col) => col.name);
      const needsPausedReason = !schedulerColNames.includes('paused_reason');
      const needsLastResumedAt = !schedulerColNames.includes('last_resumed_at');
      if (needsPausedReason || needsLastResumedAt) {
        log.info('Running migration: scheduled_jobs paused_reason/last_resumed_at', {
          needsPausedReason,
          needsLastResumedAt,
        });
        if (needsPausedReason) {
          db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;`);
        }
        if (needsLastResumedAt) {
          // Nullable add — backfilled by the UPDATE below. New rows inserted
          // by app code always supply last_resumed_at, so effective non-null
          // is preserved without the structural NOT NULL (which init.sql
          // still applies for fresh DBs).
          db.exec(`ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT;`);
        }
        db.exec(`
          UPDATE scheduled_jobs SET paused_reason = 'manual'
            WHERE status = 'paused' AND paused_reason IS NULL;
          UPDATE scheduled_jobs SET last_resumed_at = COALESCE(updated_at, created_at, datetime('now'))
            WHERE last_resumed_at IS NULL OR last_resumed_at = '';
        `);
      }
    }

    // Migration: Create S5b Conductor Hub tables (rankings snapshot,
    // append-only history, user signals). All 3 are idempotent and
    // additive — safe to run on any existing DB.
    {
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('conductor_hub_rankings','conductor_hub_history','conductor_hub_user_signals')"
        )
        .all() as TableInfo[];
      if (tables.length < 3) {
        log.info('Running migration: Creating conductor_hub_* tables');
        db.exec(`
          CREATE TABLE IF NOT EXISTS conductor_hub_rankings (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            version         INTEGER NOT NULL,
            task_ref        TEXT NOT NULL,
            task_origin     TEXT NOT NULL CHECK (task_origin IN ('pge','session','scheduled')),
            task_id         TEXT NOT NULL,
            session_id      TEXT,
            project_path    TEXT,
            bucket          TEXT NOT NULL CHECK (bucket IN ('hot','warm','cool')),
            rank_in_bucket  INTEGER NOT NULL,
            rationale       TEXT,
            signals_summary TEXT,
            ranked_at       INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            UNIQUE (version, task_ref)
          );
          CREATE INDEX IF NOT EXISTS idx_hub_rankings_bucket
            ON conductor_hub_rankings (bucket, rank_in_bucket);
          CREATE INDEX IF NOT EXISTS idx_hub_rankings_version
            ON conductor_hub_rankings (version DESC);

          CREATE TABLE IF NOT EXISTS conductor_hub_history (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            version             INTEGER NOT NULL,
            ran_at              INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            model_used          TEXT NOT NULL,
            trigger_batch_size  INTEGER NOT NULL,
            trigger_event_ids   TEXT,
            input_signal_ids    TEXT,
            ranking_summary     TEXT NOT NULL,
            duration_ms         INTEGER,
            tokens_in           INTEGER,
            tokens_out          INTEGER,
            cache_read_tokens   INTEGER,
            cache_write_tokens  INTEGER,
            notes               TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_hub_history_ran_at
            ON conductor_hub_history (ran_at DESC);

          CREATE TABLE IF NOT EXISTS conductor_hub_user_signals (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            task_ref        TEXT NOT NULL,
            signal_type     TEXT NOT NULL CHECK (signal_type IN ('pin','snooze','mark_seen','unpin','unsnooze')),
            payload         TEXT,
            created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            expires_at      INTEGER
          );
          CREATE INDEX IF NOT EXISTS idx_hub_user_signals_task
            ON conductor_hub_user_signals (task_ref, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_hub_user_signals_active
            ON conductor_hub_user_signals (expires_at);
        `);
      }
    }
  } catch (error) {
    const err = error as Error;
    log.error('Error running migrations', { err });
    throw error;
  }
};

// Pre-init migrations: must run BEFORE init.sql because init.sql creates indexes
// on columns that may not exist in older databases yet.
const runPreInitMigrations = (): void => {
  const hasColumn = (table: string, column: string): boolean => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    return cols.some((c) => c.name === column);
  };
  const tableExists = (table: string): boolean => {
    return (
      (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
          .all(table) as TableInfo[]
      ).length > 0
    );
  };

  // Add deleted_at column to harness tables (init.sql creates indexes on this column)
  const harnessTablesNeedingDeletedAt = [
    'feature_lists',
    'feature_items',
    'harness_reports',
    'harness_sessions',
    'harness_events',
    'harness_dependencies',
  ];
  for (const table of harnessTablesNeedingDeletedAt) {
    if (tableExists(table) && !hasColumn(table, 'deleted_at')) {
      log.info(`Running pre-init migration: Adding deleted_at column to ${table}`);
      db.exec(`ALTER TABLE ${table} ADD COLUMN deleted_at DATETIME DEFAULT NULL`);
    }
  }
};

// Initialize database with schema
const initializeDatabase = async (onPreMigration?: () => Promise<void>): Promise<void> => {
  try {
    runPreInitMigrations();

    const initSQL = fs.readFileSync(INIT_SQL_PATH, 'utf8');
    db.exec(initSQL);
    log.info('Database initialized successfully');

    // Check if a schema upgrade is needed before running migrations
    const currentVersion = getSchemaVersion();
    if (currentVersion > 0 && currentVersion < LATEST_SCHEMA_VERSION) {
      log.info('Schema upgrade detected, creating pre-migration backup', {
        from: currentVersion,
        to: LATEST_SCHEMA_VERSION,
      });
      await onPreMigration?.();
    }

    runMigrations();

    // Record baseline version if this is the first time schema_version is populated
    if (getSchemaVersion() === 0) {
      recordSchemaVersion(LATEST_SCHEMA_VERSION, 'baseline - all existing migrations applied');
      log.info('Schema version recorded', { version: LATEST_SCHEMA_VERSION });
    }

    // Migrate FTS tables to Chinese-capable tokenizer if needed
    migrateFtsTables(db);

    // Fix legacy FTS5 delete triggers that use the fragile 'delete command' pattern
    try {
      const adTrigger = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string } | undefined;
      if (adTrigger?.sql && adTrigger.sql.includes("'delete'")) {
        db.exec(`
          DROP TRIGGER IF EXISTS message_index_ad;
          CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
            DELETE FROM messages_fts WHERE rowid = old.rowid;
          END;
          DROP TRIGGER IF EXISTS message_index_au;
          CREATE TRIGGER message_index_au AFTER UPDATE ON message_index BEGIN
            DELETE FROM messages_fts WHERE rowid = old.rowid;
            INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
              VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
          END;
        `);
        log.info('Fixed message_index FTS delete triggers');
      }
      const archAdTrigger = db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='trigger' AND name='archived_messages_ad'"
        )
        .get() as { sql: string } | undefined;
      if (archAdTrigger?.sql && archAdTrigger.sql.includes("'delete'")) {
        db.exec(`
          DROP TRIGGER IF EXISTS archived_messages_ad;
          CREATE TRIGGER archived_messages_ad AFTER DELETE ON archived_messages BEGIN
            DELETE FROM archived_messages_fts WHERE rowid = old.rowid;
          END;
        `);
        log.info('Fixed archived_messages FTS delete trigger');
      }
    } catch (triggerFixErr) {
      log.warn('Failed to fix FTS delete triggers (non-fatal)', { err: triggerFixErr });
    }
  } catch (error) {
    const err = error as Error;
    log.error('Error initializing database', { err });
    throw error;
  }
};

export { db, initializeDatabase, runMigrations };
