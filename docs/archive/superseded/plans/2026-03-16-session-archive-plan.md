---
kind: plan
status: done
owner: dingfei
created: 2026-03-16
updated: 2026-03-16
archived_from: docs/plans/2026-03-16-session-archive-plan.md
---

# Session Archive Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add automatic session archiving before deletion so users can look back at session history for reports/retrospectives even after worktrees and branches are cleaned up.

**Architecture:** Intercept existing delete flows (session + project) to copy data into dedicated archive tables before hard-deleting. Archive data lives in the same `auth.db` with independent FTS5 index. New REST API and MCP tools expose archive browsing/search. Frontend gets a new Archives view in the sidebar.

**Tech Stack:** SQLite (better-sqlite3), Express routes, FastMCP (Python), React + TailwindCSS

---

### Task 1: Add Archive Tables to Database Schema

**Files:**

- Modify: `server/database/init.sql` (after line 192, before closing comments)
- Modify: `server/database/connection.ts` (in `runMigrations()` function, around line 52-248)

**Step 1: Add archive table definitions to init.sql**

Append after the `index_status` table definition (after line 192):

```sql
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
    VALUES (new.id, new.session_id, new.message_id, new.role, new.content);
END;

CREATE TRIGGER IF NOT EXISTS archived_messages_ad AFTER DELETE ON archived_messages BEGIN
    INSERT INTO archived_messages_fts(archived_messages_fts, rowid, session_id, message_id, role, content)
    VALUES('delete', old.id, old.session_id, old.message_id, old.role, old.content);
END;
```

**Step 2: Add migration in connection.ts**

In the `runMigrations()` function, add a check for the `archived_sessions` table and create it if missing. Follow the existing pattern of checking `sqlite_master` for table existence:

```typescript
// Check if archived_sessions table exists
const archiveTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='archived_sessions'")
  .get();

if (!archiveTableExists) {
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
      tokenize = 'porter'
    );

    CREATE TRIGGER IF NOT EXISTS archived_messages_ai AFTER INSERT ON archived_messages BEGIN
      INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
      VALUES (new.id, new.session_id, new.message_id, new.role, new.content);
    END;

    CREATE TRIGGER IF NOT EXISTS archived_messages_ad AFTER DELETE ON archived_messages BEGIN
      INSERT INTO archived_messages_fts(archived_messages_fts, rowid, session_id, message_id, role, content)
      VALUES('delete', old.id, old.session_id, old.message_id, old.role, old.content);
    END;
  `);
  console.log('[Migration] Created archive tables');
}
```

**Step 3: Verify migration runs**

Run: `npx tsx server/database/connection.ts` (or restart the dev server)
Expected: Console shows `[Migration] Created archive tables` on first run, no errors on subsequent runs.

**Step 4: Commit**

```bash
git add server/database/init.sql server/database/connection.ts
git commit -m "feat(archive): add archived_sessions, archived_messages tables and FTS index"
```

---

### Task 2: Create Archive Database Module

**Files:**

- Create: `server/database/archive.ts`

**Step 1: Create the archive database module**

Create `server/database/archive.ts` with methods for archive CRUD operations. Model after `server/database/sessions.ts` (which has `messageIndexDb`):

```typescript
import { getDb } from './connection';

export interface ArchivedSession {
  id: number;
  original_session_id: string;
  project_path: string;
  project_name: string | null;
  branch_name: string | null;
  provider: string;
  title: string | null;
  summary: string | null;
  model: string | null;
  message_count: number;
  created_at: string | null;
  last_activity: string | null;
  archived_at: string;
}

export interface ArchivedMessage {
  id: number;
  session_id: string;
  message_id: string | null;
  role: string | null;
  content: string | null;
  tool_calls: string | null;
  created_at: string | null;
}

export interface ArchiveSearchResult {
  session_id: string;
  message_id: string;
  role: string;
  content: string;
  snippet: string;
  session_title: string | null;
  project_path: string;
  archived_at: string;
}

/**
 * Extract branch name from project path.
 * e.g., "/path/.worktrees/feature-name" → "feature/feature-name"
 */
function extractBranchName(projectPath: string): string | null {
  const worktreeMatch = projectPath.match(/\.worktrees\/([^/]+)/);
  if (worktreeMatch) {
    return `feature/${worktreeMatch[1]}`;
  }
  return null;
}

/**
 * Extract project display name from project path.
 * e.g., "/Users/dingfei/Sources/claudecodeui" → "claudecodeui"
 */
function extractProjectName(projectPath: string): string {
  // Strip .worktrees/xxx suffix if present
  const basePath = projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
  return basePath.split('/').pop() || projectPath;
}

export const archiveDb = {
  /**
   * Archive a session with all its messages.
   * Returns true if archived, false if already archived (UNIQUE conflict).
   * Throws on other errors.
   */
  archiveSession: (params: {
    sessionId: string;
    projectPath: string;
    provider?: string;
    title?: string | null;
    summary?: string | null;
    model?: string | null;
    messageCount?: number;
    createdAt?: string | null;
    lastActivity?: string | null;
    messages: Array<{
      message_id?: string;
      role?: string;
      content?: string;
      tool_calls?: string;
      created_at?: string;
    }>;
  }): boolean => {
    const db = getDb();
    const branchName = extractBranchName(params.projectPath);
    const projectName = extractProjectName(params.projectPath);

    const archiveTransaction = db.transaction(() => {
      // Insert archived session
      try {
        db.prepare(
          `
          INSERT INTO archived_sessions
            (original_session_id, project_path, project_name, branch_name, provider,
             title, summary, model, message_count, created_at, last_activity)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
        ).run(
          params.sessionId,
          params.projectPath,
          projectName,
          branchName,
          params.provider || 'claude',
          params.title || null,
          params.summary || null,
          params.model || null,
          params.messageCount || params.messages.length,
          params.createdAt || null,
          params.lastActivity || null
        );
      } catch (err: any) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return false; // Already archived
        }
        throw err;
      }

      // Insert archived messages
      const insertMsg = db.prepare(`
        INSERT INTO archived_messages (session_id, message_id, role, content, tool_calls, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      for (const msg of params.messages) {
        insertMsg.run(
          params.sessionId,
          msg.message_id || null,
          msg.role || null,
          msg.content || null,
          msg.tool_calls || null,
          msg.created_at || null
        );
      }

      return true;
    });

    return archiveTransaction();
  },

  /**
   * List archived sessions with pagination and optional project filter.
   */
  listArchivedSessions: (
    options: {
      projectPath?: string;
      limit?: number;
      offset?: number;
    } = {}
  ): { sessions: ArchivedSession[]; total: number } => {
    const db = getDb();
    const limit = options.limit || 20;
    const offset = options.offset || 0;

    let whereClause = '';
    const params: any[] = [];

    if (options.projectPath) {
      // Match both exact path and worktree paths under the project
      const basePath = options.projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
      whereClause = 'WHERE project_path = ? OR project_path LIKE ?';
      params.push(options.projectPath, `${basePath}/.worktrees/%`);
    }

    const total = db
      .prepare(`SELECT COUNT(*) as count FROM archived_sessions ${whereClause}`)
      .get(...params) as { count: number };

    const sessions = db
      .prepare(
        `SELECT * FROM archived_sessions ${whereClause}
       ORDER BY archived_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as ArchivedSession[];

    return { sessions, total: total.count };
  },

  /**
   * Get a single archived session by original session ID.
   */
  getArchivedSession: (sessionId: string): ArchivedSession | null => {
    const db = getDb();
    return db
      .prepare('SELECT * FROM archived_sessions WHERE original_session_id = ?')
      .get(sessionId) as ArchivedSession | null;
  },

  /**
   * Get messages for an archived session with pagination.
   */
  getArchivedMessages: (
    sessionId: string,
    options: {
      limit?: number;
      offset?: number;
    } = {}
  ): { messages: ArchivedMessage[]; total: number; hasMore: boolean } => {
    const db = getDb();
    const limit = options.limit || 50;
    const offset = options.offset || 0;

    const total = db
      .prepare('SELECT COUNT(*) as count FROM archived_messages WHERE session_id = ?')
      .get(sessionId) as { count: number };

    const messages = db
      .prepare(
        `SELECT * FROM archived_messages WHERE session_id = ?
       ORDER BY created_at ASC LIMIT ? OFFSET ?`
      )
      .all(sessionId, limit, offset) as ArchivedMessage[];

    return {
      messages,
      total: total.count,
      hasMore: offset + limit < total.count,
    };
  },

  /**
   * Full-text search across archived messages.
   */
  searchArchives: (
    query: string,
    options: {
      projectPath?: string;
      limit?: number;
    } = {}
  ): ArchiveSearchResult[] => {
    const db = getDb();
    const limit = options.limit || 100;

    // Sanitize query for FTS5 (same pattern as existing search in sessions.ts)
    const sanitized = query
      .replace(/['"]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .map((w) => `"${w}"`)
      .join(' ');

    if (!sanitized) return [];

    let sql = `
      SELECT
        am.session_id,
        am.message_id,
        am.role,
        am.content,
        snippet(archived_messages_fts, 3, '<mark>', '</mark>', '...', 50) as snippet,
        ars.title as session_title,
        ars.project_path,
        ars.archived_at
      FROM archived_messages_fts
      JOIN archived_messages am ON am.id = archived_messages_fts.rowid
      JOIN archived_sessions ars ON ars.original_session_id = am.session_id
      WHERE archived_messages_fts MATCH ?
    `;

    const params: any[] = [sanitized];

    if (options.projectPath) {
      const basePath = options.projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
      sql += ' AND (ars.project_path = ? OR ars.project_path LIKE ?)';
      params.push(options.projectPath, `${basePath}/.worktrees/%`);
    }

    sql += ' ORDER BY rank LIMIT ?';
    params.push(limit);

    return db.prepare(sql).all(...params) as ArchiveSearchResult[];
  },

  /**
   * Permanently delete an archived session and its messages.
   */
  deleteArchivedSession: (sessionId: string): boolean => {
    const db = getDb();
    const deleteTransaction = db.transaction(() => {
      db.prepare('DELETE FROM archived_messages WHERE session_id = ?').run(sessionId);
      const result = db
        .prepare('DELETE FROM archived_sessions WHERE original_session_id = ?')
        .run(sessionId);
      return result.changes > 0;
    });
    return deleteTransaction();
  },

  /**
   * Clean up archived sessions older than retentionDays.
   * If retentionDays is 0, skip cleanup (permanent retention).
   */
  cleanupExpiredArchives: (retentionDays: number): number => {
    if (retentionDays <= 0) return 0;

    const db = getDb();
    const cleanupTransaction = db.transaction(() => {
      const expired = db
        .prepare(
          `SELECT original_session_id FROM archived_sessions
         WHERE archived_at < datetime('now', '-' || ? || ' days')`
        )
        .all(retentionDays) as { original_session_id: string }[];

      for (const row of expired) {
        db.prepare('DELETE FROM archived_messages WHERE session_id = ?').run(
          row.original_session_id
        );
      }

      const result = db
        .prepare(
          `DELETE FROM archived_sessions
         WHERE archived_at < datetime('now', '-' || ? || ' days')`
        )
        .run(retentionDays);

      return result.changes;
    });

    return cleanupTransaction();
  },
};
```

**Step 2: Commit**

```bash
git add server/database/archive.ts
git commit -m "feat(archive): add archive database module with CRUD, search, and cleanup"
```

---

### Task 3: Integrate Archive into Session Deletion Flow

**Files:**

- Modify: `server/index/api-routes.ts` (DELETE /api/projects/:projectName/sessions/:sessionId route, around lines 820-870)

**Step 1: Add archive step before session deletion**

In the DELETE session route handler (lines 820-870), before any deletion occurs, gather session data and archive it. Add the import at the top of the file:

```typescript
import { archiveDb } from '../database/archive';
```

Then in the route handler, after resolving the app session but BEFORE deleting anything, add:

```typescript
// --- Archive before delete ---
try {
  const appSession = await appSessionService.getAppSessionById(sessionId);
  const providerSessionId = appSession?.provider_session_id || sessionId;

  // Gather messages from message_index (already indexed)
  const { messages: indexedMessages } = messageIndexDb.getMessagesBySession(providerSessionId, {
    limit: null,
  });

  // Get session metadata
  const metadata = sessionMetadataDb.getSessionMetadata(providerSessionId);

  archiveDb.archiveSession({
    sessionId: providerSessionId,
    projectPath: appSession?.project_path || decodeProjectName(projectName),
    provider: appSession?.provider || 'claude',
    title: appSession?.title || null,
    summary: appSession?.summary || null,
    model: metadata?.model || null,
    messageCount: appSession?.message_count || indexedMessages.length,
    createdAt: appSession?.created_at || null,
    lastActivity: appSession?.last_activity || null,
    messages: indexedMessages.map((m) => ({
      message_id: m.message_id,
      role: m.role,
      content: m.content,
      tool_calls: m.tool_calls,
      created_at: m.created_at,
    })),
  });
} catch (archiveErr: any) {
  // UNIQUE conflict = already archived, proceed with delete
  if (archiveErr.code !== 'SQLITE_CONSTRAINT_UNIQUE') {
    console.error('[Archive] Failed to archive session:', archiveErr);
    return res.status(500).json({
      error: 'Failed to archive session before deletion. Session was NOT deleted.',
      details: archiveErr.message,
    });
  }
}
// --- End archive ---
```

Note: The archive step must be placed BEFORE the existing deletion logic. If archiving fails (and it's not a UNIQUE conflict), the deletion is blocked and user sees an error.

**Step 2: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(archive): archive session data before deletion"
```

---

### Task 4: Integrate Archive into Project Deletion Flow

**Files:**

- Modify: `server/index/api-routes.ts` (DELETE /api/projects/:projectName route, around lines 894-907)
- OR Modify: `server/projects/management.ts` (deleteProject function, lines 120-176)

**Step 1: Archive all sessions before project deletion**

In the DELETE project route handler, before calling `deleteProject()`, list and archive all sessions:

```typescript
// --- Archive all sessions before project delete ---
if (force) {
  try {
    const projectPath = decodeProjectName(projectName);
    // Get all app sessions for this project
    const sessions = await appSessionRepository.getByProject(projectPath);

    for (const session of sessions) {
      const providerSessionId = session.provider_session_id || session.app_session_id;
      try {
        const { messages: indexedMessages } = messageIndexDb.getMessagesBySession(
          providerSessionId,
          { limit: null }
        );
        const metadata = sessionMetadataDb.getSessionMetadata(providerSessionId);

        archiveDb.archiveSession({
          sessionId: providerSessionId,
          projectPath: session.project_path,
          provider: session.provider || 'claude',
          title: session.title || null,
          summary: session.summary || null,
          model: metadata?.model || null,
          messageCount: session.message_count || indexedMessages.length,
          createdAt: session.created_at || null,
          lastActivity: session.last_activity || null,
          messages: indexedMessages.map((m) => ({
            message_id: m.message_id,
            role: m.role,
            content: m.content,
            tool_calls: m.tool_calls,
            created_at: m.created_at,
          })),
        });
      } catch (archiveErr: any) {
        if (archiveErr.code !== 'SQLITE_CONSTRAINT_UNIQUE') {
          console.error(`[Archive] Failed to archive session ${providerSessionId}:`, archiveErr);
          return res.status(500).json({
            error: `Failed to archive session ${providerSessionId}. Project was NOT deleted.`,
            details: archiveErr.message,
          });
        }
      }
    }
  } catch (listErr) {
    console.error('[Archive] Failed to list sessions for archiving:', listErr);
    return res.status(500).json({
      error: 'Failed to list sessions for archiving. Project was NOT deleted.',
    });
  }
}
// --- End archive ---
```

**Step 2: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(archive): archive all sessions before project deletion"
```

---

### Task 5: Add Archive REST API Endpoints

**Files:**

- Modify: `server/index/api-routes.ts` (add new routes)

**Step 1: Add archive endpoints**

Add the following routes. Place them after the existing project/session routes:

```typescript
// ========================
// Archive API Routes
// ========================

// List archived sessions
app.get('/api/archives/sessions', authenticateToken, (req, res) => {
  try {
    const projectPath = req.query.project_path as string | undefined;
    const limit = parseInt(req.query.limit as string) || 20;
    const offset = parseInt(req.query.offset as string) || 0;

    const { sessions, total } = archiveDb.listArchivedSessions({
      projectPath,
      limit,
      offset,
    });

    res.json({ sessions, total, limit, offset, hasMore: offset + limit < total });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get archived session detail with messages
app.get('/api/archives/sessions/:sessionId', authenticateToken, (req, res) => {
  try {
    const { sessionId } = req.params;
    const limit = parseInt(req.query.limit as string) || 50;
    const offset = parseInt(req.query.offset as string) || 0;

    const session = archiveDb.getArchivedSession(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Archived session not found' });
    }

    const { messages, total, hasMore } = archiveDb.getArchivedMessages(sessionId, {
      limit,
      offset,
    });

    res.json({ session, messages, total, limit, offset, hasMore });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Search archived messages
app.get('/api/archives/search', authenticateToken, (req, res) => {
  try {
    const query = req.query.q as string;
    if (!query) {
      return res.status(400).json({ error: 'Query parameter "q" is required' });
    }

    const projectPath = req.query.project_path as string | undefined;
    const limit = parseInt(req.query.limit as string) || 100;

    const results = archiveDb.searchArchives(query, { projectPath, limit });
    res.json({ results, total: results.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Permanently delete archived session
app.delete('/api/archives/sessions/:sessionId', authenticateToken, (req, res) => {
  try {
    const { sessionId } = req.params;
    const deleted = archiveDb.deleteArchivedSession(sessionId);
    if (!deleted) {
      return res.status(404).json({ error: 'Archived session not found' });
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
```

Also add internal API equivalents under `/api/internal/archives/*` for MCP access (follow the same pattern as existing internal routes, which skip auth or use internal token).

**Step 2: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(archive): add REST API endpoints for archive browsing and search"
```

---

### Task 6: Add Archive MCP Tools

**Files:**

- Modify: `mcp-server/server.py`

**Step 1: Add 4 archive tools to the MCP server**

Follow the existing tool pattern (e.g., `list_sessions`, `get_session_messages`):

```python
@mcp.tool()
async def list_archived_sessions(
    project_path: str | None = None,
    page: int = 1,
    limit: int = 20,
) -> str:
    """List archived sessions with optional project filter.

    Args:
        project_path: Filter by project path (optional)
        page: Page number (default: 1)
        limit: Items per page (default: 20)
    """
    offset = (page - 1) * limit
    params = {"limit": str(limit), "offset": str(offset)}
    if project_path:
        params["project_path"] = project_path

    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions",
            headers=get_headers(),
            params=params,
            timeout=30.0,
        )
        if response.status_code != 200:
            return f"Error: {response.status_code} - {response.text}"

        data = response.json()
        sessions = data.get("sessions", [])
        total = data.get("total", 0)

        if not sessions:
            return "No archived sessions found."

        lines = [f"Archived sessions ({total} total, page {page}):\n"]
        for s in sessions:
            title = s.get("title") or "Untitled"
            project = s.get("project_name") or "Unknown"
            branch = s.get("branch_name") or ""
            archived_at = s.get("archived_at", "")[:10]
            branch_info = f" [{branch}]" if branch else ""
            lines.append(f"- **{title}** (ID: {s['original_session_id'][:8]}...)")
            lines.append(f"  Project: {project}{branch_info} | Archived: {archived_at}")
            lines.append(f"  Messages: {s.get('message_count', 0)}")
        return "\n".join(lines)


@mcp.tool()
async def get_archived_session(
    session_id: str,
    page: int = 1,
    limit: int = 50,
) -> str:
    """Get archived session details with messages.

    Args:
        session_id: The original session ID
        page: Message page (default: 1)
        limit: Messages per page (default: 50)
    """
    offset = (page - 1) * limit
    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions/{session_id}",
            headers=get_headers(),
            params={"limit": str(limit), "offset": str(offset)},
            timeout=30.0,
        )
        if response.status_code == 404:
            return "Archived session not found."
        if response.status_code != 200:
            return f"Error: {response.status_code} - {response.text}"

        data = response.json()
        session = data["session"]
        messages = data.get("messages", [])

        lines = [
            f"# {session.get('title') or 'Untitled Session'}",
            f"Project: {session.get('project_name')} | Branch: {session.get('branch_name') or 'N/A'}",
            f"Model: {session.get('model') or 'N/A'} | Messages: {data.get('total', 0)}",
            f"Created: {session.get('created_at', '')[:19]} | Archived: {session.get('archived_at', '')[:19]}",
            f"\n---\n",
        ]

        for msg in messages:
            role = msg.get("role", "unknown")
            content = msg.get("content", "")
            # Truncate long messages
            if len(content) > 500:
                content = content[:500] + "..."
            lines.append(f"**{role}**: {content}\n")

        if data.get("hasMore"):
            lines.append(f"\n(Page {page}, more messages available)")

        return "\n".join(lines)


@mcp.tool()
async def search_archives(
    query: str,
    project_path: str | None = None,
    limit: int = 20,
) -> str:
    """Full-text search across archived session messages.

    Args:
        query: Search query
        project_path: Optional project filter
        limit: Max results (default: 20)
    """
    params = {"q": query, "limit": str(limit)}
    if project_path:
        params["project_path"] = project_path

    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{CLAUDE_CODE_UI_URL}/api/internal/archives/search",
            headers=get_headers(),
            params=params,
            timeout=30.0,
        )
        if response.status_code != 200:
            return f"Error: {response.status_code} - {response.text}"

        data = response.json()
        results = data.get("results", [])

        if not results:
            return f"No archived messages matching '{query}'."

        lines = [f"Search results for '{query}' ({len(results)} matches):\n"]
        for r in results:
            session_title = r.get("session_title") or "Untitled"
            lines.append(f"- **{session_title}** (session: {r['session_id'][:8]}...)")
            lines.append(f"  {r.get('snippet', r.get('content', '')[:100])}")
            lines.append(f"  Archived: {r.get('archived_at', '')[:10]}")
        return "\n".join(lines)


@mcp.tool()
async def delete_archived_session(session_id: str) -> str:
    """Permanently delete an archived session and all its messages.

    Args:
        session_id: The original session ID to delete from archives
    """
    async with httpx.AsyncClient() as client:
        response = await client.delete(
            f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions/{session_id}",
            headers=get_headers(),
            timeout=30.0,
        )
        if response.status_code == 404:
            return "Archived session not found."
        if response.status_code != 200:
            return f"Error: {response.status_code} - {response.text}"
        return f"Archived session {session_id} permanently deleted."
```

**Step 2: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat(archive): add MCP tools for archive browsing, search, and deletion"
```

---

### Task 7: Add Retention Cleanup Scheduler

**Files:**

- Create: `server/services/archive-cleanup.ts`
- Modify: `server/index.ts` (start cleanup on server boot)

**Step 1: Create cleanup service**

```typescript
import { archiveDb } from '../database/archive';

const DEFAULT_RETENTION_DAYS = 365;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

let cleanupTimer: NodeJS.Timeout | null = null;

function getRetentionDays(): number {
  const envVal = process.env.ARCHIVE_RETENTION_DAYS;
  if (envVal !== undefined) {
    const parsed = parseInt(envVal, 10);
    return isNaN(parsed) ? DEFAULT_RETENTION_DAYS : parsed;
  }
  return DEFAULT_RETENTION_DAYS;
}

function runCleanup(): void {
  const retentionDays = getRetentionDays();
  if (retentionDays <= 0) return; // 0 = permanent, skip cleanup

  try {
    const cleaned = archiveDb.cleanupExpiredArchives(retentionDays);
    if (cleaned > 0) {
      console.log(
        `[Archive Cleanup] Removed ${cleaned} expired archived sessions (retention: ${retentionDays} days)`
      );
    }
  } catch (err) {
    console.error('[Archive Cleanup] Error:', err);
  }
}

export function startArchiveCleanup(): void {
  // Run once on startup
  runCleanup();

  // Schedule daily cleanup
  cleanupTimer = setInterval(runCleanup, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref(); // Don't block process exit
}

export function stopArchiveCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
```

**Step 2: Wire into server startup**

In `server/index.ts`, import and call `startArchiveCleanup()` after server starts:

```typescript
import { startArchiveCleanup } from './services/archive-cleanup';

// After server.listen(...)
startArchiveCleanup();
```

**Step 3: Commit**

```bash
git add server/services/archive-cleanup.ts server/index.ts
git commit -m "feat(archive): add configurable retention cleanup scheduler"
```

---

### Task 8: Add Frontend Archive View

**Files:**

- Modify: `src/utils/api.ts` (add archive API methods)
- Create: `src/components/archives/ArchiveView.tsx` (main archive view)
- Create: `src/components/archives/ArchiveSessionList.tsx` (session list with grouping)
- Create: `src/components/archives/ArchiveMessageView.tsx` (message detail)
- Create: `src/hooks/useArchives.ts` (data fetching hook)
- Modify: `src/components/Sidebar.tsx` (add Archives entry)

**Step 1: Add API client methods**

In `src/utils/api.ts`, add to the `api` object:

```typescript
// Archive API
listArchivedSessions: (params?: { projectPath?: string; limit?: number; offset?: number }): Promise<Response> => {
  const searchParams = new URLSearchParams();
  if (params?.projectPath) searchParams.set('project_path', params.projectPath);
  if (params?.limit) searchParams.set('limit', String(params.limit));
  if (params?.offset) searchParams.set('offset', String(params.offset));
  const qs = searchParams.toString();
  return authenticatedFetch(`/api/archives/sessions${qs ? `?${qs}` : ''}`);
},

getArchivedSession: (sessionId: string, params?: { limit?: number; offset?: number }): Promise<Response> => {
  const searchParams = new URLSearchParams();
  if (params?.limit) searchParams.set('limit', String(params.limit));
  if (params?.offset) searchParams.set('offset', String(params.offset));
  const qs = searchParams.toString();
  return authenticatedFetch(`/api/archives/sessions/${sessionId}${qs ? `?${qs}` : ''}`);
},

searchArchives: (query: string, projectPath?: string): Promise<Response> => {
  const searchParams = new URLSearchParams({ q: query });
  if (projectPath) searchParams.set('project_path', projectPath);
  return authenticatedFetch(`/api/archives/search?${searchParams.toString()}`);
},

deleteArchivedSession: (sessionId: string): Promise<Response> =>
  authenticatedFetch(`/api/archives/sessions/${sessionId}`, { method: 'DELETE' }),
```

**Step 2: Create the useArchives hook**

Create `src/hooks/useArchives.ts` — a React hook that manages archive state (session list, selected session messages, search). Follow existing hook patterns in the codebase.

**Step 3: Create ArchiveView component**

Create `src/components/archives/ArchiveView.tsx` — the main archive view with:

- Search bar at top
- Project filter dropdown
- Session list grouped by project_name, optionally by branch_name
- Message detail panel on session click

Follow the existing component patterns (TailwindCSS, same UI conventions).

**Step 4: Create ArchiveSessionList component**

Create `src/components/archives/ArchiveSessionList.tsx` — renders grouped session list. Each item shows title, date, message count. Click selects the session.

**Step 5: Create ArchiveMessageView component**

Create `src/components/archives/ArchiveMessageView.tsx` — renders message history for selected archived session with pagination.

**Step 6: Add sidebar entry**

Modify `src/components/Sidebar.tsx` to add an "Archives" link/button that switches to the archive view. Look at how existing sidebar entries work and follow the same pattern.

**Step 7: Commit**

```bash
git add src/utils/api.ts src/hooks/useArchives.ts src/components/archives/ src/components/Sidebar.tsx
git commit -m "feat(archive): add frontend archive view with browsing and search"
```

---

### Task 9: Integration Testing

**Files:**

- Create: `server/__tests__/archive.test.ts`

**Step 1: Write integration tests**

Test the full archive flow using the existing supertest pattern (see `server/__tests__/sessions.test.ts`):

```typescript
describe('Session Archive', () => {
  // Setup: create a test project with sessions

  it('should auto-archive session on deletion', async () => {
    // 1. Create session with some messages
    // 2. DELETE the session
    // 3. GET /api/archives/sessions — verify session appears in archives
    // 4. GET /api/archives/sessions/:id — verify messages are preserved
  });

  it('should auto-archive all sessions on project deletion', async () => {
    // 1. Create project with multiple sessions
    // 2. DELETE project with force=true
    // 3. Verify all sessions appear in archives
  });

  it('should support full-text search on archives', async () => {
    // 1. Delete a session (triggers archive)
    // 2. GET /api/archives/search?q=keyword
    // 3. Verify search results contain archived messages
  });

  it('should handle duplicate archive gracefully', async () => {
    // 1. Archive a session
    // 2. Try to archive same session again
    // 3. Should not error, deletion should proceed
  });

  it('should permanently delete archived session', async () => {
    // 1. Delete session (triggers archive)
    // 2. DELETE /api/archives/sessions/:id
    // 3. Verify session no longer in archives
  });

  it('should block deletion if archive fails', async () => {
    // Test error handling — harder to simulate, may require mocking
  });
});
```

**Step 2: Run tests**

Run: `npm test -- --testPathPattern=archive`
Expected: All tests pass.

**Step 3: Commit**

```bash
git add server/__tests__/archive.test.ts
git commit -m "test(archive): add integration tests for session archiving"
```
