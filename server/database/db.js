import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ANSI color codes for terminal output
const colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    cyan: '\x1b[36m',
    dim: '\x1b[2m',
};

const c = {
    info: (text) => `${colors.cyan}${text}${colors.reset}`,
    bright: (text) => `${colors.bright}${text}${colors.reset}`,
    dim: (text) => `${colors.dim}${text}${colors.reset}`,
};

// Use DATABASE_PATH environment variable if set, otherwise use default location
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'auth.db');
const INIT_SQL_PATH = path.join(__dirname, 'init.sql');

// Ensure database directory exists if custom path is provided
if (process.env.DATABASE_PATH) {
  const dbDir = path.dirname(DB_PATH);
  try {
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
      console.log(`Created database directory: ${dbDir}`);
    }
  } catch (error) {
    console.error(`Failed to create database directory ${dbDir}:`, error.message);
    throw error;
  }
}

// Create database connection
const db = new Database(DB_PATH);

// Show app installation path prominently
const appInstallPath = path.join(__dirname, '../..');
console.log('');
console.log(c.dim('═'.repeat(60)));
console.log(`${c.info('[INFO]')} App Installation: ${c.bright(appInstallPath)}`);
console.log(`${c.info('[INFO]')} Database: ${c.dim(path.relative(appInstallPath, DB_PATH))}`);
if (process.env.DATABASE_PATH) {
  console.log(`       ${c.dim('(Using custom DATABASE_PATH from environment)')}`);
}
console.log(c.dim('═'.repeat(60)));
console.log('');

const runMigrations = () => {
  try {
    const tableInfo = db.prepare("PRAGMA table_info(users)").all();
    const columnNames = tableInfo.map(col => col.name);

    if (!columnNames.includes('git_name')) {
      console.log('Running migration: Adding git_name column');
      db.exec('ALTER TABLE users ADD COLUMN git_name TEXT');
    }

    if (!columnNames.includes('git_email')) {
      console.log('Running migration: Adding git_email column');
      db.exec('ALTER TABLE users ADD COLUMN git_email TEXT');
    }

    if (!columnNames.includes('has_completed_onboarding')) {
      console.log('Running migration: Adding has_completed_onboarding column');
      db.exec('ALTER TABLE users ADD COLUMN has_completed_onboarding BOOLEAN DEFAULT 0');
    }

    // Check if master_messages table exists, create if not
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='master_messages'").all();
    if (tables.length === 0) {
      console.log('Running migration: Creating master_messages table');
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
    const orchTables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orchestration_tasks'").all();
    if (orchTables.length === 0) {
      console.log('Running migration: Creating orchestration_tasks table');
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
    const sessionMetaTables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='session_metadata'").all();
    if (sessionMetaTables.length === 0) {
      console.log('Running migration: Creating session_metadata table');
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

    console.log('Database migrations completed successfully');
  } catch (error) {
    console.error('Error running migrations:', error.message);
    throw error;
  }
};

// Initialize database with schema
const initializeDatabase = async () => {
  try {
    const initSQL = fs.readFileSync(INIT_SQL_PATH, 'utf8');
    db.exec(initSQL);
    console.log('Database initialized successfully');
    runMigrations();
  } catch (error) {
    console.error('Error initializing database:', error.message);
    throw error;
  }
};

// User database operations
const userDb = {
  // Check if any users exist
  hasUsers: () => {
    try {
      const row = db.prepare('SELECT COUNT(*) as count FROM users').get();
      return row.count > 0;
    } catch (err) {
      throw err;
    }
  },

  // Create a new user
  createUser: (username, passwordHash) => {
    try {
      const stmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
      const result = stmt.run(username, passwordHash);
      return { id: result.lastInsertRowid, username };
    } catch (err) {
      throw err;
    }
  },

  // Get user by username
  getUserByUsername: (username) => {
    try {
      const row = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username);
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Update last login time
  updateLastLogin: (userId) => {
    try {
      db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
    } catch (err) {
      throw err;
    }
  },

  // Get user by ID
  getUserById: (userId) => {
    try {
      const row = db.prepare('SELECT id, username, created_at, last_login FROM users WHERE id = ? AND is_active = 1').get(userId);
      return row;
    } catch (err) {
      throw err;
    }
  },

  getFirstUser: () => {
    try {
      const row = db.prepare('SELECT id, username, created_at, last_login FROM users WHERE is_active = 1 LIMIT 1').get();
      return row;
    } catch (err) {
      throw err;
    }
  },

  updateGitConfig: (userId, gitName, gitEmail) => {
    try {
      const stmt = db.prepare('UPDATE users SET git_name = ?, git_email = ? WHERE id = ?');
      stmt.run(gitName, gitEmail, userId);
    } catch (err) {
      throw err;
    }
  },

  getGitConfig: (userId) => {
    try {
      const row = db.prepare('SELECT git_name, git_email FROM users WHERE id = ?').get(userId);
      return row;
    } catch (err) {
      throw err;
    }
  },

  completeOnboarding: (userId) => {
    try {
      const stmt = db.prepare('UPDATE users SET has_completed_onboarding = 1 WHERE id = ?');
      stmt.run(userId);
    } catch (err) {
      throw err;
    }
  },

  hasCompletedOnboarding: (userId) => {
    try {
      const row = db.prepare('SELECT has_completed_onboarding FROM users WHERE id = ?').get(userId);
      return row?.has_completed_onboarding === 1;
    } catch (err) {
      throw err;
    }
  }
};

// API Keys database operations
const apiKeysDb = {
  // Generate a new API key
  generateApiKey: () => {
    return 'ck_' + crypto.randomBytes(32).toString('hex');
  },

  // Create a new API key
  createApiKey: (userId, keyName) => {
    try {
      const apiKey = apiKeysDb.generateApiKey();
      const stmt = db.prepare('INSERT INTO api_keys (user_id, key_name, api_key) VALUES (?, ?, ?)');
      const result = stmt.run(userId, keyName, apiKey);
      return { id: result.lastInsertRowid, keyName, apiKey };
    } catch (err) {
      throw err;
    }
  },

  // Get all API keys for a user
  getApiKeys: (userId) => {
    try {
      const rows = db.prepare('SELECT id, key_name, api_key, created_at, last_used, is_active FROM api_keys WHERE user_id = ? ORDER BY created_at DESC').all(userId);
      return rows;
    } catch (err) {
      throw err;
    }
  },

  // Validate API key and get user
  validateApiKey: (apiKey) => {
    try {
      const row = db.prepare(`
        SELECT u.id, u.username, ak.id as api_key_id
        FROM api_keys ak
        JOIN users u ON ak.user_id = u.id
        WHERE ak.api_key = ? AND ak.is_active = 1 AND u.is_active = 1
      `).get(apiKey);

      if (row) {
        // Update last_used timestamp
        db.prepare('UPDATE api_keys SET last_used = CURRENT_TIMESTAMP WHERE id = ?').run(row.api_key_id);
      }

      return row;
    } catch (err) {
      throw err;
    }
  },

  // Delete an API key
  deleteApiKey: (userId, apiKeyId) => {
    try {
      const stmt = db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?');
      const result = stmt.run(apiKeyId, userId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Toggle API key active status
  toggleApiKey: (userId, apiKeyId, isActive) => {
    try {
      const stmt = db.prepare('UPDATE api_keys SET is_active = ? WHERE id = ? AND user_id = ?');
      const result = stmt.run(isActive ? 1 : 0, apiKeyId, userId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  }
};

// User credentials database operations (for GitHub tokens, GitLab tokens, etc.)
const credentialsDb = {
  // Create a new credential
  createCredential: (userId, credentialName, credentialType, credentialValue, description = null) => {
    try {
      const stmt = db.prepare('INSERT INTO user_credentials (user_id, credential_name, credential_type, credential_value, description) VALUES (?, ?, ?, ?, ?)');
      const result = stmt.run(userId, credentialName, credentialType, credentialValue, description);
      return { id: result.lastInsertRowid, credentialName, credentialType };
    } catch (err) {
      throw err;
    }
  },

  // Get all credentials for a user, optionally filtered by type
  getCredentials: (userId, credentialType = null) => {
    try {
      let query = 'SELECT id, credential_name, credential_type, description, created_at, is_active FROM user_credentials WHERE user_id = ?';
      const params = [userId];

      if (credentialType) {
        query += ' AND credential_type = ?';
        params.push(credentialType);
      }

      query += ' ORDER BY created_at DESC';

      const rows = db.prepare(query).all(...params);
      return rows;
    } catch (err) {
      throw err;
    }
  },

  // Get active credential value for a user by type (returns most recent active)
  getActiveCredential: (userId, credentialType) => {
    try {
      const row = db.prepare('SELECT credential_value FROM user_credentials WHERE user_id = ? AND credential_type = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1').get(userId, credentialType);
      return row?.credential_value || null;
    } catch (err) {
      throw err;
    }
  },

  // Delete a credential
  deleteCredential: (userId, credentialId) => {
    try {
      const stmt = db.prepare('DELETE FROM user_credentials WHERE id = ? AND user_id = ?');
      const result = stmt.run(credentialId, userId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Toggle credential active status
  toggleCredential: (userId, credentialId, isActive) => {
    try {
      const stmt = db.prepare('UPDATE user_credentials SET is_active = ? WHERE id = ? AND user_id = ?');
      const result = stmt.run(isActive ? 1 : 0, credentialId, userId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  }
};

// Backward compatibility - keep old names pointing to new system
const githubTokensDb = {
  createGithubToken: (userId, tokenName, githubToken, description = null) => {
    return credentialsDb.createCredential(userId, tokenName, 'github_token', githubToken, description);
  },
  getGithubTokens: (userId) => {
    return credentialsDb.getCredentials(userId, 'github_token');
  },
  getActiveGithubToken: (userId) => {
    return credentialsDb.getActiveCredential(userId, 'github_token');
  },
  deleteGithubToken: (userId, tokenId) => {
    return credentialsDb.deleteCredential(userId, tokenId);
  },
  toggleGithubToken: (userId, tokenId, isActive) => {
    return credentialsDb.toggleCredential(userId, tokenId, isActive);
  }
};

// Master messages database operations (for cross-session coordination)
const masterMessagesDb = {
  // Create a new message from a child session to AI Master
  createMessage: (fromSessionId, fromProjectPath, type, summary, options = {}) => {
    try {
      const { priority = 'normal', details = null, suggestedTarget = null } = options;
      const stmt = db.prepare(`
        INSERT INTO master_messages (from_session_id, from_project_path, type, priority, summary, details, suggested_target)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const result = stmt.run(
        fromSessionId,
        fromProjectPath,
        type,
        priority,
        summary,
        details ? JSON.stringify(details) : null,
        suggestedTarget
      );
      return { id: result.lastInsertRowid, fromSessionId, type, summary };
    } catch (err) {
      throw err;
    }
  },

  // Get pending messages (for AI Master to poll)
  getPendingMessages: (options = {}) => {
    try {
      const { limit = 50, priority = null, type = null } = options;
      let query = 'SELECT * FROM master_messages WHERE status = ?';
      const params = ['pending'];

      if (priority) {
        query += ' AND priority = ?';
        params.push(priority);
      }
      if (type) {
        query += ' AND type = ?';
        params.push(type);
      }

      // Order by priority (urgent > high > normal > low) and then by created_at
      query += ` ORDER BY
        CASE priority
          WHEN 'urgent' THEN 1
          WHEN 'high' THEN 2
          WHEN 'normal' THEN 3
          WHEN 'low' THEN 4
          ELSE 5
        END,
        created_at ASC
        LIMIT ?`;
      params.push(limit);

      const rows = db.prepare(query).all(...params);
      // Parse JSON details
      return rows.map(row => ({
        ...row,
        details: row.details ? JSON.parse(row.details) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Get a message by ID
  getMessage: (messageId) => {
    try {
      const row = db.prepare('SELECT * FROM master_messages WHERE id = ?').get(messageId);
      if (row && row.details) {
        row.details = JSON.parse(row.details);
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as being processed
  markProcessing: (messageId, handledBy) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'processing', handled_by = ?
        WHERE id = ? AND status = 'pending'
      `);
      const result = stmt.run(handledBy, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as handled
  markHandled: (messageId, handledBy, response = null) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'handled', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Dismiss a message (won't be handled)
  dismissMessage: (messageId, handledBy, response = null) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'dismissed', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get message statistics
  getStats: () => {
    try {
      const stats = db.prepare(`
        SELECT
          status,
          COUNT(*) as count
        FROM master_messages
        GROUP BY status
      `).all();

      const priorityStats = db.prepare(`
        SELECT
          priority,
          COUNT(*) as count
        FROM master_messages
        WHERE status = 'pending'
        GROUP BY priority
      `).all();

      return { byStatus: stats, pendingByPriority: priorityStats };
    } catch (err) {
      throw err;
    }
  },

  // Get recent messages (for history/audit)
  getRecentMessages: (limit = 100) => {
    try {
      const rows = db.prepare(`
        SELECT * FROM master_messages
        ORDER BY created_at DESC
        LIMIT ?
      `).all(limit);
      return rows.map(row => ({
        ...row,
        details: row.details ? JSON.parse(row.details) : null
      }));
    } catch (err) {
      throw err;
    }
  }
};

// Orchestration tasks database operations
const orchestrationTasksDb = {
  // Create a new task
  createTask: (id, title, options = {}) => {
    try {
      const {
        parentId = null,
        description = null,
        priority = 'normal',
        phase = 1,
        dependsOn = null,
        assignedProjectPath = null
      } = options;
      const stmt = db.prepare(`
        INSERT INTO orchestration_tasks (id, parent_id, title, description, priority, phase, depends_on, assigned_project_path)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        id,
        parentId,
        title,
        description,
        priority,
        phase,
        dependsOn ? JSON.stringify(dependsOn) : null,
        assignedProjectPath
      );
      return { id, title, status: 'pending' };
    } catch (err) {
      throw err;
    }
  },

  // Get a task by ID
  getTask: (taskId) => {
    try {
      const row = db.prepare('SELECT * FROM orchestration_tasks WHERE id = ?').get(taskId);
      if (row) {
        row.depends_on = row.depends_on ? JSON.parse(row.depends_on) : [];
        row.result = row.result ? JSON.parse(row.result) : null;
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // List tasks with optional filters
  listTasks: (options = {}) => {
    try {
      const { parentId = null, status = null, phase = null, limit = 100 } = options;
      let query = 'SELECT * FROM orchestration_tasks WHERE 1=1';
      const params = [];

      if (parentId !== null) {
        query += ' AND parent_id = ?';
        params.push(parentId);
      } else if (options.topLevelOnly) {
        query += ' AND parent_id IS NULL';
      }

      if (status) {
        query += ' AND status = ?';
        params.push(status);
      }

      if (phase !== null) {
        query += ' AND phase = ?';
        params.push(phase);
      }

      query += ' ORDER BY phase ASC, created_at ASC LIMIT ?';
      params.push(limit);

      const rows = db.prepare(query).all(...params);
      return rows.map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Update task status
  updateTaskStatus: (taskId, status, options = {}) => {
    try {
      const { sessionId = null, result = null, error = null } = options;
      let query = 'UPDATE orchestration_tasks SET status = ?';
      const params = [status];

      if (status === 'in_progress') {
        query += ', started_at = CURRENT_TIMESTAMP, assigned_session_id = ?';
        params.push(sessionId);
      } else if (status === 'completed' || status === 'failed') {
        query += ', completed_at = CURRENT_TIMESTAMP';
        if (result) {
          query += ', result = ?';
          params.push(JSON.stringify(result));
        }
        if (error) {
          query += ', error = ?';
          params.push(error);
        }
      }

      query += ' WHERE id = ?';
      params.push(taskId);

      const stmt = db.prepare(query);
      const res = stmt.run(...params);
      return res.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get subtasks of a parent task
  getSubtasks: (parentId) => {
    try {
      const rows = db.prepare(`
        SELECT * FROM orchestration_tasks
        WHERE parent_id = ?
        ORDER BY phase ASC, created_at ASC
      `).all(parentId);
      return rows.map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Check if all dependencies are completed
  areDependenciesMet: (taskId) => {
    try {
      const task = db.prepare('SELECT depends_on FROM orchestration_tasks WHERE id = ?').get(taskId);
      if (!task || !task.depends_on) return true;

      const deps = JSON.parse(task.depends_on);
      if (deps.length === 0) return true;

      const placeholders = deps.map(() => '?').join(',');
      const incompleteDeps = db.prepare(`
        SELECT COUNT(*) as count FROM orchestration_tasks
        WHERE id IN (${placeholders}) AND status != 'completed'
      `).get(...deps);

      return incompleteDeps.count === 0;
    } catch (err) {
      throw err;
    }
  },

  // Get tasks ready to execute (pending with all deps met)
  getReadyTasks: (phase = null) => {
    try {
      let query = `
        SELECT * FROM orchestration_tasks
        WHERE status = 'pending'
      `;
      const params = [];

      if (phase !== null) {
        query += ' AND phase = ?';
        params.push(phase);
      }

      query += ' ORDER BY phase ASC, priority DESC, created_at ASC';

      const rows = db.prepare(query).all(...params);

      // Filter to only tasks with met dependencies
      return rows.filter(row => {
        const deps = row.depends_on ? JSON.parse(row.depends_on) : [];
        if (deps.length === 0) return true;

        const placeholders = deps.map(() => '?').join(',');
        const incompleteDeps = db.prepare(`
          SELECT COUNT(*) as count FROM orchestration_tasks
          WHERE id IN (${placeholders}) AND status != 'completed'
        `).get(...deps);

        return incompleteDeps.count === 0;
      }).map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Delete a task and its subtasks
  deleteTask: (taskId) => {
    try {
      const stmt = db.prepare('DELETE FROM orchestration_tasks WHERE id = ? OR parent_id = ?');
      const result = stmt.run(taskId, taskId);
      return result.changes;
    } catch (err) {
      throw err;
    }
  },

  // Get task statistics
  getStats: () => {
    try {
      const stats = db.prepare(`
        SELECT status, COUNT(*) as count
        FROM orchestration_tasks
        GROUP BY status
      `).all();

      const phaseStats = db.prepare(`
        SELECT phase, status, COUNT(*) as count
        FROM orchestration_tasks
        GROUP BY phase, status
        ORDER BY phase
      `).all();

      return { byStatus: stats, byPhaseAndStatus: phaseStats };
    } catch (err) {
      throw err;
    }
  }
};

// Session metadata database operations (for persisting session settings like permissionPolicy)
const sessionMetadataDb = {
  // Save or update session metadata
  saveSessionMetadata: (sessionId, projectPath, options = {}) => {
    try {
      const { permissionPolicy = null, model = null } = options;
      const stmt = db.prepare(`
        INSERT INTO session_metadata (session_id, project_path, permission_policy, model)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          permission_policy = COALESCE(excluded.permission_policy, permission_policy),
          model = COALESCE(excluded.model, model),
          updated_at = CURRENT_TIMESTAMP
      `);
      stmt.run(
        sessionId,
        projectPath,
        permissionPolicy ? JSON.stringify(permissionPolicy) : null,
        model
      );
      return { sessionId, projectPath };
    } catch (err) {
      throw err;
    }
  },

  // Get session metadata
  getSessionMetadata: (sessionId) => {
    try {
      const row = db.prepare('SELECT * FROM session_metadata WHERE session_id = ?').get(sessionId);
      if (row && row.permission_policy) {
        row.permission_policy = JSON.parse(row.permission_policy);
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Get permission policy for a session
  getPermissionPolicy: (sessionId) => {
    try {
      const row = db.prepare('SELECT permission_policy FROM session_metadata WHERE session_id = ?').get(sessionId);
      if (row && row.permission_policy) {
        return JSON.parse(row.permission_policy);
      }
      return null;
    } catch (err) {
      throw err;
    }
  },

  // Delete session metadata
  deleteSessionMetadata: (sessionId) => {
    try {
      const stmt = db.prepare('DELETE FROM session_metadata WHERE session_id = ?');
      const result = stmt.run(sessionId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get all sessions for a project
  getSessionsByProject: (projectPath) => {
    try {
      const rows = db.prepare('SELECT * FROM session_metadata WHERE project_path = ?').all(projectPath);
      return rows.map(row => ({
        ...row,
        permission_policy: row.permission_policy ? JSON.parse(row.permission_policy) : null
      }));
    } catch (err) {
      throw err;
    }
  }
};

export {
  db,
  initializeDatabase,
  userDb,
  apiKeysDb,
  credentialsDb,
  githubTokensDb, // Backward compatibility
  masterMessagesDb,
  orchestrationTasksDb,
  sessionMetadataDb
};