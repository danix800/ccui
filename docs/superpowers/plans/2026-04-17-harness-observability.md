# PGE Harness Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add role persistence, parent-child session tracking, and PGE workflow event logging to the harness engineering system.

**Architecture:** New `harness_sessions` table links generator/evaluator sessions to their parent (Planner) and feature list. New `harness_events` table records PGE orchestration milestones. Both are written automatically at existing trigger points (role injection, report creation). A new `<feature-list>` tag convention parallels the existing `<role>` tag.

**Tech Stack:** SQLite (better-sqlite3), Express routes, Python MCP tools (httpx), TypeScript types

---

### Task 1: Types — Add HarnessSession and HarnessEvent to shared types

**Files:**

- Modify: `shared/types/harness.ts:98-100`

- [ ] **Step 1: Add new type definitions**

Append before the existing `export type HarnessRole` line (which stays). Add after line 96 (end of `EvaluatorIssue`):

```typescript
// ── Harness Sessions ──

export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  iteration: number;
  createdAt: string;
}

// ── Harness Events ──

export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'iteration_requested'
  | 'approved';

export interface HarnessEvent {
  id: number;
  featureListId: string;
  eventType: HarnessEventType;
  sessionId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
}
```

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: No errors (new types are not yet consumed)

- [ ] **Step 3: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add HarnessSession and HarnessEvent types"
```

---

### Task 2: Schema — Add new tables and missing indexes to init.sql

**Files:**

- Modify: `server/database/init.sql:351` (append after existing harness indexes)

- [ ] **Step 1: Add harness_sessions table, harness_events table, missing indexes, and updated_at column**

Append at the end of `server/database/init.sql`, after line 351 (`idx_harness_reports_type`):

```sql

-- Harness session role + parent-child tracking
CREATE TABLE IF NOT EXISTS harness_sessions (
    session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    parent_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    iteration INTEGER DEFAULT 1,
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
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_events_feature_list ON harness_events(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_events_type ON harness_events(event_type);

-- Missing indexes on harness_reports
CREATE INDEX IF NOT EXISTS idx_harness_reports_related ON harness_reports(related_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_reports_feature_list ON harness_reports(feature_list_id);
```

- [ ] **Step 2: Handle feature_items.updated_at column addition**

SQLite `ALTER TABLE ADD COLUMN` in `CREATE TABLE IF NOT EXISTS` won't add a column to an existing table. We need a runtime migration. Add a migration call in `harness-db.ts` (Task 3) that runs `ALTER TABLE` with try/catch to handle "duplicate column" gracefully. For now, just note this — the actual code goes in Task 3.

- [ ] **Step 3: Commit**

```bash
git add server/database/init.sql
git commit -m "feat(harness): add harness_sessions, harness_events tables and missing indexes"
```

---

### Task 3: Database — Add harness session, event, and report-by-feature-list operations

**Files:**

- Modify: `server/harness/database/harness-db.ts`

- [ ] **Step 1: Add row interfaces and converter for HarnessSession**

After the existing `ReportRow` interface (line 46), add:

```typescript
interface HarnessSessionRow {
  session_id: string;
  role: string;
  parent_session_id: string | null;
  feature_list_id: string | null;
  iteration: number;
  created_at: string;
}

interface HarnessEventRow {
  id: number;
  feature_list_id: string;
  event_type: string;
  session_id: string | null;
  payload: string | null;
  created_at: string;
}
```

After the existing `toHarnessReport` function (line 84), add:

```typescript
function toHarnessSession(row: HarnessSessionRow): HarnessSession {
  return {
    sessionId: row.session_id,
    role: row.role as HarnessRole,
    parentSessionId: row.parent_session_id,
    featureListId: row.feature_list_id,
    iteration: row.iteration,
    createdAt: row.created_at,
  };
}

function toHarnessEvent(row: HarnessEventRow): HarnessEvent {
  return {
    id: row.id,
    featureListId: row.feature_list_id,
    eventType: row.event_type as HarnessEventType,
    sessionId: row.session_id,
    payload: row.payload ? JSON.parse(row.payload) : null,
    createdAt: row.created_at,
  };
}
```

- [ ] **Step 2: Update imports from shared types**

Update the import at the top of the file (line 4-12) to include new types:

```typescript
import type {
  FeatureItem,
  FeatureList,
  FeatureStats,
  FeatureStatus,
  HarnessEvent,
  HarnessEventType,
  HarnessReport,
  HarnessRole,
  HarnessSession,
  ReportType,
  Recommendation,
} from '@shared/types/harness';
```

- [ ] **Step 3: Add runtime migration for feature_items.updated_at**

Add right after `const log = createLogger(import.meta.url);` (line 14):

```typescript
// Runtime migration: add updated_at column to feature_items if missing
try {
  db.prepare(
    'ALTER TABLE feature_items ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP'
  ).run();
  log.info('migration: added updated_at column to feature_items');
} catch {
  // Column already exists — expected on subsequent startups
}
```

- [ ] **Step 4: Update updateFeature to set updated_at**

Replace the existing `updateFeature` method (lines 194-204):

```typescript
  updateFeature(featureId: string, input: UpdateFeatureInput): boolean {
    const completedAt = input.status === 'completed' ? new Date().toISOString() : null;
    const stmt = db.prepare(
      'UPDATE feature_items SET status = ?, notes = COALESCE(?, notes), completed_at = COALESCE(?, completed_at), updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    );
    const result = stmt.run(input.status, input.notes || null, completedAt, featureId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature updated', { featureId, status: input.status });
    }
    return result.changes > 0;
  },
```

- [ ] **Step 5: Add event recording inside createFeatureList**

After `log.info('feature list created', ...)` on line 147, before the `return`, add:

```typescript
// Record PGE event
try {
  this.createEvent({
    featureListId: id,
    eventType: 'feature_list_created',
    sessionId,
    payload: { itemCount: items.length },
  });
} catch (err) {
  log.warn('failed to record feature_list_created event', { err });
}
```

- [ ] **Step 6: Add harness session CRUD operations**

After the existing `getReportByRelatedSession` method (before the closing `};` of `harnessDb`), add:

```typescript
  // ── Harness Sessions ──

  createHarnessSession(input: {
    sessionId: string;
    role: HarnessRole;
    parentSessionId?: string | null;
    featureListId?: string | null;
    iteration?: number;
  }): HarnessSession {
    const {
      sessionId,
      role,
      parentSessionId = null,
      featureListId = null,
      iteration = 1,
    } = input;

    db.prepare(
      'INSERT INTO harness_sessions (session_id, role, parent_session_id, feature_list_id, iteration) VALUES (?, ?, ?, ?, ?)'
    ).run(sessionId, role, parentSessionId, featureListId, iteration);

    log.info('harness session created', { sessionId, role, parentSessionId, featureListId });

    return {
      sessionId,
      role,
      parentSessionId,
      featureListId,
      iteration,
      createdAt: new Date().toISOString(),
    };
  },

  getHarnessSession(sessionId: string): HarnessSession | undefined {
    const row = db
      .prepare('SELECT * FROM harness_sessions WHERE session_id = ?')
      .get(sessionId) as HarnessSessionRow | undefined;
    return row ? toHarnessSession(row) : undefined;
  },

  getHarnessSessionsByParent(parentSessionId: string): HarnessSession[] {
    const rows = db
      .prepare('SELECT * FROM harness_sessions WHERE parent_session_id = ? ORDER BY created_at')
      .all(parentSessionId) as HarnessSessionRow[];
    return rows.map(toHarnessSession);
  },

  getHarnessSessionsByFeatureList(featureListId: string): HarnessSession[] {
    const rows = db
      .prepare('SELECT * FROM harness_sessions WHERE feature_list_id = ? ORDER BY created_at')
      .all(featureListId) as HarnessSessionRow[];
    return rows.map(toHarnessSession);
  },

  updateHarnessSessionIteration(sessionId: string, iteration: number): boolean {
    const result = db
      .prepare('UPDATE harness_sessions SET iteration = ? WHERE session_id = ?')
      .run(iteration, sessionId) as RunResult;
    return result.changes > 0;
  },

  // ── Harness Events ──

  createEvent(input: {
    featureListId: string;
    eventType: HarnessEventType;
    sessionId?: string | null;
    payload?: Record<string, unknown> | null;
  }): HarnessEvent {
    const { featureListId, eventType, sessionId = null, payload = null } = input;
    const payloadJson = payload ? JSON.stringify(payload) : null;

    const result = db
      .prepare(
        'INSERT INTO harness_events (feature_list_id, event_type, session_id, payload) VALUES (?, ?, ?, ?)'
      )
      .run(featureListId, eventType, sessionId, payloadJson) as { lastInsertRowid: number };

    log.debug('harness event recorded', { featureListId, eventType, sessionId });

    return {
      id: Number(result.lastInsertRowid),
      featureListId,
      eventType,
      sessionId,
      payload,
      createdAt: new Date().toISOString(),
    };
  },

  getEventsByFeatureList(featureListId: string): HarnessEvent[] {
    const rows = db
      .prepare('SELECT * FROM harness_events WHERE feature_list_id = ? ORDER BY created_at')
      .all(featureListId) as HarnessEventRow[];
    return rows.map(toHarnessEvent);
  },

  // ── Reports (补齐) ──

  getReportsByFeatureList(featureListId: string, type?: ReportType): HarnessReport[] {
    let rows: ReportRow[];
    if (type) {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE feature_list_id = ? AND type = ? ORDER BY created_at DESC'
        )
        .all(featureListId, type) as ReportRow[];
    } else {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE feature_list_id = ? ORDER BY created_at DESC'
        )
        .all(featureListId) as ReportRow[];
    }
    return rows.map(toHarnessReport);
  },
```

- [ ] **Step 7: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: No errors

- [ ] **Step 8: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add session/event CRUD and feature_items.updated_at migration"
```

---

### Task 4: Role Injector — Extract `<feature-list>` tag and parent session ID

**Files:**

- Modify: `server/harness/role-injector.ts`

- [ ] **Step 1: Expand role-injector to extract feature-list tag and parent session ID**

Replace the entire contents of `server/harness/role-injector.ts`:

```typescript
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { HarnessRole } from '@shared/types/harness';

const log = createLogger(import.meta.url);

const ROLE_PATTERN = /<role>(generator|evaluator)<\/role>/;
const FEATURE_LIST_PATTERN = /<feature-list>(fl-[a-z0-9]+)<\/feature-list>/;
const PARENT_SESSION_PATTERN = /<!-- session-identity:parent session=(\S+) project=(\S+) -->/;

const ROLES_DIR = path.join(import.meta.dirname, 'roles');

export interface HarnessInjectionResult {
  message: string;
  role: HarnessRole | null;
  featureListId: string | null;
  parentSessionId: string | null;
}

/**
 * Detect harness tags in initial_message:
 * - <role>generator|evaluator</role> → inject full role prompt
 * - <feature-list>fl-xxx</feature-list> → extract and remove
 * - <!-- session-identity:parent session=XXX project=YYY --> → extract parent session ID
 *
 * Returns the transformed message and extracted metadata.
 */
export function injectRolePrompt(initialMessage: string): HarnessInjectionResult {
  let message = initialMessage;
  let role: HarnessRole | null = null;
  let featureListId: string | null = null;
  let parentSessionId: string | null = null;

  // Extract role and inject template
  const roleMatch = message.match(ROLE_PATTERN);
  if (roleMatch) {
    role = roleMatch[1] as HarnessRole;
    const templatePath = path.join(ROLES_DIR, `${role}.md`);

    try {
      const template = fs.readFileSync(templatePath, 'utf8');
      message = message.replace(ROLE_PATTERN, template);
      log.info('role prompt injected', { role, templateLength: template.length });
    } catch (error) {
      log.error('failed to read role template', { role, templatePath, err: error });
      role = null;
    }
  }

  // Extract feature list ID
  const featureListMatch = message.match(FEATURE_LIST_PATTERN);
  if (featureListMatch) {
    featureListId = featureListMatch[1];
    message = message.replace(FEATURE_LIST_PATTERN, '').trim();
    log.debug('feature list ID extracted', { featureListId });
  }

  // Extract parent session ID (from MCP server injection)
  const parentMatch = initialMessage.match(PARENT_SESSION_PATTERN);
  if (parentMatch) {
    parentSessionId = parentMatch[1];
    log.debug('parent session ID extracted', { parentSessionId });
  }

  return { message, role, featureListId, parentSessionId };
}
```

- [ ] **Step 2: Update the harness index export**

The `server/harness/index.ts` already exports `injectRolePrompt`. The return type changed but is backward-compatible (`role` field still exists, new fields are additive). No change needed to the index file.

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: Errors in `sessions.ts` because `injectRolePrompt` now returns `HarnessInjectionResult` instead of `{ message: string; role: HarnessRole | null }`. This is expected — we fix it in Task 5.

- [ ] **Step 4: Commit**

```bash
git add server/harness/role-injector.ts
git commit -m "feat(harness): extract feature-list tag and parent session ID in role-injector"
```

---

### Task 5: Session Creation — Write harness_sessions + events on role detection

**Files:**

- Modify: `server/routes/internal/sessions.ts:502-506`

- [ ] **Step 1: Add harnessDb import**

Add to the imports at the top of `sessions.ts` (after the existing `injectRolePrompt` import on line 19):

```typescript
import { harnessDb } from '@server/harness/database/harness-db';
```

- [ ] **Step 2: Update the role injection call site**

Replace lines 502-506:

```typescript
// Inject harness role prompt if <role>...</role> tag is present
const { message: roleResolvedMessage, role: harnessRole } = injectRolePrompt(message);
if (harnessRole) {
  log.info('harness role detected', { harnessRole, appSessionId });
}
```

With:

```typescript
// Inject harness role prompt and extract metadata tags
const {
  message: roleResolvedMessage,
  role: harnessRole,
  featureListId: harnessFeatureListId,
  parentSessionId: harnessParentSessionId,
} = injectRolePrompt(message);
if (harnessRole) {
  log.info('harness role detected', {
    harnessRole,
    appSessionId,
    featureListId: harnessFeatureListId,
    parentSessionId: harnessParentSessionId,
  });
  // Persist role + parent-child relationship
  try {
    harnessDb.createHarnessSession({
      sessionId: appSessionId,
      role: harnessRole,
      parentSessionId: harnessParentSessionId,
      featureListId: harnessFeatureListId,
    });
    // Record PGE event
    if (harnessFeatureListId) {
      harnessDb.createEvent({
        featureListId: harnessFeatureListId,
        eventType: `${harnessRole}_started`,
        sessionId: appSessionId,
        payload: { iteration: 1 },
      });
    }
  } catch (err) {
    log.warn('failed to persist harness session metadata', { err });
  }
}
```

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add server/routes/internal/sessions.ts
git commit -m "feat(harness): persist role and parent-child on session creation"
```

---

### Task 6: Routes — Add event recording on report creation + new endpoints

**Files:**

- Modify: `server/harness/routes/harness.ts`

- [ ] **Step 1: Add event recording in report creation route**

In the `POST /harness/reports` handler (lines 106-123), after `const report = harnessDb.createReport(...)` (line 113) and before the `res.status(201)` response (line 118), add event recording:

```typescript
// Record PGE event for completion/evaluation submissions
try {
  const featureListIdForEvent = featureListId || report.featureListId;
  if (featureListIdForEvent) {
    const eventType =
      type === 'completion'
        ? 'completion_submitted'
        : type === 'evaluation'
          ? 'evaluation_submitted'
          : null;
    if (eventType) {
      harnessDb.createEvent({
        featureListId: featureListIdForEvent,
        eventType,
        sessionId,
        payload: {
          reportId: report.id,
          ...(type === 'completion' ? { status: payload?.status } : {}),
          ...(type === 'evaluation' ? { recommendation } : {}),
        },
      });
    }
  }
} catch (eventErr) {
  log.warn('failed to record harness event for report', { eventErr });
}
```

- [ ] **Step 2: Add new harness session routes**

After the existing observability route (before `return router;` on line 198), add:

```typescript
// ── Harness Sessions ──

// GET /harness/sessions/:sessionId
router.get('/harness/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
  try {
    const session = harnessDb.getHarnessSession(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Harness session not found' });
    res.json({ success: true, data: session });
  } catch (error) {
    log.error('get harness session error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});

// GET /harness/sessions/by-parent/:parentId
router.get(
  '/harness/sessions/by-parent/:parentId',
  localhostOnly,
  (req: Request, res: Response) => {
    try {
      const sessions = harnessDb.getHarnessSessionsByParent(req.params.parentId);
      res.json({ success: true, data: sessions });
    } catch (error) {
      log.error('get harness sessions by parent error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);

// GET /harness/sessions/by-feature-list/:id
router.get(
  '/harness/sessions/by-feature-list/:id',
  localhostOnly,
  (req: Request, res: Response) => {
    try {
      const sessions = harnessDb.getHarnessSessionsByFeatureList(req.params.id);
      res.json({ success: true, data: sessions });
    } catch (error) {
      log.error('get harness sessions by feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);

// ── Harness Events ──

// GET /harness/events/:featureListId
router.get('/harness/events/:featureListId', localhostOnly, (req: Request, res: Response) => {
  try {
    const events = harnessDb.getEventsByFeatureList(req.params.featureListId);
    res.json({ success: true, data: events });
  } catch (error) {
    log.error('get harness events error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});

// ── Reports by Feature List ──

// GET /harness/reports/by-feature-list/:id
router.get('/harness/reports/by-feature-list/:id', localhostOnly, (req: Request, res: Response) => {
  try {
    const type = req.query.type as string | undefined;
    const reports = harnessDb.getReportsByFeatureList(
      req.params.id,
      type as ReportType | undefined
    );
    res.json({ success: true, data: reports });
  } catch (error) {
    log.error('get reports by feature list error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness): add event recording on reports + session/event/report-by-fl routes"
```

---

### Task 7: MCP Tool — Add get_harness_timeline

**Files:**

- Modify: `mcp-server/harness_tools.py`

- [ ] **Step 1: Add get_harness_timeline tool**

Before the final `log("Harness tools registered successfully")` line (line 319), add:

```python
    @mcp.tool()
    async def get_harness_timeline(
        feature_list_id: str,
    ) -> str:
        """
        Get PGE workflow timeline for a feature list.
        Shows all orchestration events (generator_started, completion_submitted, etc.)
        with timestamps, useful for understanding workflow progress and duration.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123def456')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/events/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                events = response.json().get("data", [])
                if not events:
                    return f"No events found for feature list {feature_list_id}."

                lines = [f"PGE Timeline for {feature_list_id} ({len(events)} events):", ""]
                for evt in events:
                    ts = evt.get("createdAt", "unknown")
                    etype = evt.get("eventType", "unknown")
                    sid = evt.get("sessionId", "—")
                    payload = evt.get("payload")
                    payload_str = f" | {json.dumps(payload)}" if payload else ""
                    lines.append(f"  [{ts}] {etype} (session: {sid}){payload_str}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 2: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): add get_harness_timeline MCP tool"
```

---

### Task 8: Update harness index exports

**Files:**

- Modify: `server/harness/index.ts`

- [ ] **Step 1: Update exports to include HarnessInjectionResult type**

Replace the contents of `server/harness/index.ts`:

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

- [ ] **Step 2: Run full quality check**

Run: `npm run check`
Expected: 0 errors (typecheck + lint + format all pass)

- [ ] **Step 3: Commit**

```bash
git add server/harness/index.ts
git commit -m "feat(harness): update index exports for HarnessInjectionResult"
```

---

### Task 9: Verification

**Files:** None (verification only)

- [ ] **Step 1: Run npm run check**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format)

- [ ] **Step 2: Start dev server and verify schema**

Run: `npm run dev`

Then verify tables exist:

Run: `sqlite3 server/database/auth.db ".tables" | tr ' ' '\n' | grep harness`
Expected output includes: `harness_events`, `harness_sessions`, `harness_reports`

Run: `sqlite3 server/database/auth.db ".schema harness_sessions"`
Expected: Shows the CREATE TABLE statement with session_id, role, parent_session_id, feature_list_id, iteration columns

Run: `sqlite3 server/database/auth.db ".schema harness_events"`
Expected: Shows the CREATE TABLE statement with id, feature_list_id, event_type, session_id, payload columns

Run: `sqlite3 server/database/auth.db ".indexes harness_reports"`
Expected: Includes `idx_harness_reports_related` and `idx_harness_reports_feature_list`

Run: `sqlite3 server/database/auth.db "PRAGMA table_info(feature_items)" | grep updated_at`
Expected: Shows `updated_at` column

- [ ] **Step 3: Test feature list creation records event**

Run:

```bash
curl -s -X POST http://localhost:PORT/api/internal/harness/feature-lists \
  -H 'Content-Type: application/json' \
  -d '{"id":"fl-test000001","sessionId":"test-planner-001","features":[{"name":"Test feature"}]}' \
  | python3 -m json.tool
```

Expected: 201 with feature list data

Then verify event:

```bash
curl -s http://localhost:PORT/api/internal/harness/events/fl-test000001 | python3 -m json.tool
```

Expected: JSON with one event of type `feature_list_created`

- [ ] **Step 4: Test new session/event routes**

Run:

```bash
curl -s http://localhost:PORT/api/internal/harness/sessions/by-parent/test-planner-001 | python3 -m json.tool
```

Expected: 200 with empty data array (no child sessions yet for this test planner)

Run:

```bash
curl -s http://localhost:PORT/api/internal/harness/reports/by-feature-list/fl-test000001 | python3 -m json.tool
```

Expected: 200 with empty data array

- [ ] **Step 5: Clean up test data**

```bash
sqlite3 server/database/auth.db "DELETE FROM feature_lists WHERE id = 'fl-test000001';"
```

- [ ] **Step 6: Stop dev server**

Run: `npm run dev:stop`
