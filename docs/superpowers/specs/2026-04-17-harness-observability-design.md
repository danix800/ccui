# PGE Harness Observability: 角色持久化、父子关系追踪、流程事件

> **Date**: 2026-04-17
> **Status**: Draft
> **Scope**: P1 (角色+父子持久化) + P2 (缺失索引) + P3 (PGE 事件表)

## 1. 背景与动机

PGE (Planner-Generator-Evaluator) 工作流的核心路径已可运行，但存在三类结构性缺陷：

1. **角色信息丢失** — `role-injector.ts` 检测到 generator/evaluator 角色后只做 log，不持久化。无法查询"这个 Feature List 的 Generator 是哪个 Session"。
2. **父子 Session 关系无追踪** — `parent_session_id` 只编码在 initial_message 文本中，数据库无记录。Planner 无法查询自己的所有子 Session。
3. **PGE 流程无可观测性** — 无法计算周期耗时、迭代次数、成功/失败率等编排指标。
4. **缺失索引** — `harness_reports` 表的 `related_session_id` 和 `feature_list_id` 列无索引；`feature_items` 缺少 `updated_at`。

## 2. 设计决定

| 决定                  | 选项                                     | 理由                                                                    |
| --------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| 角色+父子关系存储位置 | 独立 `harness_sessions` 关联表（方案 B） | 关注点分离——`app_sessions` 不被 harness 概念污染；可存 harness 特有字段 |
| 事件粒度              | 仅 PGE 编排事件                          | 轻量，足够计算周期时间和迭代次数                                        |

## 3. 数据库 Schema 变更

### 3.1 新表：`harness_sessions`

PGE 参与者的关联表。只有 generator/evaluator 角色的 session 才会写入。

```sql
CREATE TABLE IF NOT EXISTS harness_sessions (
    session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,                          -- 'generator' | 'evaluator'
    parent_session_id TEXT,                      -- Planner 的 app_session_id（不加 FK，Planner 可能跨 worktree）
    feature_list_id TEXT REFERENCES feature_lists(id),
    iteration INTEGER DEFAULT 1,                 -- require_fix 迭代轮次
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_sessions_parent ON harness_sessions(parent_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_feature_list ON harness_sessions(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_role ON harness_sessions(role);
```

**设计要点**：

- `session_id` 是 PK 且 FK 到 `app_sessions`，一对一关系
- `parent_session_id` 不加 FK 约束——Planner 可能不在同一 DB（worktree 场景）
- `iteration` 从 1 开始，每次 require_fix 重用同一 Generator session 时递增

### 3.2 新表：`harness_events`

记录 PGE 编排关键节点的事件流。

```sql
CREATE TABLE IF NOT EXISTS harness_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature_list_id TEXT NOT NULL REFERENCES feature_lists(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    session_id TEXT,                              -- 触发事件的 session
    payload TEXT,                                 -- JSON
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_events_feature_list ON harness_events(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_harness_events_type ON harness_events(event_type);
```

**event_type 枚举**：

| event_type             | 触发时机                         | payload 示例                                           |
| ---------------------- | -------------------------------- | ------------------------------------------------------ |
| `feature_list_created` | `create_feature_list` 成功       | `{"itemCount": 5}`                                     |
| `generator_started`    | role-injector 检测到 generator   | `{"iteration": 1}`                                     |
| `completion_submitted` | Generator 提交 completion report | `{"reportId": "rpt-xxx", "status": "completed"}`       |
| `evaluator_started`    | role-injector 检测到 evaluator   | `{}`                                                   |
| `evaluation_submitted` | Evaluator 提交 evaluation report | `{"reportId": "rpt-xxx", "recommendation": "approve"}` |
| `iteration_requested`  | Planner 决定 require_fix         | `{"iteration": 2}`                                     |
| `approved`             | Planner 批准合并                 | `{}`                                                   |

### 3.3 补齐已有表缺失索引

```sql
-- harness_reports 缺失索引
CREATE INDEX IF NOT EXISTS idx_harness_reports_related ON harness_reports(related_session_id);
CREATE INDEX IF NOT EXISTS idx_harness_reports_feature_list ON harness_reports(feature_list_id);

-- feature_items 加 updated_at
ALTER TABLE feature_items ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP;
```

## 4. 后端逻辑变更

### 4.1 `harness_sessions` 写入触发

**位置**：`server/routes/internal/sessions.ts`，role-injector 检测到角色后。

当前只做 log：

```typescript
if (harnessRole) {
  log.info('harness role detected', { harnessRole, appSessionId });
}
```

变更为同时写入 `harness_sessions` + 记录事件：

```typescript
if (harnessRole) {
  log.info('harness role detected', { harnessRole, appSessionId });
  const parentSessionId = extractParentSessionId(message);
  const featureListId = extractFeatureListId(message);
  harnessDb.createHarnessSession({
    sessionId: appSessionId,
    role: harnessRole,
    parentSessionId,
    featureListId,
  });
  if (featureListId) {
    harnessDb.createEvent({
      featureListId,
      eventType: `${harnessRole}_started`,
      sessionId: appSessionId,
      payload: { iteration: 1 },
    });
  }
}
```

### 4.2 `<feature-list>` 标签约定

类比 `<role>` 标签，Planner 在 initial_message 中传递 Feature List ID：

```
<role>generator</role>
<feature-list>fl-abc123</feature-list>

## Task
...
```

提取逻辑加入 `role-injector.ts`（或重命名为 `harness-injector.ts`）：

```typescript
const FEATURE_LIST_PATTERN = /<feature-list>(fl-[a-z0-9]+)<\/feature-list>/;
```

标签在提取后从 message 中移除（类似 role 标签的处理方式）。

### 4.3 自动事件写入点

在已有后端路由/DB 函数中插入事件记录：

| 事件                   | 写入位置                                                    | 文件            |
| ---------------------- | ----------------------------------------------------------- | --------------- |
| `feature_list_created` | `harnessDb.createFeatureList()` 内部，在 transaction 成功后 | `harness-db.ts` |
| `generator_started`    | role-injector 检测到 generator 角色时                       | `sessions.ts`   |
| `completion_submitted` | `POST /harness/reports` 路由，type=completion 时            | `harness.ts`    |
| `evaluator_started`    | role-injector 检测到 evaluator 角色时                       | `sessions.ts`   |
| `evaluation_submitted` | `POST /harness/reports` 路由，type=evaluation 时            | `harness.ts`    |

`iteration_requested` 和 `approved` 由 Planner 在已有 `send_message` / 合并流程中通过新增 MCP 工具或手动调用记录。考虑到这两个事件发生在 Planner（主 Session）中，可在下一阶段由 Planner 的工作流自动推断。本次先预留 event_type，不强制要求自动写入。

### 4.4 DB 层新增函数（`harness-db.ts`）

```typescript
// ── Harness Sessions ──
createHarnessSession(input: {
  sessionId: string;
  role: HarnessRole;
  parentSessionId?: string | null;
  featureListId?: string | null;
  iteration?: number;
}): HarnessSession

getHarnessSession(sessionId: string): HarnessSession | undefined
getHarnessSessionsByParent(parentSessionId: string): HarnessSession[]
getHarnessSessionsByFeatureList(featureListId: string): HarnessSession[]
updateHarnessSessionIteration(sessionId: string, iteration: number): boolean

// ── Harness Events ──
createEvent(input: {
  featureListId: string;
  eventType: HarnessEventType;
  sessionId?: string | null;
  payload?: Record<string, unknown> | null;
}): HarnessEvent

getEventsByFeatureList(featureListId: string): HarnessEvent[]

// ── Reports (补齐) ──
getReportsByFeatureList(featureListId: string, type?: ReportType): HarnessReport[]
```

### 4.5 REST 路由新增

```
GET  /harness/sessions/:sessionId              → 获取单个 harness session
GET  /harness/sessions/by-parent/:parentId     → Planner 的所有子 session
GET  /harness/sessions/by-feature-list/:id     → Feature List 的所有参与 session
GET  /harness/events/:featureListId            → PGE 流程事件时间线
GET  /harness/reports/by-feature-list/:id      → 按 Feature List 查报告
```

### 4.6 `feature_items.updated_at` 自动维护

`harness-db.ts` 的 `updateFeature()` 中加入 `updated_at = CURRENT_TIMESTAMP`：

```typescript
const stmt = db.prepare(
  'UPDATE feature_items SET status = ?, notes = COALESCE(?, notes), ' +
    'completed_at = COALESCE(?, completed_at), updated_at = CURRENT_TIMESTAMP WHERE id = ?'
);
```

## 5. MCP 工具变更

### 5.1 新增查询工具

```python
@mcp.tool()
async def get_harness_timeline(feature_list_id: str) -> str:
    """Get PGE workflow timeline for a feature list.
    Shows all orchestration events with timestamps.
    Useful for understanding workflow progress and duration."""
```

### 5.2 已有工具的隐式增强

无需修改 MCP 工具代码。事件写入由后端路由在处理 `create_feature_list`、`submit_completion`、`submit_evaluation` 请求时自动完成。

## 6. 类型定义（`shared/types/harness.ts`）

新增：

```typescript
export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  iteration: number;
  createdAt: string;
}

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

## 7. 范围排除

以下不在本次 spec 范围内：

- Session 看门狗/超时机制
- DELETE 操作（feature list / report 清理）
- 前端 UI（Feature List / Report 展示）
- 外部 observability 适配器（Sentry/Stripe 等）
- 输入验证增强（status 枚举校验等）
- `iteration_requested` / `approved` 事件的自动写入（依赖 Planner 工作流改进）

## 8. 验收标准

1. `harness_sessions` 表存在且在 Generator/Evaluator session 创建时自动写入
2. `harness_events` 表存在且在 5 个自动事件点正确记录
3. `harness_reports` 表有 `related_session_id` 和 `feature_list_id` 索引
4. `feature_items` 有 `updated_at` 列且在 `updateFeature` 时自动更新
5. 新增 REST 路由（5 个）可正常返回数据
6. 新增 MCP 工具 `get_harness_timeline` 可查询事件时间线
7. `<feature-list>` 标签在 initial_message 中被正确提取和移除
8. 现有 PGE 流程不受影响（所有现有 MCP 工具行为不变）

### 验证方案

1. **质量检查**：`npm run check` → 0 error
2. **Schema 验证**：启动 dev server 后，通过 SQLite CLI 确认三张新表/索引存在
3. **功能验证**：
   - 创建一个 Feature List → 确认 `feature_list_created` 事件写入
   - 创建一个带 `<role>generator</role><feature-list>fl-xxx</feature-list>` 的 session → 确认 `harness_sessions` 记录 + `generator_started` 事件
   - 提交 completion report → 确认 `completion_submitted` 事件
   - 提交 evaluation report → 确认 `evaluation_submitted` 事件
   - 调用 `GET /harness/events/:featureListId` → 返回完整时间线
   - 调用 `get_harness_timeline` MCP 工具 → 返回格式化时间线
4. **回归验证**：现有 `create_feature_list`、`update_feature`、`submit_completion`、`submit_evaluation` MCP 工具行为不变
