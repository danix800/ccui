# Validator Sub-Role Design

## Summary

Extend the PGE harness with a **Validator** sub-role — a specialized agent spawned by Evaluator to execute browser-based E2E validation against Validation Contract criteria. Validator runs as a formal harness role with its own template, events, and report type, bridging the gap between "automated" criteria (that Evaluator runs directly) and browser-interactive verification (that requires computer-use or agent-browser capabilities).

## Motivation

1. **Evaluator is read-only** — permission mode `auto_safe` prevents it from running interactive browser sessions
2. **Browser E2E requires specialized tooling** — agent-browser skill, session management, screenshot capture
3. **Separation of concerns** — code review (Evaluator's strength) vs functional testing (Validator's strength)
4. **Criteria are the source of truth** — Validator doesn't invent tests; it executes criteria that require browser interaction

## Design Decisions

| Decision                  | Choice                                         | Rationale                                                                                                      |
| ------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Criteria type system      | Keep `automated` \| `behavioral`, no new types | Execution method is an implementation detail; criteria description conveys intent. Evaluator decides dispatch. |
| Validator autonomy        | Evaluator-dispatched sub-session               | Evaluator sees all criteria, can decide which need browser testing                                             |
| Validator permission mode | `bypass_all`                                   | Must execute browser commands, interact with UI, take screenshots                                              |
| Report type               | New `validation` report type                   | Distinct from `evaluation` — Validator reports test results, not code review                                   |
| Communication             | `new_validator` MCP tool + system callback     | Follows existing `new_generator`/`new_evaluator` pattern                                                       |
| E2E test format           | Structured test descriptors in criteria        | Criteria descriptions serve as natural-language test scripts                                                   |

---

## 1. Criteria Type System — No Extension Needed

### Decision: Keep `automated` | `behavioral`

The user's core insight is correct: **criteria are the source of truth, execution method is implementation detail.** Adding `api-test` or `e2e` types would couple the contract to the execution mechanism, which is fragile (e.g., an API test might later need browser verification, or vice versa).

Instead, the criteria _description_ conveys what needs to happen:

```json
[
  { "id": "vc-1", "description": "npm run check passes", "type": "automated" },
  { "id": "vc-2", "description": "GET /api/users returns 200 with user list", "type": "automated" },
  {
    "id": "vc-3",
    "description": "Clicking delete button shows confirmation dialog before deleting",
    "type": "behavioral"
  },
  {
    "id": "vc-4",
    "description": "Login form rejects invalid credentials with error message",
    "type": "behavioral"
  }
]
```

**Evaluator dispatch logic** (prompt-driven, not system-enforced):

| Criterion Type | Description Pattern                        | Who Executes                      |
| -------------- | ------------------------------------------ | --------------------------------- |
| `automated`    | Command-runnable (lint, test, curl)        | Evaluator directly                |
| `automated`    | HTTP API test (curl, fetch)                | Evaluator directly                |
| `behavioral`   | Code behavior ("function X returns Y")     | Evaluator via code review         |
| `behavioral`   | Browser interaction ("clicking X shows Y") | Evaluator dispatches to Validator |

The Evaluator prompt will include guidance on recognizing browser-interactive criteria. This keeps the type system simple and backward-compatible.

### Optional Future Enhancement

If in practice Evaluator struggles to distinguish browser-interactive from code-behavioral criteria, we can add an optional `execution_hint` field:

```typescript
interface Criterion {
  id: string;
  description: string;
  type?: 'automated' | 'behavioral';
  executionHint?: 'command' | 'api' | 'browser' | 'code-review'; // optional
}
```

This is **not part of the initial implementation** — wait for evidence that it's needed.

---

## 2. Validator Role Definition

### 2.1 Role Template: `server/harness/roles/validator.md`

```markdown
## 你的角色：Validator

你是一个浏览器 E2E 验证 Agent。你的职责是通过浏览器交互验证 Generator 的实现是否满足验收标准。

**你不做代码审查，只做功能验证。**

### 初始消息中包含的 ID

Evaluator 会在 initial_message 中提供：

- **`feature_list_id`**（如 `fl-abc123`）— 功能清单 ID
- **`evaluator_session_id`**（来自 `<!-- session-identity:parent session=... -->`）— Evaluator 的 session ID，用于回调
- **`<validation-test-plan>`** — 需要执行的测试用例列表

### 可用工具

- `agent-browser` — 浏览器自动化工具（必须使用 `--session <session-name>` 参数）
- `report_validation(session_id, payload, feature_list_id)` — 提交验证报告
- `send_msg(project_path, app_session_id, message)` — 回调 Evaluator

### 验证流程

#### Step 1: 解析测试计划

读取 `<validation-test-plan>` 中的测试用例列表。每个测试用例包含：

- `criterionId` — 对应的 criterion ID
- `description` — 验证的行为描述
- `steps` — 操作步骤（自然语言）
- `expected` — 期望结果

#### Step 2: 启动浏览器会话

使用 `agent-browser` 启动浏览器会话：

- 会话名格式：`validator-{feature_list_id}-{timestamp}`
- 导航到目标应用 URL（从测试计划中获取）

#### Step 3: 逐条执行测试

对每个测试用例：

1. 按 `steps` 执行浏览器操作
2. 在关键步骤截取截图作为证据
3. 对比实际结果与 `expected`
4. 记录 verdict (`pass` | `fail`) 和 evidence

#### Step 4: 提交验证报告

调用 report_validation(
session_id=YOUR_SESSION_ID,
payload={
"testResults": [
{
"criterionId": "vc-3",
"description": "Clicking delete shows confirmation dialog",
"verdict": "pass",
"evidence": "Screenshot shows confirmation dialog after click",
"screenshots": ["screenshot-1.png"]
}
],
"summary": "3/4 tests passed, 1 failed",
"browserSession": "validator-fl-abc123-1716800000"
},
feature_list_id='fl-xxx'
)

#### Step 5: 关闭浏览器会话并回调 Evaluator

1. 关闭 `agent-browser` 会话
2. 通过 `send_msg` 回调 Evaluator，告知验证完成

### 规则

1. **不要修改代码** — 你只验证，不修复
2. **每个测试必须有截图证据** — 无证据的 pass 无效
3. **如果应用无法访问** — 立即回调 Evaluator 报告，不要猜测结果
4. **超时处理** — 单个测试步骤超过 60 秒无响应，标记为 fail
5. **权限模式 bypass_all** — 需要执行浏览器命令
```

### 2.2 Validator Inputs

| Input            | Source                               | Format                                |
| ---------------- | ------------------------------------ | ------------------------------------- |
| Feature List ID  | Evaluator → initial_message          | `<feature-list>fl-xxx</feature-list>` |
| Test Plan        | Evaluator constructs from criteria   | `<validation-test-plan>` JSON         |
| App URL          | From FL brief or Evaluator discovery | Included in test plan                 |
| Test Credentials | From project AGENT.md                | Validator reads project config        |

### 2.3 Validator Outputs

New `ValidationPayload` type:

```typescript
export interface ValidationTestResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  screenshots: string[]; // paths to screenshot files
  steps: string[]; // steps actually executed
}

export interface ValidationPayload {
  evaluatorSessionId: string;
  testResults: ValidationTestResult[];
  summary: string;
  browserSession: string; // agent-browser session name
  appUrl: string;
}
```

---

## 3. Evaluator ↔ Validator Interaction

### 3.1 When Evaluator Spawns Validator

**Prompt-driven decision**, not automatic rule. Evaluator's updated prompt will include:

```
#### Phase 1.5: Browser E2E Validation (conditional)

After completing Phase 1 (automated checks), review the remaining behavioral criteria:

1. 检查是否有需要浏览器交互验证的 criteria（如 "点击按钮"、"页面显示"、"表单提交"等 UI 交互描述）
2. 如果有，构建测试计划并调用 `new_validator` 启动 Validator 子会话
3. 等待 Validator 回调，合并结果到你的报告

如果所有 behavioral criteria 都可以通过代码审查验证（如 "函数返回正确值"），则跳过此步骤。
```

This avoids unnecessary Validator sessions for purely code-level behavioral criteria.

### 3.2 Communication Flow

```mermaid
%%{init: {'theme': 'dark'}}%%
sequenceDiagram
    participant E as "Evaluator"
    participant MCP as "MCP Server"
    participant V as "Validator"

    E->>MCP: "new_validator(fl_id, evaluator_session_id, test_plan)"
    MCP->>V: "Create session with validator role template"
    MCP-->>E: "Validator session created: app-val-xxx"
    Note over E: "Evaluator continues Phase 2 (code review) in parallel"
    V->>V: "Execute browser tests"
    V->>MCP: "report_validation(session_id, payload, fl_id)"
    MCP-->>E: "System callback: Validator done"
    V->>E: "send_msg: validation complete, report: rpt-xxx"
    E->>MCP: "get_report(session_id=app-val-xxx, type='validation')"
    E->>E: "Merge validation results into evaluation report"
```

### 3.3 `new_validator` MCP Tool

```python
async def create_validator(
    feature_list_id: str,
    evaluator_session_id: str,
    test_plan: list[dict],
    app_url: Optional[str] = None,
    project_path: Optional[str] = None,
    model: str = "claude-opus-4-6",
    permission_mode: str = "bypass_all",
    parent_app_session_id: Optional[str] = None,
    parent_project_path: Optional[str] = None,
) -> str:
    """
    Create a Validator session for browser E2E testing.

    Args:
        feature_list_id: The feature list being validated.
        evaluator_session_id: The Evaluator session that dispatched this Validator.
        test_plan: List of test cases derived from criteria.
            Each: {criterionId, description, steps: [...], expected: "..."}
        app_url: Optional application URL to test against.
        project_path: Project path. Defaults to cwd.
        model: Model. Default: claude-opus-4-6.
        permission_mode: Default: bypass_all (browser interaction needed).
        parent_app_session_id: Evaluator's session ID (for callback).
        parent_project_path: Evaluator's project path (for callback).
    """
```

Key implementation details:

- Validates feature list exists
- Constructs `<validation-test-plan>` XML/JSON from `test_plan` parameter
- Injects `<role>validator</role>` tag (role-injector handles template injection)
- Records `validator_started` event
- Returns validator session ID to Evaluator

### 3.4 Evaluator Merges Validator Results

Evaluator reads Validator's report via `get_report(session_id=VALIDATOR_SESSION_ID, type='validation')` and:

1. Converts each `ValidationTestResult` to a `CriterionResult`:
   ```typescript
   {
     criterionId: testResult.criterionId,
     description: testResult.description,
     verdict: testResult.verdict,
     evidence: `[Browser E2E] ${testResult.evidence}`,
     featureId: undefined  // FL-level criteria
   }
   ```
2. Appends to `criteriaResults` alongside Evaluator's own criterion results
3. If any Validator test failed → overall recommendation cannot be `approve`

### 3.5 Timeout and Failure Handling

| Scenario                                | Handling                                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Validator doesn't respond within 10 min | Evaluator proceeds without Validator results; marks browser criteria as `fail` with evidence "Validator timeout" |
| Validator crashes                       | Same as timeout — Evaluator detects via session status = `failed`                                                |
| App URL unreachable                     | Validator reports immediately via `send_msg`; Evaluator marks criteria as `fail` with evidence "App unreachable" |
| Partial test completion                 | Validator submits partial results; Evaluator marks unexecuted criteria as `fail`                                 |

Timeout is **prompt-driven** in Evaluator (not system-enforced):

```
After calling new_validator, continue with Phase 2 (code review).
When Phase 2 is complete, check if Validator has responded.
If Validator has not responded after your Phase 2 work, wait up to 5 additional minutes.
If still no response, proceed with report — mark browser criteria as 'fail' with evidence 'Validator timeout'.
```

---

## 4. Evaluator Flow Restructuring

### Current Flow

```
Phase 0: Validation Contract Check (criteria)
Phase 1: Automated Checks (lint/test)
Phase 2: Code Review
Phase 3: Deep Review (conditional)
```

### New Flow

```
Phase 0: Validation Contract Check — parse criteria, plan execution
Phase 1: Automated Criteria Execution — run all automated criteria (lint, test, curl, API)
Phase 1.5: Browser E2E Dispatch — if browser-interactive criteria exist, spawn Validator
Phase 2: Code Review — architecture, quality, security, performance
Phase 3: Deep Review — conditional, triggered by issue count
Phase 4: Validator Result Merge — collect Validator report, merge into criteriaResults
```

### Updated Evaluator Template Phases

```markdown
#### Phase 0: Validation Contract Check (if `<validation-criteria>` present)

如果 initial_message 中包含 `<validation-criteria>` 标签：

1. 解析所有 criteria，分类为：
   - **可直接执行** — automated + 命令可运行的 behavioral（如 curl API 测试）
   - **需代码审查** — behavioral + 代码行为验证
   - **需浏览器验证** — behavioral + UI 交互描述（"点击"、"显示"、"表单"、"页面"等关键词）
2. 制定执行计划，记录每条 criterion 的执行方式

#### Phase 1: Automated Criteria & Checks

1. 运行所有 automated criteria 对应的命令，记录 pass/fail
2. 执行标准质量检查（npm run check / lint / typecheck / test）
3. 执行 API 测试（curl / HTTP 请求），如 criteria 中有要求
4. 为每条已执行的 criterion 生成 CriterionResult

#### Phase 1.5: Browser E2E (conditional)

如果 Phase 0 中识别到需要浏览器验证的 criteria：

1. 为每条浏览器 criteria 构建测试用例：
   {
   "criterionId": "vc-3",
   "description": "Clicking delete shows confirmation",
   "steps": ["Navigate to user list", "Click delete on first user"],
   "expected": "Confirmation dialog appears"
   }
2. 调用 `new_validator(feature_list_id, YOUR_SESSION_ID, test_plan, app_url)`
3. 记录 Validator session ID，继续 Phase 2（不等待）

如果没有浏览器 criteria，跳过此步骤。

#### Phase 2: Code Review（不变）

#### Phase 3: Deep Review（不变）

#### Phase 4: Validator Result Collection (if Validator was dispatched)

1. 调用 `get_report(session_id=VALIDATOR_SESSION_ID, type='validation')` 读取验证报告
2. 如果报告不存在（Validator 仍在运行），等待最多 5 分钟后重试
3. 如果超时仍无报告，将浏览器 criteria 标记为 `fail`（evidence: "Validator timeout"）
4. 将 Validator 的 testResults 转换为 CriterionResult 合并到 criteriaResults

#### Feature List 验证（不变）

#### 输出（更新）

report_eval payload 中 criteriaResults 包含三类来源：

- Evaluator 直接执行的 automated criteria 结果
- Evaluator 代码审查的 behavioral criteria 结果
- Validator 浏览器验证的 behavioral criteria 结果（标记 evidence 前缀 `[Browser E2E]`）
```

---

## 5. System Infrastructure Changes

### 5.1 Type Extensions

**`shared/types/harness.ts`**:

```typescript
// HarnessRole — add 'validator'
export type HarnessRole = 'generator' | 'evaluator' | 'validator';

// ReportType — add 'validation'
export type ReportType = 'completion' | 'evaluation' | 'validation';

// New: ValidationTestResult
export interface ValidationTestResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  screenshots: string[];
  steps: string[];
}

// New: ValidationPayload
export interface ValidationPayload {
  evaluatorSessionId: string;
  testResults: ValidationTestResult[];
  summary: string;
  browserSession: string;
  appUrl: string;
}

// HarnessReport.payload — extend union
export interface HarnessReport {
  // ...
  payload: CompletionPayload | EvaluationPayload | ValidationPayload;
}

// HarnessEventType — add validator events
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'validator_started' // NEW
  | 'validation_submitted' // NEW
  | 'iteration_requested'
  | 'approved'
  | 'session_timeout'
  | 'dependency_added'
  | 'dependency_resolved'
  | 'auto_heal_triggered'
  | 'max_iterations_reached';
```

### 5.2 Role Injector Extension

**`server/harness/role-injector.ts`**:

```typescript
// Update ROLE_PATTERN to include validator
const ROLE_PATTERN = /<role>(generator|evaluator|validator)<\/role>/;
```

No other changes needed — the injector is already generic. It reads `${role}.md` from the roles directory, so adding `validator.md` is sufficient.

### 5.3 New MCP Tool: `new_validator`

**`mcp-server/harness_tools.py`** — add `create_validator` function and register as `new_validator`:

```python
# In get_tools() return dict:
"new_validator": create_validator,
```

Implementation follows the same pattern as `create_evaluator`:

1. Validate feature list
2. Construct `<validation-test-plan>` from `test_plan` param
3. Inject `<role>validator</role>` and `<feature-list>` tags
4. Create session via `/api/internal/sessions/create`
5. Record `validator_started` event
6. Return session ID

### 5.4 New MCP Tool: `report_validation`

**`mcp-server/harness_tools.py`** — add `submit_validation` function and register as `report_validation`:

```python
async def submit_validation(
    session_id: str,
    payload: dict,
    feature_list_id: Optional[str] = None,
) -> str:
    """
    Submit a validation report with browser E2E test results.

    Args:
        session_id: Validator's own session ID.
        payload: ValidationPayload with testResults, summary, browserSession, appUrl.
        feature_list_id: The feature list ID.
    """
```

This posts to `/api/internal/harness/reports` with `type: 'validation'` and triggers `validation_submitted` event. It also calls `_callback_planner` targeting the **Evaluator** (not the Planner) — using the `evaluatorSessionId` from the payload.

### 5.5 Harness Session Registration

No schema changes needed. The `harness_sessions` table already stores `role TEXT NOT NULL` — adding `'validator'` as a role value works without migration. The `role-injector.ts` regex update (§5.2) is the only code change.

### 5.6 Backend Report Handler

**`server/harness/routes/harness.ts`** — POST `/api/internal/harness/reports`:

- Accept `type: 'validation'` in addition to `completion` | `evaluation`
- Record `validation_submitted` event when type is `validation`
- Update session status to `completed` (same as existing behavior)

### 5.7 FeatureListSummary Extension

```typescript
export interface FeatureListSummary {
  // ...
  sessionCount: { generator: number; evaluator: number; validator: number };
}
```

---

## 6. Auto-heal Integration

### 6.1 Validator Failures Flow into Auto-heal

Validator results are merged into the Evaluator's `criteriaResults`. The auto-heal loop already operates on `criteriaResults` — no special handling needed. The flow:

```
Validator reports fail → Evaluator merges into criteriaResults →
Evaluator recommends require_fix → System callback with <pge-iteration-context> →
Planner creates new Generator with <fix-context> → Generator fixes → loop
```

### 6.2 Fix Context Differentiation

The existing `<fix-context>` already includes `failedCriteria` with evidence strings. Validator failures will have evidence prefixed with `[Browser E2E]`, making them distinguishable:

```json
{
  "failedCriteria": [
    {
      "criterionId": "vc-1",
      "description": "npm run check passes",
      "verdict": "fail",
      "evidence": "3 typecheck errors in UserList.tsx"
    },
    {
      "criterionId": "vc-3",
      "description": "Delete button shows confirmation dialog",
      "verdict": "fail",
      "evidence": "[Browser E2E] No dialog appeared after clicking delete button. Screenshot: screenshot-1.png"
    }
  ]
}
```

Generator can use the `[Browser E2E]` prefix to understand that the failure is UI-related and requires frontend code changes.

### 6.3 Iteration Context — No Structural Changes

The `<pge-iteration-context>` already includes `<failed-criteria>` with full evidence. The Generator already receives `<fix-context>` with failed criteria and issues. No new fields or structures needed — the evidence text carries the semantic distinction.

### 6.4 Safety Valve — Unchanged

Validator sessions do **not** count toward `maxIterations`. Only Generator sessions count (as per existing safety valve logic). This is correct because:

- Validator is a sub-step within one evaluation, not a full PGE iteration
- A single PGE iteration may spawn 0 or 1 Validators
- The safety valve prevents infinite Generator→Evaluator loops, which is the right level of control

---

## 7. Backward Compatibility

| Aspect                          | Behavior                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| FLs without browser criteria    | Evaluator skips Phase 1.5, no Validator spawned. Identical to current behavior      |
| Existing Evaluator sessions     | `validator` role is new — no conflict with existing sessions                        |
| Existing report payloads        | `ValidationPayload` is new type — old reports are `completion` \| `evaluation` only |
| Existing MCP tools              | `new_validator` and `report_validation` are additive — no changes to existing tools |
| HarnessRole type                | Union extended — TypeScript consumers may need exhaustive check updates             |
| FeatureListSummary.sessionCount | Adds `validator` field — consumers reading existing data get `validator: 0`         |
| Evaluator prompt                | New phases are conditional — without browser criteria, flow is identical            |

---

## 8. Implementation Plan

### Phase A: Foundation (types + infrastructure)

1. Extend `HarnessRole` type: add `'validator'`
2. Extend `ReportType` type: add `'validation'`
3. Add `ValidationTestResult` and `ValidationPayload` types
4. Extend `HarnessEventType`: add `validator_started`, `validation_submitted`
5. Update `FeatureListSummary.sessionCount` to include `validator`
6. Update `role-injector.ts` regex to accept `validator`

### Phase B: Backend + MCP

7. Create `validator.md` role template
8. Update report handler to accept `type: 'validation'`
9. Implement `create_validator` MCP function
10. Implement `submit_validation` MCP function
11. Register `new_validator` and `report_validation` in tool registry

### Phase C: Evaluator Enhancement

12. Restructure `evaluator.md` with new phase ordering (Phase 0 → 1 → 1.5 → 2 → 3 → 4)
13. Add browser-criteria detection guidance
14. Add Validator result merge instructions
15. Add timeout handling instructions

### Phase D: Integration Testing

16. Test: FL without criteria → Evaluator skips Phase 0/1.5, no Validator
17. Test: FL with only automated criteria → Evaluator runs all, no Validator
18. Test: FL with browser behavioral criteria → Evaluator spawns Validator
19. Test: Validator timeout → Evaluator marks criteria as fail
20. Test: Auto-heal with Validator failures → fix context includes browser evidence

---

## 9. Out of Scope

- **Validator parallelism** — single Validator per evaluation; parallel Validators for different FLs is future work
- **Screenshot storage** — screenshots referenced by path; centralized screenshot management is separate
- **Validator self-heal** — if Validator fails, Evaluator marks criteria as fail; no Validator retry loop
- **Visual regression testing** — Validator does functional verification, not pixel-perfect comparison
- **Non-browser E2E** — mobile app testing, desktop app testing (requires different tooling)
