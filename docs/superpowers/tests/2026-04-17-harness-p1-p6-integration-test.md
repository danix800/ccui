# PGE Harness P1-P6 Integration Test Plan

> **Date**: 2026-04-17
> **Branch**: `feature/harness-improvements`
> **Scope**: P1-P3 (Observability) + P4+P5 (Watchdog + Soft Delete) + P6 (Frontend)
> **Changed Files**: 18 files, +1961/-44

## Prerequisites

- Dev server running in `harness-improvements` worktree: `cd .worktrees/harness-improvements && npm run dev`
- Auth token obtained (login with test/test1234)
- Browser open to the dev server URL

---

## 1. Static Verification (Pre-test Gate)

| #   | Check      | Command                | Expected            |
| --- | ---------- | ---------------------- | ------------------- |
| 1.1 | TypeScript | `npm run typecheck`    | 0 errors            |
| 1.2 | ESLint     | `npm run lint`         | 0 errors            |
| 1.3 | Prettier   | `npm run format:check` | All files formatted |
| 1.4 | Full check | `npm run check`        | All pass            |

---

## 2. Backend API — P1-P3 Observability

### 2.1 Feature List + Events

| #     | Test                     | Method                                            | Expected                                                                 |
| ----- | ------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------ |
| 2.1.1 | Create Feature List      | MCP `create_feature_list` tool                    | Returns `fl-*` ID; `harness_events` records `feature_list_created` event |
| 2.1.2 | GET events               | `GET /api/internal/harness/events/:featureListId` | Returns events array containing `feature_list_created`                   |
| 2.1.3 | MCP get_harness_timeline | Call `get_harness_timeline` tool                  | Returns formatted event timeline text                                    |

### 2.2 Role Injection + Session Tracking

| #     | Test                         | Method                                                   | Expected                                                                                                                    |
| ----- | ---------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 2.2.1 | Role injection               | Create session with `<role>generator</role>` in message  | `<role>` tag replaced with full Generator template; `harness_sessions` row created with `status='active', role='generator'` |
| 2.2.2 | Feature-list tag extraction  | Include `<feature-list>fl-xxx</feature-list>` in message | `harness_sessions.feature_list_id` matches; `generator_started` event recorded                                              |
| 2.2.3 | Parent-child association     | Include `<!-- session-identity:parent session=xxx -->`   | `harness_sessions.parent_session_id` populated correctly                                                                    |
| 2.2.4 | GET session by ID            | `GET /api/internal/harness/sessions/:sessionId`          | Returns session with correct fields                                                                                         |
| 2.2.5 | GET sessions by parent       | `GET /api/internal/harness/sessions/by-parent/:parentId` | Returns child session list                                                                                                  |
| 2.2.6 | GET sessions by feature list | `GET /api/internal/harness/sessions/by-feature-list/:id` | Returns associated sessions                                                                                                 |

### 2.3 Reports

| #     | Test                        | Method                                                  | Expected                                              |
| ----- | --------------------------- | ------------------------------------------------------- | ----------------------------------------------------- |
| 2.3.1 | Submit completion report    | MCP `submit_completion` tool                            | Report created; `completion_submitted` event recorded |
| 2.3.2 | Submit evaluation report    | MCP `submit_evaluation` tool                            | Report created; `evaluation_submitted` event recorded |
| 2.3.3 | GET reports by session      | `GET /api/internal/harness/reports/by-session/:sid`     | Returns reports array                                 |
| 2.3.4 | GET reports by feature list | `GET /api/internal/harness/reports/by-feature-list/:id` | Returns associated reports                            |

---

## 3. Backend API — P4 Watchdog

| #   | Test                       | Method                                                              | Expected                                                                                                    |
| --- | -------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 3.1 | Watchdog auto-start        | Check server startup logs                                           | Log contains watchdog start message with configured timeouts                                                |
| 3.2 | Env var: generator timeout | Set `HARNESS_GENERATOR_TIMEOUT_MS=5000` (5s), start server          | Log shows 5s generator timeout                                                                              |
| 3.3 | Env var: evaluator timeout | Set `HARNESS_EVALUATOR_TIMEOUT_MS=3000` (3s)                        | Log shows 3s evaluator timeout                                                                              |
| 3.4 | Timeout detection          | Create harness session (generator), wait > timeout + check interval | `harness_sessions.status` → `timed_out`; `session_timeout` event recorded with `{role, elapsed_ms}` payload |
| 3.5 | Completed session immune   | Session with `status='completed'` exists, wait past timeout         | NOT marked as `timed_out`                                                                                   |
| 3.6 | Watchdog stop on shutdown  | Stop dev server                                                     | No watchdog errors in shutdown logs; timer cleaned up                                                       |

### 3.4 Detailed Steps

```bash
# 1. Set short timeout for testing
HARNESS_GENERATOR_TIMEOUT_MS=5000 HARNESS_WATCHDOG_INTERVAL_MS=3000 npm run dev

# 2. Create a harness session (via MCP or direct API)

# 3. Wait 8-10 seconds

# 4. Verify:
sqlite3 .claude-code-ui/auth.db "SELECT status FROM harness_sessions WHERE session_id='...'"
# Expected: timed_out

sqlite3 .claude-code-ui/auth.db "SELECT event_type, payload FROM harness_events WHERE session_id='...'"
# Expected: session_timeout event with role and elapsed_ms
```

---

## 4. Backend API — P5 Soft Delete

### 4.1 Feature List Cascade Delete

| #     | Test                | Method                                                                  | Expected                                        |
| ----- | ------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| 4.1.1 | DELETE feature list | `DELETE /api/internal/harness/feature-lists/:id`                        | 200 with `{ data: { deleted: N, errors: [] } }` |
| 4.1.2 | Cascade to items    | SQL: `SELECT deleted_at FROM feature_items WHERE feature_list_id=...`   | All non-NULL                                    |
| 4.1.3 | Cascade to reports  | SQL: `SELECT deleted_at FROM harness_reports WHERE feature_list_id=...` | All non-NULL                                    |
| 4.1.4 | Cascade to events   | SQL: `SELECT deleted_at FROM harness_events WHERE feature_list_id=...`  | All non-NULL                                    |
| 4.1.5 | Query exclusion     | `GET /api/internal/harness/feature-lists/by-session/:sid`               | 404 (soft-deleted, not visible)                 |

### 4.2 Report Delete

| #     | Test            | Method                                              | Expected                    |
| ----- | --------------- | --------------------------------------------------- | --------------------------- |
| 4.2.1 | DELETE report   | `DELETE /api/internal/harness/reports/:id`          | 200                         |
| 4.2.2 | Query exclusion | `GET /api/internal/harness/reports/by-session/:sid` | Report no longer in results |

### 4.3 Session Delete

| #     | Test            | Method                                             | Expected |
| ----- | --------------- | -------------------------------------------------- | -------- |
| 4.3.1 | DELETE session  | `DELETE /api/internal/harness/sessions/:sessionId` | 200      |
| 4.3.2 | Query exclusion | `GET /api/internal/harness/sessions/:sessionId`    | 404      |

### 4.4 MCP Delete Tools

| #     | Test                       | Method                          | Expected                |
| ----- | -------------------------- | ------------------------------- | ----------------------- |
| 4.4.1 | MCP delete_feature_list    | Call with valid feature list ID | Returns delete count    |
| 4.4.2 | MCP delete_harness_session | Call with valid session ID      | Returns delete count    |
| 4.4.3 | MCP delete_harness_report  | Call with valid report ID       | Returns success         |
| 4.4.4 | Delete non-existent        | Call with invalid ID            | Returns 0 deleted / 404 |

### 4.5 P4+P5 Cross-cutting

| #     | Test                         | Method                                          | Expected                                       |
| ----- | ---------------------------- | ----------------------------------------------- | ---------------------------------------------- |
| 4.5.1 | Report submit → auto status  | POST completion report for active session       | Session status auto-updates to `completed`     |
| 4.5.2 | Completed session + watchdog | Completed session exists past timeout threshold | NOT timed out (watchdog only targets `active`) |
| 4.5.3 | Delete then re-delete        | DELETE same resource twice                      | First: 200, Second: 404                        |

---

## 5. Frontend UI — P6 FloatingHarness

### 5.1 Window Basics

| #     | Test                | Action                                      | Expected                                                                     |
| ----- | ------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| 5.1.1 | FAB button visible  | Open chat interface                         | Harness button (clipboard icon) in FAB area alongside Notebook/Memory/Canvas |
| 5.1.2 | Toggle active state | Click Harness FAB                           | Button highlights (blue), FloatingHarness window opens                       |
| 5.1.3 | Close window        | Click X button on window                    | Window closes, FAB returns to inactive state                                 |
| 5.1.4 | Drag                | Drag title bar                              | Window moves to new position                                                 |
| 5.1.5 | Resize              | Drag edge/corner handles                    | Window resizes (min size enforced)                                           |
| 5.1.6 | Minimize            | Click minimize button                       | Window collapses to title bar                                                |
| 5.1.7 | Maximize            | Click maximize button                       | Window fills available space                                                 |
| 5.1.8 | State persistence   | Toggle on → refresh page                    | FAB state and window state survive page reload (localStorage)                |
| 5.1.9 | Z-index management  | Open Harness + Notebook, click between them | Clicked window comes to front                                                |

### 5.2 Features Tab

| #     | Test         | Condition                    | Expected                                                                                                                      |
| ----- | ------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 5.2.1 | Empty state  | Session with no feature list | "No harness data" message with icon                                                                                           |
| 5.2.2 | Progress bar | Session with feature list    | Colored progress bar (green=completed, blue=in_progress, gray=pending, red=blocked)                                           |
| 5.2.3 | Stats row    | Session with feature list    | Text like "5/8 completed - 1 in progress - 2 pending"                                                                         |
| 5.2.4 | Item list    | Session with feature list    | Each item shows name, status badge (correct color/variant), notes (if any)                                                    |
| 5.2.5 | Badge colors | Mixed statuses               | completed=green(success), in_progress=blue(default), pending=gray(secondary), blocked=red(destructive), skipped=gray(outline) |

### 5.3 Reports Tab

| #     | Test              | Condition                      | Expected                                                                                                                                                                                                            |
| ----- | ----------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5.3.1 | No reports        | Session without reports        | Empty state or "No reports" message                                                                                                                                                                                 |
| 5.3.2 | Completion report | Session with completion report | Shows: task description, status badge, self-evaluation (eslint/typecheck/test with pass/fail icons), outputs list, known issues list                                                                                |
| 5.3.3 | Evaluation report | Session with evaluation report | Shows: recommendation badge (approve/require_fix/human_review), phase 1 details (eslint/typecheck/test results), phase 2 issues (severity + file:line + description), phase 3 findings (if triggered), summary text |
| 5.3.4 | Both report types | Session with both              | Both sections render without overlap                                                                                                                                                                                |

### 5.4 Timeline Tab

| #     | Test                | Condition                            | Expected                                                                            |
| ----- | ------------------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| 5.4.1 | No events           | No events for session's feature list | Empty state (no crash)                                                              |
| 5.4.2 | Events present      | Feature list with recorded events    | Vertical timeline with event_type labels, timestamps, session IDs                   |
| 5.4.3 | Chronological order | Multiple events                      | Events sorted by createdAt                                                          |
| 5.4.4 | Event type labels   | Various event types                  | Correct labels: feature_list_created, generator_started, completion_submitted, etc. |

### 5.5 i18n

| #     | Test           | Method                  | Expected                             |
| ----- | -------------- | ----------------------- | ------------------------------------ |
| 5.5.1 | English labels | Set language to en      | All harness UI text in English       |
| 5.5.2 | Chinese labels | Set language to zh-CN   | All harness UI text in Chinese       |
| 5.5.3 | Fallback       | Missing translation key | Falls back to English default string |

---

## 6. End-to-End Integration

| #   | Test                    | Scenario                                                                                                                             | Expected                                                                                                                                            |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6.1 | Full PGE flow           | Planner creates feature list → dispatches Generator → Generator completes features → submits completion report → open Harness window | Features tab: correct progress; Reports tab: completion report visible; Timeline: events from `feature_list_created` through `completion_submitted` |
| 6.2 | sessionId binding       | Open Harness for session that owns a feature list                                                                                    | `useHarnessData` calls `featureListBySession(sessionId)`, returns correct data                                                                      |
| 6.3 | Refresh                 | Click refresh button in Harness window                                                                                               | Data reloads, reflects latest state (e.g. newly completed features)                                                                                 |
| 6.4 | Soft delete → UI update | Delete feature list via MCP → click refresh in Harness                                                                               | Switches to empty state                                                                                                                             |
| 6.5 | API 404 handling        | Open Harness for session with no feature list                                                                                        | `featureListBySession` returns 404, hook sets featureList=null, empty state shown (no console errors)                                               |

---

## 7. Regression

| #   | Test                                                                                          | Expected                                          |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 7.1 | Existing MCP tools (create_feature_list, update_feature, get_feature_list, get_feature_stats) | Behavior unchanged                                |
| 7.2 | FloatingNotebook / FloatingMemory / FloatingCanvas                                            | Work correctly, no z-index conflicts              |
| 7.3 | Session creation without `<role>` tag                                                         | Normal behavior, no harness side-effects          |
| 7.4 | Archive cleanup service                                                                       | Runs independently, not affected by watchdog      |
| 7.5 | ChatInterface FAB area layout                                                                 | All existing buttons still visible and functional |

---

## Execution Priority

1. **Section 1** (static) — gate; stop if fails
2. **Section 2** (P1-P3 API) — data layer foundation
3. **Section 4.1-4.3** (P5 soft delete) — delete correctness
4. **Section 3** (P4 watchdog) — requires short timeout env vars
5. **Section 5.1-5.2** (frontend basics) — window + features tab
6. **Section 6** (E2E) — full integration
7. **Section 7** (regression) — safety net
