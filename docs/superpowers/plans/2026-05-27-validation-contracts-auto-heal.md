# Validation Contracts & Auto-heal Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add validation contracts (FL-level + Item-level criteria), auto-heal loop (Planner-driven iteration with system safety valve), structured handoffs, and enhanced system callbacks to the PGE harness.

**Architecture:** Criteria become first-class data in FeatureList/FeatureItem. Evaluator gets a new Phase 0 to check criteria with system-level coverage enforcement. On `require_fix`, enhanced system callback pushes iteration context + auto-heal instructions to Planner. Safety valve in `new_generator` prevents infinite loops. Structured handoff in Generator completion reports preserves context across iterations.

**Tech Stack:** TypeScript (shared types + server), Python (MCP tools), SQLite (schema), Markdown (role templates)

**Spec:** `docs/superpowers/specs/2026-05-27-validation-contracts-auto-heal-design.md`

---

## File Structure

### Files to Modify

| File                                    | Changes                                                                                                                                                                                        |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/database/init.sql`              | Add `validation_criteria`, `max_iterations` columns to `feature_lists`                                                                                                                         |
| `shared/types/harness.ts`               | Add `CriterionResult`, `HandoffReport`, `CommandRecord` types; extend `FeatureList`, `CompletionPayload`, `EvaluationPayload`, `HarnessEventType`                                              |
| `server/harness/database/harness-db.ts` | Extend `createFeatureList` to persist criteria; add `addCriteria` method; extend `createReport` validation                                                                                     |
| `server/harness/routes/harness.ts`      | Add criteria coverage validation in POST `/harness/reports`; add POST `/harness/feature-lists/:id/criteria` route                                                                              |
| `mcp-server/harness_tools.py`           | Extend `fl_create`; add `fl_add_criteria` tool; extend `submit_completion`/`submit_evaluation`; enhance `_callback_planner`; add safety valve to `create_generator`; add fix context injection |
| `server/harness/roles/generator.md`     | Add `handoff` field to report_gen example; simplify send_msg                                                                                                                                   |
| `server/harness/roles/evaluator.md`     | Add Phase 0: Validation Contract Check; add `criteriaResults` to report_eval; simplify send_msg                                                                                                |

### Task Dependency Graph

```
Task 1 (DB Schema) ─┬─> Task 3 (Harness DB) ──> Task 4 (MCP fl_create + fl_add_criteria)
Task 2 (TS Types)  ─┘                      ──> Task 5 (Evaluator injection)
                                            ──> Task 6 (Evaluator template)
                                            ──> Task 7 (Coverage validation)
                                            ──> Task 8 (Structured handoff + Generator template)
                                            ──> Task 9 (Callback enhancement)
                                            ──> Task 10 (Safety valve)
                                            ──> Task 11 (Fix context injection)
```

Tasks 5-11 depend on Tasks 1-4 but are independent of each other (can be parallelized).

---

## Task 1: Database Schema — Add Validation Criteria Columns

**Files:**

- Modify: `server/database/init.sql:328-339` (feature_lists table)

- [ ] **Step 1: Add columns to feature_lists table**

In `server/database/init.sql`, add two columns to the `feature_lists` CREATE TABLE statement, before the `deleted_at` line:

```sql
  validation_criteria TEXT DEFAULT NULL,
  max_iterations INTEGER DEFAULT 3,
```

The `acceptance_criteria` column already exists on `feature_items` (line 349) — no change needed there.

- [ ] **Step 2: Verify schema loads correctly**

Run: `npm run dev:stop && npm run dev:start`

The dev server recreates the database from init.sql on startup (if needed). Verify no SQL errors in startup logs.

- [ ] **Step 3: Commit**

```bash
git add server/database/init.sql
git commit -m "feat(harness): add validation_criteria and max_iterations columns to feature_lists"
```

---

## Task 2: TypeScript Types — Extend Harness Type Definitions

**Files:**

- Modify: `shared/types/harness.ts:7-137`

- [ ] **Step 1: Add CriterionResult, HandoffReport, CommandRecord interfaces**

In `shared/types/harness.ts`, add after the existing `EvaluatorIssue` interface (around line 124):

```typescript
// --- Validation Contract types ---

export interface Criterion {
  id: string;
  description: string;
  type?: 'automated' | 'behavioral'; // FL-level only; item-level omits type
}

export interface CriterionResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  featureId?: string; // for item-level criteria
}

// --- Structured Handoff types ---

export interface CommandRecord {
  command: string;
  exitCode: number;
  summary: string;
}

export interface HandoffReport {
  completedWork: string[];
  undoneWork: string[];
  commandsRun: CommandRecord[];
  discoveredIssues: string[];
}
```

- [ ] **Step 2: Extend FeatureList interface**

In the `FeatureList` interface (lines 26-37), add after `scopeFiles`:

```typescript
  validationCriteria?: Criterion[];
  maxIterations?: number;
```

- [ ] **Step 3: Extend CompletionPayload interface**

In the `CompletionPayload` interface (lines 66-77), add after `knownIssues`:

```typescript
  handoff?: HandoffReport;
```

- [ ] **Step 4: Extend EvaluationPayload interface**

In the `EvaluationPayload` interface (lines 79-99), add after `summary`:

```typescript
  criteriaResults?: CriterionResult[];
```

- [ ] **Step 5: Extend HarnessEventType**

In the `HarnessEventType` union (lines 127-137), add:

```typescript
  | 'auto_heal_triggered'
  | 'max_iterations_reached';
```

- [ ] **Step 6: Run type check**

Run: `npx tsc --noEmit`

Expected: PASS (new types are additive, no existing code references them yet)

- [ ] **Step 7: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add validation contract, handoff, and criterion result types"
```

---

## Task 3: Harness DB — Persist and Read Criteria

**Files:**

- Modify: `server/harness/database/harness-db.ts:157-167` (FeatureListRow)
- Modify: `server/harness/database/harness-db.ts:377-394` (CreateFeatureListInput)
- Modify: `server/harness/database/harness-db.ts:404-534` (createFeatureList)
- Modify: `server/harness/database/harness-db.ts:536-568` (getFeatureList)

- [ ] **Step 1: Extend FeatureListRow interface**

In `server/harness/database/harness-db.ts`, add to `FeatureListRow` (line 157-167), before `created_at`:

```typescript
validation_criteria: string | null;
max_iterations: number;
```

- [ ] **Step 2: Extend CreateFeatureListInput interface**

In `CreateFeatureListInput` (line 377-394), add after `scopeFiles`:

```typescript
  validationCriteria?: Array<{ id: string; description: string; type?: string }> | null;
  maxIterations?: number;
```

And extend the `features` array item type to accept structured criteria:

```typescript
features: Array<{
  name: string;
  description?: string;
  acceptanceCriteria?: string | Array<{ id: string; description: string }>;
  brief?: string;
  scopeFiles?: string[];
  assignedSessionId?: string;
}>;
```

- [ ] **Step 3: Extend createFeatureList INSERT statement**

In `createFeatureList` (line 451-453), change the `insertList` prepared statement to include the new columns:

```typescript
const validationCriteriaJson = input.validationCriteria
  ? JSON.stringify(input.validationCriteria)
  : null;
const maxIterations = input.maxIterations ?? 3;

const insertList = db.prepare(
  'INSERT INTO feature_lists (id, session_id, project_path, name, description, brief, budget_class, scope_files, validation_criteria, max_iterations) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
```

And update `insertList.run(...)` (line 459-468) to pass the two new values at the end:

```typescript
insertList.run(
  id,
  sessionId,
  projectPath,
  name,
  description,
  brief,
  budgetClass,
  scopeFilesJson,
  validationCriteriaJson,
  maxIterations
);
```

- [ ] **Step 4: Handle acceptanceCriteria as JSON in item creation**

In the same `createFeatureList` method, when creating items (line 474-484), handle `acceptanceCriteria` being either a string or an array:

```typescript
const ac = f.acceptanceCriteria;
const acValue = Array.isArray(ac) ? JSON.stringify(ac) : ac || null;
insertItem.run(
  itemId,
  id,
  i + 1,
  f.name,
  f.description || null,
  acValue,
  f.brief || null,
  itemScopeFiles,
  f.assignedSessionId || null
);
```

Also update the item returned in the items array (line 485-502) so `acceptanceCriteria` matches:

```typescript
items.push({
  // ...existing fields
  acceptanceCriteria: ac || null,
  // ...rest
});
```

- [ ] **Step 5: Extend getFeatureList return mapping**

In `getFeatureList` (line 557-568), add the new fields to the return object after `scopeFiles`:

```typescript
      validationCriteria: listRow.validation_criteria
        ? JSON.parse(listRow.validation_criteria)
        : null,
      maxIterations: listRow.max_iterations ?? 3,
```

- [ ] **Step 6: Add addCriteria method**

Add a new method to `harnessDb` after `createFeatureList`:

```typescript
  addCriteria(
    featureListId: string,
    criteria: Array<{ id: string; description: string; type?: string }>,
    featureId?: string
  ): void {
    if (featureId) {
      // Item-level: append to feature_items.acceptance_criteria
      const row = db
        .prepare('SELECT acceptance_criteria FROM feature_items WHERE id = ? AND deleted_at IS NULL')
        .get(featureId) as { acceptance_criteria: string | null } | undefined;
      if (!row) throw new Error(`Feature item "${featureId}" not found`);
      const existing = row.acceptance_criteria ? JSON.parse(row.acceptance_criteria) : [];
      const merged = Array.isArray(existing) ? [...existing, ...criteria] : criteria;
      db.prepare('UPDATE feature_items SET acceptance_criteria = ? WHERE id = ?')
        .run(JSON.stringify(merged), featureId);
    } else {
      // FL-level: append to feature_lists.validation_criteria
      const row = db
        .prepare('SELECT validation_criteria FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
        .get(featureListId) as { validation_criteria: string | null } | undefined;
      if (!row) throw new Error(`Feature list "${featureListId}" not found`);
      const existing = row.validation_criteria ? JSON.parse(row.validation_criteria) : [];
      const merged = [...existing, ...criteria];
      db.prepare('UPDATE feature_lists SET validation_criteria = ? WHERE id = ?')
        .run(JSON.stringify(merged), featureListId);
    }
    log.info('criteria added', { featureListId, featureId, count: criteria.length });
  },
```

- [ ] **Step 7: Run type check**

Run: `npx tsc --noEmit`

Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): persist and read validation criteria in harness DB"
```

---

## Task 4: MCP Tools — fl_create Extension + fl_add_criteria

**Files:**

- Modify: `mcp-server/harness_tools.py:229-306` (create_feature_list)
- Modify: `mcp-server/harness_tools.py:1484-1505` (tool registration)

- [ ] **Step 1: Extend fl_create parameters**

In `mcp-server/harness_tools.py`, add two new parameters to `create_feature_list` (line 229-237):

```python
    async def create_feature_list(
        name: str,
        features: list[dict],
        session_id: Optional[str] = None,
        description: Optional[str] = None,
        brief: Optional[str] = None,
        scope_files: Optional[list[str]] = None,
        project_path: Optional[str] = None,
        validation_criteria: Optional[list[dict]] = None,
        max_iterations: Optional[int] = None,
    ) -> str:
```

Update the docstring `Args:` section to include:

```
            validation_criteria: Optional FL-level validation criteria. List of dicts with 'id', 'description', and optional 'type' ('automated'|'behavioral').
            max_iterations: Optional max auto-heal iterations. Default: 3.
```

- [ ] **Step 2: Pass criteria to HTTP body**

In the `body` dict construction (line 280-286), add:

```python
            if validation_criteria is not None:
                body["validationCriteria"] = validation_criteria
            if max_iterations is not None:
                body["maxIterations"] = max_iterations
```

- [ ] **Step 3: Handle item-level acceptance_criteria as structured data**

In the feature conversion loop (line 260-278), update the `acceptance_criteria` handling to support structured criteria (list of dicts):

```python
                ac = f.get("acceptance_criteria") or f.get("acceptanceCriteria")
                if ac:
                    cf["acceptanceCriteria"] = ac  # Pass through as-is (string or list)
```

- [ ] **Step 4: Extend FL creation HTTP route to accept new fields**

In `server/harness/routes/harness.ts`, update the POST `/harness/feature-lists` handler (line 39-90) to destructure and pass the new fields:

```typescript
const {
  id,
  sessionId,
  projectPath,
  name,
  description,
  brief,
  budgetClass,
  scopeFiles,
  features,
  validationCriteria,
  maxIterations,
} = req.body;
```

And pass them to `harnessDb.createFeatureList(...)`:

```typescript
const list = harnessDb.createFeatureList({
  id,
  sessionId,
  projectPath,
  name,
  description,
  brief,
  budgetClass,
  scopeFiles,
  features,
  validationCriteria,
  maxIterations,
});
```

- [ ] **Step 5: Add fl_add_criteria MCP tool**

In `mcp-server/harness_tools.py`, add a new async function before the `return` statement (line 1484):

```python
    async def add_criteria(
        feature_list_id: str,
        criteria: list[dict],
        feature_id: Optional[str] = None,
    ) -> str:
        """
        Add validation criteria to a feature list or feature item.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123').
            criteria: List of criteria dicts with 'id' and 'description' fields. FL-level criteria can also have 'type' ('automated'|'behavioral').
            feature_id: Optional. If provided, adds criteria to this specific feature item. If omitted, adds FL-level criteria.
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/criteria",
                    json={
                        "criteria": criteria,
                        "featureId": feature_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    level = f"item {feature_id}" if feature_id else "FL-level"
                    return f"Added {len(criteria)} criteria to {level} on {feature_list_id}."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 6: Add HTTP route for criteria**

In `server/harness/routes/harness.ts`, add a new route after the POST `/harness/feature-lists` route:

```typescript
// POST /harness/feature-lists/:id/criteria
router.post(
  '/harness/feature-lists/:id/criteria',
  localhostOnly,
  express.json(),
  (req: Request, res: Response) => {
    try {
      const { criteria, featureId } = req.body;
      if (!criteria || !Array.isArray(criteria)) {
        return res.status(400).json({ error: 'criteria[] is required' });
      }
      harnessDb.addCriteria(req.params.id, criteria, featureId);
      res.json({ success: true });
    } catch (error) {
      const msg = (error as Error).message;
      if (msg.includes('not found')) {
        return res.status(404).json({ error: msg });
      }
      log.error('add criteria error', { err: error });
      res.status(500).json({ error: msg });
    }
  }
);
```

- [ ] **Step 7: Register the new tool**

In the `return` dict (line 1484-1505), add:

```python
        "fl_add_criteria": add_criteria,
```

- [ ] **Step 8: Run type check and verify**

Run: `npx tsc --noEmit && cd mcp-server && python -c "import harness_tools; print('OK')"`

Expected: Both pass

- [ ] **Step 9: Commit**

```bash
git add server/harness/database/harness-db.ts server/harness/routes/harness.ts mcp-server/harness_tools.py
git commit -m "feat(harness): extend fl_create with criteria, add fl_add_criteria tool"
```

---

## Task 5: Evaluator — Criteria Injection into Session

**Files:**

- Modify: `mcp-server/harness_tools.py:1337-1421` (create_evaluator)

- [ ] **Step 1: Fetch criteria when creating Evaluator session**

In `create_evaluator` (line 1337), after the `validation_err` check (line 1362-1364), fetch the FL data including criteria:

```python
        # Fetch FL data for criteria injection
        criteria_block = ""
        try:
            async with httpx.AsyncClient() as client:
                fl_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if fl_resp.status_code == 200:
                    fl_data = fl_resp.json().get("data", {})
                    fl_criteria = fl_data.get("validationCriteria") or []
                    items = fl_data.get("items", [])

                    lines = []
                    if fl_criteria:
                        lines.append("## FL-Level Criteria")
                        for c in fl_criteria:
                            type_tag = f" ({c.get('type', 'behavioral')})" if c.get("type") else ""
                            lines.append(f"- [{c['id']}] {c['description']}{type_tag}")

                    item_criteria_found = False
                    for item in items:
                        ac = item.get("acceptanceCriteria")
                        if not ac:
                            continue
                        # Parse if string (legacy)
                        if isinstance(ac, str):
                            try:
                                ac = json.loads(ac)
                            except (json.JSONDecodeError, TypeError):
                                continue
                        if not isinstance(ac, list) or len(ac) == 0:
                            continue
                        if not item_criteria_found:
                            lines.append("\n## Item-Level Criteria")
                            item_criteria_found = True
                        lines.append(f"### {item['id']}: {item['name']}")
                        for c in ac:
                            if isinstance(c, dict):
                                lines.append(f"- [{c.get('id', '?')}] {c.get('description', '')}")
                            else:
                                lines.append(f"- {c}")

                    if lines:
                        criteria_block = "\n<validation-contract>\n" + "\n".join(lines) + "\n</validation-contract>\n"
        except Exception as e:
            log(f"Warning: failed to fetch criteria for evaluator: {e}")
```

- [ ] **Step 2: Inject criteria into initial_message**

Update the `initial_message` construction (line 1369-1374) to include criteria:

```python
        initial_message = (
            f"<role>evaluator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"<generator-session>{generator_session_id}</generator-session>\n"
            f"{criteria_block}\n"
            f"{resolved_task}"
        )
```

- [ ] **Step 3: Run type check**

Run: `cd mcp-server && python -c "import harness_tools; print('OK')"`

Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): inject validation contract into evaluator session"
```

---

## Task 6: Evaluator Role Template — Phase 0 + criteriaResults

**Files:**

- Modify: `server/harness/roles/evaluator.md`

- [ ] **Step 1: Add Phase 0 to evaluator.md**

In `server/harness/roles/evaluator.md`, insert a new section after "#### Step 0: 获取上下文" (line 29-33) and before "#### Phase 1" (line 35):

```markdown
#### Phase 0: Validation Contract 检查（如果存在）

如果初始消息中包含 `<validation-contract>` 标签：

1. 逐条检查每一个 criterion
2. `automated` 类型 — 执行对应命令（如 `npm run check`），记录 pass/fail 和实际输出
3. `behavioral` 类型 — 通过代码审查和功能测试判断，记录 pass/fail 和证据
4. **每条 criterion 必须有明确的 pass/fail 结论，不允许跳过**
5. 将结果记录到 `criteriaResults` 数组（见输出部分）

如果没有 `<validation-contract>` 标签，跳过此阶段（向后兼容）。
```

- [ ] **Step 2: Update output section with criteriaResults**

In the 输出 section (line 71-80), update the `report_eval` payload description to include `criteriaResults`:

Replace the existing 输出 section with:

````markdown
### 输出

调用 `report_eval()` 提交评审报告：

- `session_id` — 你自己的 session ID
- `related_session_id` — Generator 的 session ID
- `feature_list_id` — Planner 传入的 feature_list_id（必传）
- `recommendation`: `approve` | `require_fix` | `human_review`
- `payload`: 包含以下字段：
  - `phase1` / `phase2` / `phase3` — 各阶段详情（同原有格式）
  - `criteriaResults` — **如果有 validation contract 则必填**。数组，每个元素：
    ```json
    {
      "criterionId": "vc-1",
      "description": "npm run check passes",
      "verdict": "pass" | "fail",
      "evidence": "实际执行结果或验证依据",
      "featureId": "fl-xxx-1"  // 仅 item-level criteria 需要
    }
    ```
  - `summary` — 总结字符串
````

- [ ] **Step 3: Simplify send_msg callback instruction**

Replace the send_msg paragraph (line 81) with:

```markdown
然后通过 `send_msg()` 回调 Planner，简短通知即可：`"Evaluator done. Recommendation: {recommendation}. Report: {report_id}"`。
```

- [ ] **Step 4: Commit**

```bash
git add server/harness/roles/evaluator.md
git commit -m "feat(harness): add Phase 0 validation contract check to evaluator template"
```

---

## Task 7: Coverage Validation — System-Level Enforcement

**Files:**

- Modify: `server/harness/routes/harness.ts:423-523` (POST /harness/reports)

- [ ] **Step 1: Add criteria coverage validation helper**

In `server/harness/routes/harness.ts`, add a helper function before the routes (near the top, after imports):

```typescript
/**
 * Validate that evaluation report covers all criteria defined in the FL.
 * Returns null if valid, or an error message string if invalid.
 */
function validateCriteriaCoverage(
  featureListId: string,
  payload: Record<string, unknown>,
  recommendation: string
): string | null {
  const fl = harnessDb.getFeatureList(featureListId);
  if (!fl) return null; // FL not found — skip validation

  // Collect all criteria IDs
  const allCriteriaIds = new Set<string>();

  const flCriteria = fl.validationCriteria;
  if (Array.isArray(flCriteria)) {
    for (const c of flCriteria) {
      if (c.id) allCriteriaIds.add(c.id);
    }
  }

  for (const item of fl.items) {
    const ac = item.acceptanceCriteria;
    if (!ac) continue;
    const parsed =
      typeof ac === 'string'
        ? (() => {
            try {
              return JSON.parse(ac);
            } catch {
              return null;
            }
          })()
        : ac;
    if (Array.isArray(parsed)) {
      for (const c of parsed) {
        if (typeof c === 'object' && c.id) allCriteriaIds.add(c.id);
      }
    }
  }

  // No criteria defined — skip validation
  if (allCriteriaIds.size === 0) return null;

  const criteriaResults = (
    payload as { criteriaResults?: Array<{ criterionId: string; verdict: string }> }
  ).criteriaResults;
  if (!criteriaResults || !Array.isArray(criteriaResults)) {
    return `FL has ${allCriteriaIds.size} criteria but report contains no criteriaResults. Evaluator must check all criteria.`;
  }

  // Check coverage
  const reportedIds = new Set(criteriaResults.map((r) => r.criterionId));
  const missing = [...allCriteriaIds].filter((id) => !reportedIds.has(id));
  if (missing.length > 0) {
    return `Missing criteria coverage: ${missing.join(', ')}. Evaluator must check all ${allCriteriaIds.size} criteria.`;
  }

  // Check: approve with failed criteria is not allowed
  if (recommendation === 'approve') {
    const failed = criteriaResults.filter((r) => r.verdict === 'fail');
    if (failed.length > 0) {
      return `Cannot approve with ${failed.length} failed criteria: ${failed.map((f) => f.criterionId).join(', ')}`;
    }
  }

  return null;
}
```

- [ ] **Step 2: Call validation in report submission route**

In the POST `/harness/reports` handler (line 423-523), after the payload normalization (line 443-446) and before `harnessDb.createReport(...)` (line 447), add the criteria coverage check:

```typescript
// Criteria coverage validation for evaluation reports
if (type === 'evaluation' && featureListId) {
  const coverageError = validateCriteriaCoverage(featureListId, payload, recommendation);
  if (coverageError) {
    return res.status(400).json({ error: coverageError });
  }
}
```

- [ ] **Step 3: Run type check**

Run: `npx tsc --noEmit`

Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness): add system-level criteria coverage validation for evaluation reports"
```

---

## Task 8: Structured Handoff — Generator Template + CompletionPayload

**Files:**

- Modify: `server/harness/roles/generator.md`

- [ ] **Step 1: Add handoff to report_gen example**

In `server/harness/roles/generator.md`, update the `report_gen` payload example in 第 5 步 (line 117-135). Replace the existing `report_gen` call example:

```markdown
#### 第 5 步：提交交付报告
```

调用 report_gen(
session_id=YOUR_SESSION_ID,
payload={
"taskDescription": "简要描述完成的任务",
"acceptanceCriteria": ["验收条件1", "验收条件2"],
"status": "completed",
"selfEvaluation": {
"eslint": "pass",
"typecheck": "pass",
"test": "pass"
},
"outputs": ["file1.ts", "file2.ts"],
"knownIssues": [],
"handoff": {
"completedWork": ["fl-xxx-1: 用户删除功能", "fl-xxx-2: 用户列表分页"],
"undoneWork": [],
"commandsRun": [
{"command": "npm run check", "exitCode": 0, "summary": "0 errors"},
{"command": "npm test", "exitCode": 0, "summary": "12 tests passed"}
],
"discoveredIssues": []
}
},
feature_list_id='fl-xxx'
)

```

```

- [ ] **Step 2: Add handoff field description**

After the existing field descriptions (line 137-144), add:

```markdown
- `handoff` — **必填对象**，结构化交接报告：
  - `completedWork` — 字符串数组，按 feature item 列出完成的工作
  - `undoneWork` — 字符串数组，未完成的工作及原因
  - `commandsRun` — 对象数组，每个包含 `command`（命令）、`exitCode`（退出码）、`summary`（摘要）。至少包含验证命令的记录
  - `discoveredIssues` — 字符串数组，实现过程中发现的意外问题。无问题时填 `[]`
```

- [ ] **Step 3: Simplify send_msg callback instruction**

Replace the 第 6 步 section (line 146-156) with:

```markdown
#### 第 6 步：回调 Planner
```

调用 send_msg(
project_path="<parent_project_path>",
app_session_id="<parent_app_session_id>",
message="Generator done. Report: <report_id>"
)

```

简短通知即可。系统会自动发送详细的交接信息给 Planner。
```

- [ ] **Step 4: Commit**

```bash
git add server/harness/roles/generator.md
git commit -m "feat(harness): add structured handoff to generator template"
```

---

## Task 9: Callback Enhancement — Iteration Context in System Callback

**Files:**

- Modify: `mcp-server/harness_tools.py:525-594` (submit_evaluation)
- Modify: `mcp-server/harness_tools.py:45-95` (\_callback_planner)

- [ ] **Step 1: Add helper to build iteration context message**

In `mcp-server/harness_tools.py`, add a new helper function after `_callback_planner` (around line 95):

```python
    async def _build_iteration_context(
        client: httpx.AsyncClient,
        feature_list_id: str,
        recommendation: str,
        evaluator_session_id: str,
        generator_session_id: str,
        payload: dict,
    ) -> str:
        """Build structured iteration context for Planner callback after evaluation."""
        # Get iteration count from events
        iteration = 0
        max_iterations = 3
        try:
            fl_resp = await client.get(
                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                headers=get_headers(),
                timeout=10.0,
            )
            if fl_resp.status_code == 200:
                fl_data = fl_resp.json().get("data", {})
                max_iterations = fl_data.get("maxIterations", 3) or 3

            timeline_resp = await client.get(
                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/timeline",
                headers=get_headers(),
                timeout=10.0,
            )
            if timeline_resp.status_code == 200:
                events = timeline_resp.json().get("data", [])
                iteration = sum(1 for e in events if e.get("eventType") == "evaluation_submitted")
        except Exception:
            pass

        # Extract failed criteria
        failed_criteria_lines = []
        criteria_results = payload.get("criteriaResults", [])
        for cr in criteria_results:
            if cr.get("verdict") == "fail":
                failed_criteria_lines.append(
                    f'    <criterion id="{cr.get("criterionId", "?")}">'
                    f'{cr.get("description", "")} — FAIL: {cr.get("evidence", "")}'
                    f'</criterion>'
                )

        # Count evaluator issues
        phase2 = payload.get("phase2", {})
        issues = phase2.get("issues", [])
        high_count = sum(1 for i in issues if i.get("severity") == "high")
        medium_count = sum(1 for i in issues if i.get("severity") == "medium")
        total_issues = len(issues)

        failed_section = ""
        if failed_criteria_lines:
            failed_section = (
                "  <failed-criteria>\n"
                + "\n".join(failed_criteria_lines)
                + "\n  </failed-criteria>\n"
            )

        context = (
            f"<pge-iteration-context>\n"
            f'  <iteration current="{iteration}" max="{max_iterations}" />\n'
            f"  <recommendation>{recommendation}</recommendation>\n"
            f"{failed_section}"
            f'  <evaluator-issues count="{total_issues}" high="{high_count}" medium="{medium_count}" />\n'
            f"  <evaluator-session-id>{evaluator_session_id}</evaluator-session-id>\n"
            f"  <generator-session-id>{generator_session_id}</generator-session-id>\n"
            f"</pge-iteration-context>"
        )

        if recommendation == "require_fix" and iteration < max_iterations:
            context += (
                f"\n<auto-heal-instruction>\n"
                f"Evaluation returned require_fix (iteration {iteration}/{max_iterations}).\n"
                f"You MUST:\n"
                f"1. Read the failed criteria and evaluator issues above\n"
                f"2. Scope a fix task targeting ONLY the failed items\n"
                f"3. Call new_generator with the fix task and feature_list_id='{feature_list_id}'\n"
                f"4. After Generator completes, call new_evaluator to re-evaluate\n"
                f"Do NOT modify the feature list or criteria. Do NOT skip re-evaluation.\n"
                f"</auto-heal-instruction>"
            )
        elif recommendation == "require_fix" and iteration >= max_iterations:
            context += (
                f"\n<auto-heal-instruction>\n"
                f"Max iterations ({max_iterations}) reached. Do NOT create another Generator.\n"
                f"Report the remaining issues to the user for human review.\n"
                f"</auto-heal-instruction>"
            )

        return context
```

- [ ] **Step 2: Use enhanced callback in submit_evaluation**

In `submit_evaluation` (line 580-588), replace the existing `_callback_planner` call:

```python
                    callback_note = ""
                    if feature_list_id:
                        # Build iteration context for enhanced callback
                        iteration_context = await _build_iteration_context(
                            client,
                            feature_list_id,
                            recommendation,
                            session_id,
                            related_session_id,
                            payload,
                        )
                        callback_msg = (
                            f"Evaluator completed review. Report ID: {report_id}. "
                            f"Recommendation: {recommendation}.\n\n"
                            f"{iteration_context}"
                        )
                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            callback_msg,
                        )
```

- [ ] **Step 3: Verify Python syntax**

Run: `cd mcp-server && python -c "import harness_tools; print('OK')"`

Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): enhance evaluation callback with iteration context and auto-heal instructions"
```

---

## Task 10: Safety Valve — Prevent Infinite Loops

**Files:**

- Modify: `mcp-server/harness_tools.py:1161-1335` (create_generator)

- [ ] **Step 1: Add iteration check at the start of create_generator**

In `create_generator` (line 1161), after the `validation_err` check (line 1186-1188) and before `resolved_project_path` (line 1190), add:

```python
        # Safety valve: check iteration count against max_iterations
        try:
            async with httpx.AsyncClient() as client:
                fl_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                max_iterations = 3
                if fl_resp.status_code == 200:
                    fl_data = fl_resp.json().get("data", {})
                    max_iterations = fl_data.get("maxIterations", 3) or 3

                timeline_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/timeline",
                    headers=get_headers(),
                    timeout=10.0,
                )
                eval_count = 0
                if timeline_resp.status_code == 200:
                    events = timeline_resp.json().get("data", [])
                    eval_count = sum(1 for e in events if e.get("eventType") == "evaluation_submitted")

                if eval_count >= max_iterations:
                    # Record max_iterations_reached event
                    try:
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/events",
                            json={
                                "eventType": "max_iterations_reached",
                                "sessionId": os.environ.get("APP_SESSION_ID", ""),
                                "payload": {"evalCount": eval_count, "maxIterations": max_iterations},
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception:
                        pass
                    return (
                        f"Error: Max iterations ({max_iterations}) reached for FL '{feature_list_id}'. "
                        f"There have been {eval_count} evaluation cycles. "
                        f"Cannot create new Generator. Escalate to human review."
                    )
        except Exception as e:
            log(f"Warning: safety valve check failed: {e}. Proceeding with generator creation.")
```

Note: The event recording via HTTP may need a new route. If the `/events` endpoint doesn't exist, use `harnessDb.createEvent` pattern — but since this is Python MCP code, we record via HTTP. Check if this route exists, if not, add it in a sub-step.

- [ ] **Step 2: Add event recording route (if needed)**

Check if `POST /harness/feature-lists/:id/events` exists. If not, add to `server/harness/routes/harness.ts`:

```typescript
// POST /harness/feature-lists/:id/events (record PGE events)
router.post(
  '/harness/feature-lists/:id/events',
  localhostOnly,
  express.json(),
  (req: Request, res: Response) => {
    try {
      const { eventType, sessionId, payload } = req.body;
      if (!eventType) {
        return res.status(400).json({ error: 'eventType is required' });
      }
      harnessDb.createEvent({
        featureListId: req.params.id,
        eventType,
        sessionId: sessionId || null,
        payload: payload || null,
      });
      res.json({ success: true });
    } catch (error) {
      log.error('create event error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

- [ ] **Step 3: Run type check and verify**

Run: `npx tsc --noEmit && cd mcp-server && python -c "import harness_tools; print('OK')"`

Expected: Both pass

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py server/harness/routes/harness.ts
git commit -m "feat(harness): add safety valve to prevent Generator creation beyond max_iterations"
```

---

## Task 11: Fix Context Injection — Previous Iteration Context for New Generator

**Files:**

- Modify: `mcp-server/harness_tools.py:1229-1277` (create_generator initial_message)

- [ ] **Step 1: Build fix context from previous reports**

In `create_generator`, after fetching FL data for briefs (around line 1229-1247), add logic to detect fix iterations and build context:

```python
        # Fix context injection: if previous evaluation exists, this is a fix iteration
        fix_context_block = ""
        try:
            async with httpx.AsyncClient() as client_fix:
                reports_resp = await client_fix.get(
                    f"{claude_code_ui_url}/api/internal/harness/reports/by-feature-list/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if reports_resp.status_code == 200:
                    reports = reports_resp.json().get("data", [])
                    eval_reports = [r for r in reports if r.get("type") == "evaluation"]
                    comp_reports = [r for r in reports if r.get("type") == "completion"]

                    if eval_reports:
                        # Get latest evaluation report
                        latest_eval = sorted(eval_reports, key=lambda r: r.get("createdAt", ""), reverse=True)[0]
                        eval_payload = latest_eval.get("payload", {})
                        if isinstance(eval_payload, str):
                            eval_payload = json.loads(eval_payload)

                        # Get latest completion report (for handoff)
                        latest_comp = sorted(comp_reports, key=lambda r: r.get("createdAt", ""), reverse=True)[0] if comp_reports else None
                        comp_payload = {}
                        if latest_comp:
                            comp_payload = latest_comp.get("payload", {})
                            if isinstance(comp_payload, str):
                                comp_payload = json.loads(comp_payload)

                        lines = ["<fix-context>", "## Previous Evaluation Issues"]

                        # Failed criteria
                        criteria_results = eval_payload.get("criteriaResults", [])
                        failed = [cr for cr in criteria_results if cr.get("verdict") == "fail"]
                        if failed:
                            lines.append("### Failed Criteria")
                            for cr in failed:
                                lines.append(f"- [{cr.get('criterionId', '?')}] {cr.get('description', '')}: {cr.get('evidence', '')}")

                        # Phase 2 issues
                        phase2_issues = eval_payload.get("phase2", {}).get("issues", [])
                        if phase2_issues:
                            lines.append("### Code Review Issues")
                            for issue in phase2_issues:
                                lines.append(
                                    f"- [{issue.get('severity', '?')}] {issue.get('file', '')}:{issue.get('line', '?')} — "
                                    f"{issue.get('description', '')}. Suggestion: {issue.get('suggestion', '')}"
                                )

                        # Previous handoff
                        handoff = comp_payload.get("handoff", {})
                        if handoff:
                            lines.append("### Previous Generator Handoff")
                            if handoff.get("commandsRun"):
                                lines.append("Commands run:")
                                for cmd in handoff["commandsRun"]:
                                    lines.append(f"  - `{cmd.get('command', '')}` → exit {cmd.get('exitCode', '?')}: {cmd.get('summary', '')}")
                            if handoff.get("discoveredIssues"):
                                lines.append("Discovered issues:")
                                for di in handoff["discoveredIssues"]:
                                    lines.append(f"  - {di}")

                        lines.append("</fix-context>")
                        fix_context_block = "\n".join(lines) + "\n"
        except Exception as e:
            log(f"Warning: failed to fetch fix context: {e}")
```

- [ ] **Step 2: Inject fix context into initial_message**

In the `initial_message` construction (around line 1261-1266), insert the fix context:

```python
        initial_message = (
            f"<role>generator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{brief_text}"
            f"{assigned_items_tag}\n"
            f"{fix_context_block}"
            f"{task}"
        )
```

- [ ] **Step 3: Record auto_heal_triggered event**

After successful Generator session creation (around line 1297-1302), if `fix_context_block` was non-empty, record the event:

```python
                if fix_context_block and session_id:
                    try:
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/events",
                            json={
                                "eventType": "auto_heal_triggered",
                                "sessionId": session_id,
                                "payload": {"generatorSessionId": session_id},
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception:
                        pass
```

- [ ] **Step 4: Verify Python syntax**

Run: `cd mcp-server && python -c "import harness_tools; print('OK')"`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): inject fix context from previous iteration into new Generator"
```

---

## Verification

### End-to-End Test via MCP Tools

After all tasks are complete, verify the full flow using MCP tools from a Planner session:

- [ ] **Step 1: Create FL with criteria**

```
fl_create(
  name="Test Auto-heal",
  features=[
    {"name": "Feature A", "description": "Test feature", "acceptance_criteria": [{"id": "ac-1", "description": "Feature A works"}]}
  ],
  validation_criteria=[
    {"id": "vc-1", "description": "npm run check passes", "type": "automated"},
    {"id": "vc-2", "description": "No new TypeScript any", "type": "automated"}
  ],
  max_iterations=2
)
```

Verify: FL created with `validationCriteria` and `maxIterations` in response.

- [ ] **Step 2: Verify FL data retrieval**

```
fl_get(feature_list_id='fl-xxx')
```

Verify: Response includes `validationCriteria` array and `maxIterations` field.

- [ ] **Step 3: Add criteria via fl_add_criteria**

```
fl_add_criteria(feature_list_id='fl-xxx', criteria=[{"id": "vc-3", "description": "No console.log"}])
```

Verify: Success. Re-call `fl_get` to see 3 FL-level criteria.

- [ ] **Step 4: Create Evaluator and verify criteria injection**

```
new_evaluator(feature_list_id='fl-xxx', generator_session_id='app-test')
```

Verify: Evaluator session's initial message contains `<validation-contract>` block with all criteria.

- [ ] **Step 5: Test coverage validation rejection**

Submit an evaluation report without `criteriaResults`:

Verify: 400 error "FL has N criteria but report contains no criteriaResults"

Submit with incomplete `criteriaResults` (missing some criterion IDs):

Verify: 400 error "Missing criteria coverage: vc-2, vc-3"

Submit with `recommend=approve` but some `verdict=fail`:

Verify: 400 error "Cannot approve with N failed criteria"

- [ ] **Step 6: Test safety valve**

After `max_iterations` evaluations have been submitted, try `new_generator`:

Verify: Error "Max iterations (2) reached... Cannot create new Generator"

- [ ] **Step 7: Run full quality check**

Run: `npm run check`

Expected: PASS (typecheck + lint + format all pass)

- [ ] **Step 8: Final commit (if any cleanup needed)**

```bash
git add -A
git commit -m "chore: final cleanup for validation contracts and auto-heal feature"
```
