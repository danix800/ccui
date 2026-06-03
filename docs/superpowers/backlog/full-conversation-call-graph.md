# Backlog: 全会话调用图 (Full Conversation Call Graph)

## Roadmap 整合状态

本卡片已并入 [Conductor + Task Layer Roadmap](../specs/2026-06-04-conductor-and-task-layer-roadmap.md) 作为**低优先级并行项**。

**启动条件**: Conductor (Roadmap S5) 上线后观察 2 周。若用户仍频繁需要 FL 内部 spawn-tree 可视化才能理解复杂任务，则启动；否则继续延后。

**理由**: Conductor 的 macro triage 会大幅降低用户打开 FL 详情页的频率。本项是 micro debug 工具，价值与频率挂钩，等数据说话。

---

**Status:** backlog (idea capture, no spec/plan yet)
**Captured:** 2026-06-01 by main Planner during V2 release blocker sprint
**Trigger:** 用户在 FloatingHarness FL 详情页（"PGE v2 偏差修复 5/5"）看到 6 个 session 平铺，分不清 sub-Planner 是哪个、跟其他 FL 的关系是什么；harness 已经有功能列表/依赖图/报告/时间线/会话四个 tab 做展示，但复杂任务里依然容易迷失。

## 痛点 (Why)

- 一个真实的 PGE 任务往往是 **多 FL + 多 session 嵌套**：
  - 主 Planner session
  - 主 Planner 起的 sub-Planner session (1-N 个)
  - sub-Planner 起的 Generator session (1-N 个 per FL)
  - 每个 Generator 配 1 个 Evaluator session
  - 偶尔还有 Validator session
- 当前 FloatingHarness 是 **以 FL 为中心** 的视图，session 是 FL 详情里的一个 tab，扁平列表，无层级、无连线、无角色着色。
- 用户看到 6 个 session 时无法在 5 秒内回答：
  - "这个 sub-Planner 是哪个？是为哪个 FL 服务的？"
  - "这个 Evaluator timed_out 卡的是哪个 Generator 的产物？"
  - "主 Planner 起了几个孩子？现在哪些活着、哪些 idle、哪些卡住？"
  - "跨多个 FL 的同一波 sub-Planner 任务是不是同一个根？"
- harness 已有的 Dependencies tab 是 **FL 间 / item 间** 的依赖图，不展示 **session 间** 的"谁起了谁"的 spawn-tree。
- 截图证据：用户截了 FL "PGE v2 偏差修复" 的会话 tab，6 个 session 平铺列表（gen completed × 3 + eval timed_out × 2 + eval completed × 1），看不出哪个 Evaluator 复核了哪个 Generator 的工作。

## 需求 (What)

**全会话调用图**：从任一 session（一般是主 Planner 入口 session）出发，展开整棵 spawn-tree，跨 FL 跨 worktree 都画出来：

### 节点

- 每个 session 一个节点。
- 节点用 **角色 + 状态** 着色：
  - main planner / sub-planner: 蓝
  - generator: 绿
  - evaluator: 紫
  - validator: 橙
  - unknown / orphan: 灰
  - 状态加角标：running / completed / timed_out / aborted / idle
- 节点 label 含：role badge + short session id（前 8 位）+ 创建时间 + 所属 FL+item（如有）
- 点节点 → 右侧 drawer 展开 session 详情（复用现有 session detail 页）

### 边

- "spawn" 边（实线箭头）：A 起了 B（通过 `new_session` / `new_generator` / `new_evaluator` / `new_validator`）
  - 数据源：harness_sessions.parent_app_session_id + 创建时记录的 spawn 调用日志
- "report" 边（虚线箭头）：B 给 A 提交了 report（report_gen / report_eval / report_validation）
  - 数据源：harness_reports.session_id + 关联的 generator_session_id
- "depends_on" 边（点线）：FL/item 间的硬依赖（复用现有 dependencies tab 的数据）
- 边上 hover 显示触发时间 + payload 摘要

### 视图

- 默认布局：树形（Reingold-Tilford 或 dagre 自顶向下），主 Planner 在根
- 切换：树形 / 力导向 / 时间轴 swim-lane（按 spawn 时间排队，session 是横道，事件是节点）
- 过滤器：按 role / status / FL / 时间区间
- 缩放 + minimap（大任务可能 50+ 节点）
- 高亮：选中节点高亮整条祖先链 + 后裔链

### 入口

- FloatingHarness 新增第 6 个 tab "Call Graph"，默认显示当前 FL 涉及的所有 session 的调用图。
- 主 Planner session 详情页加 "View Call Graph" 按钮，从 session 视角看整棵树。
- 全局视图（Tasks 列表上方加一个全局入口）：跨所有 FL 看活跃 spawn-tree（用于回答"我现在有几个并发的 PGE 任务"）。

### 与现有视图的关系

- 不替代 FloatingHarness 任何 tab；并列加一个新 tab。
- 不替代 PGE Timeline；Timeline 是 **事件流**（按时序），Call Graph 是 **拓扑**（按 spawn 关系）。两者互补。
- 不替代 Dependencies tab；Dependencies 是 **FL/item 数据流**，Call Graph 是 **session 控制流**。

## 待澄清

1. **session-to-session 边的数据源**：harness_sessions 表是否记录 `parent_app_session_id`？check schema。若无，需先加迁移记录这一条。（先验：mcp `new_generator` 接受 `parent_app_session_id`，应该已有。）
2. **跨项目 / 跨 worktree session 是否要展示在同一张图**：用户场景看是要的（sub-Planner 在另一个 worktree 起）。需要确认查询性能（数十 session 的图应该没事）。
3. **历史/活跃模式**：默认只画活跃（running）+ 7 天内 spawn 的？还是全历史？长期可能 100+ 节点。
4. **是否要把 timed_out 的 Evaluator 像截图那两个一样在图里特别标记**（红框 / 闪烁），方便用户一眼定位卡住的分支。
5. **复用 react-flow 还是用 d3**：项目里前端 graph library 选型先调研。

## 不做 (Non-goals)

- 不做 session 操作功能（abort / retry）的图上交互——交互留给现有 session 详情页。
- 不做实时动画（节点新建滑入等）——首版静态渲染 + 手动刷新或 ws 推。
- 不做时间回放——这是 Timeline tab 的事。

## 排期建议

- 当前在跑 V2 release blockers 修复（5 个 MI fix），优先级最高。
- 这条 backlog **不阻塞 V2 release**，进 V2 release 后 sprint。
- 估算：spec 半天 + plan 半天 + 实现（前端组件 + 后端 spawn-tree query API）约 2-3 天。
- 触发条件：V2 release 通过、用户认为 PGE 任务复杂度还在增加。

## 相关引用

- 触发截图：用户提的 FloatingHarness FL "PGE v2 偏差修复 5/5" 的会话 tab（6 session 平铺）
- 相关代码：
  - `src/components/FloatingHarness.tsx` (DetailPanel + 5 tabs)
  - `server/harness/database/harness-db.ts` (harness_sessions + harness_reports tables)
  - `mcp-server/harness_tools.py` (new_session / new_generator / new_evaluator）
