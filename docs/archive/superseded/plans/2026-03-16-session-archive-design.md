---
kind: plan
status: done
owner: dingfei
created: 2026-03-16
updated: 2026-03-16
archived_from: docs/plans/2026-03-16-session-archive-design.md
---

# Session Archive Design

## Date

2026-03-16

## Problem

All session/project deletions in Claude Code UI are hard deletes. When worktrees and branches are cleaned up after feature development, associated session history is permanently lost. Users need to look back at session history for weekly/monthly/annual reports.

## Requirements

1. **Trigger**: Automatically archive when deleting sessions/projects (transparent to user)
2. **Content**: Preserve complete message history
3. **Storage**: New tables in existing `auth.db` (same SQLite database)
4. **Query**: List browsing + full-text search on archived messages
5. **Retention**: Configurable retention period (default 1 year), 0 = permanent

## Approach

**Intercept deletion flow** — Before executing existing delete logic, copy session data to archive tables within a transaction. If archiving fails, block deletion and report error to user.

## Data Model

### New Tables in `auth.db`

```sql
-- Archived session metadata
CREATE TABLE archived_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_session_id TEXT NOT NULL,
  project_path TEXT NOT NULL,
  project_name TEXT,
  branch_name TEXT,
  provider TEXT,
  title TEXT,
  summary TEXT,
  model TEXT,
  message_count INTEGER DEFAULT 0,
  created_at DATETIME,
  last_activity DATETIME,
  archived_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(original_session_id)
);

-- Archived message content
CREATE TABLE archived_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  message_id TEXT,
  role TEXT,
  content TEXT,
  created_at DATETIME,
  FOREIGN KEY (session_id) REFERENCES archived_sessions(original_session_id)
);

-- Full-text search index for archived messages
CREATE VIRTUAL TABLE archived_messages_fts USING fts5(
  content,
  content='archived_messages',
  content_rowid='id',
  tokenize='porter'
);
```

### Key Design Decisions

- `project_path` preserves the original path even after worktree deletion
- `branch_name` extracted from worktree path (e.g., `.worktrees/xxx` → `feature/xxx`) for grouping
- `UNIQUE(original_session_id)` prevents duplicate archiving (e.g., during cascading project deletion)
- FTS5 index only on `content` field, consistent with existing `messages_fts`

## Archive Flow

### Session Deletion

```
deleteSession(projectName, sessionId)
  ├─ 1. Read session metadata (app_sessions + session_metadata)
  ├─ 2. Read complete messages (JSONL file or provider API)
  ├─ 3. Extract git branch name (infer from project_path)
  ├─ 4. INSERT INTO archived_sessions + archived_messages
  │    → Within transaction; failure blocks deletion with error
  ├─ 5. Execute original deletion logic
  └─ 6. Return success
```

### Project Deletion

```
deleteProject(projectName, force)
  ├─ 1. List all sessions under project
  ├─ 2. Archive each session (reuse session archive logic)
  │    → Wrapped in single transaction; any failure rolls back all
  ├─ 3. Execute original project deletion logic
  └─ 4. Return success
```

### Error Handling

- **Archive failure → Block deletion**: Prefer not deleting over losing data
- User sees: "Archive failed, session was not deleted. Please retry."
- **UNIQUE conflict** (already archived): Skip archiving, proceed with deletion

## API

### Backend REST Endpoints

```
GET    /api/archives/sessions                  -- List archived sessions (paginated, filterable by project)
       ?project_path=...&page=1&limit=20

GET    /api/archives/sessions/:sessionId       -- Get archived session detail with messages
       ?page=1&limit=50

GET    /api/archives/search                    -- Full-text search archived messages
       ?q=keyword&project_path=...

DELETE /api/archives/sessions/:sessionId       -- Permanently delete an archived session
```

### MCP Tools

```
list_archived_sessions(project_path?, page?, limit?)   -- List archived sessions
get_archived_session(session_id)                        -- Get session detail + messages
search_archives(query, project_path?)                   -- Full-text search
delete_archived_session(session_id)                     -- Permanent delete
```

### Design Notes

- Archive API is under `/api/archives/`, separate from existing `/api/projects/`
- Search reuses FTS5, query syntax consistent with existing message search
- MCP tools enable AI Master to query history (e.g., "find auth-related sessions from last month")
- Pagination defaults to 20 items per page

## Frontend UI

### Entry Point

"Archives" entry at bottom of sidebar (or below project list), switches to archive view.

### Archive View Layout

```
┌─────────────────────────────────┐
│ 🔍 [Search archives...]        │
├─────────────────────────────────┤
│ Filter: [All projects ▼]       │
├─────────────────────────────────┤
│ ▸ claudecodeui (12 sessions)   │  ← Grouped by original project
│   ├ feature/session-archive    │  ← Optionally grouped by branch
│   │  ├ Implement archive schema 3/14
│   │  └ Fix FTS index      3/14 │
│   └ fix/memory-leak            │
│      └ Debug memory leak  3/10 │
│                                │
│ ▸ my-other-project (5 sessions)│
├─────────────────────────────────┤
│        [Message detail area]   │  ← Expand/right panel on click
│  user: Help me implement...    │
│  assistant: OK, I'll...        │
│  ...                           │
└─────────────────────────────────┘
```

### Interactions

- **Group by project** → optionally sub-group by branch
- **Search**: Keyword input, matched messages highlighted, results aggregated by session
- **Click session**: Show full message history (paginated, 50 per page)
- **Permanent delete**: Delete button per archived session, requires confirmation
- No "restore" feature — archives are read-only

## Retention / Cleanup

### Configuration

```
archive_retention_days: 365   -- Default 365 days, 0 = permanent
```

### Cleanup Mechanism

Runs on server startup + once daily. Deletes archived records older than retention period:

```sql
DELETE FROM archived_messages
WHERE session_id IN (
  SELECT original_session_id FROM archived_sessions
  WHERE archived_at < datetime('now', '-' || retention_days || ' days')
);
DELETE FROM archived_sessions
WHERE archived_at < datetime('now', '-' || retention_days || ' days');
```

## Implementation Scope

### Files to Create/Modify

| Layer            | Files                                       | Changes                            |
| ---------------- | ------------------------------------------- | ---------------------------------- |
| DB Schema        | Migration script                            | Add 3 new tables                   |
| Archive Service  | New `archive-service.ts`                    | Archive read/write logic           |
| Session Deletion | `session-service.ts`                        | Call archive before delete         |
| Project Deletion | `project-service.ts` / `management.ts`      | Archive all sessions before delete |
| API Routes       | `api-routes.ts`                             | Add `/api/archives/*` endpoints    |
| MCP Tools        | `mcp-server/server.py`                      | Add 4 archive tools                |
| Frontend         | New archive view components + sidebar entry | Archive list, search, detail       |

### Explicitly Out of Scope (MVP)

- Export to file (JSON/Markdown)
- Restore archived session to active
- Statistics/reports
- Tags/favorites

### Risks and Mitigations

| Risk                                         | Mitigation                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| Large project deletion takes long to archive | Batch INSERT within transaction; SQLite local ops are fast             |
| Archive failure blocks deletion              | User-visible error with retry option; UNIQUE conflicts skip gracefully |
| Database size growth                         | Configurable retention period with auto-cleanup                        |
