# Validation Contracts & Auto-heal Loop

## Summary

Enhance the PGE (Plan/Generate/Evaluate) harness with two interconnected capabilities:

1. **Validation Contracts** — First-class acceptance criteria at FL-level and Item-level, checked by Evaluator with system-level coverage enforcement
2. **Auto-heal Loop** — Planner-driven automatic iteration when Evaluator returns `require_fix`, with system-level safety valve on max iterations

Also includes **Structured Handoffs** for Generator completion reports and **enhanced system callbacks** with iteration context.

## Motivation

Inspired by [The Multi-Agent Architecture That Actually Ships — Luke Alvoeiro, Factory](https://www.youtube.com/watch?v=ow1we5PzK-o):

- Current PGE is single-loop: Generate -> Evaluate -> human decides next step
- No independent correctness criteria — Evaluator judges subjectively
- "Validation never succeeds on the first go" — iteration is the norm, not the exception
- Current handoff between agents is unstructured, losing context across iterations

## Design Decisions

| Decision             | Choice                                                            | Rationale                                                                                 |
| -------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Auto-heal autonomy   | Fully automatic                                                   | Planner auto-scopes fix and re-dispatches without human intervention                      |
| Orchestration driver | Planner prompt-driven                                             | Prompt-driven = flexible, improves with model upgrades; system provides safety valve only |
| Max iterations       | Configurable, default 3                                           | Balance between thoroughness and token cost                                               |
| Criteria integration | Dual-layer: Evaluator prompt + system validation                  | Prompt guides thorough checking; system enforces coverage completeness                    |
| Callback strategy    | Dual-channel: system callback (primary) + agent send_msg (backup) | System callback carries structured context; agent send_msg provides reliability fallback  |

---

## 1. Validation Contract Data Model

### 1.1 FL-Level Criteria

`feature_lists` table — new columns:

```sql
validation_criteria TEXT DEFAULT NULL  -- JSON array of criterion objects
max_iterations INTEGER DEFAULT 3       -- auto-heal loop cap
```

`validation_criteria` JSON format:

```json
[
  { "id": "vc-1", "description": "npm run check passes", "type": "automated" },
  {
    "id": "vc-2",
    "description": "All API endpoints return correct HTTP status codes",
    "type": "behavioral"
  }
]
```

`type` values:

- `automated` — verifiable by running a command (lint, typecheck, test)
- `behavioral` — requires code review or functional testing

### 1.2 Item-Level Criteria

Reuse existing `acceptance_criteria` column on `feature_items` table (TEXT, currently unused). Store as JSON array:

```json
[
  { "id": "ac-1", "description": "Click button shows confirmation dialog" },
  { "id": "ac-2", "description": "Cancel does not trigger delete API call" }
]
```

Item-level criteria do not have a `type` field — Evaluator determines verification method.

### 1.3 MCP Interface Changes

#### `fl_create` — extended parameters

```python
fl_create(
  name, features, ...,
  validation_criteria: Optional[list[dict]] = None,  # FL-level criteria
  max_iterations: Optional[int] = 3                   # loop cap
)
```

Each item in `features` array gains optional field:

```python
{ "name": "...", "description": "...", "acceptance_criteria": [{"id": "ac-1", "description": "..."}] }
```

#### `fl_add_criteria` — new MCP tool

```python
fl_add_criteria(
  feature_list_id: str,
  criteria: list[dict],         # criteria to append
  feature_id: Optional[str]     # omit = FL-level, provide = Item-level
)
```

Allows Planner to add criteria after FL creation (e.g., discovered during planning conversation).

---

## 2. Evaluator Enhancement — Criteria-Driven Review

### 2.1 Context Injection

When `new_evaluator` creates a session, system extracts all criteria from FL and injects into `initial_message`:

```xml
<validation-contract>
## FL-Level Criteria
- [vc-1] npm run check passes (automated)
- [vc-2] All API endpoints return correct HTTP status codes (behavioral)

## Item-Level Criteria
### fl-abc123-1: User delete feature
- [ac-1] Click button shows confirmation dialog
- [ac-2] Cancel does not trigger delete API call

### fl-abc123-2: User list pagination
- [ac-3] Each page displays 20 records
</validation-contract>
```

### 2.2 Evaluator Prompt Changes

Add **Phase 0: Validation Contract Check** in `evaluator.md` (before existing Phase 1):

- Check each criterion in `<validation-contract>` one by one
- `automated` type: execute corresponding command, record pass/fail
- `behavioral` type: verify through code review + functional testing
- Every criterion MUST have an explicit pass/fail verdict — no skipping

### 2.3 report_eval Payload Extension

New types:

```typescript
interface CriterionResult {
  criterionId: string; // "vc-1" or "ac-1"
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string; // why pass/fail
  featureId?: string; // for item-level criteria
}
```

`EvaluationPayload` gains:

```typescript
interface EvaluationPayload {
  // ...existing fields unchanged
  criteriaResults: CriterionResult[]; // NEW
}
```

### 2.4 System-Level Coverage Validation

In `report_eval` HTTP handler, before saving the report:

1. Collect all criteria IDs from FL + all items
2. Compare against `criteriaResults` IDs in payload
3. If coverage < 100% → return 400, require Evaluator to complete missing checks
4. If any criterion verdict=fail but recommendation=approve → return 400

This runs **only when FL has criteria**. FLs without criteria skip this validation entirely (backward compatible).

---

## 3. Auto-heal Loop

### 3.1 System Callback Enhancement

When Evaluator submits `report_eval`, `_callback_planner` message is enhanced to include structured iteration context:

```xml
<pge-iteration-context>
  <iteration current="1" max="3" />
  <recommendation>require_fix</recommendation>
  <failed-criteria>
    <criterion id="vc-1">npm run check passes — FAIL: 3 typecheck errors</criterion>
    <criterion id="ac-2">Cancel does not trigger delete — FAIL: cancel still calls API</criterion>
  </failed-criteria>
  <evaluator-issues count="2" high="1" medium="1" />
  <evaluator-session-id>app-eval-xxx</evaluator-session-id>
  <generator-session-id>app-gen-xxx</generator-session-id>
</pge-iteration-context>

<auto-heal-instruction>
Evaluation returned require_fix (iteration 1/3).
You MUST:
1. Read the failed criteria and evaluator issues above
2. Scope a fix task targeting ONLY the failed items
3. Call new_generator with the fix task and the same feature_list_id
4. After Generator completes, call new_evaluator to re-evaluate
Do NOT modify the feature list or criteria. Do NOT skip re-evaluation.
If iteration reaches max (3), report to the user for human review instead.
</auto-heal-instruction>
```

When recommendation=approve:

```xml
<pge-iteration-context>
  <iteration current="1" max="3" />
  <recommendation>approve</recommendation>
  <all-criteria-passed>true</all-criteria-passed>
</pge-iteration-context>
```

No `<auto-heal-instruction>` — Planner decides how to proceed (e.g., merge, report to user).

The iteration count is calculated from `evaluation_submitted` events in `harness_events` for the given FL — no new database column needed.

### 3.2 Agent send_msg (Backup Channel)

Generator/Evaluator role templates retain their `send_msg` callback step, but simplified:

- Generator: `"Generator done. Report: rpt-xxx"`
- Evaluator: `"Evaluator done. Recommendation: {recommendation}. Report: rpt-xxx"`

This serves as reliability backup when system callback fails to reach Planner.

### 3.3 Safety Valve

In `new_generator` creation flow (MCP action), before creating the session:

```python
evaluation_count = count_events(feature_list_id, event_type='evaluation_submitted')
max_iterations = fl.max_iterations or 3
if evaluation_count >= max_iterations:
    return error(
        f"Max iterations ({max_iterations}) reached for FL {feature_list_id}. "
        "Cannot create new Generator. Escalate to human review."
    )
```

This prevents Planner from creating infinite loops regardless of prompt compliance.

### 3.4 New Event Types

- `auto_heal_triggered` — recorded when a new Generator is created for a FL that already has evaluation reports (i.e., fix iteration)
- `max_iterations_reached` — recorded when safety valve blocks Generator creation

---

## 4. Structured Handoff

### 4.1 CompletionPayload Extension

```typescript
interface HandoffReport {
  completedWork: string[]; // what was completed (by feature item)
  undoneWork: string[]; // what was not completed (with reasons)
  commandsRun: CommandRecord[]; // key commands executed
  discoveredIssues: string[]; // unexpected issues found during implementation
}

interface CommandRecord {
  command: string; // "npm run check"
  exitCode: number; // 0
  summary: string; // "3 warnings, 0 errors"
}

interface CompletionPayload {
  // ...existing fields unchanged
  handoff: HandoffReport; // NEW — required
}
```

### 4.2 Generator Role Template Changes

In `generator.md`, step 5 (`report_gen`) payload example gains `handoff` field. New rule:

> **`handoff` is required** — `commandsRun` must include at least the verification command records. `discoveredIssues` can be `[]` if none.

### 4.3 Fix Context Injection

When creating a Generator for a fix iteration (auto-heal), `new_generator` includes previous Generator's handoff summary + Evaluator issues in the initial message:

```xml
<fix-context>
  <previous-handoff>
    <completed-work>["fl-xxx-1: user delete feature", "fl-xxx-2: user list pagination"]</completed-work>
    <discovered-issues>["Pagination component has race condition with concurrent filter changes"]</discovered-issues>
    <commands-run>[{"command": "npm run check", "exitCode": 1, "summary": "2 typecheck errors in UserList.tsx"}]</commands-run>
  </previous-handoff>
  <evaluator-issues>
    <issue severity="high" file="src/components/UserList.tsx" line="42">Missing null check on user.email causes runtime crash</issue>
    <issue severity="medium" file="src/api/users.ts" line="15">DELETE endpoint returns 200 instead of 204</issue>
  </evaluator-issues>
</fix-context>
```

This is assembled by the `new_generator` MCP action. Detection logic: query `harness_reports` for reports with `feature_list_id = fl-xxx` and `type = 'evaluation'`. If any exist, this is a fix iteration — fetch the latest evaluation report's `payload.criteriaResults` (failed items) and `payload.phase2.issues`, plus the latest completion report's `payload.handoff`, and inject as `<fix-context>`. If none exist, this is the first Generator — no fix context injected.

---

## 5. Backward Compatibility

| Aspect                                  | Behavior                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Existing FLs without criteria           | `validation_criteria` = null, `max_iterations` = 3. Evaluator skips Phase 0, system skips coverage validation. Fully backward compatible |
| Existing FLs with partial item criteria | Evaluator checks criteria only for items that have them                                                                                  |
| Existing report payloads                | `criteriaResults` and `handoff` are new optional fields. Old reports remain readable                                                     |
| Existing callback messages              | System callback content is enhanced, same transport. Agent send_msg retained                                                             |
| Existing Evaluator behavior             | Without criteria: identical to current. With criteria: Phase 0 added before Phase 1                                                      |
| FLs created via old Planner prompts     | Work unchanged — criteria features are additive                                                                                          |

## 6. Out of Scope

- **Mission Control UI** — progress visualization, budget burn-through dashboard (separate feature)
- **User Testing Validator** — computer-use QA behavioral testing (depends on agent-browser maturity)
- **Broadcast pattern** — shared mission state (structured handoff covers most needs)
- **Serial execution discipline** — worktree isolation already prevents conflicts
- **Criteria auto-generation** — system suggesting criteria based on task description (future enhancement)
