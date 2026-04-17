# PGE Harness 下一迭代实施计划

> **Date**: 2026-04-17
> **Branch**: feature/harness-improvements
> **Status**: Ready to implement
>
> **关联 Spec**:
>
> - [H4+M3+M4 遗留缺口修复](../specs/2026-04-17-harness-remaining-gaps-design.md)
> - [create_generator / create_evaluator MCP Tools](../specs/2026-04-17-harness-create-generator-evaluator-tools.md)
> - [集中式 Feature List 工作台](../specs/2026-04-17-harness-centralized-workbench-design.md)
>
> **前置条件**: P1-P6 已实现（harness_events、harness_sessions、FloatingHarness、soft delete）

---

## 冲突解决方案

**M3 × 工作台冲突（Reports tab 位置）**：采用**方案 B**——M3 先实现摘要卡片组件，工作台重构时直接复用。

具体影响：

- Tier 3 工作台 Reports tab 实现时，必须引入而非重建 M3 `PGECycleSummaryCard` 组件
- `centralized-workbench-design.md` 需同步添加此约束（见[§ Spec 修改说明](#spec-修改说明)）

---

## 任务分层

```
Tier 1 ─────────────────────────────────────────────────────── 独立，可并行
  T1-A  M4 输入验证（~20 行）
  T1-B  H4 回调重试
  T1-C  create_generator + create_evaluator MCP tools

Tier 2 ─────────────────────────────────────────────────────── 依赖现有 P1-P6
  T2-A  M3 周期摘要后端端点
  T2-B  工作台列表端点
  注：两者均改 harness-db.ts + harness.ts，建议顺序执行

Tier 3 ─────────────────────────────────────────────────────── 依赖 Tier 2
  T3-A  M3 前端摘要卡片（FloatingHarness Reports tab 顶部）
  T3-B  工作台前端重构（双层结构，复用 T3-A 的摘要卡片）
  注：T3-B 依赖 T3-A 完成
```

---

## Tier 1：独立任务

### T1-A：M4 输入验证

**文件**：`server/harness/routes/harness.ts`

**变更**：在文件顶部增加三个 `Set` 常量，在对应路由中加枚举校验。

```typescript
const VALID_REPORT_TYPES = new Set(['completion', 'evaluation']);
const VALID_RECOMMENDATIONS = new Set(['approve', 'require_fix', 'human_review']);
const VALID_FEATURE_STATUSES = new Set([
  'pending',
  'in_progress',
  'completed',
  'blocked',
  'skipped',
]);
```

校验点：

- `POST /harness/reports`：`type` 枚举；`recommendation` 当 type=evaluation 时必填且枚举
- `PUT /harness/feature-items/:id`：`status` 枚举

**验收**：见 `harness-remaining-gaps-design.md §4.5`

---

### T1-B：H4 回调重试

**文件**：`mcp-server/harness_tools.py`

**变更**：

1. 新增 `_send_with_retry(client, url, json_body, headers, max_attempts=3, base_delay=2.0)` 辅助函数
2. 替换 `submit_completion` 和 `submit_evaluation` 中的单次 `POST` 为 `_send_with_retry`
3. 回调失败时将错误信息附加到返回消息（不阻塞 report 提交）

重试策略：指数退避 2s → 4s → 8s，最多 3 次，仅对 5xx 和网络异常重试。

**验收**：见 `harness-remaining-gaps-design.md §2.4`

---

### T1-C：create_generator + create_evaluator

**文件**：`mcp-server/harness_tools.py`

**变更**：

1. 新增 `create_generator(feature_list_id, task, project_path, model, permission_mode, parent_session_id, parent_project_path)` tool
2. 新增 `create_evaluator(feature_list_id, generator_session_id, task, project_path, model, permission_mode, parent_session_id, parent_project_path)` tool
3. 两个 tool 均在 `initial_message` 前自动拼接对应角色标签

**后续**（实现完成后）：更新 `server/templates/ai-master-agent.md` 中 PGE Harness Workflow 章节，将示例代码从 `create_session` 改为 `create_generator`/`create_evaluator`。

**验收**：见 `harness-create-generator-evaluator-tools.md §5`（功能与现有裸 create_session 流程等价，但不可能遗漏角色标签）

---

## Tier 2：后端新端点

> 在同一 PR 中顺序实现，共享 `harness-db.ts` 和 `harness.ts` 改动。

### T2-A：M3 周期摘要端点

**文件**：

- `server/harness/database/harness-db.ts`：新增 `getFeatureListSummary(id)` 方法
- `server/harness/routes/harness.ts`：新增 `GET /harness/feature-lists/:id/summary`

**Response 结构**：

```json
{
  "featureListId": "fl-abc123",
  "cycleStartedAt": "<feature_list_created 事件时间>",
  "cycleEndedAt": "<最后 approved 或 evaluation_submitted 事件时间>",
  "cycleDurationMs": 824000,
  "iterationCount": 1,
  "outcome": "approved",
  "featureStats": { "total": 2, "completed": 2, "blocked": 0, "skipped": 0 },
  "evaluatorIssues": { "high": 0, "medium": 0, "low": 1 }
}
```

`cycleEndedAt` 为 null 时表示流程未完成（Tier 3 前端据此决定是否渲染摘要卡片）。

**验收**：见 `harness-remaining-gaps-design.md §3.6`（前三条）

---

### T2-B：工作台列表端点

**文件**：

- `server/harness/database/harness-db.ts`：新增 `getFeatureLists(options)` 方法（支持分页、状态筛选）
- `server/harness/routes/harness.ts`：新增 `GET /harness/feature-lists`

**Response 结构**：`{ data: FeatureListSummary[], total: number }`，其中 `FeatureListSummary` 含 stats、sessionCount、latestEvent、hasApprovedEvaluation。

**验收**：见 `harness-centralized-workbench-design.md §4.1`

---

## Tier 3：前端

### T3-A：M3 前端摘要卡片

**文件**：

- `src/components/FloatingHarness.tsx`：Reports tab 顶部插入 `PGECycleSummaryCard` 组件
- `src/hooks/useHarnessData.ts`：新增 `cycleSummary` 状态，拉取 `/harness/feature-lists/:id/summary`

**渲染条件**：`cycleEndedAt !== null`（流程已完成才显示）

**组件**：`PGECycleSummaryCard` 提取为独立组件（Tier 3-B 工作台会复用它）。

**验收**：见 `harness-remaining-gaps-design.md §3.6`（后三条：前端摘要卡片 + `get_pge_summary` MCP tool）

> `get_pge_summary` MCP tool 也在本任务内完成（调用 T2-A 的端点，几行代码）。

---

### T3-B：工作台前端重构

**文件**：

- `src/hooks/useFeatureLists.ts`（新增）：列表数据 hook
- `src/components/FloatingHarness.tsx`：改为列表 → 详情双层结构，移除 `sessionId` prop
- `src/api.ts`：新增 `harness.featureLists()` 列表接口
- `src/ChatInterface.tsx`：FAB 始终可见，不再传 `sessionId`
- `src/hooks/useHarnessData.ts`：改为接收 `featureListId`
- 删除 `src/hooks/useHarnessExists.ts`

**复用点**（方案 B）：详情视图 Reports tab 顶部直接引入 T3-A 已有的 `PGECycleSummaryCard`，不重建。

**验收**：见 `harness-centralized-workbench-design.md §3`（只读 MVP，不含交互操作和 WebSocket）

---

## 实施顺序总结

| 顺序 | 编号 | 任务                          | 文件                                          | 优先级         |
| ---- | ---- | ----------------------------- | --------------------------------------------- | -------------- |
| 1    | T1-A | M4 输入验证                   | `harness.ts`                                  | 低复杂度，先做 |
| 2    | T1-B | H4 回调重试                   | `harness_tools.py`                            | 中             |
| 3    | T1-C | create_generator/evaluator    | `harness_tools.py` + ai-master template       | 中             |
| 4    | T2-A | M3 摘要端点                   | `harness-db.ts` + `harness.ts`                | 中             |
| 5    | T2-B | 工作台列表端点                | `harness-db.ts` + `harness.ts`                | 中             |
| 6    | T3-A | M3 摘要卡片 + get_pge_summary | `FloatingHarness.tsx` + `harness_tools.py`    | 中             |
| 7    | T3-B | 工作台前端重构                | `FloatingHarness.tsx` + hooks + ChatInterface | 高复杂度       |

Tier 1 内部可并行；Tier 2 建议顺序（避免同文件冲突）；T3-A 必须先于 T3-B。

---

## Spec 修改说明

| Spec 文件                                     | 是否需要修改 | 原因                                                           |
| --------------------------------------------- | ------------ | -------------------------------------------------------------- |
| `harness-remaining-gaps-design.md`            | 否           | 内容完整，M1 已明确排除                                        |
| `harness-create-generator-evaluator-tools.md` | 否           | §6 已提到 AI Master 模板更新，作为实现后操作即可               |
| `harness-centralized-workbench-design.md`     | **是**       | Reports tab 需说明"复用 M3 摘要卡片"，防止工作台实现时重复建设 |

### centralized-workbench-design.md 需补充的内容

在 `§3.2 详情视图 > Reports Tab` 段落末尾添加：

> **与 M3 的集成（方案 B）**：Reports tab 顶部直接复用 `PGECycleSummaryCard` 组件（由 M3 前端任务实现）。工作台实现时不重建该组件，仅 import 引用。前提：T3-A 已完成。
