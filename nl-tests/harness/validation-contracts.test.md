# Validation Contracts & Auto-heal E2E 测试

## 测试目标

验证 `feature/validation-contracts` 分支实现的以下核心功能：

1. **Validation Contracts** — FL 级别 criteria 的创建、持久化、追加
2. **Evaluator Criteria Injection** — criteria 注入 Evaluator 会话
3. **Validator Sub-role** — 浏览器 E2E 验证子角色的创建与报告提交
4. **Auto-heal Loop** — 迭代上下文、安全阀、fix context 注入
5. **Frontend UI** — FloatingHarness 报告/时间线正确展示新类型数据

## 测试环境

### 占位符

| 占位符             | 说明         | 获取方式                           |
| ------------------ | ------------ | ---------------------------------- |
| `${client_url}`    | 前端应用 URL | `npm run dev:status` → Client URL  |
| `${server_url}`    | 后端 API URL | `npm run dev:status` → Server Port |
| `${test_username}` | 测试用户名   | `test`                             |
| `${test_password}` | 测试密码     | `test1234`                         |

### 前置条件

- 开发服务器已启动 (`npm run dev:status` → Running)
- 使用测试账户 `${test_username}` / `${test_password}` 登录
- 无其他 harness 活跃 feature list（避免干扰）

---

# 测试组 A：Validation Criteria API 数据流

> 验证方式：API 调用 + 浏览器查看 Harness UI
>
> 执行模式：串行

## 测试 A1：创建带 validation_criteria 的 Feature List

### 测试场景 (Gherkin)

```gherkin
Feature: 带验证合约的功能清单创建
  As a Planner Agent
  I want to 在创建 feature list 时附带 validation criteria
  So that Evaluator 有明确的验收标准

Scenario: fl_create 携带 validation_criteria
  Given API 服务正常运行
  When 通过 API 创建带 validation_criteria 的 feature list
  Then 返回成功，criteria 被持久化
  And 通过 fl_get 可以读取回 criteria
```

### 测试步骤

1. 调用 `POST ${server_url}/api/internal/harness/feature-lists`：
   ```json
   {
     "id": "fl-e2e-vc-001",
     "sessionId": "app-e2e-test",
     "projectPath": "/tmp/e2e-test",
     "name": "E2E Validation Contracts Test",
     "description": "测试 validation criteria 的创建",
     "features": [
       { "name": "Feature Alpha", "description": "Test feature A" },
       { "name": "Feature Beta", "description": "Test feature B" }
     ],
     "validationCriteria": [
       { "id": "vc-1", "type": "automated", "description": "npm run check passes" },
       {
         "id": "vc-2",
         "type": "behavioral",
         "description": "User can click the save button and see a success toast"
       },
       {
         "id": "vc-3",
         "type": "automated",
         "description": "API endpoint returns 200 for valid input"
       }
     ],
     "maxIterations": 5
   }
   ```
2. 验证 HTTP 响应 201 且 body 含 `success: true`
3. 调用 `GET ${server_url}/api/internal/harness/feature-lists/fl-e2e-vc-001`
4. 验证返回的 `data.validationCriteria` 数组长度为 3
5. 验证 `data.maxIterations` 等于 5
6. 验证每条 criterion 的 `id`、`type`、`description` 字段完整

### 预期结果

- POST 返回 201
- GET 返回的 `validationCriteria` 含 3 条 criterion
- `maxIterations` 为 5

### 清理

- 调用 `DELETE ${server_url}/api/internal/harness/feature-lists/fl-e2e-vc-001`（软删除）

---

## 测试 A2：fl_add_criteria 追加 Criteria

### 测试场景 (Gherkin)

```gherkin
Feature: 追加验证条件
  As a Planner Agent
  I want to 在 feature list 创建后追加额外的 validation criteria
  So that 验收标准可以随设计演进

Scenario: 追加 criteria 到已有 FL
  Given 存在一个带 2 条 criteria 的 feature list
  When 追加 1 条新 criteria
  Then criteria 总数变为 3
  And 原有 criteria 保持不变
```

### 测试步骤

1. 创建 feature list `fl-e2e-vc-002`，附带 2 条 criteria：
   ```json
   {
     "validationCriteria": [
       { "id": "vc-a", "type": "automated", "description": "Lint passes" },
       { "id": "vc-b", "type": "behavioral", "description": "Page loads within 3s" }
     ]
   }
   ```
2. 调用 `POST ${server_url}/api/internal/harness/feature-lists/fl-e2e-vc-002/criteria`：
   ```json
   {
     "criteria": [
       {
         "id": "vc-c",
         "type": "behavioral",
         "description": "Form validation shows error on empty submit"
       }
     ]
   }
   ```
3. 验证返回 `{ success: true, criteriaCount: 3 }`
4. 调用 GET 确认所有 3 条 criteria 存在且内容正确

### 预期结果

- 追加后 criteriaCount = 3
- 原 criteria (vc-a, vc-b) 未被覆盖
- 新 criteria (vc-c) 正确持久化

### 清理

- 软删除 `fl-e2e-vc-002`

---

## 测试 A3：fl_add_criteria 接受自由文本 acceptance_criteria

### 测试场景 (Gherkin)

```gherkin
Feature: 自由文本 criteria 保留
  As a Planner Agent
  I want to 传入字符串数组形式的 acceptance_criteria
  So that 简写形式也能被保存

Scenario: 字符串数组格式 criteria
  Given 存在一个 feature list
  When 追加字符串数组形式的 criteria
  Then 每条字符串被转为带自动 ID 的 criterion 对象
```

### 测试步骤

1. 创建 feature list `fl-e2e-vc-003`（无初始 criteria）
2. 调用 `POST ${server_url}/api/internal/harness/feature-lists/fl-e2e-vc-003/criteria`：
   ```json
   {
     "criteria": ["Build succeeds", "No regressions in existing tests"]
   }
   ```
3. 调用 GET 读取 criteria
4. 验证每条被转换为 `{ id: "vc-...", description: "..." }` 格式的对象

### 预期结果

- 字符串被转换为 criterion 对象
- 每条有唯一 id 和 description

### 清理

- 软删除 `fl-e2e-vc-003`

---

# 测试组 B：Validation Report 提交与存储

> 验证方式：API 调用
>
> 执行模式：串行

## 测试 B1：提交 validation 类型报告

### 测试场景 (Gherkin)

```gherkin
Feature: Validation 报告提交
  As a Validator Agent
  I want to 提交浏览器 E2E 测试的验证报告
  So that Evaluator 能获取验证结果

Scenario: 提交包含 testResults 的 validation 报告
  Given 存在关联的 feature list 和 harness session
  When Validator 提交 validation 报告
  Then 报告类型为 "validation"
  And testResults 被正确保存
  And 时间线记录 validation_submitted 事件
```

### 测试步骤

1. 创建 feature list `fl-e2e-val-001`
2. 注册 harness session：`POST ${server_url}/api/internal/harness/sessions`
   ```json
   {
     "sessionId": "app-validator-e2e-001",
     "featureListId": "fl-e2e-val-001",
     "role": "validator"
   }
   ```
3. 提交 validation 报告：`POST ${server_url}/api/internal/harness/reports`
   ```json
   {
     "id": "rpt-e2e-val-001",
     "sessionId": "app-validator-e2e-001",
     "type": "validation",
     "featureListId": "fl-e2e-val-001",
     "payload": {
       "evaluatorSessionId": "app-evaluator-e2e-001",
       "testResults": [
         {
           "criterionId": "vc-1",
           "description": "Login form displays correctly",
           "verdict": "pass",
           "evidence": "Screenshot shows login form with all elements",
           "steps": ["Navigate to /login", "Check form elements"]
         },
         {
           "criterionId": "vc-2",
           "description": "Submit button triggers validation",
           "verdict": "fail",
           "evidence": "No error message shown on empty submit",
           "steps": ["Click submit without entering data"]
         }
       ],
       "summary": "1/2 tests passed, 1 failed",
       "browserSession": "validator-fl-e2e-val-001-1716800000",
       "appUrl": "http://localhost:5174"
     }
   }
   ```
4. 验证 HTTP 201
5. 调用 `GET ${server_url}/api/internal/harness/reports/by-session/app-validator-e2e-001?type=validation`
6. 验证报告存在且 payload.testResults 含 2 条记录
7. 查询事件：`GET ${server_url}/api/internal/harness/events?featureListId=fl-e2e-val-001`
8. 验证存在 `validation_submitted` 事件

### 预期结果

- 报告成功保存，类型为 `validation`
- testResults 包含 pass 和 fail 记录
- 时间线有 `validation_submitted` 事件

### 清理

- 软删除 `fl-e2e-val-001`

---

## 测试 B2：evaluation 报告覆盖率校验 (criteria coverage warning)

### 测试场景 (Gherkin)

```gherkin
Feature: 评审报告覆盖率校验
  As the System
  I want to 当 evaluation 报告缺少 criteria 覆盖时产生警告
  So that Evaluator 不会遗漏验证项

Scenario: 提交缺少部分 criteriaResults 的 evaluation 报告
  Given FL 有 3 条 criteria
  When Evaluator 提交仅覆盖 2 条的 evaluation
  Then 报告仍提交成功（警告不阻塞）
  And 服务器日志中包含 coverage 警告
```

### 测试步骤

1. 创建 FL `fl-e2e-cov-001`，含 3 条 criteria (vc-1, vc-2, vc-3)
2. 注册 evaluator session
3. 提交 evaluation 报告，`criteriaResults` 仅覆盖 vc-1 和vc-2（缺 vc-3）
4. 验证 HTTP 201（报告提交成功，不因覆盖不全而拒绝）
5. 验证报告可通过 GET 读取

### 预期结果

- 报告提交成功（201）
- 系统产生覆盖率警告（日志级别 warn）
- 报告正常保存

### 清理

- 软删除 `fl-e2e-cov-001`

---

# 测试组 C：Harness 事件验证

> 验证方式：API 调用
>
> 执行模式：串行

## 测试 C1：validator_started 事件

### 测试场景 (Gherkin)

```gherkin
Feature: Validator 启动事件记录
  As the System
  I want to 在 Validator 会话创建时自动记录 validator_started 事件
  So that 时间线能反映完整的 PGE 生命周期

Scenario: 手动提交 validator_started 事件
  Given 存在 feature list
  When 提交 validator_started 事件
  Then 事件被成功记录
  And 包含 evaluatorSessionId 和 testCaseCount
```

### 测试步骤

1. 创建 FL `fl-e2e-evt-001`
2. 提交事件 `POST ${server_url}/api/internal/harness/events`：
   ```json
   {
     "featureListId": "fl-e2e-evt-001",
     "eventType": "validator_started",
     "sessionId": "app-validator-e2e-evt-001",
     "payload": {
       "evaluatorSessionId": "app-evaluator-e2e-evt-001",
       "testCaseCount": 4
     }
   }
   ```
3. 验证 HTTP 201
4. 查询事件列表，确认 `validator_started` 存在

### 预期结果

- 事件创建成功
- 事件 payload 包含正确的 evaluatorSessionId 和 testCaseCount

---

## 测试 C2：auto_heal_triggered 和 max_iterations_reached 事件

### 测试场景 (Gherkin)

```gherkin
Feature: 自动修复循环事件
  As the System
  I want to 记录 auto_heal_triggered 和 max_iterations_reached 事件
  So that 运维可以追踪迭代循环状态

Scenario: 自动修复和最大迭代事件
  Given 存在 feature list
  When 分别提交 auto_heal_triggered 和 max_iterations_reached 事件
  Then 两个事件都被成功记录
```

### 测试步骤

1. 创建 FL `fl-e2e-evt-002`
2. 提交 `auto_heal_triggered` 事件：
   ```json
   {
     "featureListId": "fl-e2e-evt-002",
     "eventType": "auto_heal_triggered",
     "payload": {
       "previousEvaluationSessionId": "app-eval-prev",
       "failedCriteriaCount": 2,
       "issueCount": 5
     }
   }
   ```
3. 提交 `max_iterations_reached` 事件：
   ```json
   {
     "featureListId": "fl-e2e-evt-002",
     "eventType": "max_iterations_reached",
     "payload": {
       "currentIteration": 3,
       "maxIterations": 3
     }
   }
   ```
4. 查询事件列表，确认两个事件类型都存在

### 预期结果

- 两种事件类型均被正确记录
- payload 数据完整

---

## 测试 C3：拒绝非法 eventType

### 测试场景 (Gherkin)

```gherkin
Feature: 事件类型校验
  As the System
  I want to 拒绝未在白名单中的 eventType
  So that 事件数据保持一致性

Scenario: 提交非法的 eventType
  Given API 服务正常
  When 提交 eventType 为 "invalid_event" 的事件
  Then 返回 400 错误
  And 错误消息包含有效 eventType 列表
```

### 测试步骤

1. 提交事件：
   ```json
   {
     "featureListId": "fl-any",
     "eventType": "invalid_event",
     "payload": {}
   }
   ```
2. 验证返回 HTTP 400
3. 验证错误消息包含 `"invalid eventType"`

### 预期结果

- HTTP 400
- 错误消息列出有效的 eventType

---

# 测试组 D：Safety Valve（安全阀）

> 验证方式：API 调用模拟 PGE 迭代
>
> 执行模式：串行

## 测试 D1：Generator 迭代超过 maxIterations 时触发安全阀

### 测试场景 (Gherkin)

```gherkin
Feature: 安全阀防止无限循环
  As the System
  I want to 在 Generator 迭代次数达到 maxIterations 时阻止新建 Generator
  So that PGE 循环不会无限运行

Scenario: 达到 maxIterations 后 new_generator 被拒绝
  Given FL 的 maxIterations 设为 2
  And 已有 2 个 generator session 注册在该 FL 下
  When 尝试通过 MCP new_generator 创建第 3 个 Generator
  Then 返回安全阀触发消息
  And 时间线记录 max_iterations_reached 事件
```

### 测试步骤

1. 创建 FL `fl-e2e-sv-001`，设 `maxIterations: 2`
2. 注册 2 个 generator sessions：
   ```
   POST /harness/sessions { sessionId: "gen-1", featureListId: "fl-e2e-sv-001", role: "generator" }
   POST /harness/sessions { sessionId: "gen-2", featureListId: "fl-e2e-sv-001", role: "generator" }
   ```
3. 通过 MCP tool `new_generator` 尝试创建第 3 个 Generator（需通过 Python MCP 客户端或模拟 API 调用）
4. 验证返回消息包含 `"Safety valve triggered"` 和 `"max iterations reached"`
5. 查询事件，确认 `max_iterations_reached` 被记录

### 预期结果

- 第 3 次 new_generator 调用被阻止
- 返回消息包含安全阀警告
- 事件时间线记录 `max_iterations_reached`

### 注意

- 此测试需通过 MCP 调用或直接模拟 Python 函数调用
- 如无法直接调用 MCP，可通过验证底层 API 的 session count 逻辑来间接覆盖

---

# 测试组 E：Report Type 扩展

> 验证方式：API 调用
>
> 执行模式：独立执行

## 测试 E1：报告类型白名单验证

### 测试场景 (Gherkin)

```gherkin
Feature: 报告类型白名单
  As the System
  I want to 接受 completion、evaluation、validation 三种报告类型
  So that 新增的 validation 类型被正确支持

Scenario Outline: 提交不同类型的报告
  Given API 服务正常
  When 提交 type 为 <type> 的报告
  Then 返回 <status>

Examples:
  | type        | status |
  | completion  | 201    |
  | evaluation  | 201    |
  | validation  | 201    |
  | unknown     | 400    |
```

### 测试步骤

1. 分别提交 `completion`、`evaluation`（需附 recommendation）、`validation`、`unknown` 类型报告
2. 验证前三种返回 201，最后一种返回 400

### 预期结果

- `validation` 作为新增类型被正确接受
- 非法类型被拒绝

---

# 测试组 F：Evaluator Criteria Injection

> 验证方式：API 调用 + 检查 Evaluator 会话 initial_message
>
> 执行模式：串行

## 测试 F1：Evaluator 创建时注入 validation-criteria 标签

### 测试场景 (Gherkin)

```gherkin
Feature: Evaluator 会话 criteria 注入
  As the System
  I want to 在 new_evaluator 创建会话时自动注入 <validation-criteria> 标签
  So that Evaluator 能按 criteria 执行 Phase 0 分类

Scenario: 带 criteria 的 FL 创建 Evaluator
  Given FL 包含 validation criteria
  When 通过 new_evaluator MCP tool 创建 Evaluator 会话
  Then Evaluator 的 initial_message 中包含 <validation-criteria> 标签
  And 标签内容为 JSON 格式的 criteria 列表
```

### 测试步骤

1. 创建 FL `fl-e2e-inj-001`，含 criteria
2. 通过 MCP `new_evaluator` 创建 Evaluator（或模拟 create_evaluator 逻辑）
3. 检查创建请求中 `message` 参数是否包含 `<validation-criteria>` 标签
4. 验证标签内的 JSON 与 FL 的 criteria 一致

### 注意

- 此测试最可靠的方式是通过 MCP 调用后检查会话的 initial message
- 也可通过 `session_msgs` 查看首条消息内容

---

# 测试组 G：Fix Context Injection（修复上下文注入）

> 验证方式：API 调用
>
> 执行模式：串行

## 测试 G1：new_generator 带 previous_evaluation_session_id 时注入 fix-context

### 测试场景 (Gherkin)

```gherkin
Feature: 修复上下文注入
  As the System
  I want to 在 auto-heal 创建新 Generator 时注入上次评审的失败信息
  So that Generator 能针对性修复问题

Scenario: Auto-heal Generator 接收 fix context
  Given 存在上一轮 Evaluator 的 evaluation 报告（recommendation: require_fix）
  When new_generator 传入 previous_evaluation_session_id
  Then Generator 的 initial_message 包含 <fix-context> 标签
  And 标签内含 failedCriteria 和 issues 信息
  And 时间线记录 auto_heal_triggered 事件
```

### 测试步骤

1. 创建 FL `fl-e2e-fix-001`，含 criteria
2. 注册 evaluator session `app-eval-fix-001`
3. 提交 evaluation 报告（recommendation: `require_fix`），payload 含：
   ```json
   {
     "criteriaResults": [
       { "criterionId": "vc-1", "verdict": "pass", "evidence": "ok" },
       { "criterionId": "vc-2", "verdict": "fail", "evidence": "button not found" }
     ],
     "issues": [
       {
         "severity": "high",
         "file": "src/App.tsx",
         "line": 42,
         "description": "Missing null check"
       }
     ],
     "summary": "1 failed criterion, 1 high-severity issue"
   }
   ```
4. 通过 MCP `new_generator` 传入 `previous_evaluation_session_id="app-eval-fix-001"`
5. 检查生成的 Generator 会话 initial_message 中包含 `<fix-context>`
6. 验证 fix-context 含 `failedCriteria`（仅 vc-2）和 `issues`

### 预期结果

- Generator initial_message 包含 `<fix-context>` 标签
- fix-context 精确包含失败的 criteria 和 issues
- 时间线记录 `auto_heal_triggered`

---

# 测试组 H：Frontend FloatingHarness UI

> 验证方式：agent-browser 浏览器交互
>
> 执行模式：串行（需先准备数据再验证 UI）

## 测试 H1：FloatingHarness 报告标签展示 validation 类型报告

### 测试场景 (Gherkin)

```gherkin
Feature: Harness UI 展示 validation 报告
  As a 用户
  I want to 在 FloatingHarness 的报告标签中看到 validation 类型的报告
  So that 我能了解浏览器 E2E 测试的结果

Scenario: 查看 validation 报告详情
  Given 存在包含 validation 报告的 feature list
  When 打开 FloatingHarness 面板的报告标签
  Then 能看到 validation 类型的报告卡片
  And 卡片展示 testResults 的 pass/fail 统计
```

### 前置条件

- 已有包含 validation 报告的 FL（通过 API 预置数据）

### 测试步骤

1. 通过 API 创建 FL + validation 报告（数据准备）
2. 使用 `agent-browser --session validation-ui-h1` 打开 `${client_url}`
3. 登录测试账户
4. 导航到含活跃 harness 数据的会话
5. 打开 FloatingHarness 面板（点击 harness 图标）
6. 切换到"报告"标签
7. 验证列表中存在类型为 `validation` 的报告卡片
8. 验证卡片展示 testResults 摘要信息

### 预期结果

- 报告列表渲染 validation 类型报告
- 报告卡片显示测试通过/失败统计

### 元素定位

| 元素描述             | CSS 选择器                       | 备用定位                   |
| -------------------- | -------------------------------- | -------------------------- |
| Harness 面板触发按钮 | `[data-testid="harness-toggle"]` | 含 harness/任务 图标的按钮 |
| 报告标签             | `[data-tab="reports"]`           | 包含"报告"文字的标签按钮   |
| 报告卡片             | `.report-card`                   | 含报告 ID 的卡片容器       |

### 清理

- 关闭 agent-browser session: `agent-browser --session validation-ui-h1 close`

---

## 测试 H2：FloatingHarness 时间线展示新增事件类型

### 测试场景 (Gherkin)

```gherkin
Feature: Harness 时间线展示新事件
  As a 用户
  I want to 在时间线中看到 validator_started、validation_submitted、auto_heal_triggered 等事件
  So that 我能追踪完整的 PGE+Validator 工作流

Scenario: 时间线展示 validator 相关事件
  Given 存在包含 validator 事件的 FL
  When 打开 FloatingHarness 的时间线标签
  Then 能看到 validator_started 事件
  And 能看到 validation_submitted 事件
  And 事件按时间顺序排列
```

### 前置条件

- 已有包含多种事件的 FL

### 测试步骤

1. 通过 API 创建 FL 并注入系列事件（generator_started → completion_submitted → evaluator_started → validator_started → validation_submitted）
2. 使用 `agent-browser --session validation-ui-h2` 打开 `${client_url}`
3. 登录、导航到相关会话
4. 打开 FloatingHarness → 时间线标签
5. 验证事件列表中包含 `validator_started` 和 `validation_submitted`
6. 验证事件时间顺序正确

### 预期结果

- 时间线渲染所有新增事件类型
- 事件展示 payload 概要信息（如 testCaseCount）
- 时间顺序正确

### 清理

- 关闭 agent-browser session

---

## 测试 H3：FloatingHarness 会话标签展示 validator 角色

### 测试场景 (Gherkin)

```gherkin
Feature: Harness 会话标签展示 validator 角色
  As a 用户
  I want to 在会话标签中看到 validator 角色的会话
  So that 我知道哪些会话是浏览器验证会话

Scenario: 会话列表中出现 validator 会话
  Given 存在 validator 角色的 harness session
  When 打开 FloatingHarness 的会话标签
  Then 能看到 role 为 validator 的会话
  And 角色标签显示为 validator（与 generator/evaluator 区分）
```

### 测试步骤

1. 通过 API 注册 validator session
2. 打开 FloatingHarness → 会话标签
3. 验证 validator 会话出现在列表中
4. 验证角色标签 (badge) 正确显示为 `validator`

### 预期结果

- 会话列表包含 validator 角色的会话
- 角色标签文字和样式与 generator/evaluator 不同

---

# 测试组 I：Structured Handoff（Generator 结构化交付）

> 验证方式：API 调用
>
> 执行模式：串行

## 测试 I1：completion 报告含 handoff 字段

### 测试场景 (Gherkin)

```gherkin
Feature: Generator 结构化交付报告
  As a Generator Agent
  I want to 在 completion 报告中包含 handoff 信息
  So that Evaluator 能快速了解交付要点

Scenario: completion 报告包含 handoff
  Given Generator 完成工作
  When 提交包含 handoff 字段的 completion 报告
  Then handoff 信息被正确保存在报告 payload 中
```

### 测试步骤

1. 创建 FL `fl-e2e-ho-001`
2. 注册 generator session
3. 提交 completion 报告：
   ```json
   {
     "id": "rpt-e2e-ho-001",
     "sessionId": "app-gen-ho-001",
     "type": "completion",
     "featureListId": "fl-e2e-ho-001",
     "payload": {
       "status": "completed",
       "summary": "All features implemented",
       "handoff": {
         "verificationCommands": ["npm run check", "npm run test"],
         "changedFiles": ["src/App.tsx", "server/routes/api.ts"],
         "testInstructions": "Run npm run check to verify all quality gates pass",
         "riskAreas": ["Database migration may need manual review"]
       }
     }
   }
   ```
4. 读取报告，验证 `payload.handoff` 完整

### 预期结果

- handoff 字段 4 个子字段均被保存
- 报告 payload 结构完整

---

# 测试组 J：Evaluator 迭代上下文回调

> 验证方式：API 调用模拟完整 PGE 循环
>
> 执行模式：串行

## 测试 J1：evaluation 回调消息含 iteration context

### 测试场景 (Gherkin)

```gherkin
Feature: 评审回调含迭代上下文
  As the System
  I want to Evaluator 的回调消息中包含迭代进度和失败 criteria
  So that Planner 能做出是否 auto-heal 的决策

Scenario: require_fix 回调含迭代信息
  Given FL 的 maxIterations 为 3，当前是第 1 次迭代
  When Evaluator 提交 require_fix 评审
  Then 回调消息包含 "1/3" 迭代进度
  And 包含 "Auto-heal eligible" 提示
```

### 测试步骤

1. 创建 FL `fl-e2e-iter-001`，maxIterations=3
2. 注册 generator session（iteration 1）
3. 注册 evaluator session
4. 提交 evaluation（recommendation: require_fix），带 criteriaResults
5. 通过 MCP 调用检查 submit_evaluation 的返回消息
6. 验证返回消息包含 `"Iteration context: 1/3"` 和 `"Auto-heal eligible"`

### 注意

- 回调消息通过 \_callback_planner 发送，需通过 session_msgs 或 MCP 返回值验证

---

# 测试组 K：Role Injector

> 验证方式：API 调用验证 role template 查找
>
> 执行模式：独立

## 测试 K1：role-injector 支持 validator 角色

### 测试场景 (Gherkin)

```gherkin
Feature: Role Injector 支持 validator
  As the System
  I want to role-injector 能识别 validator 角色
  So that Validator 会话能接收正确的角色模板

Scenario: 带 <role>validator</role> 的消息触发模板注入
  Given role-injector 已注册 validator 模板
  When 创建包含 <role>validator</role> 的会话
  Then 模板内容被注入到消息中
```

### 测试步骤

1. 验证 `server/harness/roles/validator.md` 文件存在
2. 验证 role-injector.ts 中 validator 角色已注册
3. 验证创建会话时，role=validator 的消息会触发模板注入

### 验证方式

```bash
# 文件存在检查
ls -la server/harness/roles/validator.md

# 代码检查：role-injector 中是否包含 validator
grep -n "validator" server/harness/role-injector.ts
```

---

# 测试组 L：端到端 PGE+Validator 完整流程

> 验证方式：API 调用模拟完整生命周期
>
> 执行模式：串行

## 测试 L1：完整 PGE+Validator 生命周期

### 测试场景 (Gherkin)

```gherkin
Feature: PGE + Validator 完整生命周期
  As a 系统管理员
  I want to 验证从 FL 创建到 Validator 验证的完整流程
  So that 确认所有组件正确集成

Scenario: 完整生命周期
  Given 创建带 criteria 的 FL
  When 按顺序执行 Generator → Evaluator → Validator → Evaluation 流程
  Then 所有事件被正确记录
  And 所有报告类型正确
  And FL summary 包含 validatorCount
```

### 测试步骤

1. **创建 FL**：带 criteria (vc-1: automated, vc-2: behavioral/browser, vc-3: behavioral/code-review)，maxIterations=3
2. **注册 Generator session** + 提交 completion 报告
3. **注册 Evaluator session**
4. **注册 Validator session** + 提交 `validator_started` 事件
5. **提交 Validation 报告**（vc-2 的浏览器验证结果）
6. **提交 Evaluation 报告**（合并 vc-1 Evaluator 直接执行 + vc-2 Validator 结果 + vc-3 代码审查结果）
7. **查询 FL summary**：验证 `validatorCount >= 1`
8. **查询事件时间线**：验证完整事件序列
   - feature_list_created → generator_started → completion_submitted → evaluator_started → validator_started → validation_submitted → evaluation_submitted → (approved | iteration_requested)
9. **查询所有报告**：验证 3 种类型（completion, validation, evaluation）各有 1 份

### 预期结果

- 完整事件序列正确记录
- 3 种报告类型齐全
- FL summary 的 session counts 包含 validator

---

## 测试 L2：Auto-heal 完整迭代流程

### 测试场景 (Gherkin)

```gherkin
Feature: Auto-heal 迭代循环
  As a 系统管理员
  I want to 验证 require_fix → new Generator (with fix-context) → re-evaluate 的完整循环
  So that 确认 auto-heal 机制正确工作

Scenario: 两轮迭代后 approve
  Given FL maxIterations=3，第一轮 evaluation 为 require_fix
  When Planner 创建新 Generator 传入 previous_evaluation_session_id
  And 第二轮 evaluation 为 approve
  Then 时间线记录 auto_heal_triggered
  And 第二轮 Generator 收到 fix-context
  And 最终 evaluation 为 approve
```

### 测试步骤

1. 创建 FL `fl-e2e-heal-001`，criteria + maxIterations=3
2. **第一轮**：
   - 注册 generator-1 + completion 报告
   - 注册 evaluator-1 + evaluation 报告 (require_fix, 含 failed criteria)
   - 提交 `iteration_requested` 事件
3. **第二轮**：
   - 通过 new_generator 传入 `previous_evaluation_session_id=evaluator-1`（或模拟 fix-context 注入）
   - 注册 generator-2 + completion 报告
   - 注册 evaluator-2 + evaluation 报告 (approve, 全部 criteria pass)
   - 提交 `approved` 事件
4. 查询事件时间线：验证包含 `auto_heal_triggered`
5. 查询所有报告：验证 2 份 completion + 2 份 evaluation

### 预期结果

- 第二轮 Generator 收到 fix-context（含第一轮失败信息）
- 事件时间线完整反映两轮迭代
- 最终 approved

---

# 附录：数据清理策略

所有测试 FL ID 使用 `fl-e2e-*` 前缀。测试完成后批量清理：

```bash
# 查找并软删除所有测试 FL
curl -s ${server_url}/api/internal/harness/feature-lists | \
  jq -r '.data[] | select(.id | startswith("fl-e2e-")) | .id' | \
  while read id; do
    curl -X DELETE ${server_url}/api/internal/harness/feature-lists/$id
  done
```

---

# 附录：测试优先级

| 优先级 | 测试组                 | 原因                           |
| ------ | ---------------------- | ------------------------------ |
| P0     | A (Criteria API)       | 核心数据模型，所有功能的基础   |
| P0     | B (Validation Report)  | 新增报告类型，必须验证存储正确 |
| P0     | L1 (完整生命周期)      | 集成验证，确保端到端可用       |
| P1     | C (Events)             | 事件记录影响 UI 展示和审计追踪 |
| P1     | D (Safety Valve)       | 防止无限循环的关键保护机制     |
| P1     | G (Fix Context)        | Auto-heal 核心功能             |
| P2     | E (Report Type)        | 白名单校验，边界条件           |
| P2     | F (Criteria Injection) | 需 MCP 环境，复杂度高          |
| P2     | H (Frontend UI)        | 展示层验证                     |
| P2     | I (Structured Handoff) | 补充性功能                     |
| P3     | J (Iteration Context)  | 回调消息格式验证               |
| P3     | K (Role Injector)      | 静态代码检查即可覆盖           |
| P3     | L2 (Auto-heal)         | 完整流程验证，依赖 L1 通过     |
