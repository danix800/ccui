# PGE 前端：Feature List + Report 浮动窗口

> **Date**: 2026-04-17
> **Status**: Draft
> **Scope**: P6 (前端 Feature List 进度 + Report 展示)
> **Depends on**: P1-P3 (harness_sessions, harness_events, REST routes), P4+P5 (soft delete)

## 1. 背景与动机

PGE 工作流的 Feature List 进度和 Completion/Evaluation Report 数据已存储在后端，但前端没有任何展示。用户（Planner / 人类操作者）无法直观查看：

- 当前 Feature List 的各 item 完成进度
- Generator 的自评结果 (completion report)
- Evaluator 的审查结论 (evaluation report)
- PGE 流程的事件时间线

## 2. 设计决定

| 决定         | 选项                          | 理由                                                             |
| ------------ | ----------------------------- | ---------------------------------------------------------------- |
| UI 位置      | 浮动窗口                      | 与 FloatingNotebook / FloatingCanvas 一致；不占用固定面板空间    |
| MVP 范围     | 只读展示                      | 第一版聚焦信息展示，交互操作（修改 status、删除等）后续迭代      |
| 数据获取方式 | REST API (authenticatedFetch) | 与现有 useNotebooks 模式一致；暂不用 WebSocket（数据变化频率低） |
| 窗口入口     | FAB 按钮区新增 Harness 按钮   | 与 Notebook / Canvas / Memory 按钮并列                           |

## 3. 功能范围

### 3.1 Feature List 面板

- **进度总览**：总数 / completed / in_progress / pending / blocked / skipped 的统计条
- **Item 列表**：每个 item 显示 name、status badge、notes（如有）、completedAt
- **状态 Badge 颜色**：
  - `completed` → green (success)
  - `in_progress` → blue (default)
  - `pending` → gray (secondary)
  - `blocked` → red (destructive)
  - `skipped` → gray (outline)

### 3.2 Report 面板

- **Completion Report**：
  - taskDescription、status badge
  - selfEvaluation 三项检查（eslint / typecheck / test）→ pass/fail icon
  - outputs 列表
  - knownIssues 列表

- **Evaluation Report**：
  - overall pass/fail + recommendation badge (approve / require_fix / human_review)
  - Phase 1 细分（eslint / typecheck / test 结果）
  - Phase 2 issues 列表（severity badge + file:line + description）
  - Phase 3 findings（如 triggered）
  - summary 文本

### 3.3 事件时间线（可选，如有 P1-P3 events）

- 垂直时间线展示 harness_events
- 每条事件：event_type label + 时间戳 + session_id

## 4. API 端点

复用已有 / P1-P3 新增的 REST 端点：

| 功能                   | 端点                                                      |
| ---------------------- | --------------------------------------------------------- |
| 获取 Feature List      | `GET /api/internal/harness/feature-lists/by-session/:sid` |
| 获取 Feature Stats     | `GET /api/internal/harness/feature-lists/:id/stats`       |
| 获取 Reports           | `GET /api/internal/harness/reports/by-session/:sid`       |
| 获取事件时间线 (P1-P3) | `GET /api/internal/harness/events/:featureListId`         |

## 5. 组件结构

```
src/components/FloatingHarness.tsx        ← 主浮动窗口（tab 切换 Features / Reports / Timeline）
src/hooks/useHarnessData.ts               ← 数据获取 hook
```

### 5.1 FloatingHarness 窗口

遵循 FloatingNotebook 模式：

- `useDraggable` + `useResizable` hooks
- 最小化 / 最大化 / 关闭按钮
- `bringToFront()` z-index 管理
- localStorage 持久化 minimized/maximized 状态

内部三个 tab：

1. **Features** — Feature List 进度视图
2. **Reports** — Completion / Evaluation Report 展示
3. **Timeline** — 事件时间线（依赖 P1-P3 events API）

### 5.2 useHarnessData Hook

```typescript
interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
  reports: HarnessReport[];
  events: HarnessEvent[];
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

function useHarnessData(sessionId: string | null): UseHarnessDataReturn;
```

- 当 `sessionId` 变化时自动 fetch
- 支持手动 `refresh()`
- 错误处理

## 6. 入口集成

在 ChatInterface.tsx 的 FAB 按钮区（与 Notebook / Canvas / Memory 并列）增加 Harness 按钮：

- 使用 `ClipboardList` (lucide-react) 图标
- 状态切换：`showHarness` (useState + localStorage)
- 只在当前 session 有 feature list 或 report 时显示按钮（条件渲染），或始终显示但无数据时显示 empty state

## 7. 范围排除

- 交互操作（修改 feature status、删除 feature list、触发 re-evaluate）
- WebSocket 实时推送（feature status 变化时自动更新）
- Feature List 创建 UI（通过 MCP 工具创建）
- Report 对比视图（多轮 evaluation 对比）
- 深色/浅色主题自适应之外的主题定制

## 8. 验收标准

1. FAB 区域出现 Harness 按钮，点击打开浮动窗口
2. Features tab 显示进度条 + item 列表 + status badge
3. Reports tab 分别展示 completion 和 evaluation report 详情
4. Timeline tab 展示事件列表（依赖 P1-P3 API）
5. 窗口支持拖拽、缩放、最小化、最大化、关闭
6. 无数据时显示 empty state
7. `npm run check` → 0 error
