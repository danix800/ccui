# PGE v2 Upgrade Design

**Date**: 2026-05-28  
**Status**: Draft  
**Scope**: Full PGE reliability, observability, and intelligence upgrade

## Background & Problem Statement

Data-driven analysis of 104 feature lists (757 items) across the CCUI harness revealed systemic PGE inefficiencies:

| Finding                                                                 | Data                                                                                                                              |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Hard 30min timeout is the #1 resource waste                             | 172 session timeouts across 55 FLs; timeouts scale super-linearly with item count (1-2 items: 0.3 avg, 10+: 40.5 avg)             |
| Harness API designed for single-Generator but used with multi-Generator | 50% of FLs have 6-10 items requiring parallel generators; lock conflicts + `report_gen` validation gate block multi-gen workflows |
| 23% of FLs stall at completion_submitted                                | 24 FLs: Generator done but Evaluator never launched; no watchdog for Planner→Evaluator handoff                                    |
| Evaluator structured issues almost empty                                | 97 evaluation reports, only 3 issues have severity tags; blocks automated triage and trend analysis                               |
| Cross-Generator context loss                                            | Each new Generator loses codebase conventions; same SQL syntax bug repeated independently by 3 generators                         |
| Evaluator calibration inconsistent                                      | 3 parallel evaluators: one found security vulnerabilities, two missed them entirely                                               |
| Cannot distinguish timeout vs rejection                                 | "13 iterations" is actually 10 timeouts + 3 evaluator rejections                                                                  |

**Key insight**: PGE ultimately delivers (93.9% item completion rate), but at excessive cost in time and compute. The problems are operational, not architectural.

## Approach

Evolutionary fix of the existing architecture. The system already has most building blocks (`assigned_items`, CAS locks, event timeline, fix-context injection). The problems are:

- Planner not using `assigned_items` correctly
- Lock semantics wrong (Planner locks → Generator can't update)
- `report_gen` validation gate too strict for multi-gen
- No observability/metrics layer
- Timeout too short

Changes are targeted within the existing architecture. No restructuring of the Generator/Evaluator/Validator role model.

## Design

### 1. Lock Model Fix + Multi-Generator Completion

#### 1a. Lock Ownership Transfer on Generator Dispatch

**Problem**: Planner calls `fl_update(status='in_progress')` to lock items before dispatching Generator. When Generator tries to call `fl_update(status='completed')`, CAS check rejects it (locked_by = Planner, not Generator). Every wave-dispatched generator hits this.

**Fix**: In `new_generator` (harness_tools.py:1245), after creating the child session, transfer lock ownership for all `assigned_items`:

```sql
UPDATE feature_items
SET locked_by = :generator_session_id, locked_at = CURRENT_TIMESTAMP
WHERE id IN (:assigned_items)
AND (locked_by IS NULL OR locked_by = :planner_session_id)
```

This uses the existing CAS model — transfer only succeeds if item is unlocked or locked by the Planner that's dispatching.

**Files**: `server/harness/database/harness-db.ts` (new method `transferItemLocks`), `mcp-server/harness_tools.py` (`create_generator` function).

#### 1b. Scoped Completion Validation

**Problem**: `report_gen` (harness_tools.py:523) requires ALL items in the FL to be resolved. In multi-Generator FLs, each Generator only handles a subset. No Generator can submit `report_gen`.

**Fix**: Modify the validation gate in `submit_completion`:

- If Generator has `assigned_items` (via harness_sessions record or FL item assignment): only check those items' statuses
- If no assignment: keep current behavior (check all items)

Lookup: `harness_sessions` already stores `feature_list_id`. Add `assigned_items` (JSON text) column to `harness_sessions` to persist the assignment at dispatch time.

**Files**: `server/harness/database/harness-db.ts` (alter `harness_sessions`), `mcp-server/harness_tools.py` (`submit_completion` validation), `server/harness/routes/harness.ts` (report creation route).

#### 1c. Partial Completion Event

**Problem**: When a Generator completes its assigned subset, the FL is not "complete" but the Generator's work is done. No event distinguishes this from full FL completion.

**Fix**: New event type `partial_completion_submitted`. Recorded when:

- Generator calls `report_gen` with `assigned_items` scope
- FL still has other pending/in_progress items from other Generators

Planner receives callback with explicit metadata: `{ completedItems: [...], remainingItems: [...] }`. Planner can then decide whether to wait for other Generators or launch Evaluator on completed subset.

**Files**: `shared/types/harness.ts` (add event type), `mcp-server/harness_tools.py` (`submit_completion`), `server/harness/routes/harness.ts` (event recording).

---

### 2. Timeout Tuning + Planner Watchdog

#### 2a. Timeout Increase

**Problem**: 30min hard timeout kills generators that are actively working. Forensic analysis: all 32 timed-out generators were mid-task when killed, not stuck or idle.

**Fix**: Update defaults in `server/harness/watchdog.ts`:

```typescript
const DEFAULT_GENERATOR_TIMEOUT_MS = 2_700_000; // 45 minutes (was 30)
const DEFAULT_EVALUATOR_TIMEOUT_MS = 1_200_000; // 20 minutes (was 15)
```

**Rationale**: Successful generators complete in <30min. 45min gives 50% buffer without masking genuine stuck sessions. If 45min isn't enough, the task is too large — timeout should surface this, not hide it.

Env var overrides remain: `HARNESS_GENERATOR_TIMEOUT_MS`, `HARNESS_EVALUATOR_TIMEOUT_MS`.

**Files**: `server/harness/watchdog.ts` (lines 10-12).

#### 2b. Planner Completion Watchdog

**Problem**: 24 FLs (23%) stuck at `completion_submitted` — Generator done, Evaluator never launched. Planner session timed out or lost callback.

**Fix**: Add a new watchdog check in `HarnessWatchdog.check()`:

1. Query `harness_events` for `completion_submitted` events without a subsequent `evaluator_started` event within 5 minutes
2. For stale handoffs:
   - Record `evaluator_handoff_stale` event (new event type)
   - Attempt `send_msg` to Planner session with structured notification
   - If Planner session is inactive/timed_out: record `planner_orphaned` event (new event type)

**Does NOT auto-start Evaluator** — that requires Planner intent. This watchdog is diagnostic, not corrective. Automated recovery can be added later based on data from these events.

**Files**: `server/harness/watchdog.ts` (new `checkStaleHandoffs` method), `shared/types/harness.ts` (new event types).

#### 2c. Cascading Timeout Notification

**Problem**: When Generator times out, the current watchdog only records an event. Planner doesn't know which items were completed before timeout and may blindly re-dispatch the same scope.

**Fix**: When watchdog marks a Generator as `timed_out`:

1. Query `feature_items` for items the Generator completed (status='completed', locked_by=generator_session_id)
2. Send structured notification to Planner via `send_msg`:
   ```json
   {
     "type": "generator_timeout",
     "sessionId": "...",
     "completedItems": ["item-1", "item-3"],
     "incompleteItems": ["item-2", "item-4"],
     "recommendation": "Re-dispatch with only incomplete items"
   }
   ```
3. Unlock all items still in `in_progress` status and locked by the timed-out Generator (items already `completed` keep their status)

**Files**: `server/harness/watchdog.ts` (extend timeout handler), `server/harness/database/harness-db.ts` (new `unlockBySession` method).

---

### 3. PGE Metrics & Observability

#### 3a. `harness_metrics` Table

**Problem**: No structured per-session execution metrics. Can't analyze context compression, completion rates by scope, or time distribution.

**Schema**:

```sql
CREATE TABLE IF NOT EXISTS harness_metrics (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  feature_list_id TEXT,
  role TEXT NOT NULL,             -- generator | evaluator | validator
  items_assigned INTEGER DEFAULT 0,
  items_completed INTEGER DEFAULT 0,
  duration_ms INTEGER,            -- actual execution time
  timed_out INTEGER DEFAULT 0,    -- boolean: 1 if session timed out
  context_compressed INTEGER DEFAULT 0, -- boolean: 1 if compression detected
  message_count INTEGER DEFAULT 0,
  tool_call_count INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
);
```

**Collection points**:

- On `report_gen` / `report_eval` / `report_validation`: write metrics from the session's execution data
- On watchdog timeout: write partial metrics with `timed_out=1`
- `context_compressed`: detect from session transcript (SDK emits system message on compression). If not detectable, use `message_count > 200` as proxy (based on forensic data showing compression typically occurs around 150-200 messages)

**Files**: `server/harness/database/harness-db.ts` (new table + CRUD), `mcp-server/harness_tools.py` (collection in `submit_completion`, `submit_evaluation`), `server/harness/watchdog.ts` (collection on timeout).

#### 3b. Evaluator Structured Issues Enforcement

**Problem**: 97 evaluation reports, only 3 have structured issue data. All feedback in free-text `summary`. Blocks automated analysis.

**Fix**: Update evaluator template (`server/harness/roles/evaluator.md`) and `report_eval` validation:

Required `issues` array format:

```json
{
  "issues": [
    {
      "severity": "high | medium | low",
      "category": "protocol_violation | implementation_bug | integration_gap | design_mismatch | security | performance | code_quality",
      "file": "path/to/file.ts",
      "line": 42,
      "description": "What's wrong",
      "suggestion": "How to fix"
    }
  ]
}
```

Validation in `submit_evaluation`:

- `issues` field must be present (can be `[]` for clean approvals)
- Each issue must have `severity` and `category` at minimum
- `file` and `line` are recommended but not required (some issues are architectural)
- Return 400 with clear error message if format is wrong

Backward compatibility: existing reports are not affected (read path remains tolerant).

**Files**: `server/harness/roles/evaluator.md`, `mcp-server/harness_tools.py` (`submit_evaluation` validation), `shared/types/harness.ts` (type definitions).

#### 3c. `pge_analytics` MCP Tool

**Problem**: No cross-FL aggregation capability. Each FL is an island; 104+ FLs never analyzed together.

**Tool signature**:

```python
pge_analytics(
    project_path: str = None,
    date_from: str = None,       # ISO date
    date_to: str = None,
    group_by: str = 'session'    # session | day | week
)
```

**Returns** (structured JSON):

```json
{
  "scope": { "flCount": 104, "itemCount": 757, "dateRange": [...] },
  "completion": { "rate": 0.939 },
  "iterations": {
    "timeoutCount": 172,
    "rejectionCount": 53,
    "avgIterationsPerFL": 1.3,
    "firstPassApprovalRate": 0.585
  },
  "duration": {
    "avgCycleMs": 6162000,
    "p50CycleMs": 2400000,
    "generatorAvgMs": 2970000,
    "evaluatorAvgMs": 3780000,
    "byBucket": {...}
  },
  "issues": {
    "bySeverity": { "high": 10, "medium": 25, "low": 40 },
    "byCategory": { "implementation_bug": 30, "integration_gap": 15, ... },
    "topReasons": [...]
  }
}
```

Queries aggregate from `feature_lists`, `feature_items`, `harness_events`, `harness_reports`, and `harness_metrics` tables.

**Files**: `mcp-server/harness_tools.py` (new function), `server/harness/routes/harness.ts` (new route), `server/harness/database/harness-db.ts` (aggregate queries).

> _ratified during phase3 implementation (2026-05-29): adopted runtime-friendly enums; see commit 2f1367aa for rationale._

#### 3d. Timeout vs Rejection Distinction

**Problem**: `pge_summary` conflates timeout retries and evaluator rejections into a single `iterationCount`.

**Fix**: Add to `CycleSummary` type and `getFeatureListSummary` query:

```typescript
interface CycleSummary {
  // existing fields...
  timeoutCount: number; // session_timeout events
  rejectionCount: number; // iteration_requested events from evaluator require_fix
  trueIterationCount: number; // rejectionCount (actual eval-driven iterations)
}
```

Query counts `session_timeout` and `iteration_requested` events separately from `harness_events`.

**Files**: `shared/types/harness.ts`, `server/harness/database/harness-db.ts` (`getFeatureListSummary`), `mcp-server/harness_tools.py` (`get_pge_summary`).

---

### 4. Role Template Upgrades

#### 4a. Convention Injection Hook

**Problem**: Each new Generator session starts fresh and can't inherit codebase-specific conventions. Case C1: 3 independent generators all used `sql()` instead of ` sql` `` — same mistake 3 times.

**Fix**: In `new_generator` (harness_tools.py), when building the initial_message, extract conventions from FL brief:

1. Read FL's `brief` field
2. Look for a section starting with `## Conventions` (or `## 代码惯例`)
3. If found, inject as a dedicated tag:

```
<codebase-conventions>
- Use tagged template literals for SQL: sql`SELECT ...` NOT sql("SELECT ...", [...])
- Error handlers must re-throw after logging
- All API routes go through the central router in routes/index.ts
</codebase-conventions>
```

This is opt-in — Planners that include conventions in the FL brief get the benefit; those that don't see no change.

**Files**: `mcp-server/harness_tools.py` (`create_generator` injection logic).

#### 4b. Generator Pre-Submit Quality Check

**Problem**: Most common `require_fix` reasons include TypeScript check failures and lint errors — things the Generator should catch before submitting.

**Fix**: Add to `generator.md` template:

> Before calling `report_gen`, you MUST run the project's quality check command. Check `<validation-criteria>` for automated criteria and run them. If no criteria specified, run `npm run check` (or the project's equivalent). If checks fail, fix the issues before submitting. Only submit after checks pass.

Also update `selfEvaluation` in the completion report payload to be more meaningful:

- Each field (`eslint`, `typecheck`, `test`) must include actual command output or "not_applicable"
- `report_gen` does NOT validate this (trusting the Generator), but Evaluator can cross-reference

**Files**: `server/harness/roles/generator.md`.

#### 4c. Evaluator Calibration Rules

**Problem**: Case D1 showed 3 parallel evaluators with wildly different depth. One found plaintext credentials and prompt injection; two missed them. Majority-vote would suppress correct findings.

**Fix**: Add explicit calibration to `evaluator.md`:

> **Blocking thresholds** (must result in `recommendation: require_fix`):
>
> - Any `security` category issue (regardless of severity)
> - Any `high` severity issue
> - 3 or more `medium` severity issues
> - Any failed automated criterion from `<validation-criteria>`
>
> **Non-blocking** (approve with notes):
>
> - Only `low` severity issues
> - 1-2 `medium` issues that are code quality suggestions

> **Parallel evaluator behavior**: If you are one of multiple evaluators, your judgment is independent. A `require_fix` from ANY evaluator triggers iteration — majority approval does NOT override a blocking finding.

**Files**: `server/harness/roles/evaluator.md`.

#### 4d. Compression-Aware Evaluator Review

**Problem**: After context compression, Generator may lose design decisions from earlier items, causing inconsistencies between early and late work.

**Fix**: When `new_evaluator` is dispatched, check `harness_metrics` for the Generator's session:

If `context_compressed = 1`, inject warning:

```
<compression-warning>
The Generator session experienced context compression during execution.
Pay extra attention to:
1. Consistency between early-completed and late-completed items
2. Whether design decisions from early items are reflected in later items
3. Naming consistency, import patterns, and error handling across all items
4. Missing integration between items that should reference each other
</compression-warning>
```

**Graceful degradation**: If `harness_metrics` is not yet populated (Phase 2 not deployed), or if `context_compressed` is unknown, skip the injection. No error, no warning.

**Files**: `mcp-server/harness_tools.py` (`create_evaluator`), `server/harness/database/harness-db.ts` (metrics query).

---

### 5. Harness UX — Feature List Detail Enhancements

#### Current State

The FL detail page (`src/components/FloatingHarness.tsx`) renders 5 tabs (Features, Dependencies, Reports, Timeline, Sessions) but many backend data fields are not surfaced:

| Field                            | Available in API | Rendered in UI |
| -------------------------------- | :--------------: | :------------: |
| `FeatureItem.acceptanceCriteria` |       Yes        |       No       |
| `FeatureItem.description`        |       Yes        |       No       |
| `FeatureItem.brief`              |       Yes        |       No       |
| `FeatureItem.scopeFiles`         |       Yes        |       No       |
| `FeatureItem.assignedSessionId`  |       Yes        |       No       |
| `FeatureList.validationCriteria` |       Yes        |       No       |
| `FeatureList.brief`              |       Yes        |       No       |
| `CycleSummary.timeoutCount`      |     Phase 2      |       No       |
| `CycleSummary.rejectionCount`    |     Phase 2      |       No       |
| `EvaluatorIssue` structured data |     Phase 2      |       No       |
| `harness_metrics` execution data |     Phase 2      |       No       |

`FeatureItemRow` (lines 122-143) renders only name, status badge, notes, and timestamp in a flat row. No expand/detail capability exists.

#### 5a. Feature Item Expandable Detail

**Problem**: Users cannot see item-level acceptance criteria, description, scope files, or assigned session without inspecting the API.

**Fix**: Make `FeatureItemRow` expandable. Clicking an item row toggles a detail panel below it showing:

- **Acceptance Criteria**: Rendered as a checklist (each criterion as a row)
- **Description**: Full text, markdown-rendered
- **Scope Files**: List of file paths (clickable if possible)
- **Assigned Session**: Link to the session in the Sessions tab
- **Brief**: Collapsed by default, expandable

The expanded state is per-item, toggle on click. Use a chevron icon to indicate expandability.

**Files**: `src/components/FloatingHarness.tsx` (FeatureItemRow → expandable).

#### 5b. FL-Level Metadata Display

**Problem**: FL brief, validation criteria, and budget class are invisible. Users can't see the project conventions or quality gates.

**Fix**: Add a metadata section at the top of the Features tab (or as a new "Overview" sub-tab):

- **Brief**: Rendered as markdown (often contains conventions, architecture notes)
- **Validation Criteria**: Listed as checkboxes with type badge (automated/behavioral)
- **Scope Files**: Listed with file icons
- **Budget Class / Max Iterations**: Shown as badges

This section appears above the feature items list, collapsed by default with a "Show Details" toggle.

**Files**: `src/components/FloatingHarness.tsx` (FeaturesTab header section).

#### 5c. Structured Evaluator Issues Display

**Problem**: Phase 2 enforces structured `issues` in evaluation reports (severity + category + file + line + description + suggestion). The current `EvaluationReportSection` renders issues as a simple list without visual severity/category grouping.

**Fix**: Upgrade `EvaluationReportSection` (lines 391-502):

- Group issues by severity (high → medium → low) with color-coded headers (red/yellow/blue)
- Show category as a badge on each issue
- File + line as a clickable link (or monospace display)
- Description + suggestion in a two-row layout
- Summary counts: "3 high, 5 medium, 2 low" at the top

**Files**: `src/components/FloatingHarness.tsx` (EvaluationReportSection).

#### 5d. Timeout vs Rejection in Cycle Summary

**Problem**: Phase 2 adds `timeoutCount`, `rejectionCount`, `trueIterationCount` to `CycleSummary`. The current `PGECycleSummaryCard` only shows `iterationCount` as a single number.

**Fix**: Update `PGECycleSummaryCard` (lines 217-254) to display:

- **Iterations**: `trueIterationCount` (evaluator-driven)
- **Timeouts**: `timeoutCount` with warning icon
- **Rejections**: `rejectionCount` (from evaluator `require_fix`)
- Visual breakdown: small bar chart or stacked badges showing the composition

Graceful degradation: if `timeoutCount`/`rejectionCount` are undefined (Phase 1 only), fall back to showing `iterationCount` as before.

**Files**: `src/components/FloatingHarness.tsx` (PGECycleSummaryCard).

#### 5e. Harness Metrics Dashboard (Optional, Phase 3)

**Problem**: `harness_metrics` table provides per-session execution data (duration, message count, tool calls, compression, timeout). No visualization exists.

**Fix**: Add a "Metrics" sub-section to the Sessions tab or a new tab:

- Per-session cards: duration, message count, tool call count, compression indicator, timeout indicator
- Aggregate stats across all sessions in the FL: total duration, average messages per session, compression rate

Deferred to Phase 3 as it depends on metrics collection being stable.

**Files**: `src/components/FloatingHarness.tsx` (new MetricsSection), `src/hooks/useHarnessData.ts` (new metrics fetch).

---

## Implementation Phases

### Phase 1: Core Reliability

**Scope**: 1a, 1b, 1c, 2a, 2c  
**Dependencies**: None  
**Changes**: `harness-db.ts`, `harness_tools.py`, `watchdog.ts`, `harness.ts` (types)  
**Validation**:

- Create multi-Generator FL with 6 items, dispatch 2 Generators with 3 items each
- Verify: no lock conflicts, both `report_gen` succeed, partial completion events recorded
- Verify: Generator timeout at 45min (not 30min)
- Verify: Planner receives timeout notification with completed/incomplete item lists

### Phase 2: Observability + Harness UX (Part 1)

**Scope**: 3a, 3b, 3d, 2b, 5a, 5b  
**Dependencies**: Phase 1 (metrics collection relies on fixed completion flow)  
**Changes**: `harness-db.ts` (new table), `harness_tools.py` (collection + validation), `watchdog.ts` (stale handoff check), `evaluator.md`, `harness.ts` (types), `FloatingHarness.tsx` (expandable items + FL metadata)  
**Validation**:

- Create FL, run Generator, verify `harness_metrics` row written
- Run Evaluator, verify structured `issues` array in report
- Check `pge_summary` returns `timeoutCount` and `rejectionCount` separately
- Create stale handoff scenario, verify `evaluator_handoff_stale` event recorded
- Verify: clicking a feature item row expands to show acceptance criteria, description, scope files
- Verify: FL-level brief and validation criteria visible in Features tab header

### Phase 3: Intelligence + Harness UX (Part 2)

**Scope**: 3c, 4a, 4b, 4c, 4d, 5c, 5d, 5e  
**Dependencies**: Phase 2 (analytics needs metrics; compression warning needs metrics; UX needs structured issues data)  
**Changes**: `harness_tools.py` (pge_analytics + convention injection + compression warning), `generator.md`, `evaluator.md`, `harness-db.ts` (aggregate queries), `harness.ts` (routes), `FloatingHarness.tsx` (structured issues display + cycle summary breakdown + metrics dashboard)  
**Validation**:

- Run `pge_analytics` against historical data, verify aggregation output
- Create FL with `## Conventions` in brief, dispatch Generator, verify `<codebase-conventions>` tag in initial_message
- Verify Generator template includes pre-submit check instruction
- Verify Evaluator template includes calibration rules
- Create scenario with `context_compressed=1` in metrics, dispatch Evaluator, verify `<compression-warning>` injected
- Verify: evaluation report renders issues grouped by severity with color-coded badges
- Verify: cycle summary shows timeout/rejection breakdown instead of single iteration count
- Verify: metrics dashboard shows per-session execution data (if implemented)

---

## Files Changed (Summary)

| File                                    | Changes                                                                                                                                                                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/harness/database/harness-db.ts` | New `harness_metrics` table, `transferItemLocks`, `unlockBySession` methods, `assigned_items` column on `harness_sessions`, aggregate queries for analytics                                                                                   |
| `mcp-server/harness_tools.py`           | Lock transfer in `create_generator`, scoped validation in `submit_completion`, metrics collection, structured issues validation in `submit_evaluation`, `pge_analytics` tool, convention injection, compression warning in `create_evaluator` |
| `server/harness/watchdog.ts`            | Timeout defaults (45/20min), cascading timeout notification, stale handoff watchdog, metrics collection on timeout                                                                                                                            |
| `server/harness/routes/harness.ts`      | New analytics route, updated report creation with event recording                                                                                                                                                                             |
| `server/harness/roles/generator.md`     | Pre-submit quality check instruction                                                                                                                                                                                                          |
| `server/harness/roles/evaluator.md`     | Structured issues format, calibration rules, compression-aware review                                                                                                                                                                         |
| `shared/types/harness.ts`               | New event types, `CycleSummary` extensions, metrics types, issue taxonomy types                                                                                                                                                               |
| `src/components/FloatingHarness.tsx`    | Expandable feature item rows (5a), FL-level metadata display (5b), structured issues rendering (5c), cycle summary breakdown (5d), metrics dashboard (5e)                                                                                     |
| `src/hooks/useHarnessData.ts`           | Metrics data fetch for harness_metrics (5e)                                                                                                                                                                                                   |

## Success Criteria

After all 3 phases:

1. **Lock conflicts eliminated**: Multi-Generator FLs complete without 409 errors
2. **Timeout waste reduced by 50%+**: Fewer generator retries due to longer timeout + better scoping feedback
3. **Stale handoffs detected**: No more silent stuck-at-completion FLs
4. **Structured evaluator data**: 100% of new evaluations have typed issues
5. **Timeout/rejection distinguished**: `pge_summary` shows clear separation
6. **Cross-FL analytics available**: `pge_analytics` produces meaningful aggregation
7. **Convention injection works**: Generators respect codebase-specific patterns when provided
8. **Security issues always block**: Evaluator calibration prevents security misses from being approved
9. **Item details visible**: Users can expand any feature item to see acceptance criteria, description, and scope files
10. **FL metadata visible**: Brief, validation criteria, and scope files displayed at FL level
11. **Evaluation issues actionable**: Structured issues rendered with severity grouping and category badges
12. **Cross-FL analytics available**: `pge_analytics` produces meaningful aggregation
13. **Convention injection works**: Generators respect codebase-specific patterns when provided
14. **Security issues always block**: Evaluator calibration prevents security misses from being approved
