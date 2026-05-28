# PGE v2 Phase 2: Observability + Harness UX — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-session execution metrics, enforce structured evaluator issues, distinguish timeouts from rejections, detect stale handoffs, and surface hidden FL/item data in the frontend.

**Architecture:** New `harness_metrics` table for execution data collection. Metrics written at report submission and watchdog timeout. `getFeatureListSummary` extended to count timeouts vs rejections separately. Evaluator template updated with structured issues requirement. Frontend `FloatingHarness.tsx` enhanced with expandable item rows and FL metadata display.

**Tech Stack:** TypeScript (server + frontend), Python (MCP tools), SQLite (database), React 18 + TailwindCSS (frontend)

**Spec:** `docs/superpowers/specs/2026-05-28-pge-v2-upgrade-design.md` — Phase 2 (sections 3a, 3b, 3d, 2b, 5a, 5b)

---

## File Structure

| File                                    | Responsibility                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/types/harness.ts`               | Add `HarnessMetrics` interface, new event types (`evaluator_handoff_stale`, `planner_orphaned`), extend `CycleSummary` with timeout/rejection counts |
| `server/harness/database/harness-db.ts` | `harness_metrics` table creation, CRUD methods, extend `getFeatureListSummary` for timeout/rejection distinction                                     |
| `server/harness/watchdog.ts`            | Add `checkStaleHandoffs` method for Phase 2b stale handoff detection, metrics collection on timeout                                                  |
| `server/harness/routes/harness.ts`      | New event types in `VALID_EVENT_TYPES`, new metrics routes                                                                                           |
| `mcp-server/harness_tools.py`           | Metrics collection in `submit_completion` and `submit_evaluation`, structured issues validation in `submit_evaluation`                               |
| `server/harness/roles/evaluator.md`     | Add structured issues format requirement                                                                                                             |
| `src/components/FloatingHarness.tsx`    | Expandable `FeatureItemRow` (5a), FL metadata in `FeaturesTab` (5b)                                                                                  |

---

### Task 1: Add New Types for Phase 2

**Files:**

- Modify: `shared/types/harness.ts:182-197` (HarnessEventType union)
- Modify: `shared/types/harness.ts:214-223` (CycleSummary interface)
- Modify: `shared/types/harness.ts` (add HarnessMetrics interface after CycleSummary)

- [ ] **Step 1: Add new event types**

In `shared/types/harness.ts`, add two new event types to `HarnessEventType` union:

```typescript
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'partial_completion_submitted'
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'validator_started'
  | 'validation_submitted'
  | 'iteration_requested'
  | 'approved'
  | 'session_timeout'
  | 'dependency_added'
  | 'dependency_resolved'
  | 'auto_heal_triggered'
  | 'max_iterations_reached'
  | 'evaluator_handoff_stale' // NEW: completion_submitted but no evaluator_started within threshold
  | 'planner_orphaned'; // NEW: planner session inactive when stale handoff detected
```

- [ ] **Step 2: Extend CycleSummary with timeout/rejection counts**

```typescript
export interface CycleSummary {
  featureListId: string;
  cycleStartedAt: string | null;
  cycleEndedAt: string | null;
  cycleDurationMs: number | null;
  iterationCount: number;
  timeoutCount: number; // NEW: count of session_timeout events
  rejectionCount: number; // NEW: count of iteration_requested events
  trueIterationCount: number; // NEW: rejectionCount (actual eval-driven iterations)
  outcome: string | null;
  featureStats: FeatureStats;
  evaluatorIssues: { high: number; medium: number; low: number };
}
```

- [ ] **Step 3: Add HarnessMetrics interface**

Add after `CycleSummary`:

```typescript
// ── Harness Metrics ──

export interface HarnessMetrics {
  id: string;
  sessionId: string;
  featureListId: string | null;
  role: HarnessRole;
  itemsAssigned: number;
  itemsCompleted: number;
  durationMs: number | null;
  timedOut: boolean;
  contextCompressed: boolean;
  messageCount: number;
  toolCallCount: number;
  createdAt: string;
}
```

- [ ] **Step 4: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add Phase 2 types — metrics, stale handoff events, cycle summary extension"
```

---

### Task 2: Database — `harness_metrics` Table and Methods

**Files:**

- Modify: `server/harness/database/harness-db.ts:158-164` (after assigned_items migration, add new table)
- Modify: `server/harness/database/harness-db.ts:166+` (add HarnessMetricsRow interface)
- Modify: `server/harness/database/harness-db.ts` (harnessDb object — add CRUD methods)

- [ ] **Step 1: Add `harness_metrics` table creation**

After the `assigned_items` migration block (line 164), add:

```typescript
// Runtime migration: harness_metrics table
try {
  db.prepare(
    `CREATE TABLE IF NOT EXISTS harness_metrics (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      feature_list_id TEXT,
      role TEXT NOT NULL,
      items_assigned INTEGER DEFAULT 0,
      items_completed INTEGER DEFAULT 0,
      duration_ms INTEGER,
      timed_out INTEGER DEFAULT 0,
      context_compressed INTEGER DEFAULT 0,
      message_count INTEGER DEFAULT 0,
      tool_call_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME DEFAULT NULL
    )`
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_metrics_session ON harness_metrics(session_id)'
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_metrics_fl ON harness_metrics(feature_list_id)'
  ).run();
} catch {
  // Table already exists — expected on subsequent startups
}
```

- [ ] **Step 2: Add HarnessMetricsRow interface**

After the existing row interfaces (around line 230):

```typescript
interface HarnessMetricsRow {
  id: string;
  session_id: string;
  feature_list_id: string | null;
  role: string;
  items_assigned: number;
  items_completed: number;
  duration_ms: number | null;
  timed_out: number; // 0 or 1
  context_compressed: number; // 0 or 1
  message_count: number;
  tool_call_count: number;
  created_at: string;
  deleted_at: string | null;
}
```

- [ ] **Step 3: Add `createMetrics` method**

Add to the `harnessDb` object:

```typescript
  createMetrics(input: {
    id: string;
    sessionId: string;
    featureListId?: string | null;
    role: string;
    itemsAssigned?: number;
    itemsCompleted?: number;
    durationMs?: number | null;
    timedOut?: boolean;
    contextCompressed?: boolean;
    messageCount?: number;
    toolCallCount?: number;
  }): void {
    const {
      id,
      sessionId,
      featureListId = null,
      role,
      itemsAssigned = 0,
      itemsCompleted = 0,
      durationMs = null,
      timedOut = false,
      contextCompressed = false,
      messageCount = 0,
      toolCallCount = 0,
    } = input;

    db.prepare(
      `INSERT INTO harness_metrics (id, session_id, feature_list_id, role, items_assigned, items_completed, duration_ms, timed_out, context_compressed, message_count, tool_call_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, sessionId, featureListId, role, itemsAssigned, itemsCompleted, durationMs, timedOut ? 1 : 0, contextCompressed ? 1 : 0, messageCount, toolCallCount);

    log.info('harness metrics created', { id, sessionId, role, timedOut });
  },
```

- [ ] **Step 4: Add `getMetricsBySession` method**

```typescript
  getMetricsBySession(sessionId: string): HarnessMetrics | null {
    const row = db.prepare(
      'SELECT * FROM harness_metrics WHERE session_id = ? AND deleted_at IS NULL'
    ).get(sessionId) as HarnessMetricsRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      sessionId: row.session_id,
      featureListId: row.feature_list_id,
      role: row.role as HarnessRole,
      itemsAssigned: row.items_assigned,
      itemsCompleted: row.items_completed,
      durationMs: row.duration_ms,
      timedOut: row.timed_out === 1,
      contextCompressed: row.context_compressed === 1,
      messageCount: row.message_count,
      toolCallCount: row.tool_call_count,
      createdAt: row.created_at,
    };
  },
```

Note: Import `HarnessMetrics` and `HarnessRole` from `@shared/types/harness` at the top of the file. Check existing imports first — `HarnessRole` may already be imported.

- [ ] **Step 5: Run typecheck**

Run: `npm run check`
Expected: May have type errors in `getFeatureListSummary` return type (missing new CycleSummary fields). These will be fixed in Task 3.

- [ ] **Step 6: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add harness_metrics table with CRUD methods"
```

---

### Task 3: Extend `getFeatureListSummary` for Timeout/Rejection Distinction

**Files:**

- Modify: `server/harness/database/harness-db.ts:1067-1154` (getFeatureListSummary method)

- [ ] **Step 1: Add timeout and rejection counts to the summary**

In `getFeatureListSummary`, after the `iterationCount` line (line 1110), add:

```typescript
// timeoutCount: count of session_timeout events
const timeoutCount = events.filter((e) => e.event_type === 'session_timeout').length;

// rejectionCount: count of iteration_requested events (evaluator require_fix)
const rejectionCount = events.filter((e) => e.event_type === 'iteration_requested').length;

// trueIterationCount: rejectionCount (actual eval-driven iterations, not timeouts)
const trueIterationCount = rejectionCount;
```

- [ ] **Step 2: Update the return type annotation and return object**

Update the return type (lines 1068-1077) to include the new fields:

```typescript
  getFeatureListSummary(listId: string):
    | {
        featureListId: string;
        cycleStartedAt: string | null;
        cycleEndedAt: string | null;
        cycleDurationMs: number | null;
        iterationCount: number;
        timeoutCount: number;
        rejectionCount: number;
        trueIterationCount: number;
        outcome: string | null;
        featureStats: FeatureStats;
        evaluatorIssues: { high: number; medium: number; low: number };
      }
    | undefined {
```

Update the return object (line 1144) to include:

```typescript
return {
  featureListId: listId,
  cycleStartedAt,
  cycleEndedAt,
  cycleDurationMs,
  iterationCount,
  timeoutCount,
  rejectionCount,
  trueIterationCount,
  outcome,
  featureStats,
  evaluatorIssues,
};
```

- [ ] **Step 3: Run typecheck**

Run: `npm run check`
Expected: PASS — CycleSummary type now matches return type.

- [ ] **Step 4: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): distinguish timeouts from rejections in cycle summary"
```

---

### Task 4: Update `pge_summary` MCP Tool for Timeout/Rejection

**Files:**

- Modify: `mcp-server/harness_tools.py:1942-2001` (get_pge_summary function)

- [ ] **Step 1: Display timeout and rejection counts separately**

In `get_pge_summary`, replace the current return string (lines 1993-1999) with:

```python
                timeout_count = data.get("timeoutCount", 0)
                rejection_count = data.get("rejectionCount", 0)
                true_iteration_count = data.get("trueIterationCount", 0)

                iteration_detail = f"{iteration_count} total"
                if timeout_count > 0 or rejection_count > 0:
                    iteration_detail = (
                        f"{true_iteration_count} eval-driven, "
                        f"{timeout_count} timeout{'s' if timeout_count != 1 else ''}, "
                        f"{rejection_count} rejection{'s' if rejection_count != 1 else ''}"
                    )

                return (
                    f"PGE Cycle Summary ({feature_list_id})\n"
                    f"Duration: {duration_str}\n"
                    f"Iterations: {iteration_detail}\n"
                    f"Outcome: {outcome} {outcome_icon}\n"
                    f"Features: {fs.get('completed', 0)}/{fs.get('total', 0)} completed\n"
                    f"Evaluator Issues: {ei.get('high', 0)} high, {ei.get('medium', 0)} medium, {ei.get('low', 0)} low"
                )
```

- [ ] **Step 2: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): show timeout vs rejection breakdown in pge_summary"
```

---

### Task 5: Metrics Collection in `submit_completion` and `submit_evaluation`

**Files:**

- Modify: `mcp-server/harness_tools.py:483-640` (submit_completion — add metrics POST after report created)
- Modify: `mcp-server/harness_tools.py:647-730` (submit_evaluation — add metrics POST after report created)

- [ ] **Step 1: Add metrics collection in `submit_completion`**

After the report is successfully created (`if response.status_code == 201:` block, before the callback_note logic), add:

```python
                    # Collect metrics for this generator session
                    try:
                        metrics_id = f"met-{uuid.uuid4().hex[:12]}"
                        assigned_count = len(assigned_items) if assigned_items else 0
                        completed_count = 0
                        if assigned_items and feature_list_id:
                            # Count how many assigned items are completed
                            fl_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if fl_check.status_code == 200:
                                fl_items = fl_check.json().get("data", {}).get("items", [])
                                assigned_set = set(assigned_items)
                                completed_count = sum(
                                    1 for i in fl_items
                                    if i["id"] in assigned_set and i["status"] == "completed"
                                )
                        elif feature_list_id:
                            stats_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if stats_check.status_code == 200:
                                s = stats_check.json().get("data", {})
                                assigned_count = s.get("total", 0)
                                completed_count = s.get("completed", 0)

                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/metrics",
                            json={
                                "id": metrics_id,
                                "sessionId": session_id,
                                "featureListId": feature_list_id,
                                "role": "generator",
                                "itemsAssigned": assigned_count,
                                "itemsCompleted": completed_count,
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception as e:
                        logger.warning(f"Failed to collect generator metrics: {e}")
```

- [ ] **Step 2: Add metrics collection in `submit_evaluation`**

In `submit_evaluation`, after the report is created (`if response.status_code == 201:` block, before callback_note), add:

```python
                    # Collect metrics for this evaluator session
                    try:
                        metrics_id = f"met-{uuid.uuid4().hex[:12]}"
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/metrics",
                            json={
                                "id": metrics_id,
                                "sessionId": session_id,
                                "featureListId": feature_list_id,
                                "role": "evaluator",
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception as e:
                        logger.warning(f"Failed to collect evaluator metrics: {e}")
```

- [ ] **Step 3: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): collect metrics on completion and evaluation submission"
```

---

### Task 6: Metrics Route

**Files:**

- Modify: `server/harness/routes/harness.ts` (add POST /harness/metrics route)

- [ ] **Step 1: Add POST route for metrics creation**

In `server/harness/routes/harness.ts`, before the events section, add:

```typescript
// ── Harness Metrics ──

// POST /harness/metrics — Create a harness metrics record
router.post('/harness/metrics', localhostOnly, express.json(), (req: Request, res: Response) => {
  try {
    const {
      id,
      sessionId,
      featureListId,
      role,
      itemsAssigned,
      itemsCompleted,
      durationMs,
      timedOut,
      contextCompressed,
      messageCount,
      toolCallCount,
    } = req.body;
    if (!id || !sessionId || !role) {
      return res.status(400).json({ error: 'id, sessionId, and role are required' });
    }
    harnessDb.createMetrics({
      id,
      sessionId,
      featureListId: featureListId || null,
      role,
      itemsAssigned: itemsAssigned || 0,
      itemsCompleted: itemsCompleted || 0,
      durationMs: durationMs || null,
      timedOut: timedOut || false,
      contextCompressed: contextCompressed || false,
      messageCount: messageCount || 0,
      toolCallCount: toolCallCount || 0,
    });
    return res.status(201).json({ success: true, data: { id } });
  } catch (error) {
    log.error('create harness metrics error', { err: error });
    return res.status(500).json({ error: (error as Error).message });
  }
});

// GET /harness/metrics/:sessionId — Get metrics for a session
router.get('/harness/metrics/:sessionId', localhostOnly, (req: Request, res: Response) => {
  try {
    const metrics = harnessDb.getMetricsBySession(req.params.sessionId);
    if (!metrics) {
      return res.status(404).json({ error: 'No metrics found for session' });
    }
    return res.json({ success: true, data: metrics });
  } catch (error) {
    log.error('get harness metrics error', { err: error });
    return res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 2: Add new event types to VALID_EVENT_TYPES**

Add to the `VALID_EVENT_TYPES` set (line 29):

```typescript
const VALID_EVENT_TYPES = new Set<HarnessEventType>([
  'feature_list_created',
  'generator_started',
  'completion_submitted',
  'partial_completion_submitted',
  'evaluator_started',
  'evaluation_submitted',
  'validator_started',
  'validation_submitted',
  'iteration_requested',
  'approved',
  'session_timeout',
  'dependency_added',
  'dependency_resolved',
  'auto_heal_triggered',
  'max_iterations_reached',
  'evaluator_handoff_stale', // NEW
  'planner_orphaned', // NEW
]);
```

- [ ] **Step 3: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness): add metrics routes and new event types to validation"
```

---

### Task 7: Watchdog — Metrics on Timeout + Stale Handoff Detection

**Files:**

- Modify: `server/harness/watchdog.ts:162-228` (inside check(), after cascading timeout notification)
- Modify: `server/harness/watchdog.ts:242` (add checkStaleHandoffs method)

- [ ] **Step 1: Add metrics collection on generator timeout**

In the `check()` method, inside the cascading timeout block (`if (row.feature_list_id && row.role === 'generator')`), after the notification code (around line 227, before the catch), add:

```typescript
// Record timeout metrics
try {
  const metricsId = `met-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  harnessDb.createMetrics({
    id: metricsId,
    sessionId: row.session_id,
    featureListId: row.feature_list_id,
    role: row.role,
    itemsAssigned: itemProgress.completed.length + itemProgress.incomplete.length,
    itemsCompleted: itemProgress.completed.length,
    timedOut: true,
  });
} catch (metricsErr) {
  log.warn('failed to record timeout metrics', { sessionId: row.session_id, err: metricsErr });
}
```

Also add for evaluator timeouts — after the generator-specific block (line 228), add a new block:

```typescript
// Record timeout metrics for evaluator sessions
if (row.feature_list_id && row.role === 'evaluator') {
  try {
    const metricsId = `met-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    harnessDb.createMetrics({
      id: metricsId,
      sessionId: row.session_id,
      featureListId: row.feature_list_id,
      role: row.role,
      timedOut: true,
    });
  } catch (metricsErr) {
    log.warn('failed to record evaluator timeout metrics', {
      sessionId: row.session_id,
      err: metricsErr,
    });
  }
}
```

- [ ] **Step 2: Add `checkStaleHandoffs` method**

Add after the `check()` method, before the closing brace of the class:

```typescript
  /**
   * Check for stale completion → evaluator handoffs.
   * If a completion_submitted event exists with no subsequent evaluator_started
   * within 5 minutes, record an evaluator_handoff_stale event and attempt to
   * notify the Planner. Does NOT auto-start an Evaluator.
   */
  checkStaleHandoffs(): number {
    const HANDOFF_THRESHOLD_MS = 300_000; // 5 minutes
    const now = Date.now();

    try {
      // Find all completion_submitted events
      const completionEvents = db
        .prepare(
          `SELECT he.feature_list_id, he.session_id, he.created_at
           FROM harness_events he
           WHERE he.event_type IN ('completion_submitted', 'partial_completion_submitted')
             AND he.deleted_at IS NULL
             AND he.feature_list_id IS NOT NULL`
        )
        .all() as Array<{ feature_list_id: string; session_id: string; created_at: string }>;

      let staleCount = 0;
      for (const ce of completionEvents) {
        const completionTime = new Date(ce.created_at.replace(' ', 'T') + 'Z').getTime();

        // Skip if not old enough
        if (now - completionTime < HANDOFF_THRESHOLD_MS) continue;

        // Check if evaluator_started or evaluator_handoff_stale already exists after this completion
        const followupEvent = db
          .prepare(
            `SELECT id FROM harness_events
             WHERE feature_list_id = ?
               AND event_type IN ('evaluator_started', 'evaluator_handoff_stale')
               AND created_at > ?
               AND deleted_at IS NULL
             LIMIT 1`
          )
          .get(ce.feature_list_id, ce.created_at) as { id: number } | undefined;

        if (followupEvent) continue;

        // Stale handoff detected
        staleCount++;
        log.warn('stale evaluator handoff detected', {
          featureListId: ce.feature_list_id,
          completionSessionId: ce.session_id,
          completionAt: ce.created_at,
        });

        // Record evaluator_handoff_stale event
        try {
          harnessDb.createEvent({
            featureListId: ce.feature_list_id,
            eventType: 'evaluator_handoff_stale',
            sessionId: ce.session_id,
            payload: { completionAt: ce.created_at, detectedAt: new Date().toISOString() },
          });
        } catch (eventErr) {
          log.warn('failed to record stale handoff event', { err: eventErr });
        }

        // Check if Planner session is still active
        const fl = db
          .prepare('SELECT session_id FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
          .get(ce.feature_list_id) as { session_id: string } | undefined;

        if (fl?.session_id) {
          const plannerSession = db
            .prepare('SELECT status FROM harness_sessions WHERE session_id = ? AND deleted_at IS NULL')
            .get(fl.session_id) as { status: string } | undefined;

          if (plannerSession && plannerSession.status !== 'active') {
            // Planner is inactive — record planner_orphaned event
            try {
              harnessDb.createEvent({
                featureListId: ce.feature_list_id,
                eventType: 'planner_orphaned',
                sessionId: fl.session_id,
                payload: {
                  plannerStatus: plannerSession.status,
                  detectedAt: new Date().toISOString(),
                },
              });
            } catch (eventErr) {
              log.warn('failed to record planner_orphaned event', { err: eventErr });
            }
            log.warn('planner session orphaned', {
              featureListId: ce.feature_list_id,
              plannerSessionId: fl.session_id,
              plannerStatus: plannerSession.status,
            });
          } else if (plannerSession?.status === 'active') {
            // Attempt to notify Planner
            try {
              const port = process.env.PORT || '3456';
              fetch(
                `http://localhost:${port}/api/internal/sessions/${fl.session_id}/message`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    message: `Stale handoff detected: Generator ${ce.session_id.slice(0, 12)} submitted completion ${Math.round((now - completionTime) / 60000)} minutes ago but no Evaluator has been started. Please dispatch an Evaluator for feature list ${ce.feature_list_id}.`,
                  }),
                }
              ).catch((fetchErr) => {
                log.warn('failed to notify planner of stale handoff', { err: fetchErr });
              });
            } catch (notifyErr) {
              log.warn('failed to send stale handoff notification', { err: notifyErr });
            }
          }
        }
      }

      if (staleCount > 0) {
        log.info('stale handoffs detected', { count: staleCount });
      }

      return staleCount;
    } catch (err) {
      log.error('checkStaleHandoffs failed', { err });
      return 0;
    }
  }
```

- [ ] **Step 3: Call `checkStaleHandoffs` from `check()`**

At the end of the `check()` method, before `return transitioned;` (line 236), add:

```typescript
// Also check for stale handoffs
this.checkStaleHandoffs();
```

- [ ] **Step 4: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/harness/watchdog.ts
git commit -m "feat(harness): timeout metrics collection and stale handoff detection"
```

---

### Task 8: Structured Issues Enforcement in `submit_evaluation`

**Files:**

- Modify: `mcp-server/harness_tools.py:647-730` (submit_evaluation — add validation)
- Modify: `server/harness/roles/evaluator.md` (add structured issues requirement)

- [ ] **Step 1: Add structured issues validation in `submit_evaluation`**

In `submit_evaluation`, after the `feature_list_id` lookup (line 677), before building the report request, add validation:

```python
            # Validate structured issues format
            phase2_data = payload.get("phase2", {})
            issues = phase2_data.get("issues")
            if issues is None:
                return (
                    "Cannot submit evaluation: payload.phase2.issues is required.\n"
                    "Provide an array of issues (can be empty [] for clean approvals).\n"
                    "Each issue must have at minimum: severity (high|medium|low) and category."
                )
            if not isinstance(issues, list):
                return (
                    "Cannot submit evaluation: payload.phase2.issues must be an array.\n"
                    "Provide an array of issues (can be empty [] for clean approvals)."
                )
            valid_severities = {"high", "medium", "low"}
            for i, issue in enumerate(issues):
                if not isinstance(issue, dict):
                    return f"Cannot submit evaluation: issues[{i}] must be an object with severity and category."
                sev = issue.get("severity")
                cat = issue.get("category")
                if not sev or sev not in valid_severities:
                    return (
                        f"Cannot submit evaluation: issues[{i}].severity must be one of: {', '.join(valid_severities)}. "
                        f"Got: {sev!r}"
                    )
                if not cat or not isinstance(cat, str):
                    return f"Cannot submit evaluation: issues[{i}].category is required and must be a string."
```

- [ ] **Step 2: Update evaluator template**

In `server/harness/roles/evaluator.md`, at the end of the "### 输出" section (before "### 规则"), add:

````markdown
#### 结构化 Issues 格式要求

`payload.phase2.issues` 数组**必须**存在（clean approval 时传 `[]`）。每个 issue 格式：

```json
{
  "severity": "high | medium | low",
  "category": "protocol_violation | implementation_bug | integration_gap | design_mismatch | security | performance | code_quality",
  "file": "path/to/file.ts",
  "line": 42,
  "description": "具体问题描述",
  "suggestion": "修复建议"
}
```
````

- `severity` 和 `category` 是**必填**字段
- `file` 和 `line` 建议填写但非强制（架构类问题可省略）
- `submit_evaluation` 会校验格式，不符合要求会被拒绝

````

- [ ] **Step 3: Commit**

```bash
git add mcp-server/harness_tools.py server/harness/roles/evaluator.md
git commit -m "feat(harness): enforce structured issues in evaluation reports"
````

---

### Task 9: Frontend — Expandable Feature Item Rows (5a)

**Files:**

- Modify: `src/components/FloatingHarness.tsx:122-143` (FeatureItemRow component)

- [ ] **Step 1: Add expand/collapse state and chevron to FeatureItemRow**

Replace the current `FeatureItemRow` (lines 122-143) with:

```typescript
export function FeatureItemRow({ item, t }: { item: FeatureItem; t: TFn }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetails =
    item.acceptanceCriteria || item.description || item.brief || item.scopeFiles?.length;

  return (
    <div className="border-b border-gray-100 dark:border-gray-800 last:border-0">
      <div
        className={`flex items-start gap-2 py-1.5 px-2 ${hasDetails ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50' : ''}`}
        onClick={() => hasDetails && setExpanded(!expanded)}
      >
        {hasDetails && (
          <span className={`text-gray-400 text-xs mt-1 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}>
            ▶
          </span>
        )}
        <Badge variant={statusBadgeVariant(item.status)} className="mt-0.5 shrink-0 text-[10px]">
          {statusLabel(item.status, t)}
        </Badge>
        <div className="min-w-0 flex-1">
          <span className="text-sm text-gray-700 dark:text-gray-200">{item.name}</span>
          {item.notes && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">{item.notes}</p>
          )}
        </div>
        {(item.completedAt || item.createdAt) && (
          <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0">
            {timeAgo(
              item.status === 'completed' && item.completedAt ? item.completedAt : item.createdAt!
            )}
          </span>
        )}
      </div>

      {expanded && (
        <div className="px-4 pb-2 space-y-2 ml-4 border-l-2 border-gray-200 dark:border-gray-700">
          {item.description && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">Description</span>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                {item.description}
              </p>
            </div>
          )}
          {item.acceptanceCriteria && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">
                Acceptance Criteria
              </span>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                {item.acceptanceCriteria}
              </p>
            </div>
          )}
          {item.scopeFiles && item.scopeFiles.length > 0 && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">Scope Files</span>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {item.scopeFiles.map((f) => (
                  <span
                    key={f}
                    className="text-[10px] font-mono bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}
          {item.assignedSessionId && (
            <div className="text-[10px] text-gray-400">
              Assigned: <span className="font-mono">{item.assignedSessionId.slice(0, 16)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

Note: `useState` is already imported at line 15. No new imports needed.

- [ ] **Step 2: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(harness): expandable feature item rows with acceptance criteria display"
```

---

### Task 10: Frontend — FL-Level Metadata Display (5b)

**Files:**

- Modify: `src/components/FloatingHarness.tsx:147-187` (FeaturesTab component)
- Modify: `src/components/FloatingHarness.tsx:1056` (FeaturesTab call site)

- [ ] **Step 1: Update FeaturesTab to accept and display featureList**

Replace the `FeaturesTab` component (lines 147-187) with:

```typescript
export function FeaturesTab({
  items,
  stats,
  featureList,
  t,
}: {
  items: FeatureItem[];
  stats: FeatureStats | null;
  featureList: FeatureList | null;
  t: TFn;
}) {
  const [showMeta, setShowMeta] = useState(false);
  if (!stats) return null;

  const hasMeta =
    featureList?.brief || featureList?.validationCriteria?.length || featureList?.scopeFiles?.length;

  return (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto h-full">
      <ProgressBar stats={stats} />
      <div className="text-xs text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1">
        <span>
          {stats.completed}/{stats.total} {t('harness.completed', 'completed')}
        </span>
        {stats.inProgress > 0 && (
          <span>
            {stats.inProgress} {t('harness.inProgress', 'in progress')}
          </span>
        )}
        {stats.pending > 0 && (
          <span>
            {stats.pending} {t('harness.pending', 'pending')}
          </span>
        )}
        {stats.blocked > 0 && (
          <span className="text-red-500">
            {stats.blocked} {t('harness.blocked', 'blocked')}
          </span>
        )}
      </div>

      {hasMeta && (
        <div>
          <button
            onClick={() => setShowMeta(!showMeta)}
            className="text-[10px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
          >
            <span className={`transition-transform ${showMeta ? 'rotate-90' : ''}`}>▶</span>
            {showMeta ? 'Hide Details' : 'Show Details'}
          </button>
          {showMeta && (
            <div className="mt-2 space-y-2 bg-gray-50 dark:bg-gray-800/50 rounded-md p-2">
              {featureList?.brief && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">Brief</span>
                  <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                    {featureList.brief}
                  </p>
                </div>
              )}
              {featureList?.validationCriteria && featureList.validationCriteria.length > 0 && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">
                    Validation Criteria
                  </span>
                  <div className="space-y-1 mt-0.5">
                    {featureList.validationCriteria.map((c) => (
                      <div key={c.id} className="flex items-start gap-1.5 text-xs">
                        <span className="text-gray-400 shrink-0">•</span>
                        <span className="text-gray-600 dark:text-gray-300">{c.description}</span>
                        {c.type && (
                          <Badge variant="outline" className="text-[9px] shrink-0">
                            {c.type}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {featureList?.scopeFiles && featureList.scopeFiles.length > 0 && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">
                    Scope Files
                  </span>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {featureList.scopeFiles.map((f) => (
                      <span
                        key={f}
                        className="text-[10px] font-mono bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded"
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {(featureList?.budgetClass || featureList?.maxIterations) && (
                <div className="flex gap-2">
                  {featureList.budgetClass && (
                    <Badge variant="secondary" className="text-[10px]">
                      Budget: {featureList.budgetClass}
                    </Badge>
                  )}
                  {featureList.maxIterations && (
                    <Badge variant="secondary" className="text-[10px]">
                      Max iterations: {featureList.maxIterations}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col">
        {items.map((item) => (
          <FeatureItemRow key={item.id} item={item} t={t} />
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Update FeaturesTab call site**

At line 1056, update the `FeaturesTab` call to pass `featureList`:

```typescript
              <FeaturesTab
                items={featureList?.items ?? []}
                stats={featureStats}
                featureList={featureList ?? null}
                t={t}
              />
```

- [ ] **Step 3: Add FeatureList to imports**

At line 27, add `FeatureList` to the type import:

```typescript
import type {
  CompletionPayload,
  CycleSummary,
  EvaluationPayload,
  EvaluatorIssue,
  FeatureItem,
  FeatureList, // NEW
  FeatureListSummary,
  FeatureStats,
  HarnessEvent,
  HarnessReport,
  HarnessSession,
  ValidationPayload,
} from '@shared/types/harness';
```

- [ ] **Step 4: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(harness): FL-level metadata display with brief, validation criteria, scope files"
```

---

### Task 11: Integration Verification

- [ ] **Step 1: Run full quality check**

Run: `npm run check`
Expected: PASS — all typecheck, lint, and format checks pass

- [ ] **Step 2: Verify the server starts**

Run: `npm run dev:status` (check if server is running)
If restarted, verify server logs show `migration: harness_metrics table created` or similar.

- [ ] **Step 3: Final commit if any fixes needed**

```bash
git add -u
git commit -m "fix(harness): integration fixes for Phase 2 observability and UX"
```
