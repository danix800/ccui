---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-p1-feature-list-anchoring.md
---

# P1 Feature List Anchoring Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add MCP Tool-driven feature list tracking to prevent agent sessions from prematurely declaring completion.

**Architecture:** New SQLite tables (feature_lists + feature_items) → database CRUD module → Express REST API → Python MCP tools. Follows the exact same 4-layer pattern as orchestration tasks. AI Master creates feature lists before spawning child sessions; child sessions update feature status via MCP tools; Evaluator verifies feature completion.

**Tech Stack:** TypeScript (server), Python (MCP), SQLite (storage), Express (API)

---

### Task 1: Define TypeScript types

**Files:**

- Create: `shared/types/feature-list.ts`
- Modify: `shared/types/evaluator.ts`

**Step 1: Create feature list types**

Create `shared/types/feature-list.ts`:

```typescript
// shared/types/feature-list.ts

export type FeatureStatus = 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';
export type FeatureListSource = 'ai_master' | 'user' | 'self';

export interface FeatureItem {
  id: string;
  feature_list_id: string;
  seq: number;
  name: string;
  description?: string;
  status: FeatureStatus;
  acceptance_criteria?: string;
  notes?: string;
  started_at?: string;
  completed_at?: string;
}

export interface FeatureList {
  id: string;
  session_id: string;
  project_path?: string;
  source: FeatureListSource;
  items: FeatureItem[];
  created_at: string;
  updated_at: string;
}

export interface FeatureStats {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
  blocked: number;
  skipped: number;
  completion_rate: number; // completed / (total - skipped), 0 if all skipped
}

export interface FeatureListSnapshot {
  total: number;
  completed: number;
  blocked: number;
  skipped: number;
  items: Array<{
    name: string;
    status: string;
    notes?: string;
  }>;
}
```

**Step 2: Add snapshot field to CompletionJson**

In `shared/types/evaluator.ts`, add to the `CompletionJson` interface:

```typescript
// Add import at top
import type { FeatureListSnapshot } from '@shared/types/feature-list';

// Add to CompletionJson interface, after known_issues:
  feature_list_snapshot?: FeatureListSnapshot;
```

**Step 3: Commit**

```bash
git add shared/types/feature-list.ts shared/types/evaluator.ts
git commit -m "feat: define feature list types and extend CompletionJson"
```

---

### Task 2: Add database schema

**Files:**

- Modify: `server/database/init.sql` (append after orchestration_tasks indexes, around line 104)

**Step 1: Add tables to init.sql**

Append after the `idx_orchestration_tasks_priority` index:

```sql
-- ============================================================================
-- Feature Lists (P1: Feature List Anchoring)
-- ============================================================================

CREATE TABLE IF NOT EXISTS feature_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    project_path TEXT,
    source TEXT DEFAULT 'ai_master',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_feature_lists_session
    ON feature_lists(session_id);

CREATE TABLE IF NOT EXISTS feature_items (
    id TEXT PRIMARY KEY,
    feature_list_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'pending',
    acceptance_criteria TEXT,
    notes TEXT,
    started_at DATETIME,
    completed_at DATETIME,
    FOREIGN KEY (feature_list_id) REFERENCES feature_lists(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_feature_items_list
    ON feature_items(feature_list_id);

CREATE INDEX IF NOT EXISTS idx_feature_items_status
    ON feature_items(status);
```

**Step 2: Commit**

```bash
git add server/database/init.sql
git commit -m "feat: add feature_lists and feature_items tables to schema"
```

---

### Task 3: Implement database CRUD module

**Files:**

- Create: `server/database/feature-list.ts`
- Modify: `server/database/db.ts` (add re-export)

**Step 1: Create the database module**

Create `server/database/feature-list.ts`. Follow the exact pattern from `server/database/orchestration.ts`:

```typescript
import { randomUUID } from 'crypto';

import { db } from '@server/database/connection';

import type {
  FeatureItem,
  FeatureList,
  FeatureListSource,
  FeatureStats,
  FeatureStatus,
} from '@shared/types/feature-list';

// Database row types (raw from SQLite)
interface FeatureListRow {
  id: string;
  session_id: string;
  project_path: string | null;
  source: string;
  created_at: string;
  updated_at: string;
}

interface FeatureItemRow {
  id: string;
  feature_list_id: string;
  seq: number;
  name: string;
  description: string | null;
  status: string;
  acceptance_criteria: string | null;
  notes: string | null;
  started_at: string | null;
  completed_at: string | null;
}

interface RunResult {
  changes: number;
}

interface CountRow {
  status: string;
  count: number;
}

// Input type for creating features
interface CreateFeatureInput {
  name: string;
  description?: string;
  acceptance_criteria?: string;
}

function toFeatureItem(row: FeatureItemRow): FeatureItem {
  return {
    id: row.id,
    feature_list_id: row.feature_list_id,
    seq: row.seq,
    name: row.name,
    description: row.description ?? undefined,
    status: row.status as FeatureStatus,
    acceptance_criteria: row.acceptance_criteria ?? undefined,
    notes: row.notes ?? undefined,
    started_at: row.started_at ?? undefined,
    completed_at: row.completed_at ?? undefined,
  };
}

function toFeatureList(row: FeatureListRow, items: FeatureItem[]): FeatureList {
  return {
    id: row.id,
    session_id: row.session_id,
    project_path: row.project_path ?? undefined,
    source: row.source as FeatureListSource,
    items,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const featureListDb = {
  // Create a feature list with items (transactional)
  createFeatureList: (
    sessionId: string,
    features: CreateFeatureInput[],
    options: { projectPath?: string; source?: FeatureListSource } = {}
  ): FeatureList => {
    const { projectPath = null, source = 'ai_master' } = options;
    const listId = randomUUID();

    const insertList = db.prepare(`
      INSERT INTO feature_lists (id, session_id, project_path, source)
      VALUES (?, ?, ?, ?)
    `);

    const insertItem = db.prepare(`
      INSERT INTO feature_items (id, feature_list_id, seq, name, description, acceptance_criteria)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const transaction = db.transaction(() => {
      insertList.run(listId, sessionId, projectPath, source);

      const items: FeatureItem[] = [];
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        const itemId = randomUUID();
        insertItem.run(
          itemId,
          listId,
          i + 1,
          f.name,
          f.description ?? null,
          f.acceptance_criteria ?? null
        );
        items.push({
          id: itemId,
          feature_list_id: listId,
          seq: i + 1,
          name: f.name,
          description: f.description,
          status: 'pending',
          acceptance_criteria: f.acceptance_criteria,
        });
      }

      return items;
    });

    const items = transaction();

    return {
      id: listId,
      session_id: sessionId,
      project_path: projectPath ?? undefined,
      source,
      items,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  },

  // Get feature list by session ID
  getBySessionId: (sessionId: string, statusFilter?: FeatureStatus): FeatureList | undefined => {
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE session_id = ?')
      .get(sessionId) as FeatureListRow | undefined;

    if (!listRow) return undefined;

    let itemQuery = 'SELECT * FROM feature_items WHERE feature_list_id = ?';
    const params: string[] = [listRow.id];

    if (statusFilter) {
      itemQuery += ' AND status = ?';
      params.push(statusFilter);
    }

    itemQuery += ' ORDER BY seq ASC';

    const itemRows = db.prepare(itemQuery).all(...params) as FeatureItemRow[];
    const items = itemRows.map(toFeatureItem);

    return toFeatureList(listRow, items);
  },

  // Update a feature item's status
  updateItemStatus: (
    sessionId: string,
    featureId: string,
    status: FeatureStatus,
    notes?: string
  ): boolean => {
    // First verify the feature belongs to this session's list
    const item = db
      .prepare(
        `
      SELECT fi.id FROM feature_items fi
      JOIN feature_lists fl ON fi.feature_list_id = fl.id
      WHERE fl.session_id = ? AND (fi.id = ? OR fi.name = ?)
    `
      )
      .get(sessionId, featureId, featureId) as { id: string } | undefined;

    if (!item) return false;

    let query = 'UPDATE feature_items SET status = ?';
    const params: (string | null)[] = [status];

    if (status === 'in_progress') {
      query += ', started_at = CURRENT_TIMESTAMP';
    } else if (status === 'completed' || status === 'skipped') {
      query += ', completed_at = CURRENT_TIMESTAMP';
    }

    if (notes !== undefined) {
      query += ', notes = ?';
      params.push(notes ?? null);
    }

    query += ' WHERE id = ?';
    params.push(item.id);

    // Also update the list's updated_at
    const transaction = db.transaction(() => {
      const res = db.prepare(query).run(...params) as RunResult;

      if (res.changes > 0) {
        // Get the list ID to update its timestamp
        const listRow = db
          .prepare(
            `
          SELECT feature_list_id FROM feature_items WHERE id = ?
        `
          )
          .get(item.id) as { feature_list_id: string } | undefined;

        if (listRow) {
          db.prepare('UPDATE feature_lists SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
            listRow.feature_list_id
          );
        }
      }

      return res.changes > 0;
    });

    return transaction();
  },

  // Get feature stats for a session
  getStats: (sessionId: string): FeatureStats | undefined => {
    const listRow = db
      .prepare('SELECT id FROM feature_lists WHERE session_id = ?')
      .get(sessionId) as { id: string } | undefined;

    if (!listRow) return undefined;

    const counts = db
      .prepare(
        `
      SELECT status, COUNT(*) as count
      FROM feature_items
      WHERE feature_list_id = ?
      GROUP BY status
    `
      )
      .all(listRow.id) as CountRow[];

    const stats: FeatureStats = {
      total: 0,
      pending: 0,
      in_progress: 0,
      completed: 0,
      blocked: 0,
      skipped: 0,
      completion_rate: 0,
    };

    for (const row of counts) {
      const s = row.status as FeatureStatus;
      stats[s] = row.count;
      stats.total += row.count;
    }

    const denominator = stats.total - stats.skipped;
    stats.completion_rate = denominator > 0 ? stats.completed / denominator : 0;

    return stats;
  },

  // Delete feature list for a session
  deleteBySessionId: (sessionId: string): boolean => {
    const res = db
      .prepare('DELETE FROM feature_lists WHERE session_id = ?')
      .run(sessionId) as RunResult;
    return res.changes > 0;
  },
};

export { featureListDb };
export type { CreateFeatureInput };
```

**Step 2: Add re-export to db.ts**

In `server/database/db.ts`, add after the orchestration export:

```typescript
export { featureListDb } from '@server/database/feature-list';
export type { CreateFeatureInput } from '@server/database/feature-list';
```

**Step 3: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS (no type errors in new code)

**Step 4: Commit**

```bash
git add server/database/feature-list.ts server/database/db.ts
git commit -m "feat: implement feature list database CRUD module"
```

---

### Task 4: Add REST API routes

**Files:**

- Create: `server/routes/internal/feature-list.ts`
- Modify: `server/routes/internal/index.ts`

**Step 1: Create the feature list router**

Create `server/routes/internal/feature-list.ts`. Follow the exact pattern from `server/routes/internal/orchestration.ts`:

```typescript
import express from 'express';

import { featureListDb } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';
import type { FeatureStatus } from '@shared/types/feature-list';

interface FeatureListDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createFeatureListRouter(dependencies: FeatureListDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();
  const log = createLogger(import.meta.url);

  // Create feature list for a session
  router.post('/feature-lists', localhostOnly, express.json(), (req: Request, res: Response) => {
    const { sessionId, features, projectPath, source } = req.body;

    if (!sessionId || !features || !Array.isArray(features) || features.length === 0) {
      return res.status(400).json({ error: 'sessionId and non-empty features array are required' });
    }

    log.info('Creating feature list', { sessionId, count: features.length, source });

    try {
      const result = featureListDb.createFeatureList(sessionId, features, {
        projectPath,
        source,
      });
      res.status(201).json({ success: true, featureList: result });
    } catch (error) {
      log.error('Create feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Get feature list by session ID
  router.get('/feature-lists/:sessionId', localhostOnly, (req: Request, res: Response) => {
    const { sessionId } = req.params;
    const { status } = req.query;

    try {
      const featureList = featureListDb.getBySessionId(
        sessionId,
        status as FeatureStatus | undefined
      );

      if (!featureList) {
        return res.status(404).json({ error: 'No feature list found for this session' });
      }

      res.json({ success: true, featureList });
    } catch (error) {
      log.error('Get feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Update feature item status
  router.put(
    '/feature-lists/:sessionId/items/:featureId',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      const { sessionId, featureId } = req.params;
      const { status, notes } = req.body;

      if (!status) {
        return res.status(400).json({ error: 'status is required' });
      }

      const validStatuses = ['pending', 'in_progress', 'completed', 'blocked', 'skipped'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          error: `Invalid status. Must be one of: ${validStatuses.join(', ')}`,
        });
      }

      log.info('Updating feature status', { sessionId, featureId, status });

      try {
        const success = featureListDb.updateItemStatus(
          sessionId,
          featureId,
          status as FeatureStatus,
          notes
        );

        if (!success) {
          return res.status(404).json({ error: 'Feature item not found for this session' });
        }

        res.json({ success: true, message: `Feature updated to ${status}` });
      } catch (error) {
        log.error('Update feature status error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get feature stats
  router.get('/feature-lists/:sessionId/stats', localhostOnly, (req: Request, res: Response) => {
    const { sessionId } = req.params;

    try {
      const stats = featureListDb.getStats(sessionId);

      if (!stats) {
        return res.status(404).json({ error: 'No feature list found for this session' });
      }

      res.json({ success: true, stats });
    } catch (error) {
      log.error('Get feature stats error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Delete feature list
  router.delete('/feature-lists/:sessionId', localhostOnly, (req: Request, res: Response) => {
    const { sessionId } = req.params;

    try {
      const deleted = featureListDb.deleteBySessionId(sessionId);
      res.json({ success: true, deleted });
    } catch (error) {
      log.error('Delete feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  return router;
}
```

**Step 2: Mount the router in index.ts**

In `server/routes/internal/index.ts`:

Add import after the existing imports (around line 13):

```typescript
import createFeatureListRouter from '@server/routes/internal/feature-list';
```

Add router creation after `archaeologyRouter` (around line 53):

```typescript
const featureListRouter = createFeatureListRouter(authDeps);
```

Add `router.use` after the archaeology line (around line 65):

```typescript
router.use('/', featureListRouter);
```

**Step 3: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS

**Step 4: Commit**

```bash
git add server/routes/internal/feature-list.ts server/routes/internal/index.ts
git commit -m "feat: add feature list REST API routes"
```

---

### Task 5: Add MCP tools (Python)

**Files:**

- Modify: `mcp-server/server.py` (add 4 new tools at end of file, before `if __name__`)

**Step 1: Add the 4 MCP tools**

Append these tools to `mcp-server/server.py`, following the exact pattern of the orchestration tools:

```python
# ============================================================================
# Feature List Tools (P1: Feature List Anchoring)
# ============================================================================

@mcp.tool()
async def create_feature_list(
    session_id: str,
    features: list[dict],
    project_path: str = None,
    source: str = "ai_master"
) -> str:
    """
    Create a feature list for a session to track implementation progress
    and prevent premature completion.

    Each feature item tracks a specific functionality that must be implemented.
    The session should update feature status as work progresses.

    Args:
        session_id: The target session ID
        features: List of features, each with 'name' (required),
                  'description' (optional), 'acceptance_criteria' (optional)
        project_path: Optional project path for context
        source: Who created this list - 'ai_master' (orchestration),
                'user' (manual), 'self' (session self-decomposition)
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "sessionId": session_id,
                "features": features,
                "projectPath": project_path,
                "source": source,
            }
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/feature-lists",
                json=payload,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 201:
                data = response.json()
                fl = data.get("featureList", {})
                items = fl.get("items", [])
                lines = [f"Feature list created for session {session_id} ({len(items)} items):"]
                for item in items:
                    lines.append(f"  - [{item['id'][:8]}] {item['name']} ({item['status']})")
                return "\n".join(lines)
            else:
                return f"Error creating feature list: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def update_feature_status(
    session_id: str,
    feature_id: str,
    status: str,
    notes: str = None
) -> str:
    """
    Update a feature item's status in the session's feature list.

    Call this when:
    - Starting a feature: status="in_progress"
    - Completing a feature: status="completed", notes="what was done"
    - Hitting a blocker: status="blocked", notes="why blocked"
    - Skipping (requirement changed): status="skipped", notes="why skipped"

    Args:
        session_id: Your session ID
        feature_id: Feature item ID (UUID) or exact feature name
        status: New status - pending, in_progress, completed, blocked, skipped
        notes: Optional notes (completion details, blocker reason, etc.)
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "status": status,
                "notes": notes,
            }
            response = await client.put(
                f"{CLAUDE_CODE_UI_URL}/api/internal/feature-lists/{session_id}/items/{feature_id}",
                json=payload,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                return f"Feature {feature_id} updated to: {status}" + (f" (notes: {notes})" if notes else "")
            elif response.status_code == 404:
                return f"Feature not found: {feature_id} in session {session_id}"
            else:
                return f"Error updating feature: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_feature_list(
    session_id: str,
    status: str = None
) -> str:
    """
    Get the feature list and current status for a session.

    Use this to:
    - Check what features need to be implemented
    - Verify progress before declaring completion
    - Review another session's feature list (e.g., for evaluation)

    Args:
        session_id: Target session ID
        status: Optional filter - only show features with this status
    """
    try:
        async with httpx.AsyncClient() as client:
            params = {}
            if status:
                params["status"] = status

            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/feature-lists/{session_id}",
                params=params,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                fl = data.get("featureList", {})
                items = fl.get("items", [])
                lines = [f"Feature list for session {session_id} (source: {fl.get('source', '?')}):"]
                lines.append("")
                for item in items:
                    status_emoji = {
                        "pending": "⬜", "in_progress": "🔄",
                        "completed": "✅", "blocked": "🚫", "skipped": "⏭️"
                    }.get(item["status"], "❓")
                    line = f"  {status_emoji} [{item['id'][:8]}] #{item['seq']} {item['name']} — {item['status']}"
                    if item.get("notes"):
                        line += f" ({item['notes']})"
                    lines.append(line)
                    if item.get("acceptance_criteria"):
                        lines.append(f"      Criteria: {item['acceptance_criteria']}")
                return "\n".join(lines)
            elif response.status_code == 404:
                return f"No feature list found for session {session_id}"
            else:
                return f"Error: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_feature_stats(
    session_id: str
) -> str:
    """
    Get progress statistics for a session's feature list.

    Returns total count, completed, in-progress, blocked, skipped,
    and completion rate. Use this for a quick progress check before
    declaring task completion.

    IMPORTANT: Do NOT declare task completion if there are pending
    or in-progress features remaining.

    Args:
        session_id: Target session ID
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/feature-lists/{session_id}/stats",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                s = data.get("stats", {})
                rate = s.get("completion_rate", 0)
                lines = [
                    f"Feature progress for session {session_id}:",
                    f"  Total:       {s.get('total', 0)}",
                    f"  Completed:   {s.get('completed', 0)}",
                    f"  In Progress: {s.get('in_progress', 0)}",
                    f"  Pending:     {s.get('pending', 0)}",
                    f"  Blocked:     {s.get('blocked', 0)}",
                    f"  Skipped:     {s.get('skipped', 0)}",
                    f"  Completion:  {rate:.0%}",
                ]
                if s.get("pending", 0) > 0 or s.get("in_progress", 0) > 0:
                    lines.append("")
                    lines.append("  ⚠️  There are unfinished features. Do NOT declare task complete.")
                return "\n".join(lines)
            elif response.status_code == 404:
                return f"No feature list found for session {session_id}"
            else:
                return f"Error: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"
```

**Step 2: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat: add feature list MCP tools (create, update, get, stats)"
```

---

### Task 6: Register tools in auto-allow list

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts`

**Step 1: Add feature list tools to AI_MASTER_ORCHESTRATION_TOOLS**

In `server/claude-sdk/tool-executor.ts`, find the `AI_MASTER_ORCHESTRATION_TOOLS` array and add after the orchestration task entries:

```typescript
  // Feature list tracking
  'mcp__claude-code-ui__create_feature_list',
  'mcp__claude-code-ui__update_feature_status',
  'mcp__claude-code-ui__get_feature_list',
  'mcp__claude-code-ui__get_feature_stats',
```

**Step 2: Run typecheck + lint**

```bash
npm run check
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/claude-sdk/tool-executor.ts
git commit -m "feat: auto-allow feature list tools for AI Master sessions"
```

---

### Task 7: Update AI Master prompt template

**Files:**

- Modify: `server/templates/ai-master-agent.md`

**Step 1: Add Feature List section**

Add a new section to the AI Master template. Find the appropriate location (after the session creation workflow section) and add:

```markdown
### Feature List Anchoring

When a task involves **multiple features or acceptance criteria**, create a feature list before spawning the child session:

1. **Before `create_session`**: Call `create_feature_list` with the decomposed features
2. **In `initial_message`**: Include the feature list section (see template below)
3. **After completion**: Call `get_feature_list` to verify all features are done

**When to use feature lists:**

- Task has 2+ distinct features or acceptance criteria
- Task involves implementation (not research/exploration)
- You want Evaluator to verify feature-by-feature

**When NOT to use:**

- Simple single-feature tasks
- Research or exploration tasks
- Quick fixes

**Feature List section for initial_message:**
```

## Feature List

A feature list has been registered for this session (session_id: {session_id}).

**You MUST follow these rules:**

1. Before starting a feature: call `update_feature_status(feature_id, "in_progress")`
2. After completing a feature: call `update_feature_status(feature_id, "completed", notes="...")`
3. If blocked: call `update_feature_status(feature_id, "blocked", notes="reason...")`
4. Before declaring task complete: call `get_feature_stats` to confirm all features are done
5. Do NOT declare completion while any features are pending or in_progress

```

```

**Step 2: Commit**

```bash
git add server/templates/ai-master-agent.md
git commit -m "feat: add feature list anchoring guidance to AI Master template"
```

---

### Task 8: Extend Evaluator prompt for feature coverage

**Files:**

- Modify: `server/evaluator/prompts/evaluator-system.ts`

**Step 1: Add feature coverage verification to Phase 2**

In `server/evaluator/prompts/evaluator-system.ts`, find the Phase 2 section and add a new subsection:

```markdown
### Feature List Completion Verification

If the generator session has a feature list:

1. Call `get_feature_list(generator_session_id)` to retrieve the feature list
2. For each feature with status="completed":
   - Verify the acceptance_criteria is genuinely met in the code
   - Check that the implementation exists and is functional
3. For each feature with status="pending" or "in_progress":
   - This is an automatic FAIL — the generator should not have declared completion
   - Record as a high-severity issue with category "code_quality"
4. For each feature with status="blocked":
   - Verify the blocker reason is legitimate
   - Record as medium-severity for human review
5. Include feature_coverage in your evaluation-report.json:
   - Add to phase2.issues if any features are incomplete
   - Note the completion rate in your summary
```

**Step 2: Commit**

```bash
git add server/evaluator/prompts/evaluator-system.ts
git commit -m "feat: add feature coverage verification to Evaluator Phase 2"
```

---

### Task 9: Run full quality check

**Step 1: Run all checks**

```bash
npm run check
```

Expected: PASS (typecheck + lint + format)

**Step 2: Fix any issues found**

If there are lint or type errors, fix them.

**Step 3: Final commit (if fixes needed)**

```bash
git add -A
git commit -m "fix: resolve lint/type issues in feature list implementation"
```

---

## Summary

| Task | What             | Files                                                       | Commit                                    |
| ---- | ---------------- | ----------------------------------------------------------- | ----------------------------------------- |
| 1    | TypeScript types | `shared/types/feature-list.ts`, `shared/types/evaluator.ts` | `feat: define feature list types`         |
| 2    | Database schema  | `server/database/init.sql`                                  | `feat: add feature list tables`           |
| 3    | Database CRUD    | `server/database/feature-list.ts`, `server/database/db.ts`  | `feat: implement feature list CRUD`       |
| 4    | REST API         | `server/routes/internal/feature-list.ts`, `index.ts`        | `feat: add feature list API routes`       |
| 5    | MCP tools        | `mcp-server/server.py`                                      | `feat: add feature list MCP tools`        |
| 6    | Auto-allow       | `server/claude-sdk/tool-executor.ts`                        | `feat: auto-allow feature list tools`     |
| 7    | AI Master prompt | `server/templates/ai-master-agent.md`                       | `feat: add feature list guidance`         |
| 8    | Evaluator prompt | `server/evaluator/prompts/evaluator-system.ts`              | `feat: add feature coverage verification` |
| 9    | Quality check    | —                                                           | (fix commit if needed)                    |
