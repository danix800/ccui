-- Initialize authentication database
PRAGMA foreign_keys = ON;

-- Users table (single user system)
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME,
    is_active BOOLEAN DEFAULT 1,
    git_name TEXT,
    git_email TEXT,
    has_completed_onboarding BOOLEAN DEFAULT 0
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_active ON users(is_active);

-- API Keys table for external API access
CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    key_name TEXT NOT NULL,
    api_key TEXT UNIQUE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_used DATETIME,
    is_active BOOLEAN DEFAULT 1,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(api_key);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(is_active);

-- User credentials table for storing various tokens/credentials (GitHub, GitLab, etc.)
CREATE TABLE IF NOT EXISTS user_credentials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    credential_name TEXT NOT NULL,
    credential_type TEXT NOT NULL, -- 'github_token', 'gitlab_token', 'bitbucket_token', etc.
    credential_value TEXT NOT NULL,
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT 1,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_credentials_user_id ON user_credentials(user_id);
CREATE INDEX IF NOT EXISTS idx_user_credentials_type ON user_credentials(credential_type);
CREATE INDEX IF NOT EXISTS idx_user_credentials_active ON user_credentials(is_active);

-- Master messages table for cross-session coordination
-- Allows child sessions to report issues/requests to AI Master
CREATE TABLE IF NOT EXISTS master_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_session_id TEXT NOT NULL,          -- Sending session ID
    from_project_path TEXT NOT NULL,        -- Sending session's project path
    type TEXT NOT NULL,                     -- Message type: issue_found, help_needed, task_completed, status_update, etc.
    priority TEXT DEFAULT 'normal',         -- Priority: low, normal, high, urgent
    summary TEXT NOT NULL,                  -- Brief summary
    details TEXT,                           -- JSON details
    suggested_target TEXT,                  -- Suggested target worktree/session for handling
    status TEXT DEFAULT 'pending',          -- Status: pending, processing, handled, dismissed
    handled_by TEXT,                        -- Handler session ID (AI Master)
    handled_at DATETIME,                    -- When handled
    response TEXT,                          -- Response/notes from handler
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_master_messages_status ON master_messages(status);
CREATE INDEX IF NOT EXISTS idx_master_messages_priority ON master_messages(priority);
CREATE INDEX IF NOT EXISTS idx_master_messages_type ON master_messages(type);
CREATE INDEX IF NOT EXISTS idx_master_messages_from_session ON master_messages(from_session_id);
CREATE INDEX IF NOT EXISTS idx_master_messages_created_at ON master_messages(created_at);

-- Orchestration tasks table for AI Master task tracking
-- Allows AI Master to track decomposed tasks and their execution status
CREATE TABLE IF NOT EXISTS orchestration_tasks (
    id TEXT PRIMARY KEY,                        -- UUID for task
    parent_id TEXT,                             -- Parent task ID (for subtasks)
    title TEXT NOT NULL,                        -- Task title
    description TEXT,                           -- Detailed description
    status TEXT DEFAULT 'pending',              -- Status: pending, in_progress, completed, failed, cancelled
    priority TEXT DEFAULT 'normal',             -- Priority: low, normal, high, urgent
    assigned_session_id TEXT,                   -- Session executing this task
    assigned_project_path TEXT,                 -- Project path for this task
    phase INTEGER DEFAULT 1,                    -- Execution phase (for parallel planning)
    depends_on TEXT,                            -- JSON array of task IDs this depends on
    result TEXT,                                -- JSON result/output from task
    error TEXT,                                 -- Error message if failed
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

-- Session metadata table for storing session-level settings (permissionPolicy, etc.)
-- This persists across memory restarts, allowing send_msg to recover permissionPolicy
CREATE TABLE IF NOT EXISTS session_metadata (
    session_id TEXT PRIMARY KEY,              -- Claude Code session ID
    project_path TEXT NOT NULL,               -- Project path for this session
    permission_policy TEXT,                   -- JSON: permission policy (e.g., {"mode":"bypass_all"})
    tools_settings TEXT,                      -- JSON: tool permission settings (allowedTools, disallowedTools)
    model TEXT,                               -- Model used for this session
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_session_metadata_project ON session_metadata(project_path);

-- App session table for CCUI-managed sessions (appSessionId) with provider binding
CREATE TABLE IF NOT EXISTS app_sessions (
    app_session_id TEXT PRIMARY KEY,
    project_path TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'claude',
    provider_session_id TEXT,
    title TEXT,
    summary TEXT,
    status TEXT,
    message_count INTEGER DEFAULT 0,
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_creation_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    cost_usd REAL DEFAULT 0,
    model TEXT,
    last_activity DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_app_sessions_project ON app_sessions(project_path);
CREATE INDEX IF NOT EXISTS idx_app_sessions_provider_session ON app_sessions(provider_session_id);

-- Session Share (spec docs/specs/session-share.md §4)
-- 主人可对任意 app_session 生成免登公开分享链接.
-- UNIQUE(app_session_id): 单 token per session (Q7).
-- Lifecycle: expires_at + revoked_at 双兜底, 惰性过期 (Q1/Q9).
-- Kept in sync with migrations/20260910T000010_create_session_shares.sql
-- (IF NOT EXISTS makes migration a no-op on fresh DB).
CREATE TABLE IF NOT EXISTS session_shares (
    share_token       TEXT PRIMARY KEY,
    app_session_id    TEXT NOT NULL UNIQUE
                       REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    created_by        TEXT NOT NULL,
    created_at        INTEGER NOT NULL,
    expires_at        INTEGER NOT NULL,
    revoked_at        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_session_shares_app_session_id
    ON session_shares(app_session_id);

-- Message indexing tables for full-text search
-- Stores parsed message data from JSONL files
CREATE TABLE IF NOT EXISTS message_index (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,                   -- Claude Code session ID
    project_path TEXT NOT NULL,                 -- Project path
    message_id TEXT NOT NULL,                   -- Original message ID from JSONL
    role TEXT NOT NULL,                         -- Message role: user, assistant, system
    content TEXT NOT NULL,                      -- Message content
    tool_calls TEXT,                            -- JSON: tool calls made by assistant
    created_at DATETIME NOT NULL,               -- Message timestamp
    indexed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_message_index_session ON message_index(session_id);
CREATE INDEX IF NOT EXISTS idx_message_index_project ON message_index(project_path);
CREATE INDEX IF NOT EXISTS idx_message_index_created ON message_index(created_at);

-- FTS5 virtual table for full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    session_id UNINDEXED,     -- Don't index session_id for FTS
    project_path UNINDEXED,   -- Don't index project_path for FTS
    message_id UNINDEXED,     -- Don't index message_id for FTS
    role UNINDEXED,           -- Don't index role for FTS
    content,                  -- Main searchable content
    tokenize = 'porter'       -- Use Porter stemming for better search
);

-- Triggers to keep FTS table in sync with message_index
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

-- Indexing status table to track progress
CREATE TABLE IF NOT EXISTS index_status (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_path TEXT NOT NULL,
    session_id TEXT NOT NULL,
    last_indexed_at DATETIME,
    last_message_id TEXT,                       -- Last processed message ID
    message_count INTEGER DEFAULT 0,            -- Total messages indexed
    status TEXT DEFAULT 'pending',              -- pending, indexing, completed, failed
    error TEXT,                                 -- Error message if failed
    UNIQUE(project_path, session_id)
);

CREATE INDEX IF NOT EXISTS idx_index_status_project ON index_status(project_path);
CREATE INDEX IF NOT EXISTS idx_index_status_status ON index_status(status);

-- Archived session metadata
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
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_creation_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    cost_usd REAL DEFAULT 0,
    created_at DATETIME,
    last_activity DATETIME,
    archived_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(original_session_id)
);

CREATE INDEX IF NOT EXISTS idx_archived_sessions_project ON archived_sessions(project_path);
CREATE INDEX IF NOT EXISTS idx_archived_sessions_archived_at ON archived_sessions(archived_at);

-- Archived message content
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

-- Full-text search for archived messages
CREATE VIRTUAL TABLE IF NOT EXISTS archived_messages_fts USING fts5(
    session_id UNINDEXED,
    message_id UNINDEXED,
    role UNINDEXED,
    content,
    tokenize = 'porter'
);

-- Triggers to keep archived FTS in sync
CREATE TRIGGER IF NOT EXISTS archived_messages_ai AFTER INSERT ON archived_messages BEGIN
    INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
    VALUES (new.id, COALESCE(new.session_id, ''), COALESCE(new.message_id, ''), COALESCE(new.role, ''), COALESCE(new.content, ''));
END;

CREATE TRIGGER IF NOT EXISTS archived_messages_ad AFTER DELETE ON archived_messages BEGIN
    DELETE FROM archived_messages_fts WHERE rowid = old.id;
END;

-- Notebooks table for user notes with Markdown support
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

-- Permanent token usage statistics (never deleted by session/project removal)
CREATE TABLE IF NOT EXISTS token_usage_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,                    -- YYYY-MM-DD
    model TEXT NOT NULL,                   -- e.g. 'claude-sonnet-4-6'
    project_path TEXT,                     -- nullable, for project-level drill-down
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

-- Session turn reviews for human feedback on each conversation turn
CREATE TABLE IF NOT EXISTS session_turn_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,              -- Claude Code session ID
    turn_index INTEGER NOT NULL,           -- 0-based turn number within the session
    rating TEXT NOT NULL,                  -- 'good' or 'poor'
    reason TEXT,                           -- Optional free-text reason
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, turn_index)
);

CREATE INDEX IF NOT EXISTS idx_turn_reviews_session ON session_turn_reviews(session_id);
CREATE INDEX IF NOT EXISTS idx_turn_reviews_rating ON session_turn_reviews(rating);

-- Message bookmarks for quick navigation within a session
CREATE TABLE IF NOT EXISTS message_bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_session ON message_bookmarks(session_id);

-- ══════════════════════════════════════════════════════════════
-- Harness Engineering Tables
-- ══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS feature_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    project_path TEXT,
    name TEXT NOT NULL DEFAULT '',
    description TEXT,
    brief TEXT DEFAULT NULL,
    budget_class TEXT DEFAULT NULL,
    scope_files TEXT DEFAULT NULL,
    validation_criteria TEXT DEFAULT NULL,
    max_iterations INTEGER DEFAULT 3,
    auto_dispatch_notify INTEGER DEFAULT 1,
    spec_ref TEXT DEFAULT NULL,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS feature_items (
    id TEXT PRIMARY KEY,
    feature_list_id TEXT NOT NULL REFERENCES feature_lists(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'pending',
    acceptance_criteria TEXT,
    notes TEXT,
    brief TEXT DEFAULT NULL,
    scope_files TEXT DEFAULT NULL,
    assigned_session_id TEXT DEFAULT NULL,
    locked_by TEXT DEFAULT NULL,
    locked_at DATETIME DEFAULT NULL,
    budget_class TEXT DEFAULT NULL,
    dispatch_brief TEXT DEFAULT NULL,
    completed_at DATETIME,
    deleted_at DATETIME DEFAULT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_feature_items_list ON feature_items(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_feature_items_status ON feature_items(status);

CREATE TABLE IF NOT EXISTS harness_reports (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    related_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    payload TEXT NOT NULL,
    recommendation TEXT,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_reports_session ON harness_reports(session_id);
CREATE INDEX IF NOT EXISTS idx_harness_reports_type ON harness_reports(type);

-- Harness session role + parent-child tracking
CREATE TABLE IF NOT EXISTS harness_sessions (
    session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    parent_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    iteration INTEGER DEFAULT 1,
    assigned_items TEXT DEFAULT NULL,
    status TEXT DEFAULT 'active',
    sub_worktree_path TEXT DEFAULT NULL,
    sub_branch_name TEXT DEFAULT NULL,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_sessions_parent ON harness_sessions(parent_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_feature_list ON harness_sessions(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_role ON harness_sessions(role);

-- PGE workflow event log
CREATE TABLE IF NOT EXISTS harness_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature_list_id TEXT NOT NULL REFERENCES feature_lists(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    session_id TEXT,
    payload TEXT,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_events_feature_list ON harness_events(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_events_type ON harness_events(event_type);

-- Missing indexes on harness_reports
CREATE INDEX IF NOT EXISTS idx_harness_reports_related ON harness_reports(related_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_reports_feature_list ON harness_reports(feature_list_id);

-- Soft-delete and status indexes for query performance
CREATE INDEX IF NOT EXISTS idx_feature_lists_deleted ON feature_lists(deleted_at);
CREATE INDEX IF NOT EXISTS idx_feature_items_deleted ON feature_items(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_reports_deleted ON harness_reports(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_deleted ON harness_sessions(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_status ON harness_sessions(status);
CREATE INDEX IF NOT EXISTS idx_harness_events_deleted ON harness_events(deleted_at);

-- Harness dependency tracking (FL-level and Item-level execution ordering)
CREATE TABLE IF NOT EXISTS harness_dependencies (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    depends_on_type TEXT NOT NULL,
    depends_on_id TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    on_resolve TEXT DEFAULT 'notify',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    deleted_at DATETIME DEFAULT NULL,
    UNIQUE(source_id, depends_on_id)
);

CREATE INDEX IF NOT EXISTS idx_harness_deps_source ON harness_dependencies(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_harness_deps_target ON harness_dependencies(depends_on_type, depends_on_id);
CREATE INDEX IF NOT EXISTS idx_harness_deps_deleted ON harness_dependencies(deleted_at);

-- Response metrics table for model speed observability (TTFT, TPS, latency)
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

-- Scheduler: job definitions
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  project_path    TEXT NOT NULL,
  prompt          TEXT NOT NULL,
  schedule_type   TEXT NOT NULL CHECK(schedule_type IN ('cron', 'one_shot')),
  cron_expr       TEXT,
  next_fire_time  TEXT NOT NULL,
  execution_mode  TEXT NOT NULL DEFAULT 'new_session'
                  CHECK(execution_mode IN ('new_session', 'sticky_session', 'target_session')),
  target_session_id TEXT,
  model           TEXT DEFAULT 'claude-sonnet-4-6',
  permission_mode TEXT DEFAULT 'auto_safe',
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK(status IN ('active', 'paused', 'completed')),
  skip_if_running INTEGER NOT NULL DEFAULT 1,
  expires_at      TEXT,
  max_runs        INTEGER,
  run_count       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
  ,paused_reason    TEXT
                    CHECK(paused_reason IS NULL OR paused_reason IN ('manual', 'consecutive_failures'))
  ,last_resumed_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_tick
  ON scheduled_jobs(status, next_fire_time);

CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_project
  ON scheduled_jobs(project_path);

-- Scheduler: execution history
CREATE TABLE IF NOT EXISTS job_runs (
  id            TEXT PRIMARY KEY,
  job_id        TEXT NOT NULL REFERENCES scheduled_jobs(id) ON DELETE CASCADE,
  fired_at      TEXT NOT NULL,
  status        TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed', 'skipped')),
  session_id    TEXT,
  error         TEXT,
  completed_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_job_runs_job ON job_runs(job_id, created_at);

-- Unified Task Layer S0: TodoWrite-sourced tasks (also used by S2 archaeology extractor)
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

-- ── S3 Event Bus ─────────────────────────────────────────────────────────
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
