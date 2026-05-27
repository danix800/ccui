# Validator Sub-Role Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Validator sub-role to the PGE harness — a browser E2E testing agent spawned by Evaluator to validate behavioral criteria requiring UI interaction.

**Architecture:** Validator is a formal harness role (like Generator/Evaluator) with its own template, MCP tools (`new_validator`, `report_validation`), report type (`validation`), and events. Evaluator dispatches it during Phase 1.5, continues code review in parallel, then merges results before submitting its evaluation report.

**Tech Stack:** TypeScript (shared types, backend routes, role-injector), Python (MCP tools in harness_tools.py), Markdown (role template)

**Spec:** `docs/superpowers/specs/2026-05-27-validator-sub-role-design.md`

---

## File Map

| Action | File                                        | Responsibility                                                                                                                                             |
| ------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modify | `shared/types/harness.ts`                   | Add `ValidationTestResult`, `ValidationPayload` types; extend `HarnessRole`, `ReportType`, `HarnessEventType` unions; extend `HarnessReport.payload` union |
| Modify | `server/harness/role-injector.ts:10`        | Extend `ROLE_PATTERN` regex to accept `validator`                                                                                                          |
| Modify | `server/harness/routes/harness.ts:19`       | Add `'validation'` to `VALID_REPORT_TYPES` set; handle `validation_submitted` event                                                                        |
| Modify | `server/harness/database/harness-db.ts:799` | Add `validator` to `sessionCount` aggregation                                                                                                              |
| Modify | `mcp-server/harness_tools.py:1679-1701`     | Add `create_validator` and `submit_validation` functions; register as `new_validator` and `report_validation`                                              |
| Create | `server/harness/roles/validator.md`         | Validator role template (browser E2E testing instructions)                                                                                                 |
| Modify | `server/harness/roles/evaluator.md`         | Restructure phases: add Phase 1.5 (browser E2E dispatch) and Phase 4 (Validator result merge)                                                              |

---

### Task 1: Extend shared types

**Files:**

- Modify: `shared/types/harness.ts`

- [ ] **Step 1: Add `'validator'` to `HarnessRole` union**

In `shared/types/harness.ts:187`, change:

```typescript
export type HarnessRole = 'generator' | 'evaluator';
```

to:

```typescript
export type HarnessRole = 'generator' | 'evaluator' | 'validator';
```

- [ ] **Step 2: Add `'validation'` to `ReportType` union**

In `shared/types/harness.ts:52`, change:

```typescript
export type ReportType = 'completion' | 'evaluation';
```

to:

```typescript
export type ReportType = 'completion' | 'evaluation' | 'validation';
```

- [ ] **Step 3: Add `ValidationTestResult` and `ValidationPayload` interfaces**

In `shared/types/harness.ts`, after the `HandoffReport` interface (after line 143), add:

```typescript
// --- Validation (browser E2E) types ---

export interface ValidationTestResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  screenshots: string[];
  steps: string[];
}

export interface ValidationPayload {
  evaluatorSessionId: string;
  testResults: ValidationTestResult[];
  summary: string;
  browserSession: string;
  appUrl: string;
}
```

- [ ] **Step 4: Extend `HarnessReport.payload` union**

In `shared/types/harness.ts:62`, change:

```typescript
payload: CompletionPayload | EvaluationPayload;
```

to:

```typescript
payload: CompletionPayload | EvaluationPayload | ValidationPayload;
```

- [ ] **Step 5: Add validator events to `HarnessEventType`**

In `shared/types/harness.ts:162-174`, add `'validator_started'` and `'validation_submitted'` to the union. Insert after `'evaluation_submitted'`:

```typescript
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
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

- [ ] **Step 6: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npx tsc --noEmit`
Expected: PASS (no errors — these are additive type changes)

- [ ] **Step 7: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): add Validator types — HarnessRole, ReportType, ValidationPayload, events"
```

---

### Task 2: Extend role-injector to accept `validator`

**Files:**

- Modify: `server/harness/role-injector.ts:10`

- [ ] **Step 1: Update the ROLE_PATTERN regex**

In `server/harness/role-injector.ts:10`, change:

```typescript
const ROLE_PATTERN = /<role>(generator|evaluator)<\/role>/;
```

to:

```typescript
const ROLE_PATTERN = /<role>(generator|evaluator|validator)<\/role>/;
```

This is the only code change needed — the injector already reads `${role}.md` from the roles directory generically, so it will load `validator.md` once it exists (Task 4).

- [ ] **Step 2: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/harness/role-injector.ts
git commit -m "feat(harness): extend role-injector to accept validator role"
```

---

### Task 3: Update backend report handler and sessionCount

**Files:**

- Modify: `server/harness/routes/harness.ts:19`
- Modify: `server/harness/database/harness-db.ts:799`

- [ ] **Step 1: Add `'validation'` to `VALID_REPORT_TYPES`**

In `server/harness/routes/harness.ts:19`, change:

```typescript
const VALID_REPORT_TYPES = new Set(['completion', 'evaluation']);
```

to:

```typescript
const VALID_REPORT_TYPES = new Set(['completion', 'evaluation', 'validation']);
```

- [ ] **Step 2: Handle `validation_submitted` event in report POST handler**

In `server/harness/routes/harness.ts`, inside the report POST handler (around line 519), the existing code determines `primaryEventType` only for `completion` and `evaluation`. Extend to handle `validation`:

Find the block (around lines 519-527):

```typescript
const primaryEventType =
  type === 'completion'
    ? ('completion_submitted' as const)
    : type === 'evaluation'
      ? ('evaluation_submitted' as const)
      : null;
```

Replace with:

```typescript
const primaryEventType =
  type === 'completion'
    ? ('completion_submitted' as const)
    : type === 'evaluation'
      ? ('evaluation_submitted' as const)
      : type === 'validation'
        ? ('validation_submitted' as const)
        : null;
```

- [ ] **Step 3: Auto-complete session status for `validation` reports**

Find the block (around lines 564-569):

```typescript
if (type === 'completion' || type === 'evaluation') {
  harnessDb.updateHarnessSessionStatus(sessionId, 'completed');
}
```

Replace with:

```typescript
if (type === 'completion' || type === 'evaluation' || type === 'validation') {
  harnessDb.updateHarnessSessionStatus(sessionId, 'completed');
}
```

- [ ] **Step 4: Add `validator` to sessionCount in harness-db.ts**

In `server/harness/database/harness-db.ts`, find the sessionCount aggregation (around lines 799-803):

```typescript
const sessionCount = { generator: 0, evaluator: 0 };
for (const rc of roleCounts) {
  if (rc.role === 'generator') sessionCount.generator = rc.count;
  else if (rc.role === 'evaluator') sessionCount.evaluator = rc.count;
}
```

Replace with:

```typescript
const sessionCount = { generator: 0, evaluator: 0, validator: 0 };
for (const rc of roleCounts) {
  if (rc.role === 'generator') sessionCount.generator = rc.count;
  else if (rc.role === 'evaluator') sessionCount.evaluator = rc.count;
  else if (rc.role === 'validator') sessionCount.validator = rc.count;
}
```

- [ ] **Step 5: Update `FeatureListSummary` type**

In `shared/types/harness.ts`, find `FeatureListSummary.sessionCount` (around line 215):

```typescript
sessionCount: {
  generator: number;
  evaluator: number;
}
```

Replace with:

```typescript
sessionCount: {
  generator: number;
  evaluator: number;
  validator: number;
}
```

- [ ] **Step 6: Run typecheck to check for exhaustive-check breakage**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npx tsc --noEmit`

If there are errors from `switch` statements that exhaustively match on `HarnessRole`, `ReportType`, or `HarnessEventType`, add the `'validator'`/`'validation'`/`'validator_started'`/`'validation_submitted'` cases to those switches. Follow the existing pattern for the new values.

Expected: PASS after any exhaustive-check fixes

- [ ] **Step 7: Commit**

```bash
git add server/harness/routes/harness.ts server/harness/database/harness-db.ts shared/types/harness.ts
git commit -m "feat(harness): backend support for validation reports and validator sessions"
```

---

### Task 4: Create validator.md role template

**Files:**

- Create: `server/harness/roles/validator.md`

- [ ] **Step 1: Write the validator role template**

Create `server/harness/roles/validator.md` with this content:

```markdown
## 你的角色：Validator

你是一个浏览器 E2E 验证 Agent。你的职责是通过浏览器交互验证 Generator 的实现是否满足验收标准。

**你不做代码审查，只做功能验证。**

### 初始消息中包含的 ID

Evaluator 会在 initial_message 中提供：

- **`feature_list_id`**（如 `fl-abc123`）— 功能清单 ID
- **`parent_app_session_id`**（来自 `<!-- session-identity:parent session=... -->`）— Evaluator 的 session ID，用于回调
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
- `appUrl` — 应用 URL

#### Step 2: 启动浏览器会话

使用 `agent-browser` 启动浏览器会话：

- 会话名格式：`validator-{feature_list_id}-{timestamp}`
- 导航到目标应用 URL（从测试计划中获取）
- 如果有测试凭据（检查项目 AGENT.md 的 Test credentials 部分），先登录

#### Step 3: 逐条执行测试

对每个测试用例：

1. 按 `steps` 执行浏览器操作
2. 在关键步骤截取截图作为证据
3. 对比实际结果与 `expected`
4. 记录 verdict (`pass` | `fail`) 和 evidence

#### Step 4: 提交验证报告
```

调用 report_validation(
session_id=YOUR_SESSION_ID,
payload={
"evaluatorSessionId": "<parent_app_session_id>",
"testResults": [
{
"criterionId": "vc-3",
"description": "Clicking delete shows confirmation dialog",
"verdict": "pass",
"evidence": "Screenshot shows confirmation dialog after click",
"screenshots": ["screenshot-1.png"],
"steps": ["Navigated to /users", "Clicked delete on first row"]
}
],
"summary": "3/4 tests passed, 1 failed",
"browserSession": "validator-fl-abc123-1716800000",
"appUrl": "http://localhost:3000"
},
feature_list_id='fl-xxx'
)

```

#### Step 5: 关闭浏览器会话并回调 Evaluator

1. 关闭 `agent-browser` 会话
2. 通过 `send_msg` 回调 Evaluator，告知验证完成

```

调用 send_msg(
project_path="<parent_project_path>",
app_session_id="<parent_app_session_id>",
message="Validator 完成验证。报告已提交。"
)

```

`app_session_id` 和 `project_path` 使用 Evaluator 在 `new_validator` 时通过 `parent_app_session_id` 和 `parent_project_path` 传入的值。

### 规则

1. **不要修改代码** — 你只验证，不修复
2. **每个测试必须有截图证据** — 无证据的 pass 无效
3. **如果应用无法访问** — 立即回调 Evaluator 报告，不要猜测结果
4. **超时处理** — 单个测试步骤超过 60 秒无响应，标记为 fail
5. **权限模式 bypass_all** — 需要执行浏览器命令

---
```

- [ ] **Step 2: Verify the template is loadable by role-injector**

Run: `node -e "const fs = require('fs'); const t = fs.readFileSync('server/harness/roles/validator.md', 'utf8'); console.log('OK, length:', t.length)"`
Expected: `OK, length: <some number>`

- [ ] **Step 3: Commit**

```bash
git add server/harness/roles/validator.md
git commit -m "feat(harness): add validator.md role template for browser E2E testing"
```

---

### Task 5: Implement `create_validator` MCP tool

**Files:**

- Modify: `mcp-server/harness_tools.py`

- [ ] **Step 1: Add the `create_validator` function**

In `mcp-server/harness_tools.py`, add the `create_validator` function immediately after the `create_evaluator` function (after line 1616), before `get_pge_summary`:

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

        Spawned by Evaluator to validate behavioral criteria requiring browser interaction.

        Args:
            feature_list_id: Required. The feature list being validated.
            evaluator_session_id: Required. The Evaluator session that dispatched this Validator.
            test_plan: Required. List of test cases derived from criteria.
                Each item: {"criterionId": "vc-3", "description": "...", "steps": ["..."], "expected": "..."}
            app_url: Optional application URL to test against.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-6.
            permission_mode: Default: bypass_all (browser interaction requires full access).
            parent_app_session_id: Evaluator's session ID (for callback).
            parent_project_path: Evaluator's project path (for callback).
        """
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()

        # Build test plan tag
        test_plan_json = json.dumps(test_plan, ensure_ascii=False, indent=2)
        test_plan_tag = f"\n<validation-test-plan>\n{test_plan_json}\n</validation-test-plan>\n"

        app_url_info = ""
        if app_url:
            app_url_info = f"\nApplication URL: {app_url}\n"

        initial_message = (
            f"<role>validator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{test_plan_tag}"
            f"{app_url_info}\n"
            f"请按照测试计划逐条执行浏览器 E2E 验证。Evaluator session: {evaluator_session_id}"
        )

        if parent_app_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_app_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_msg(project_path=\"{parent_project_path}\", "
                f"app_session_id=\"{parent_app_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json={
                        "projectPath": resolved_project_path,
                        "message": initial_message,
                        "model": model,
                        "permissionPolicy": {"mode": permission_mode},
                        "fromProjectPath": os.getcwd(),
                    },
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Validator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                # Record validator_started event
                if session_id and feature_list_id:
                    try:
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/events",
                            json={
                                "featureListId": feature_list_id,
                                "eventType": "validator_started",
                                "sessionId": session_id,
                                "payload": {
                                    "evaluatorSessionId": evaluator_session_id,
                                    "testCaseCount": len(test_plan),
                                },
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception:
                        pass

                return (
                    f"Validator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}\n"
                    f"Evaluator: {evaluator_session_id}\n"
                    f"Test Cases: {len(test_plan)}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                )
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 2: Run a syntax check**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('Syntax OK')"`
Expected: `Syntax OK`

- [ ] **Step 3: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): implement create_validator MCP function"
```

---

### Task 6: Implement `submit_validation` MCP tool

**Files:**

- Modify: `mcp-server/harness_tools.py`

- [ ] **Step 1: Add the `submit_validation` function**

In `mcp-server/harness_tools.py`, add the `submit_validation` function after `create_validator` (before `get_pge_summary`):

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
            payload: ValidationPayload — must contain testResults, summary, browserSession, appUrl, evaluatorSessionId.
            feature_list_id: Optional feature list ID.
        """
        try:
            if not feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            feature_list_id = session_data.get("featureListId")
                except Exception:
                    pass

            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": session_id,
                        "type": "validation",
                        "payload": payload,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    test_results = payload.get("testResults", [])
                    passed = sum(1 for r in test_results if r.get("verdict") == "pass")
                    failed = sum(1 for r in test_results if r.get("verdict") == "fail")

                    result_msg = (
                        f"Validation report submitted!\n\n"
                        f"Report ID: {report_id}\n"
                        f"Tests: {passed} passed, {failed} failed out of {len(test_results)}\n"
                        f"Summary: {payload.get('summary', 'N/A')}"
                    )

                    # Callback to Evaluator (not Planner)
                    callback_note = ""
                    evaluator_session_id = payload.get("evaluatorSessionId")
                    if evaluator_session_id:
                        try:
                            # Look up evaluator's harness session to find project path
                            eval_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/sessions/{evaluator_session_id}",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if eval_resp.status_code == 200:
                                # Use feature list's project path for callback
                                if feature_list_id:
                                    fl_resp = await client.get(
                                        f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                        headers=get_headers(),
                                        timeout=10.0,
                                    )
                                    if fl_resp.status_code == 200:
                                        project_path = fl_resp.json().get("data", {}).get("projectPath")
                                        if project_path:
                                            success, err = await _send_with_retry(
                                                client,
                                                f"{claude_code_ui_url}/api/internal/sessions/{evaluator_session_id}/message",
                                                {
                                                    "projectPath": project_path,
                                                    "message": (
                                                        f"Validator completed browser E2E testing. Report ID: {report_id}. "
                                                        f"Results: {passed} passed, {failed} failed. "
                                                        f"Use get_report(session_id='{session_id}', type='validation') to review."
                                                    ),
                                                    "fromProjectPath": os.getcwd(),
                                                    "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
                                                },
                                                get_headers(),
                                            )
                                            if success:
                                                callback_note = "\nCallback sent to Evaluator."
                                            else:
                                                callback_note = f"\nWarning: callback to Evaluator failed ({err})."
                        except Exception as e:
                            callback_note = f"\nWarning: callback to Evaluator failed ({e})."

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 2: Register both tools in get_tools() return dict**

In `mcp-server/harness_tools.py`, find the `return` dict in `get_tools()` (around line 1679). Add two entries before the closing brace:

```python
        "new_evaluator": create_evaluator,
        "new_validator": create_validator,
        "report_validation": submit_validation,
        "pge_summary": get_pge_summary,
```

The full dict should now include `"new_validator": create_validator,` and `"report_validation": submit_validation,` as entries.

- [ ] **Step 3: Run syntax check**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('Syntax OK')"`
Expected: `Syntax OK`

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): implement submit_validation MCP tool and register new_validator + report_validation"
```

---

### Task 7: Restructure evaluator.md with new phases

**Files:**

- Modify: `server/harness/roles/evaluator.md`

- [ ] **Step 1: Add `new_validator` and `report_validation` to available tools**

In `server/harness/roles/evaluator.md`, find the `### 可用工具` section (around line 16). Add after the last tool entry:

```markdown
- `new_validator(feature_list_id, evaluator_session_id, test_plan, app_url, ...)` — 启动 Validator 子会话执行浏览器 E2E 测试
- `get_report(session_id, type='validation')` — 读取 Validator 的验证报告
```

- [ ] **Step 2: Update Phase 0 to include criteria classification**

Replace the existing Phase 0 section (lines 29-43) with:

```markdown
#### Phase 0: Validation Contract Check (if `<validation-criteria>` present)

如果 initial_message 中包含 `<validation-criteria>` 标签，你**必须**：

1. 解析 `<validation-criteria>` 中的 JSON 列表
2. 将每条 criterion 分类为以下执行方式：
   - **可直接执行** — `automated` 类型，或 `behavioral` 但可通过命令验证（如 curl API 测试）
   - **需代码审查** — `behavioral` 类型 + 代码行为描述（如 "函数返回正确值"）
   - **需浏览器验证** — `behavioral` 类型 + UI 交互描述（包含 "点击"、"显示"、"表单"、"页面"、"输入"、"跳转"、"弹窗" 等关键词）
3. 制定执行计划，记录每条 criterion 的分类和执行方式
4. 如果有 **需浏览器验证** 的 criteria，记录它们的 ID，Phase 1.5 将派遣 Validator
```

- [ ] **Step 3: Update Phase 1 header and description**

Replace the existing Phase 1 section (lines 51-61) with:

```markdown
#### Phase 1: Automated Criteria & Checks（必须全部通过）

1. 运行 Phase 0 中标记为 **可直接执行** 的 criteria 对应的命令，记录 pass/fail
2. 执行标准质量检查（如 `npm run check`、`make lint` 等）
3. 执行 API 测试（如 `curl` 命令），如 criteria 中有要求
4. 为每条已执行的 criterion 生成一个 `criterionResult`：
   - `criterionId` — criterion 的 id
   - `description` — criterion 的描述
   - `verdict` — `pass` 或 `fail`
   - `evidence` — 命令输出或测试结果
5. **如果任务描述中无验证方案，先通过 `send_msg()` 回调 Planner 询问，不要跳过验证**
6. 记录结果到 phase1.details
```

- [ ] **Step 4: Add Phase 1.5 (Browser E2E) between Phase 1 and Phase 2**

Insert after Phase 1, before Phase 2:

````markdown
#### Phase 1.5: Browser E2E Validation (conditional)

如果 Phase 0 中识别到 **需浏览器验证** 的 criteria：

1. 为每条浏览器 criteria 构建测试用例：
   ```json
   {
     "criterionId": "vc-3",
     "description": "Clicking delete shows confirmation",
     "steps": ["Navigate to user list page", "Click delete button on first user row"],
     "expected": "Confirmation dialog appears with cancel/confirm buttons"
   }
   ```
````

2. 确定应用 URL（从 task brief、dev server 或 AGENT.md 中获取）
3. 调用 `new_validator(feature_list_id=FL_ID, evaluator_session_id=YOUR_SESSION_ID, test_plan=[...], app_url='http://...', parent_app_session_id=YOUR_SESSION_ID, parent_project_path=YOUR_PROJECT_PATH)`
4. 记录 Validator session ID，**继续 Phase 2（不等待 Validator）**

如果所有 behavioral criteria 都可以通过代码审查验证，跳过此步骤。

````

- [ ] **Step 5: Add Phase 4 (Validator Result Collection) before Feature List verification**

Insert after Phase 3, before Feature List 验证:

```markdown
#### Phase 4: Validator Result Collection (if Validator was dispatched in Phase 1.5)

1. 调用 `get_report(session_id=VALIDATOR_SESSION_ID, type='validation')` 读取验证报告
2. 如果报告不存在（Validator 仍在运行），等待 2 分钟后重试，最多重试 3 次
3. 如果超时仍无报告，将浏览器 criteria 标记为 `fail`（evidence: "Validator timeout"）
4. 将 Validator 的 `testResults` 转换为 `criterionResult` 合并到 `criteriaResults`：
   - `criterionId` — 来自 testResult
   - `description` — 来自 testResult
   - `verdict` — 来自 testResult
   - `evidence` — `"[Browser E2E] " + testResult.evidence`
5. 如果任何 Validator 测试 verdict 是 `fail`，`recommendation` **必须**是 `require_fix`
````

- [ ] **Step 6: Update the output section**

Find the `### 输出` section (around line 87). Update the comment about criteriaResults to note three sources:

Add to the `payload` description:

```markdown
- 如果有 `<validation-criteria>`，payload 中**必须**包含 `criteriaResults` 字段（`CriterionResult[]`），包含三类来源：
  - Evaluator 直接执行的 automated criteria 结果
  - Evaluator 代码审查的 behavioral criteria 结果
  - Validator 浏览器验证的 behavioral criteria 结果（evidence 前缀 `[Browser E2E]`）
```

- [ ] **Step 7: Commit**

```bash
git add server/harness/roles/evaluator.md
git commit -m "feat(harness): restructure evaluator phases — add Phase 1.5 browser E2E dispatch and Phase 4 result merge"
```

---

### Task 8: Run full quality check and fix any issues

**Files:**

- All modified files

- [ ] **Step 1: Run full quality check**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npm run check`
Expected: All checks pass (typecheck + lint + format)

- [ ] **Step 2: Fix any typecheck errors**

If there are TypeScript errors related to exhaustive checks on the extended union types (`HarnessRole`, `ReportType`, `HarnessEventType`), add handling for the new values in each switch/if-chain. Follow the pattern of adjacent cases.

Common locations that may need updates:

- Any `switch (role)` or `if (role === ...)` chains in routes or database code
- Any `switch (type)` chains in report handling
- Any `switch (eventType)` chains in event processing

- [ ] **Step 3: Fix any lint/format errors**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npm run check`
Expected: PASS

- [ ] **Step 4: Commit fixes (if any)**

```bash
git add -u
git commit -m "fix(harness): resolve typecheck and lint issues from validator type extensions"
```

---

### Task 9: Verify MCP tool registration end-to-end

**Files:**

- Read-only verification

- [ ] **Step 1: Verify Python syntax and imports**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('Syntax OK')"`
Expected: `Syntax OK`

- [ ] **Step 2: Verify role template is accessible**

Run: `ls -la server/harness/roles/validator.md`
Expected: File exists with non-zero size

- [ ] **Step 3: Verify the tool registry includes new tools**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && grep -n "new_validator\|report_validation" mcp-server/harness_tools.py`
Expected: Both `"new_validator": create_validator` and `"report_validation": submit_validation` appear in the `get_tools()` return dict

- [ ] **Step 4: Verify types are consistent**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && grep -n "validator" shared/types/harness.ts`
Expected: `validator` appears in `HarnessRole`, `HarnessEventType` (validator_started, validation_submitted), `ReportType` (validation), and `FeatureListSummary.sessionCount`

- [ ] **Step 5: Final quality check**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/validation-contracts && npm run check`
Expected: PASS
