# PGE Harness 看门狗 + 软删除

> **Date**: 2026-04-17
> **Status**: Draft
> **Scope**: P4 (Session 看门狗/超时) + P5 (软删除 + DELETE 操作)
> **Depends on**: P1-P3 (harness_sessions, harness_events 表)

## 1. 背景与动机

PGE 工作流中 Generator/Evaluator 子 Session 可能因各种原因卡住（Claude SDK 超时、网络中断、死循环等），但当前系统无法检测这类情况。此外，harness 表缺少任何删除机制——无法清理废弃的 Feature List、失败的 Report 或取消的 Session。

## 2. 设计决定

| 决定       | 选项                                 | 理由                                                                                       |
| ---------- | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| 超时阈值   | 环境变量可配置 + 按角色分默认值      | Generator（实现）和 Evaluator（审查）耗时差异显著，统一阈值不合理                          |
| 超时后动作 | 标记 timeout + 事件记录，不主动 kill | Claude SDK 自身有 completion/failure 回调负责生命周期；watchdog 只做观测不做控制，职责清晰 |
| 删除策略   | 软删除（`deleted_at` 列）            | 保留审计痕迹，可追溯 PGE 流程历史；hard delete 后数据不可恢复                              |
| 检查频率   | 每 2 分钟                            | 平衡响应速度和性能开销；与现有 pendingSessionRequests 60s 清理频率相近                     |

## 3. P4: Session 看门狗

### 3.1 超时阈值配置

| 环境变量                       | 默认值    | 说明                   |
| ------------------------------ | --------- | ---------------------- |
| `HARNESS_GENERATOR_TIMEOUT_MS` | `1800000` | Generator 超时 (30min) |
| `HARNESS_EVALUATOR_TIMEOUT_MS` | `900000`  | Evaluator 超时 (15min) |
| `HARNESS_WATCHDOG_INTERVAL_MS` | `120000`  | 检查间隔 (2min)        |

### 3.2 检测逻辑

Watchdog 定时查询 `harness_sessions`，查找满足以下条件的记录：

```sql
SELECT * FROM harness_sessions
WHERE status = 'active'
  AND deleted_at IS NULL
  AND (
    (role = 'generator' AND created_at < datetime('now', '-' || ? || ' seconds'))
    OR
    (role = 'evaluator' AND created_at < datetime('now', '-' || ? || ' seconds'))
  )
```

注意：P1-P3 plan 中 `harness_sessions` 没有 `status` 列。需追加 `status TEXT DEFAULT 'active'`，值域：`active` | `completed` | `failed` | `timeout`。

### 3.3 超时处理流程

```
检测到超时 session →
  1. UPDATE harness_sessions SET status = 'timeout' WHERE session_id = ?
  2. INSERT harness_events (feature_list_id, event_type='session_timeout', session_id, payload={role, elapsed_ms})
  3. log.warn('harness session timed out', { sessionId, role, elapsedMs })
```

不主动 abort session — Claude SDK 的 completion/failure 回调会处理实际进程清理。

### 3.4 状态联动

当 P1-P3 中的事件写入点触发时，需同步更新 `harness_sessions.status`：

| 触发事件               | harness_sessions.status 变更 |
| ---------------------- | ---------------------------- |
| `completion_submitted` | → `completed`                |
| `evaluation_submitted` | → `completed`                |
| SDK failure 回调       | → `failed`                   |
| Watchdog 超时          | → `timeout`                  |

### 3.5 新增 event_type

在 P1-P3 的 `HarnessEventType` 类型联合中追加：`'session_timeout'`

### 3.6 实现位置

新文件：`server/services/harness-watchdog.ts`

遵循 `archive-cleanup.ts` 模式：

- `startHarnessWatchdog()` — 启动时运行一次 + setInterval + `.unref()`
- `stopHarnessWatchdog()` — clearInterval
- 在 `server/index.ts` 的服务启动序列中调用

## 4. P5: 软删除

### 4.1 Schema 变更

**现有表追加 `deleted_at` 列（ALTER TABLE 迁移）**：

```sql
ALTER TABLE feature_lists ADD COLUMN deleted_at DATETIME DEFAULT NULL;
ALTER TABLE feature_items ADD COLUMN deleted_at DATETIME DEFAULT NULL;
ALTER TABLE harness_reports ADD COLUMN deleted_at DATETIME DEFAULT NULL;
```

使用 try/catch 包裹，与 P1-P3 的 `feature_items.updated_at` 迁移相同模式。

**P1-P3 新建表追加 `deleted_at` 列**：

需修改 P1-P3 plan 中 `harness_sessions` 和 `harness_events` 的 CREATE TABLE，在建表时直接包含：

```sql
deleted_at DATETIME DEFAULT NULL
```

这样避免对全新的表再做 ALTER TABLE 迁移。

**软删除索引**：

```sql
CREATE INDEX IF NOT EXISTS idx_feature_lists_deleted ON feature_lists(deleted_at);
CREATE INDEX IF NOT EXISTS idx_feature_items_deleted ON feature_items(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_reports_deleted ON harness_reports(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_sessions_deleted ON harness_sessions(deleted_at);
CREATE INDEX IF NOT EXISTS idx_harness_events_deleted ON harness_events(deleted_at);
```

### 4.2 查询层改造

所有 `harness-db.ts` 中的 SELECT 查询追加 `WHERE deleted_at IS NULL`（或 `AND deleted_at IS NULL`）。

涉及的函数清单：

| 函数                              | 表                            |
| --------------------------------- | ----------------------------- |
| `getFeatureList`                  | feature_lists + feature_items |
| `getFeatureListBySession`         | feature_lists                 |
| `getFeatureStats`                 | feature_items                 |
| `getReport`                       | harness_reports               |
| `getReportsBySession`             | harness_reports               |
| `getReportByRelatedSession`       | harness_reports               |
| `getHarnessSession` (P1-P3 新增)  | harness_sessions              |
| `getHarnessSessionsByParent`      | harness_sessions              |
| `getHarnessSessionsByFeatureList` | harness_sessions              |
| `getEventsByFeatureList`          | harness_events                |
| `getReportsByFeatureList`         | harness_reports               |

### 4.3 DELETE 操作 — DB 层

新增 `harness-db.ts` 函数：

```typescript
// 级联软删除 Feature List 及其关联数据
softDeleteFeatureList(listId: string): {
  featureList: boolean;
  items: number;
  reports: number;
  events: number;
}

// 软删除 Harness Session 及其事件
softDeleteHarnessSession(sessionId: string): {
  session: boolean;
  events: number;
}

// 软删除单条 Report
softDeleteReport(reportId: string): boolean
```

`softDeleteFeatureList` 在一个事务中：

1. `UPDATE feature_lists SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`
2. `UPDATE feature_items SET deleted_at = datetime('now') WHERE feature_list_id = ? AND deleted_at IS NULL`
3. `UPDATE harness_reports SET deleted_at = datetime('now') WHERE feature_list_id = ? AND deleted_at IS NULL`
4. `UPDATE harness_events SET deleted_at = datetime('now') WHERE feature_list_id = ? AND deleted_at IS NULL`

### 4.4 REST 路由

新增端点：

```
DELETE /harness/feature-lists/:id         → softDeleteFeatureList
DELETE /harness/sessions/:sessionId       → softDeleteHarnessSession
DELETE /harness/reports/:id               → softDeleteReport
```

返回 `200 { data: { deleted: true, ...counts } }` 或 `404`。

### 4.5 MCP 工具

新增 Python MCP 工具：

```python
@mcp.tool()
async def delete_feature_list(feature_list_id: str) -> str:
    """Soft-delete a feature list and all associated data (items, reports, events)."""

@mcp.tool()
async def delete_harness_session(session_id: str) -> str:
    """Soft-delete a harness session and its events."""
```

## 5. P1-P3 Plan 修改清单

为配合 P4+P5，P1-P3 plan 需做以下调整：

1. **`harness_sessions` CREATE TABLE**: 追加 `status TEXT DEFAULT 'active'` 和 `deleted_at DATETIME DEFAULT NULL`
2. **`harness_events` CREATE TABLE**: 追加 `deleted_at DATETIME DEFAULT NULL`
3. **`HarnessSession` 类型**: 追加 `status` 字段
4. **`HarnessEventType` 类型**: 追加 `'session_timeout'`
5. **`harness-db.ts` 新增函数**: `updateHarnessSessionStatus(sessionId, status)` 用于 watchdog 和事件联动

## 6. 类型定义变更（`shared/types/harness.ts`）

```typescript
// P1-P3 HarnessSession 追加:
export type HarnessSessionStatus = 'active' | 'completed' | 'failed' | 'timeout';

export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  iteration: number;
  status: HarnessSessionStatus; // ← 新增
  createdAt: string;
  deletedAt: string | null; // ← 新增 (软删除)
}

// P1-P3 HarnessEventType 追加:
export type HarnessEventType =
  | 'feature_list_created'
  | 'generator_started'
  | 'completion_submitted'
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'iteration_requested'
  | 'approved'
  | 'session_timeout'; // ← 新增
```

## 7. 范围排除

- 硬删除 / 定期清理已软删除数据（可后续追加 purge 机制）
- 超时后自动 retry / 通知父 Session（可在 Planner 工作流中追加）
- 前端 UI 对删除操作的支持（属于 P6 范围）
- `updateFeature` 中的软删除感知（已删除的 item 不应可更新——可在 P4+P5 实现中加校验）

## 8. 验收标准

### P4 验收

1. `harness_sessions` 表有 `status` 列，新建时默认 `active`
2. Watchdog 服务在 dev server 启动时自动运行
3. 超时阈值可通过环境变量配置
4. 超过阈值的 active session 被标记为 `timeout`，并写入 `session_timeout` 事件
5. `completion_submitted` / `evaluation_submitted` 事件触发时自动将 status 更新为 `completed`
6. Watchdog stop 函数在服务关闭时正确清理 timer

### P5 验收

1. 五张 harness 表均有 `deleted_at` 列
2. 所有 SELECT 查询默认过滤 `deleted_at IS NULL`
3. `DELETE /harness/feature-lists/:id` 级联软删除 list + items + reports + events
4. `DELETE /harness/sessions/:sessionId` 软删除 session + events
5. `DELETE /harness/reports/:id` 软删除单条 report
6. MCP 工具 `delete_feature_list` 和 `delete_harness_session` 可正常调用
7. 已软删除的数据不出现在任何查询结果中

### 验证方案

1. **质量检查**: `npm run check` → 0 error
2. **Watchdog 测试**: 设置 `HARNESS_GENERATOR_TIMEOUT_MS=5000`（5s），创建一个 harness session，等待超时，确认 status 变更 + 事件写入
3. **软删除测试**: 创建 Feature List + Report → 调用 DELETE → 确认查询不返回 → 直接 SQL 查询确认 deleted_at 已设置
4. **回归验证**: 现有 MCP 工具行为不变
