# PGE v2 Phase 1: Core Reliability — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix multi-Generator workflow reliability — eliminate lock conflicts, enable scoped completion, increase timeouts, and add cascading timeout notifications.

**Architecture:** Evolutionary fixes to existing harness. Lock ownership transfers to Generator on dispatch. `report_gen` validates only assigned items. Watchdog sends structured timeout notifications to Planner with completed/incomplete item lists.

**Tech Stack:** TypeScript (server), Python (MCP tools), SQLite (database)

**Spec:** `docs/superpowers/specs/2026-05-28-pge-v2-upgrade-design.md` — Phase 1 (sections 1a, 1b, 1c, 2a, 2c)

---

## File Structure

| File | Responsibility |
|------|----------------|
| `shared/types/harness.ts` | Add new event types, update `HarnessSession` interface |
| `server/harness/database/harness-db.ts` | Add `transferItemLocks`, `unlockBySession`, `getItemsBySession` methods; add `assigned_items` column to `harness_sessions`; update `createHarnessSession` |
| `server/harness/watchdog.ts` | Increase timeout defaults; add cascading timeout notification with item progress |
| `mcp-server/harness_tools.py` | Lock transfer in `create_generator`; scoped validation in `submit_completion` |

---

### Task 1: Add New Event Types and Update HarnessSession Type

**Files:**
- Modify: `shared/types/harness.ts:181-196` (HarnessEventType union)
- Modify: `shared/types/harness.ts:168-177` (HarnessSession interface)

- [ ] **Step 1: Add new event types to HarnessEventType union**

In `shared/types/harness.ts`, add three new event types to the `HarnessEventType` union:

```typescript
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'partial_completion_submitted'   // NEW: generator completed assigned subset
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
  | 'max_iterations_reached';
```

- [ ] **Step 2: Add `assignedItems` field to HarnessSession interface**

In `shared/types/harness.ts`, update the `HarnessSession` interface:

```typescript
export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  assignedItems: string[] | null;  // NEW: item IDs assigned to this session
  iteration: number;
  status: HarnessSessionStatus;
  deletedAt: string | null;
  createdAt: string;
}
```

- [ ] **Step 3: Run typecheck**

Run: `npm run check`
Expected: Type errors in files that construct `HarnessSession` objects (harness-db.ts row mapper). These will be fixed in Task 2.

- [ ] **Step 4: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add partial_completion_submitted event type and assignedItems to HarnessSession"
```

---

### Task 2: Database — Add `assigned_items` Column and New Methods

**Files:**
- Modify: `server/harness/database/harness-db.ts:93-108` (runtime migrations)
- Modify: `server/harness/database/harness-db.ts:204-213` (HarnessSessionRow interface)
- Modify: `server/harness/database/harness-db.ts:1166-1192` (createHarnessSession)
- Modify: `server/harness/database/harness-db.ts:934-958` (after unlockFeatureItem, add new methods)

- [ ] **Step 1: Add runtime migration for `assigned_items` column on `harness_sessions`**

Add after the existing harness_dependencies migration block (around line 156), before the `// ── Database row interfaces ──` comment:

```typescript
// Runtime migration: harness_sessions — assigned_items
try {
  db.prepare(`ALTER TABLE harness_sessions ADD COLUMN assigned_items TEXT DEFAULT NULL`).run();
  log.info('migration: added assigned_items column to harness_sessions');
} catch {
  // Column already exists — expected on subsequent startups
}
```

- [ ] **Step 2: Update HarnessSessionRow interface**

In `server/harness/database/harness-db.ts`, update the `HarnessSessionRow` interface (line 204):

```typescript
interface HarnessSessionRow {
  session_id: string;
  role: string;
  parent_session_id: string | null;
  feature_list_id: string | null;
  assigned_items: string | null;  // NEW: JSON array of item IDs
  iteration: number;
  status: string;
  deleted_at: string | null;
  created_at: string;
}
```

- [ ] **Step 3: Update `createHarnessSession` to accept and store `assigned_items`**

Modify `createHarnessSession` (line 1166):

```typescript
  createHarnessSession(input: {
    sessionId: string;
    role: HarnessRole;
    parentSessionId?: string | null;
    featureListId?: string | null;
    assignedItems?: string[] | null;
    iteration?: number;
  }): HarnessSession {
    const {
      sessionId,
      role,
      parentSessionId = null,
      featureListId = null,
      assignedItems = null,
      iteration = 1,
    } = input;

    const assignedItemsJson = assignedItems ? JSON.stringify(assignedItems) : null;

    db.prepare(
      'INSERT INTO harness_sessions (session_id, role, parent_session_id, feature_list_id, assigned_items, iteration) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(sessionId, role, parentSessionId, featureListId, assignedItemsJson, iteration);

    log.info('harness session created', { sessionId, role, parentSessionId, featureListId, assignedItems });

    return {
      sessionId,
      role,
      parentSessionId,
      featureListId,
      assignedItems,
      iteration,
      status: 'active',
      deletedAt: null,
      createdAt: new Date().toISOString(),
    };
  },
```

- [ ] **Step 4: Update all `HarnessSession` row mappers to include `assignedItems`**

Find all places that read `HarnessSessionRow` and map to `HarnessSession`. Add `assignedItems` parsing. For the `getHarnessSession` method and any other getters, add:

```typescript
assignedItems: row.assigned_items ? JSON.parse(row.assigned_items) : null,
```

- [ ] **Step 5: Add `transferItemLocks` method**

Add after `unlockFeatureItem` (after line 958):

```typescript
  /**
   * Transfer item locks from one session to another (CAS: only if currently locked by fromSession or unlocked).
   * Used when Planner dispatches a Generator with assigned items.
   */
  transferItemLocks(itemIds: string[], fromSessionId: string, toSessionId: string): number {
    const stmt = db.prepare(
      'UPDATE feature_items SET locked_by = ?, locked_at = CURRENT_TIMESTAMP WHERE id = ? AND (locked_by IS NULL OR locked_by = ?) AND deleted_at IS NULL'
    );
    let transferred = 0;
    for (const itemId of itemIds) {
      const result = stmt.run(toSessionId, itemId, fromSessionId) as RunResult;
      if (result.changes > 0) transferred++;
    }
    if (transferred > 0) {
      log.info('item locks transferred', { from: fromSessionId, to: toSessionId, count: transferred, total: itemIds.length });
    }
    return transferred;
  },
```

- [ ] **Step 6: Add `unlockBySession` method**

Add after `transferItemLocks`:

```typescript
  /**
   * Unlock all in_progress items locked by a specific session.
   * Used when a Generator times out — release locks so items can be re-assigned.
   * Only unlocks items still in 'in_progress' status (completed items keep their status).
   */
  unlockBySession(sessionId: string): number {
    const result = db.prepare(
      `UPDATE feature_items SET locked_by = NULL, locked_at = NULL, status = 'pending'
       WHERE locked_by = ? AND status = 'in_progress' AND deleted_at IS NULL`
    ).run(sessionId) as RunResult;
    if (result.changes > 0) {
      log.info('items unlocked by session timeout', { sessionId, count: result.changes });
    }
    return result.changes;
  },
```

- [ ] **Step 7: Add `getItemsBySession` method**

Add after `unlockBySession`:

```typescript
  /**
   * Get items grouped by completion status for a specific generator session.
   * Used by watchdog to build timeout notification payload.
   */
  getItemsBySession(sessionId: string, featureListId: string): { completed: string[]; incomplete: string[] } {
    const items = db.prepare(
      `SELECT id, status FROM feature_items
       WHERE feature_list_id = ? AND (assigned_session_id = ? OR locked_by = ?) AND deleted_at IS NULL`
    ).all(featureListId, sessionId, sessionId) as Array<{ id: string; status: string }>;

    const completed = items.filter((i) => i.status === 'completed').map((i) => i.id);
    const incomplete = items.filter((i) => i.status !== 'completed').map((i) => i.id);
    return { completed, incomplete };
  },
```

- [ ] **Step 8: Run typecheck**

Run: `npm run check`
Expected: PASS (all type errors from Task 1 now resolved)

- [ ] **Step 9: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add assigned_items column, transferItemLocks, unlockBySession, getItemsBySession"
```

---

### Task 3: MCP — Lock Transfer and assigned_items Persistence in `create_generator`

**Files:**
- Modify: `mcp-server/harness_tools.py:1486-1496` (after item assignment in create_generator)

- [ ] **Step 1: Add lock transfer and assigned_items persistence after item assignment**

In `create_generator` (harness_tools.py), find the block at line 1486 where assigned items are patched. Replace it with a version that also transfers locks and persists assigned_items:

```python
                if session_id and assigned_items:
                    for item_id in assigned_items:
                        try:
                            await client.patch(
                                f"{claude_code_ui_url}/api/internal/harness/feature-items/{item_id}/assign",
                                json={"sessionId": session_id},
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass

                    # Transfer item locks from Planner to Generator
                    # so Generator can call fl_update without CAS conflict.
                    # Uses POST /harness/feature-items/:id/transfer-lock route (Task 4).
                    planner_session_id = parent_app_session_id or ""
                    if planner_session_id:
                        try:
                            await client.post(
                                f"{claude_code_ui_url}/api/internal/harness/feature-items/transfer-locks",
                                json={
                                    "itemIds": assigned_items,
                                    "fromSessionId": planner_session_id,
                                    "toSessionId": session_id,
                                },
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass

                    # Persist assigned_items on harness_sessions for scoped completion validation
                    try:
                        await client.patch(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            json={"assignedItems": assigned_items},
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception:
                        pass
```

- [ ] **Step 2: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): lock transfer and assigned_items persistence in create_generator"
```

---

### Task 4: Routes — Lock Transfer + Session assigned_items

**Files:**
- Modify: `server/harness/routes/harness.ts` (feature item routes + session routes)
- Modify: `server/harness/database/harness-db.ts` (add updateHarnessSessionAssignedItems method)

- [ ] **Step 1: Add `updateHarnessSessionAssignedItems` to harness-db.ts**

Add after the existing session methods:

```typescript
  updateHarnessSessionAssignedItems(sessionId: string, assignedItems: string[]): boolean {
    const json = JSON.stringify(assignedItems);
    const result = db.prepare(
      'UPDATE harness_sessions SET assigned_items = ? WHERE session_id = ? AND deleted_at IS NULL'
    ).run(json, sessionId) as RunResult;
    if (result.changes > 0) {
      log.debug('harness session assigned_items updated', { sessionId, assignedItems });
    }
    return result.changes > 0;
  },
```

- [ ] **Step 2: Add POST route for bulk lock transfer**

In `server/harness/routes/harness.ts`, in the feature item routes section, add:

```typescript
  // POST /harness/feature-items/transfer-locks — bulk transfer locks from one session to another
  router.post('/feature-items/transfer-locks', (req: Request, res: Response) => {
    try {
      const { itemIds, fromSessionId, toSessionId } = req.body;
      if (!Array.isArray(itemIds) || !fromSessionId || !toSessionId) {
        return res.status(400).json({ error: 'itemIds (array), fromSessionId, and toSessionId required' });
      }
      const transferred = harnessDb.transferItemLocks(itemIds, fromSessionId, toSessionId);
      return res.json({ data: { transferred, total: itemIds.length } });
    } catch (err) {
      log.error('POST /feature-items/transfer-locks failed', { err });
      return res.status(500).json({ error: 'Internal error' });
    }
  });
```

**Important**: This route must be registered BEFORE the parameterized `/feature-items/:featureId` routes to avoid route conflict.

- [ ] **Step 3: Add PATCH route for session assigned_items**

In `server/harness/routes/harness.ts`, in the session routes section, add:

```typescript
  // PATCH /harness/sessions/:sessionId — update session fields (assignedItems)
  router.patch('/sessions/:sessionId', (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      const { assignedItems } = req.body;

      if (assignedItems && Array.isArray(assignedItems)) {
        const updated = harnessDb.updateHarnessSessionAssignedItems(sessionId, assignedItems);
        if (!updated) {
          return res.status(404).json({ error: 'Session not found' });
        }
      }

      return res.json({ data: { sessionId, updated: true } });
    } catch (err) {
      log.error('PATCH /sessions/:sessionId failed', { err });
      return res.status(500).json({ error: 'Internal error' });
    }
  });
```

- [ ] **Step 4: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/harness/database/harness-db.ts server/harness/routes/harness.ts
git commit -m "feat(harness): add lock transfer route and session assigned_items PATCH"
```

---

### Task 5: MCP — Scoped Completion Validation in `submit_completion`

**Files:**
- Modify: `mcp-server/harness_tools.py:483-571` (submit_completion function)

- [ ] **Step 1: Add scoped validation logic**

In `submit_completion`, replace the existing validation gate (lines 512-530):

```python
            feature_verification = None
            if feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        stats_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if stats_resp.status_code == 200:
                            s = stats_resp.json().get("data", {})
                            pending = s.get("pending", 0)
                            in_progress = s.get("inProgress", 0)
                            if pending > 0 or in_progress > 0:
                                return (
                                    f"Cannot submit completion: {pending} feature(s) still pending, "
                                    f"{in_progress} still in progress.\n"
                                    f"Use update_feature() to mark each item as completed/blocked/skipped "
                                    f"before calling submit_completion."
                                )
                            feature_verification = "passed"
                        else:
                            feature_verification = f"failed:http_{stats_resp.status_code}"
                except Exception as verify_err:
                    feature_verification = f"failed:{type(verify_err).__name__}"
```

With the scoped version:

```python
            feature_verification = None
            assigned_items: list[str] | None = None

            # Check if this session has assigned_items (scoped completion)
            if feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            headers=get_headers(),
                            timeout=10.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            assigned_items = session_data.get("assignedItems")
                except Exception:
                    pass

            if feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        if assigned_items:
                            # Scoped validation: only check assigned items
                            fl_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                headers=get_headers(),
                                timeout=30.0,
                            )
                            if fl_resp.status_code == 200:
                                items = fl_resp.json().get("data", {}).get("items", [])
                                assigned_set = set(assigned_items)
                                my_items = [i for i in items if i["id"] in assigned_set]
                                pending = sum(1 for i in my_items if i["status"] == "pending")
                                in_progress = sum(1 for i in my_items if i["status"] == "in_progress")
                                if pending > 0 or in_progress > 0:
                                    return (
                                        f"Cannot submit completion: {pending} assigned feature(s) still pending, "
                                        f"{in_progress} still in progress.\n"
                                        f"Use update_feature() to mark each assigned item as completed/blocked/skipped "
                                        f"before calling submit_completion."
                                    )
                                feature_verification = "passed"
                            else:
                                feature_verification = f"failed:http_{fl_resp.status_code}"
                        else:
                            # Full validation: check all items (original behavior)
                            stats_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=30.0,
                            )
                            if stats_resp.status_code == 200:
                                s = stats_resp.json().get("data", {})
                                pending = s.get("pending", 0)
                                in_progress = s.get("inProgress", 0)
                                if pending > 0 or in_progress > 0:
                                    return (
                                        f"Cannot submit completion: {pending} feature(s) still pending, "
                                        f"{in_progress} still in progress.\n"
                                        f"Use update_feature() to mark each item as completed/blocked/skipped "
                                        f"before calling submit_completion."
                                    )
                                feature_verification = "passed"
                            else:
                                feature_verification = f"failed:http_{stats_resp.status_code}"
                except Exception as verify_err:
                    feature_verification = f"failed:{type(verify_err).__name__}"
```

- [ ] **Step 2: Add partial completion event emission**

After the report is successfully created (line 555, inside the `if response.status_code == 201:` block), add logic to emit `partial_completion_submitted` when appropriate:

```python
                if response.status_code == 201:
                    result_msg = f"Completion submitted!\n\nReport ID: {report_id}\nSession: {session_id}"

                    # Emit partial_completion_submitted if scoped completion
                    event_type = "completion_submitted"
                    if assigned_items and feature_list_id:
                        # Check if FL still has other pending/in_progress items
                        try:
                            stats_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if stats_check.status_code == 200:
                                full_stats = stats_check.json().get("data", {})
                                remaining = full_stats.get("pending", 0) + full_stats.get("inProgress", 0)
                                if remaining > 0:
                                    event_type = "partial_completion_submitted"
                        except Exception:
                            pass

                    # Record the appropriate event
                    if feature_list_id:
                        try:
                            await client.post(
                                f"{claude_code_ui_url}/api/internal/harness/events",
                                json={
                                    "featureListId": feature_list_id,
                                    "eventType": event_type,
                                    "sessionId": session_id,
                                    "payload": {
                                        "reportId": report_id,
                                        "assignedItems": assigned_items,
                                    } if assigned_items else {"reportId": report_id},
                                },
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass

                    callback_note = ""
                    if feature_list_id:
                        completed_info = ""
                        if assigned_items:
                            completed_info = f" Completed assigned items: {', '.join(assigned_items)}."
                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            f"Generator completed work.{completed_info} Report ID: {report_id}. "
                            f"Use get_report(session_id='{session_id}', type='completion') to review.",
                        )

                    return result_msg + callback_note
```

Note: Remove the existing `completion_submitted` event recording that happens in the route (harness.ts) if it duplicates. Check if the route already records this event — if so, keep the route version and only add `partial_completion_submitted` in the MCP tool.

- [ ] **Step 3: Run typecheck and lint**

Run: `cd mcp-server && uv run ruff check harness_tools.py`
Expected: PASS (or only pre-existing warnings)

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): scoped completion validation and partial_completion_submitted event"
```

---

### Task 6: Watchdog — Increase Timeouts

**Files:**
- Modify: `server/harness/watchdog.ts:10-12`

- [ ] **Step 1: Update timeout defaults**

```typescript
const DEFAULT_GENERATOR_TIMEOUT_MS = 2_700_000; // 45 minutes (was 30)
const DEFAULT_EVALUATOR_TIMEOUT_MS = 1_200_000; // 20 minutes (was 15)
const DEFAULT_INTERVAL_MS = 120_000; // 2 minutes (unchanged)
```

- [ ] **Step 2: Update JSDoc comment**

Update the class JSDoc (line 31):
```typescript
/**
 * Harness Session Watchdog
 *
 * Periodically checks for active harness sessions that have exceeded the timeout
 * threshold and marks them as timed_out. Supports role-specific timeouts:
 *   - HARNESS_GENERATOR_TIMEOUT_MS (default 2700000 = 45 min)
 *   - HARNESS_EVALUATOR_TIMEOUT_MS (default 1200000 = 20 min)
 *   - HARNESS_WATCHDOG_INTERVAL_MS (default 120000 = 2 min)
 */
```

- [ ] **Step 3: Commit**

```bash
git add server/harness/watchdog.ts
git commit -m "feat(harness): increase generator timeout to 45min, evaluator to 20min"
```

---

### Task 7: Watchdog — Cascading Timeout Notification

**Files:**
- Modify: `server/harness/watchdog.ts:134-163` (inside the timeout loop)

- [ ] **Step 1: Add item progress lookup and Planner notification on timeout**

In the `check()` method, inside the `for (const row of timedOutRows)` loop, after the `session_timeout` event is recorded (line 161), add:

```typescript
          // Cascading timeout: notify Planner with item progress
          if (row.feature_list_id && row.role === 'generator') {
            try {
              // Get completed vs incomplete items for this generator
              const itemProgress = harnessDb.getItemsBySession(row.session_id, row.feature_list_id);

              // Unlock in_progress items so they can be re-assigned
              const unlocked = harnessDb.unlockBySession(row.session_id);

              // Find Planner session to notify
              const fl = db
                .prepare('SELECT session_id FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
                .get(row.feature_list_id) as { session_id: string } | undefined;

              if (fl?.session_id) {
                // Get Planner's project path for send_msg
                const plannerProject = db
                  .prepare('SELECT project_path FROM app_sessions WHERE id = ?')
                  .get(fl.session_id) as { project_path: string } | undefined;

                if (plannerProject?.project_path) {
                  // Send structured timeout notification to Planner via internal API
                  const notification = JSON.stringify({
                    type: 'generator_timeout',
                    sessionId: row.session_id,
                    featureListId: row.feature_list_id,
                    completedItems: itemProgress.completed,
                    incompleteItems: itemProgress.incomplete,
                    unlockedCount: unlocked,
                    recommendation: itemProgress.incomplete.length > 0
                      ? `Re-dispatch Generator with only incomplete items: ${itemProgress.incomplete.join(', ')}`
                      : 'All assigned items were completed before timeout. Proceed to Evaluator.',
                  });

                  log.info('sending timeout notification to planner', {
                    plannerSession: fl.session_id,
                    completedItems: itemProgress.completed.length,
                    incompleteItems: itemProgress.incomplete.length,
                    unlocked,
                  });

                  // Use internal session messaging API
                  try {
                    const fetch = globalThis.fetch;
                    if (fetch) {
                      const port = process.env.PORT || '3456';
                      fetch(`http://localhost:${port}/api/internal/sessions/${fl.session_id}/message`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          message: `⚠ Generator session ${row.session_id.slice(0, 12)} timed out after ${Math.round(this.generatorTimeoutMs / 60000)} minutes.\n\n${notification}`,
                        }),
                      }).catch((err) => {
                        log.warn('failed to send timeout notification to planner', { err });
                      });
                    }
                  } catch (notifyErr) {
                    log.warn('failed to notify planner of timeout', { notifyErr });
                  }
                }
              }
            } catch (err) {
              log.warn('cascading timeout notification failed', { sessionId: row.session_id, err });
            }
          }
```

- [ ] **Step 2: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/harness/watchdog.ts
git commit -m "feat(harness): cascading timeout notification with item progress to Planner"
```

---

### Task 8: Validate event type in harness route

**Files:**
- Modify: `server/harness/routes/harness.ts` (event creation route)

- [ ] **Step 1: Add `partial_completion_submitted` to allowed event types**

Find the event type validation in the POST `/harness/events` route and add `'partial_completion_submitted'` to the allowed list.

Search for `validEventTypes` or the array of event type strings in the route, and add the new type.

- [ ] **Step 2: Run typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness): allow partial_completion_submitted event type in route validation"
```

---

### Task 9: Integration Verification

- [ ] **Step 1: Run full quality check**

Run: `npm run check`
Expected: PASS — all typecheck, lint, and format checks pass

- [ ] **Step 2: Verify server starts**

Run: `npm run dev:status` (or restart dev server if needed)
Expected: Server starts without errors. Check server logs for migration messages about `assigned_items` column.

- [ ] **Step 3: Manual smoke test — verify lock transfer**

Using the MCP tools (via a test session):
1. `fl_create(name='Lock Transfer Test', features=[{name: 'Item A'}, {name: 'Item B'}], session_id='test-planner')`
2. `fl_update(feature_id='<item-a-id>', status='in_progress', session_id='test-planner')` — Planner locks item A
3. `new_generator(feature_list_id='<fl-id>', task='Test', assigned_items=['<item-a-id>'], parent_app_session_id='test-planner', parent_project_path='...')` — should transfer lock
4. Verify: Generator can call `fl_update(feature_id='<item-a-id>', status='completed', session_id='<generator-session>')` without 409

- [ ] **Step 4: Manual smoke test — verify scoped completion**

1. Continue from previous test — Generator has item A completed, item B still pending
2. Generator calls `report_gen(session_id='<gen-session>', payload={...}, feature_list_id='<fl-id>')` 
3. Expected: Report accepted (scoped validation only checks assigned item A)
4. Verify: `partial_completion_submitted` event recorded in `fl_timeline`

- [ ] **Step 5: Final commit if any fixes needed**

```bash
git add -u
git commit -m "fix(harness): integration fixes for Phase 1 core reliability"
```
