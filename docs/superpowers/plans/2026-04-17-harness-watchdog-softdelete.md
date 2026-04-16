# PGE Harness Watchdog + Soft Delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add session timeout detection (watchdog) and soft delete operations to the harness engineering system.

**Architecture:** A background watchdog service periodically checks `harness_sessions` for timed-out sessions and marks them. All harness tables get a `deleted_at` column for soft delete, with all queries filtering deleted records. New REST endpoints and MCP tools expose delete operations.

**Depends on:** P1-P3 plan (harness_sessions, harness_events tables must exist). This plan includes modifications to P1-P3's CREATE TABLE statements.

**Tech Stack:** SQLite (better-sqlite3), Express routes, Python MCP tools (httpx), TypeScript types

---

### Task 1: Amend P1-P3 Schema — Add status + deleted_at to new tables

This task modifies the P1-P3 plan's schema definitions so that when P1-P3 is executed, the new tables already include `status` and `deleted_at` columns.

**Files:**

- Modify: `docs/superpowers/plans/2026-04-17-harness-observability.md` (Task 2, Step 1)

- [ ] **Step 1: Update harness_sessions CREATE TABLE in P1-P3 plan**

In the plan's Task 2 Step 1, find the `harness_sessions` CREATE TABLE and replace with:

```sql
CREATE TABLE IF NOT EXISTS harness_sessions (
    session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    parent_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    iteration INTEGER DEFAULT 1,
    status TEXT DEFAULT 'active',
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_sessions_parent ON harness_sessions(parent_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_feature_list ON harness_sessions(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_role ON harness_sessions(role);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_status ON harness_sessions(status);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_deleted ON harness_sessions(deleted_at);
```

- [ ] **Step 2: Update harness_events CREATE TABLE in P1-P3 plan**

In the same section, find `harness_events` CREATE TABLE and replace with:

```sql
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
CREATE INDEX IF NOT EXISTS idx_harness_events_deleted ON harness_events(deleted_at);
```

- [ ] **Step 3: Update HarnessSession type in P1-P3 plan (Task 1)**

In the plan's Task 1, update the `HarnessSession` interface to include `status` and `deletedAt`:

```typescript
export type HarnessSessionStatus = 'active' | 'completed' | 'failed' | 'timeout';

export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  iteration: number;
  status: HarnessSessionStatus;
  deletedAt: string | null;
  createdAt: string;
}
```

- [ ] **Step 4: Update HarnessEventType in P1-P3 plan (Task 1)**

Add `'session_timeout'` to the HarnessEventType union:

```typescript
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'iteration_requested'
  | 'approved'
  | 'session_timeout';
```

- [ ] **Step 5: Update HarnessSessionRow + toHarnessSession in P1-P3 plan (Task 3)**

In Task 3 Step 1, update HarnessSessionRow:

```typescript
interface HarnessSessionRow {
  session_id: string;
  role: string;
  parent_session_id: string | null;
  feature_list_id: string | null;
  iteration: number;
  status: string;
  deleted_at: string | null;
  created_at: string;
}
```

And update `toHarnessSession`:

```typescript
function toHarnessSession(row: HarnessSessionRow): HarnessSession {
  return {
    sessionId: row.session_id,
    role: row.role as HarnessRole,
    parentSessionId: row.parent_session_id,
    featureListId: row.feature_list_id,
    iteration: row.iteration,
    status: row.status as HarnessSessionStatus,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  };
}
```

- [ ] **Step 6: Update P1-P3 plan queries to include deleted_at IS NULL**

In Task 3 Step 6, all harness_sessions SELECT queries must add `AND deleted_at IS NULL` (or `WHERE deleted_at IS NULL` if no other WHERE clause). Same for harness_events in `getEventsByFeatureList`.

- [ ] **Step 7: Commit**

```bash
git add docs/superpowers/plans/2026-04-17-harness-observability.md
git commit -m "docs(harness): amend P1-P3 plan with status, deleted_at columns for P4+P5"
```

---

### Task 2: Types — Add HarnessSessionStatus and soft-delete aware types

**Files:**

- Modify: `shared/types/harness.ts`

Note: This task adds types that will be used by Tasks 3-7. When P1-P3 is executed, its type additions (HarnessSession, HarnessEvent, etc.) will already include the fields from Task 1's amendments.

- [ ] **Step 1: Add HarnessSessionStatus type and SoftDeleteResult interface**

After the existing `HarnessRole` type (line 100), add:

```typescript
export type HarnessSessionStatus = 'active' | 'completed' | 'failed' | 'timeout';

export interface SoftDeleteResult {
  deleted: boolean;
  counts?: Record<string, number>;
}
```

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: No errors (new types not yet consumed)

- [ ] **Step 3: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add HarnessSessionStatus and SoftDeleteResult types"
```

---

### Task 3: Schema — Add deleted_at to existing tables via runtime migration

**Files:**

- Modify: `server/harness/database/harness-db.ts`

- [ ] **Step 1: Add runtime migrations for deleted_at columns**

After the existing `feature_items.updated_at` migration (which P1-P3 adds), add:

```typescript
// Runtime migration: add deleted_at column to harness tables if missing
const softDeleteMigrations = [
  'ALTER TABLE feature_lists ADD COLUMN deleted_at DATETIME DEFAULT NULL',
  'ALTER TABLE feature_items ADD COLUMN deleted_at DATETIME DEFAULT NULL',
  'ALTER TABLE harness_reports ADD COLUMN deleted_at DATETIME DEFAULT NULL',
];

for (const sql of softDeleteMigrations) {
  try {
    db.prepare(sql).run();
    log.info(`migration: ${sql.split('ADD COLUMN ')[1]?.split(' ')[0]} added`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Indexes for soft-delete filtering
const softDeleteIndexes = [
  'CREATE INDEX IF NOT EXISTS idx_feature_lists_deleted ON feature_lists(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_feature_items_deleted ON feature_items(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_harness_reports_deleted ON harness_reports(deleted_at)',
];

for (const sql of softDeleteIndexes) {
  try {
    db.prepare(sql).run();
  } catch (e) {
    log.warn('soft-delete index creation failed', { sql, err: e });
  }
}
```

Note: `harness_sessions` and `harness_events` get `deleted_at` from their CREATE TABLE (amended in Task 1), so no ALTER needed for those.

- [ ] **Step 2: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add deleted_at runtime migration for existing tables"
```

---

### Task 4: Database — Add soft-delete filtering to all existing queries

**Files:**

- Modify: `server/harness/database/harness-db.ts`

- [ ] **Step 1: Update getFeatureList query**

Replace existing query (around line 159-175):

```typescript
  getFeatureList(listId: string, statusFilter?: FeatureStatus): FeatureList | undefined {
    const listRow = db.prepare(
      'SELECT * FROM feature_lists WHERE id = ? AND deleted_at IS NULL'
    ).get(listId) as FeatureListRow | undefined;
    if (!listRow) return undefined;

    let itemRows: FeatureItemRow[];
    if (statusFilter) {
      itemRows = db
        .prepare(
          'SELECT * FROM feature_items WHERE feature_list_id = ? AND status = ? AND deleted_at IS NULL ORDER BY seq'
        )
        .all(listId, statusFilter) as FeatureItemRow[];
    } else {
      itemRows = db
        .prepare(
          'SELECT * FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY seq'
        )
        .all(listId) as FeatureItemRow[];
    }

    return {
      id: listRow.id,
      sessionId: listRow.session_id,
      projectPath: listRow.project_path,
      createdAt: listRow.created_at,
      items: itemRows.map(toFeatureItem),
    };
  },
```

- [ ] **Step 2: Update getFeatureListBySession query**

```typescript
  getFeatureListBySession(sessionId: string): FeatureList | undefined {
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE session_id = ? AND deleted_at IS NULL')
      .get(sessionId) as FeatureListRow | undefined;
    if (!listRow) return undefined;
    return this.getFeatureList(listRow.id);
  },
```

- [ ] **Step 3: Update getFeatureStats query**

```typescript
  getFeatureStats(listId: string): FeatureStats {
    const rows = db
      .prepare(
        'SELECT status, COUNT(*) as count FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL GROUP BY status'
      )
      .all(listId) as CountRow[];
    // ... rest unchanged
  },
```

- [ ] **Step 4: Update getReport query**

```typescript
  getReport(id: string): HarnessReport | undefined {
    const row = db.prepare(
      'SELECT * FROM harness_reports WHERE id = ? AND deleted_at IS NULL'
    ).get(id) as ReportRow | undefined;
    return row ? toHarnessReport(row) : undefined;
  },
```

- [ ] **Step 5: Update getReportsBySession query**

```typescript
  getReportsBySession(sessionId: string, type?: ReportType): HarnessReport[] {
    let rows: ReportRow[];
    if (type) {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE session_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(sessionId, type) as ReportRow[];
    } else {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(sessionId) as ReportRow[];
    }
    return rows.map(toHarnessReport);
  },
```

- [ ] **Step 6: Update getReportByRelatedSession query**

```typescript
  getReportByRelatedSession(
    relatedSessionId: string,
    type?: ReportType
  ): HarnessReport | undefined {
    let row: ReportRow | undefined;
    if (type) {
      row = db
        .prepare(
          'SELECT * FROM harness_reports WHERE related_session_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId, type) as ReportRow | undefined;
    } else {
      row = db
        .prepare(
          'SELECT * FROM harness_reports WHERE related_session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId) as ReportRow | undefined;
    }
    return row ? toHarnessReport(row) : undefined;
  },
```

- [ ] **Step 7: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 8: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add deleted_at IS NULL filter to all harness queries"
```

---

### Task 5: Database — Add soft delete operations + session status update

**Files:**

- Modify: `server/harness/database/harness-db.ts`

- [ ] **Step 1: Add updateHarnessSessionStatus function**

Add to the `harnessDb` object, after the existing `updateHarnessSessionIteration` (from P1-P3):

```typescript
  updateHarnessSessionStatus(sessionId: string, status: HarnessSessionStatus): boolean {
    const result = db
      .prepare('UPDATE harness_sessions SET status = ? WHERE session_id = ? AND deleted_at IS NULL')
      .run(status, sessionId) as RunResult;
    if (result.changes > 0) {
      log.debug('harness session status updated', { sessionId, status });
    }
    return result.changes > 0;
  },
```

- [ ] **Step 2: Add getTimedOutSessions function for watchdog**

```typescript
  getTimedOutSessions(generatorTimeoutMs: number, evaluatorTimeoutMs: number): HarnessSession[] {
    const generatorTimeoutSec = Math.floor(generatorTimeoutMs / 1000);
    const evaluatorTimeoutSec = Math.floor(evaluatorTimeoutMs / 1000);
    const rows = db
      .prepare(
        `SELECT * FROM harness_sessions
         WHERE status = 'active'
           AND deleted_at IS NULL
           AND (
             (role = 'generator' AND created_at < datetime('now', '-' || ? || ' seconds'))
             OR
             (role = 'evaluator' AND created_at < datetime('now', '-' || ? || ' seconds'))
           )`
      )
      .all(String(generatorTimeoutSec), String(evaluatorTimeoutSec)) as HarnessSessionRow[];
    return rows.map(toHarnessSession);
  },
```

- [ ] **Step 3: Add softDeleteFeatureList function**

```typescript
  softDeleteFeatureList(listId: string): { deleted: boolean; items: number; reports: number; events: number } {
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
      const listResult = db
        .prepare('UPDATE feature_lists SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
        .run(now, listId) as RunResult;
      if (listResult.changes === 0) return { deleted: false, items: 0, reports: 0, events: 0 };

      const itemsResult = db
        .prepare('UPDATE feature_items SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL')
        .run(now, listId) as RunResult;
      const reportsResult = db
        .prepare('UPDATE harness_reports SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL')
        .run(now, listId) as RunResult;
      const eventsResult = db
        .prepare('UPDATE harness_events SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL')
        .run(now, listId) as RunResult;

      return {
        deleted: true,
        items: itemsResult.changes,
        reports: reportsResult.changes,
        events: eventsResult.changes,
      };
    });

    const result = transaction();
    if (result.deleted) {
      log.info('feature list soft-deleted', { listId, ...result });
    }
    return result;
  },
```

- [ ] **Step 4: Add softDeleteHarnessSession function**

```typescript
  softDeleteHarnessSession(sessionId: string): { deleted: boolean; events: number } {
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
      const sessionResult = db
        .prepare('UPDATE harness_sessions SET deleted_at = ? WHERE session_id = ? AND deleted_at IS NULL')
        .run(now, sessionId) as RunResult;
      if (sessionResult.changes === 0) return { deleted: false, events: 0 };

      // Soft-delete events where this session is the actor
      const eventsResult = db
        .prepare('UPDATE harness_events SET deleted_at = ? WHERE session_id = ? AND deleted_at IS NULL')
        .run(now, sessionId) as RunResult;

      return { deleted: true, events: eventsResult.changes };
    });

    const result = transaction();
    if (result.deleted) {
      log.info('harness session soft-deleted', { sessionId, events: result.events });
    }
    return result;
  },
```

- [ ] **Step 5: Add softDeleteReport function**

```typescript
  softDeleteReport(reportId: string): boolean {
    const result = db
      .prepare('UPDATE harness_reports SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(new Date().toISOString(), reportId) as RunResult;
    if (result.changes > 0) {
      log.info('harness report soft-deleted', { reportId });
    }
    return result.changes > 0;
  },
```

- [ ] **Step 6: Add import for HarnessSessionStatus**

Update the import from `@shared/types/harness` to include `HarnessSessionStatus`.

- [ ] **Step 7: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 8: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add soft delete operations and session status management"
```

---

### Task 6: Watchdog Service — Detect and mark timed-out sessions

**Files:**

- Create: `server/services/harness-watchdog.ts`
- Modify: `server/index.ts`

- [ ] **Step 1: Create harness-watchdog.ts**

Create `server/services/harness-watchdog.ts`:

```typescript
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const DEFAULT_GENERATOR_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_EVALUATOR_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_WATCHDOG_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes

let watchdogTimer: ReturnType<typeof setInterval> | null = null;

function getGeneratorTimeout(): number {
  const envVal = process.env.HARNESS_GENERATOR_TIMEOUT_MS;
  if (envVal !== undefined) {
    const parsed = parseInt(envVal, 10);
    return isNaN(parsed) ? DEFAULT_GENERATOR_TIMEOUT_MS : parsed;
  }
  return DEFAULT_GENERATOR_TIMEOUT_MS;
}

function getEvaluatorTimeout(): number {
  const envVal = process.env.HARNESS_EVALUATOR_TIMEOUT_MS;
  if (envVal !== undefined) {
    const parsed = parseInt(envVal, 10);
    return isNaN(parsed) ? DEFAULT_EVALUATOR_TIMEOUT_MS : parsed;
  }
  return DEFAULT_EVALUATOR_TIMEOUT_MS;
}

function getWatchdogInterval(): number {
  const envVal = process.env.HARNESS_WATCHDOG_INTERVAL_MS;
  if (envVal !== undefined) {
    const parsed = parseInt(envVal, 10);
    return isNaN(parsed) ? DEFAULT_WATCHDOG_INTERVAL_MS : parsed;
  }
  return DEFAULT_WATCHDOG_INTERVAL_MS;
}

function runCheck(): void {
  try {
    const generatorTimeout = getGeneratorTimeout();
    const evaluatorTimeout = getEvaluatorTimeout();
    const timedOut = harnessDb.getTimedOutSessions(generatorTimeout, evaluatorTimeout);

    for (const session of timedOut) {
      const elapsedMs = Date.now() - new Date(session.createdAt).getTime();

      // Mark as timed out
      harnessDb.updateHarnessSessionStatus(session.sessionId, 'timeout');

      // Record event if we have a feature list
      if (session.featureListId) {
        try {
          harnessDb.createEvent({
            featureListId: session.featureListId,
            eventType: 'session_timeout',
            sessionId: session.sessionId,
            payload: { role: session.role, elapsedMs },
          });
        } catch (err) {
          log.warn('failed to record session_timeout event', { sessionId: session.sessionId, err });
        }
      }

      log.warn('harness session timed out', {
        sessionId: session.sessionId,
        role: session.role,
        featureListId: session.featureListId,
        elapsedMs,
      });
    }

    if (timedOut.length > 0) {
      log.info('watchdog check completed', { timedOut: timedOut.length });
    }
  } catch (err) {
    log.error('watchdog check failed', { err });
  }
}

export function startHarnessWatchdog(): void {
  // Run once on startup
  runCheck();

  // Schedule periodic checks
  const intervalMs = getWatchdogInterval();
  watchdogTimer = setInterval(runCheck, intervalMs);
  watchdogTimer.unref(); // Don't block process exit

  log.info('harness watchdog started', {
    intervalMs,
    generatorTimeoutMs: getGeneratorTimeout(),
    evaluatorTimeoutMs: getEvaluatorTimeout(),
  });
}

export function stopHarnessWatchdog(): void {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
    log.info('harness watchdog stopped');
  }
}
```

- [ ] **Step 2: Register watchdog in server/index.ts**

Add import after the existing service imports (line 55-56):

```typescript
import { startHarnessWatchdog } from '@server/services/harness-watchdog';
```

Add startup call after `startIpMonitor(PORT);` (line 109):

```typescript
startHarnessWatchdog();
```

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 4: Commit**

```bash
git add server/services/harness-watchdog.ts server/index.ts
git commit -m "feat(harness): add session watchdog service for timeout detection"
```

---

### Task 7: Routes — Add DELETE endpoints and event-driven status updates

**Files:**

- Modify: `server/harness/routes/harness.ts`

- [ ] **Step 1: Add DELETE /harness/feature-lists/:id**

After the `GET /harness/feature-lists/:id/stats` route (line 101), add:

```typescript
// DELETE /harness/feature-lists/:id (soft delete)
router.delete('/harness/feature-lists/:id', localhostOnly, (req: Request, res: Response) => {
  try {
    const result = harnessDb.softDeleteFeatureList(req.params.id);
    if (!result.deleted) return res.status(404).json({ error: 'Feature list not found' });
    res.json({ success: true, data: result });
  } catch (error) {
    log.error('delete feature list error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 2: Add DELETE /harness/reports/:id**

After the existing `GET /harness/reports/by-related/:relatedSessionId` route (line 174), add:

```typescript
// DELETE /harness/reports/:id (soft delete)
router.delete('/harness/reports/:id', localhostOnly, (req: Request, res: Response) => {
  try {
    const deleted = harnessDb.softDeleteReport(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Report not found' });
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    log.error('delete report error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 3: Add DELETE /harness/sessions/:sessionId**

This depends on P1-P3 adding the harness sessions routes. After those routes, add:

```typescript
// DELETE /harness/sessions/:sessionId (soft delete)
router.delete('/harness/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
  try {
    const result = harnessDb.softDeleteHarnessSession(req.params.sessionId);
    if (!result.deleted) return res.status(404).json({ error: 'Harness session not found' });
    res.json({ success: true, data: result });
  } catch (error) {
    log.error('delete harness session error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 4: Add automatic status update on report creation**

In the existing `POST /harness/reports` route handler, after `harnessDb.createReport(...)`, add session status update logic:

```typescript
// Auto-update harness session status on report creation
if (type === 'completion' || type === 'evaluation') {
  try {
    harnessDb.updateHarnessSessionStatus(sessionId, 'completed');
  } catch (err) {
    log.warn('failed to update session status on report creation', { sessionId, err });
  }
}
```

- [ ] **Step 5: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 6: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness): add DELETE endpoints and auto session status updates"
```

---

### Task 8: Exports — Update harness module index

**Files:**

- Modify: `server/harness/index.ts`

- [ ] **Step 1: Export new types and functions**

Update `server/harness/index.ts` to re-export watchdog functions:

```typescript
// server/harness/index.ts
// Unified Harness Engineering module entry point

export { harnessDb } from '@server/harness/database/harness-db';
export type {
  CreateFeatureListInput,
  UpdateFeatureInput,
} from '@server/harness/database/harness-db';
export { injectRolePrompt } from '@server/harness/role-injector';
export type { HarnessInjectionResult } from '@server/harness/role-injector';
export { default as createHarnessRouter } from '@server/harness/routes/harness';
```

Note: The watchdog is imported directly from `@server/services/harness-watchdog` in `server/index.ts`, not through the harness module (following the pattern of `archive-cleanup` and `ip-monitor`).

- [ ] **Step 2: Commit**

```bash
git add server/harness/index.ts
git commit -m "feat(harness): export HarnessInjectionResult type"
```

---

### Task 9: MCP Tools — Add delete_feature_list and delete_harness_session

**Files:**

- Modify: `mcp-server/harness_tools.py`

- [ ] **Step 1: Add delete_feature_list tool**

After the existing `get_feature_stats` tool definition, add:

```python
    @mcp.tool()
    async def delete_feature_list(
        feature_list_id: str,
    ) -> str:
        """
        Soft-delete a feature list and all associated data (items, reports, events).
        Data is marked as deleted, not permanently removed. Use for cleanup.

        Args:
            feature_list_id: The feature list ID to delete (e.g. 'fl-abc123')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json().get("data", {})
                    return (
                        f"Feature list {feature_list_id} deleted (soft).\n"
                        f"  Items: {data.get('items', 0)}\n"
                        f"  Reports: {data.get('reports', 0)}\n"
                        f"  Events: {data.get('events', 0)}"
                    )
                elif response.status_code == 404:
                    return f"Feature list {feature_list_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 2: Add delete_harness_session tool**

After `delete_feature_list`, add:

```python
    @mcp.tool()
    async def delete_harness_session(
        session_id: str,
    ) -> str:
        """
        Soft-delete a harness session and its events.
        Data is marked as deleted, not permanently removed.

        Args:
            session_id: The harness session ID to delete
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json().get("data", {})
                    return (
                        f"Harness session {session_id} deleted (soft).\n"
                        f"  Events: {data.get('events', 0)}"
                    )
                elif response.status_code == 404:
                    return f"Harness session {session_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 3: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): add delete_feature_list and delete_harness_session MCP tools"
```

---

### Task 10: Quality Check + Verification

- [ ] **Step 1: Run full quality check**

```bash
npm run check
```

Expected: 0 errors across typecheck, lint, format.

- [ ] **Step 2: Verify watchdog startup**

Start dev server and check logs for:

```
harness watchdog started { intervalMs: 120000, generatorTimeoutMs: 1800000, evaluatorTimeoutMs: 900000 }
```

- [ ] **Step 3: Test soft delete via REST**

```bash
# Create a feature list, then delete it
curl -X DELETE http://localhost:PORT/api/internal/harness/feature-lists/fl-test123
# Should return 404 (doesn't exist) or 200 with counts
```

- [ ] **Step 4: Verify deleted data is hidden**

After soft-deleting, verify GET endpoints no longer return the deleted data.

- [ ] **Step 5: Final commit (if any fixes needed)**

```bash
npm run check && git add -A && git commit -m "fix(harness): address P4+P5 verification issues"
```
