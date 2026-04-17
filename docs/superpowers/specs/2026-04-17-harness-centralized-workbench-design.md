# PGE 工作台：集中式 Feature List 管理

> **Date**: 2026-04-17
> **Status**: Planned (未实现)
> **Scope**: P6+ (替代当前 session-scoped FloatingHarness)
> **Depends on**: P1-P5 (harness_sessions, harness_events, REST routes, soft delete), P6 (现有 FloatingHarness)
> **Supersedes**: 现有 P6 session-scoped 设计（保留为过渡实现）

## 1. 背景与动机

### 1.1 现有设计的问题

当前 FloatingHarness 以 **sessionId** 为锚点：

- `ChatInterface` 将 `currentSessionId || selectedSession?.id` 传入 `FloatingHarness`
- `useHarnessData(sessionId)` 仅拉取该 session 的 feature list 和 reports

这在 PGE 多会话场景下不合理：

| 角色      | 数量 | 与 Feature List 关系                         |
| --------- | ---- | -------------------------------------------- |
| Planner   | 1    | 创建者（`feature_lists.session_id`）         |
| Generator | 1~N  | 通过 `harness_sessions.feature_list_id` 关联 |
| Evaluator | 1~M  | 通过 `harness_sessions.feature_list_id` 关联 |

Planner 会话能看到自己创建的 Feature List，但看不到 Evaluator 提交的 report（因为 report 的 `session_id` 是 Evaluator 的，不是 Planner 的）。Generator/Evaluator 会话只能看到自己的 report，看不到全局进度。

### 1.2 目标

将 FloatingHarness 从 session-scoped 改为 **Feature List-centric**（集中式），类似 FloatingMemory 的全局管理模式。

## 2. 设计决定

| 决定     | 选项                       | 理由                                                        |
| -------- | -------------------------- | ----------------------------------------------------------- |
| 锚点     | Feature List（非 session） | 一个 PGE 流程 = 一个 Feature List，关联 1+N+M 个 sessions   |
| FAB 按钮 | 始终可见                   | 同 FloatingMemory；用户随时可打开查看所有 PGE 流程          |
| 主视图   | Feature List 列表          | 展示所有 FL，带进度摘要和状态，支持筛选/排序                |
| 详情视图 | 点击 FL 进入详情           | 三 tab（Features / Reports / Timeline）+ 关联 sessions 面板 |
| 数据获取 | REST API                   | 与现有模式一致；暂不用 WebSocket                            |

## 3. 功能范围

### 3.1 列表视图（主视图）

展示所有 Feature Lists：

- **卡片信息**：
  - FL 名称 / ID
  - 创建时间
  - 进度摘要：`5/8 completed - 1 in progress - 2 pending`
  - 进度条（彩色分段）
  - 关联 session 数量：`2 generators - 1 evaluator`
  - 最新 event 摘要（如 `evaluation_submitted 3m ago`）

- **排序**：按创建时间倒序（最新在前）
- **筛选**：
  - 状态：全部 / 进行中 / 已完成（所有 items completed + 有 approved evaluation）
  - 时间范围（可选）

- **空状态**：`尚未创建任何 PGE 流程`

### 3.2 详情视图

点击某个 Feature List 进入详情，保留现有三 tab 结构：

#### Features Tab

与现有实现一致：

- 进度统计条
- Feature Item 列表（name + status badge + notes + completedAt）

#### Reports Tab

**变化点**：展示该 FL 下**所有**关联 reports，而非单个 session 的：

- 按时间倒序排列
- 每个 report 标注来源 session 角色（Generator / Evaluator）
- Completion Report：任务描述、自评结果、outputs、known issues
- Evaluation Report：overall + recommendation + phase 1-3 详情

**与 M3 的集成（方案 B）**：Reports tab 顶部直接复用 `PGECycleSummaryCard` 组件（由 M3 前端任务 T3-A 实现）。工作台实现时不重建该组件，仅 import 引用。前提：T3-A 已完成。

#### Timeline Tab

与现有实现一致：

- 垂直时间线展示 harness_events
- 事件类型标签 + 时间戳 + session_id

#### Sessions 面板（新增）

展示关联的所有 harness_sessions：

- 角色 badge（Generator / Evaluator）
- 状态（active / completed / failed / timed_out）
- Iteration 编号
- 创建时间
- 点击可跳转到该 session 的聊天界面（可选，后续迭代）

### 3.3 导航

```
列表视图 ← 返回 → 详情视图（FL 详情）
```

- 详情视图顶部有返回按钮
- 面包屑：`PGE 工作台 > Feature List A`

## 4. 后端变更

### 4.1 新增接口

```
GET /api/internal/harness/feature-lists
  Query: ?status=active|completed&sort=created_at&order=desc&limit=20&offset=0
  Response: { data: FeatureListSummary[], total: number }
```

`FeatureListSummary` 类型：

```typescript
interface FeatureListSummary {
  id: string;
  sessionId: string; // Planner session
  projectPath: string | null;
  createdAt: string;
  stats: FeatureStats; // { total, pending, inProgress, completed, blocked, skipped }
  sessionCount: {
    generator: number;
    evaluator: number;
  };
  latestEvent: {
    eventType: HarnessEventType;
    createdAt: string;
  } | null;
  hasApprovedEvaluation: boolean;
}
```

### 4.2 现有接口（无需改动）

| 接口                                        | 用途                 |
| ------------------------------------------- | -------------------- |
| `GET /harness/feature-lists/:id/stats`      | Feature Items 统计   |
| `GET /harness/reports/by-feature-list/:id`  | 该 FL 下所有 reports |
| `GET /harness/events/:featureListId`        | 事件时间线           |
| `GET /harness/sessions/by-feature-list/:id` | 关联 sessions        |

## 5. 前端变更

### 5.1 新增

| 文件                                 | 用途                            |
| ------------------------------------ | ------------------------------- |
| `src/hooks/useFeatureLists.ts`       | 列表数据 hook：分页、筛选、排序 |
| 列表视图组件（FloatingHarness 内部） | Feature List 卡片列表           |
| Sessions 面板组件                    | 关联 sessions 展示              |

### 5.2 改动

| 文件                  | 变化                                           |
| --------------------- | ---------------------------------------------- |
| `FloatingHarness.tsx` | 移除 `sessionId` prop；改为列表 → 详情双层结构 |
| `ChatInterface.tsx`   | FAB 按钮始终可见；不再传 `sessionId`           |
| `useHarnessData.ts`   | 改为接收 `featureListId`（非 sessionId）       |
| `api.ts`              | 新增 `harness.featureLists()` 列表接口         |

### 5.3 移除

| 文件                  | 原因                     |
| --------------------- | ------------------------ |
| `useHarnessExists.ts` | 不再需要（FAB 始终可见） |

## 6. 与 FloatingMemory 的模式对比

| 维度         | FloatingMemory    | FloatingHarness (新)                         |
| ------------ | ----------------- | -------------------------------------------- |
| 锚点         | Knowledge Entry   | Feature List                                 |
| 数据范围     | 全局所有 entries  | 全局所有 Feature Lists                       |
| FAB          | 始终可见          | 始终可见                                     |
| 主视图       | Entry 列表 + 筛选 | FL 列表 + 筛选                               |
| 详情         | 单 entry 展开     | 点击 FL → 三 tab 详情                        |
| Session 依赖 | 无                | 无（通过 FL 关联）                           |
| 数据 hook    | `useKnowledge()`  | `useFeatureLists()` + `useHarnessData(flId)` |

## 7. 迁移策略

1. 保留现有 session-scoped FloatingHarness 作为过渡
2. 新增列表接口和 `useFeatureLists` hook
3. 重构 FloatingHarness 为双层结构（列表 + 详情）
4. 移除 `sessionId` prop 和 `useHarnessExists`
5. 更新 ChatInterface 集成（FAB 始终可见）

## 8. 范围边界

**本次包含（只读 MVP）**：

- Feature List 列表展示
- 详情三 tab + sessions 面板
- 筛选和排序

**不包含（后续迭代）**：

- 交互操作（修改 item 状态、删除 FL）
- WebSocket 实时更新
- 跨 FL 比较
- Session 跳转（点击 session → 切换聊天窗口）
- Feature List 创建 UI（通过 MCP tool 创建）
