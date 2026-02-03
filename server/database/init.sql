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
-- This persists across memory restarts, allowing send_message to recover permissionPolicy
CREATE TABLE IF NOT EXISTS session_metadata (
    session_id TEXT PRIMARY KEY,              -- Claude Code session ID
    project_path TEXT NOT NULL,               -- Project path for this session
    permission_policy TEXT,                   -- JSON: permission policy (e.g., {"mode":"bypass_all"})
    model TEXT,                               -- Model used for this session
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_session_metadata_project ON session_metadata(project_path);