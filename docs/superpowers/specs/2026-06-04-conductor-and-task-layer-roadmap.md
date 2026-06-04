# Roadmap: Conductor + Task 抽象层

**Status:** roadmap (与用户对齐于 2026-06-04，分阶段独立 spec)
**Author:** main session, paired with user
**Related specs:** [Unified Task Layer S0-S2 Spec](./2026-06-04-unified-task-layer-design.md)
**Related backlog:** [Full Conversation Call Graph](../backlog/full-conversation-call-graph.md)

---

## 1. 问题陈述

用户日常在 CCUI 中并行运行 N 个会话 / 多个项目（自研 + 业务），每个会话内还可能 spawn 出 PGE Planner→Generator→Evaluator 的多层子会话。监控注意力有限，无法及时识别：

- 哪些会话卡住（idle 超阈值、Evaluator timed_out、Generator 在 retry loop）
- 哪些任务相互依赖、哪条链路是关键路径
- 哪些 TodoWrite 项已经完成但用户还以为在跑
- 哪些 ad-hoc 会话隐含了未声明的工作项

完全放手又不放心：CCUI 已经把每个 session 都打开成"全自主"模式，但用户仍然需要每隔几小时手动巡检。**目标**：一个持续运行的智能助手（Conductor）替用户做 triage，把"我现在该看什么"自动浮到 master_messages 收件箱里。

---

## 2. 核心洞察：Task 是缺失的中间抽象层

当前 CCUI 的核心实体只有两个：

- **session**（master / sub / generator / evaluator …）：会话粒度
- **feature_item**（PGE 内部）：仅在已经走 PGE 流程的子会话里存在

实际工作中：

- 一个 session 经常包含 **多个 task**（TodoWrite 列表里的多项、ad-hoc 对话里浮现的多个工作项）
- 一个 task 经常跨 **多个 session**（主 session 起 sub-Planner，sub-Planner 起 Generator，本质上还是同一个 task 在流转）
- 大量真实工作是 **ad-hoc 对话**，没有 PGE 结构，没有 feature_item，但用户脑子里依然有"做完这件事"的概念

Conductor 如果直接在 session 粒度做判断，必然粗糙——它只能看到 "session X idle 了 20 分钟"，看不到 "session X 的第 3 个 todo 已经卡了"。

**结论**：必须先建立统一的 Task 抽象层。Task = 用户视角的最小工作单元，跨 session、跨 PGE/ad-hoc 边界都存在。Conductor 必须以 Task 为最小输入。

---

## 3. 分层架构

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart TB
  subgraph L1["L1 基础设施 (✅ 已有)"]
    S["sessions / project_path / master_messages"]
    H["harness_sessions + harness_events + harness_metrics"]
    SCH["scheduler (cron / one_shot)"]
    ARCH["archaeology (LLM 抽取已有: knowledge)"]
  end

  subgraph L2["L2 Task 抽象层 (❌ 缺)"]
    UT["Unified Task 实体"]
    TS["Task ↔ Session 多对多映射"]
    TE["LLM Task Extractor (复用 archaeology pipeline)"]
  end

  subgraph L3["L3 跨 Task DAG (❌ 缺)"]
    DEP["Task 间依赖 / 阻塞关系"]
    PRI["优先级 / 关键路径"]
  end

  subgraph L4["L4 Conductor (❌ 缺)"]
    TRIG["触发器 (事件驱动 + 周期)"]
    AGENT["Triage agent (LLM judge)"]
    PUSH["推送通道 (master_messages / 桌面通知)"]
  end

  L1 --> L2
  L2 --> L3
  L3 --> L4

  S -.读取.-> UT
  H -.事件源.-> TRIG
  SCH -.调度源.-> TRIG
  ARCH -.抽取管道.-> TE
```

---

## 4. 现状盘点

| 层  | 能力                                                  | 状态                         | 关键文件 / 证据                                                                                    |
| --- | ----------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| L1  | session 持久化 + master_messages 收件箱               | ✅                           | `server/database/master-messages.ts`（priority / suggested_target / status 字段已存在）            |
| L1  | harness sessions/events/metrics                       | ✅                           | `server/database/harness-sessions.ts`, `server/harness/database/harness-db.ts`                     |
| L1  | scheduler (cron + one_shot)                           | ✅                           | `server/services/scheduler.ts`, `server/database/scheduler.ts`                                     |
| L1  | archaeology LLM 抽取（目前抽 knowledge）              | ✅                           | `server/routes/internal/archaeology.ts`                                                            |
| L2  | feature_item（仅 PGE 内）                             | ⚠️ 半有                      | `server/harness/database/harness-db.ts` —— 只覆盖 PGE 流程，ad-hoc 无                              |
| L2  | TodoWrite 列表                                        | ⚠️ 半有                      | `src/components/TodoList.tsx`, commit `e25b67bd`（前端 streaming 兼容性修复，但 **frame 不入库**） |
| L2  | 全会话调用图 / spawn tree                             | ⚠️ 半有（仅 backlog 设计稿） | [full-conversation-call-graph.md](../backlog/full-conversation-call-graph.md)                      |
| L2  | **统一 Task 实体**                                    | ❌ 缺                        | ——                                                                                                 |
| L2  | **Task ↔ Session 多对多**                             | ❌ 缺                        | ——                                                                                                 |
| L3  | **跨 Task DAG**                                       | ❌ 缺                        | harness 已有 FL 间 deps，但仅限 PGE                                                                |
| L3  | **LLM Task Extractor**                                | ❌ 缺                        | archaeology pipeline 可复用                                                                        |
| L4  | **Event Bus**（订阅 harness_events / scheduler 事件） | ❌ 缺                        | harness_events 已是天然事件源，但无订阅机制                                                        |
| L4  | **Stuck Signals**                                     | ❌ 缺                        | ——                                                                                                 |
| L4  | **Conductor Session（常驻 triage）**                  | ❌ 缺                        | ——                                                                                                 |
| L4  | **Triage Inbox UI**                                   | ❌ 缺                        | master_messages 表已预留 priority/suggested_target 字段                                            |

---

## 5. 一手关键发现

调研已有代码后总结的几个"省力点"和"陷阱"，决定了下面 6 个阶段的切片方式：

1. **`harness_events` 已经是天然 event bus 雏形**：harness pipeline 的每次状态变化都落表，订阅源现成，Conductor 触发器不用从零造。
2. **`master_messages` 表本来就为 triage 风格输出预留**：`priority`、`suggested_target`、`status` 字段已存在，Conductor 的输出通道无需新表。
3. **TodoWrite 完全不入库**（commit `e25b67bd` 仅修了前端 streaming 容错），是补 Task 层最廉价的入口——`src/components/TodoList.tsx` 已经在接收 frame，加一个 POST upsert 就有了权威数据源。
4. **scheduler 当前仅支持 cron + one_shot，无事件触发模式**（MI-014 已记录待重构）。Conductor 若需要"事件触发周期判断"会撞到这道墙，但 S5 之前不必处理。
5. **全会话调用图 backlog 与本 Roadmap 正交**：那张卡解决的是 **单 PGE 任务内部 spawn-tree 可视化**（micro debug 工具），与 **跨任务 macro triage**（Conductor）解决不同的问题。可以并行，但优先级低。

---

## 6. 增量建造路径

| 阶段                     | 内容                                                                                                       | 解锁的能力                | 难度 | 当前状态               | 关联 spec                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------- | ---- | ---------------------- | --------------------------------------------------------------------- |
| **S0**                   | TodoWrite frame 持久化到 `session_tasks` 表                                                                | 第一批权威 task 数据      | 低   | spec 已写              | [Unified Task Layer S0-S2](./2026-06-04-unified-task-layer-design.md) |
| **S1**                   | 统一 Task 视图（聚合 feature_items + session_tasks + scheduler.job_runs 三源）                             | 跨 PGE/ad-hoc 边界看 task | 低   | spec 已写              | [Unified Task Layer S0-S2](./2026-06-04-unified-task-layer-design.md) |
| **S2**                   | archaeology 扩展 LLM 抽取 ad-hoc 会话 task（范围可控：`extractor_lookback_days` 默认 14 天，硬上限 30 天） | 覆盖无 TodoWrite 的会话   | 中   | spec 已写              | [Unified Task Layer S0-S2](./2026-06-04-unified-task-layer-design.md) |
| **S3**                   | Event Bus（订阅 harness_events + scheduler 事件）                                                          | Conductor 实时触发基础    | 中   | 待 spec                | TBD                                                                   |
| **S4**                   | Stuck Signals 检测器（idle / retry loop / timed_out 聚合）                                                 | 触发 triage 的具体信号    | 中   | 待 spec                | TBD                                                                   |
| **S5**                   | Conductor Session（常驻 master，passive triage 模式）                                                      | 自动产出 triage 收件      | 高   | 待 spec                | TBD                                                                   |
| **S6**                   | Triage Inbox UI（基于 master_messages 升级）                                                               | 用户消费 triage 结果      | 中   | 待 spec                | TBD                                                                   |
| **Call-Graph（并行项）** | 单 PGE 任务内部 spawn-tree 可视化                                                                          | micro debug               | 中   | 低优先级，观察期后评估 | [backlog](../backlog/full-conversation-call-graph.md)                 |

---

## 7. 决策记录（2026-06-04 与用户对齐）

1. **Task 颗粒度**：采用 (b) 一个 Task = TodoWrite 项 / feature_item / ad-hoc 总结一段；额外加可选 `parent_task_id` 支持聚合，避免 (a) 过粗 / (c) 过细的两极。
2. **Task ↔ Session 关联**：TodoWrite 持久化（廉价权威源）+ archaeology LLM 抽取（兜底）双管齐下。TodoWrite 优先，无 TodoWrite frame 的 session 才跑 LLM 抽取。
3. **Conductor 权限**：MVP 只做 **passive triage**——只往 `master_messages` 写收件、给建议；**不代发** `send_msg`，**不触发** 新 session。
4. **MVP 范围不包含全会话调用图**（call-graph backlog 留待 S5 后再评估）。
5. **Spec 切片**：先 S0-S2（Task 层）独立 spec；证明价值后再续 S3-S6 spec。避免一次性吞太大设计稿导致漂移。
6. **Call Graph 处理**：不砍卡片，留 backlog，加启动条件 **"S5 Conductor 上线后观察 2 周，若用户仍频繁需要 FL spawn-tree 可视化则启动"**。详见 [backlog](../backlog/full-conversation-call-graph.md)。

---

## 8. 不在范围内的事 (YAGNI)

- **跨项目大仪表盘**：Conductor 的 triage 收件本身就是替代品，不另做面板。
- **全新 DAG 可视化基础库**：S3+ 的 task 依赖图复用 dagre / 现有 react-flow / harness Dependencies tab 的组件，不引入新栈。
- **Conductor 自动 unstuck child**：MVP 只做 triage，不做"代我重启那个 Generator"——留 v2。

---

## 9. 验收节奏

- **每个阶段独立验收**，独立 spec，独立可发布。
- **S0-S2 完成后**：用户使用 1-2 周，确认 Task 层价值（"我现在能不能跨 session 看到所有未完成的 todo"）后再开 S3 spec。
- **S5 上线后 2 周**：评估 Call Graph backlog 是否启动。
- **不允许跳阶段**：S3 Event Bus 没建好就不能写 Conductor agent，否则触发器靠 polling 会拖垮性能。

---

## 附：相关引用

- 主分支当前的 TodoWrite 修复：commit `e25b67bd`（`fix(TodoList): tolerate missing status from streaming TodoWrite frames`）
- master_messages 表结构：`server/database/master-messages.ts`
- harness pipeline：`server/harness/database/harness-db.ts`
- scheduler MI-014 待办：scheduler 事件触发模式重构
