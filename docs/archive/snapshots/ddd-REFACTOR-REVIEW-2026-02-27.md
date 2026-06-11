---
kind: plan
status: done
owner: dingfei
created: 2026-02-27
updated: 2026-02-27
archived_from: docs/ddd/REFACTOR-REVIEW-2026-02-27.md
---

# CCUI DDD（Project/Session）重构复盘与分析报告（2026-02-27）

> 范围：本报告聚焦 Claude Code UI 在 `feature/refactoring` 分支上围绕 **Project / Session / ProviderSession / Message** 的 DDD-lite 与类型系统整合工作，特别是 WebSocket 合约落地、类型源统一与 `no-explicit-any` 清理的全过程复盘。

## 1. 执行摘要（Executive Summary）

本轮 DDD 重构的核心成果是：**用“合约优先（contract-first）+ 边界收敛（unknown-first）”的方式，把类型系统从多源重复与 `any` 粘合剂中抽离出来**，并把关键数据流（尤其 WebSocket）变成可验证、可演进的单一契约。

在本工作树中：

- 通过 `shared/models`（Zod schema + `z.infer`）作为类型与运行时校验的“单一事实源（single source of truth）”，减少“类型宇宙”分裂风险。
- 将外部输入（WebSocket、fetch、localStorage 等）视为 `unknown` 并尽早收窄，避免 `unknown/any` 向下游扩散。
- 逐文件清理 `@typescript-eslint/no-explicit-any`，并保持“每步改动后 `npm run check` 通过”的约束，从而降低引入行为变更的概率。

最新结果（以本工作树实际跑过的指标为准）：

- `npx eslint src server --format json --max-warnings 99999` → **`@typescript-eslint/no-explicit-any` warnings: 0**

## 2. 背景与问题定义

### 2.1 为什么“只是补类型”不够

从 `docs/ddd/README.md` 与 `docs/ddd/PLAN.md` 的初始分析出发，本仓库的根因不是“缺少类型”，而是：

- **多处存在同名/同义类型**（Project/Session/Message 等）但形状不一致，导致 UI 层不得不依赖 `any` 做胶水；
- **边界数据未经验证就进入内部**（尤其 WS 事件、API JSON），使得正确类型无法被信任，最终向下游扩散 `any`；
- **Provider 差异泄漏到 UI 层**（历史上以 `claude-*` / `cursor-*` / `codex-*` 前缀路由），让业务逻辑被协议细节裹挟。

因此，本轮重构按 DDD-lite 的方式优先做“边界收口”：先定义与落地契约，再逐层替换下游 `any`。

### 2.2 目标与非目标

目标：

- 在不改变运行时行为的前提下，推进 Project/Session 相关的数据模型与边界契约统一；
- 将 WS 消息处理从“provider-aware”推进到“contract-aware”，减少 UI 侧的协议分支；
- 让 `no-explicit-any` 从热点逐步归零（至少在 `src/` 与 `server/` scope 中）。

非目标（本轮明确避免）：

- 不做大规模 UI/交互重写；
- 不引入大范围运行时逻辑变更（以“类型收敛/适配”为主）；
- 不在同一轮里再创建新的“类型宇宙”。

## 3. 关键约束与工作方式（质量门）

本次工作（参见会话 prompt 与实践过程）遵循以下约束以降低风险：

1. **一次只改 1 个文件（或紧耦合对）**，把回归范围最小化。
2. **每步都运行 `npm run check` 并保持 0 errors**，把问题在引入阶段就截断。
3. **只对触及文件运行 Prettier**，避免无关 diff 扩散。
4. **边界用 `unknown` + 尽早收窄**，避免 `unknown/any` 向下游扩散。

这些约束本质上是“DDD-lite 的工程化执行方式”：通过可重复的质量门，把“抽象改动”落到可验证的增量上。

## 4. 架构与类型系统：关键设计决策

### 4.1 单一事实源：`shared/models/*`

决策：以 `shared/models` 作为跨层共享的契约与类型源（并带运行时校验）。

收益：

- 类型与运行时数据一致（Zod 校验 + `z.infer`）；
- “契约先行”天然对齐 DDD 的“边界定义”；
- 让 UI/Server 在同一个事件/DTO 语义下演进。

风险与缓解：

- 风险：短期内 UI/旧代码仍依赖旧类型路径或旧字段（如 `session_id` vs `id`）。
- 缓解：保持“兼容窗口”，通过 `SessionListItem` 等 view model 清晰表达边界规则，并逐步消除旧字段依赖。

相关文档：

- `docs/ddd/type-migration-summary.md`
- `docs/ddd/README.md`

### 4.2 WebSocket 合约优先：`WsEvent`（provider-agnostic）

决策：把 WebSocket 出入站视为边界，使用 provider-agnostic 的 `WsEvent` 合约统一路由与处理。

收益：

- UI 不再被 provider-specific payload 绑死；
- handler 可以围绕 `WsEvent` 做稳定的状态更新；
- 为后续新增 provider（或变更 provider SDK）提供“反腐层（ACL）”位置。

相关文档：

- `docs/ddd/WS-CONTRACT.md`
- `docs/ddd/PLAN.md`（Milestone 1/2/4/5）

### 4.3 `unknown-first`：边界收窄而非类型扩散

决策：在边界（fetch/ws/localStorage/第三方返回）统一使用 `unknown`，并在最近使用点通过：

- Zod schema / safeParse
- 局部 type guard
- 明确 shape 的局部类型（仅覆盖真正使用到的字段）

来“尽早收窄”。避免把不确定性（`any/unknown`）一路传下去。

## 5. 实施过程回顾（按主题归类）

> 注：这里不逐行复述每个文件的 diff，而是按“契约/边界/领域”归类，说明为什么这样改、以及对 DDD 目标的贡献。

### 5.1 Project / Session：UI 视图模型与 props 收敛

典型处理方式：

- 用 `SessionListItem` / `ProjectViewModel` 等“UI view model”在组件层表达最小必要形状；
- 把跨组件传递的 `sendMessage`、`messages` 等统一成明确类型（尤其对接 WS contract 的 `WebSocketMessage`/`WsEvent`）。

这类改动将“UI 的真实需求”从“后端/SDK 的原始结构”中剥离出来，符合 DDD-lite 的“应用层/展示层只消费内部契约”。

### 5.2 WebSocket：全局消息处理与 TaskMaster hook

TaskMaster 侧的关键点是：不要对 `messages` 做 `any` 粘合，而是直接使用 `useWebSocketContext` 提供的消息类型，与 `useTaskMasterWebSocket` 约定的输入对齐。

收益：

- TaskMaster 更新只关心 TaskMaster 相关 `WsEvent` 类型；
- 避免 TaskMaster 在 context 内部再造一层“弱类型消息通道”。

### 5.3 Settings：表单与配置边界（MCP / Credential / Key）

Settings 是 `any` 高发区，原因通常是：

- 表单状态与“配置 JSON”之间来回切换；
- 某些字段是 provider / transport 变体（stdio/http/sse）；
- UI 为了“通用”而把 config 设计成开放结构。

本轮策略是：在组件内部**定义最小必要形状**（只包含组件真正读取/写入的字段），其余保持 `unknown`，并在写入点集中处理。

这符合 DDD-lite 的“边界校验 + 内部一致”原则：即便外部结构开放，内部使用的那部分也必须明确。

### 5.4 工具与交互：Tooltip/CopyButton/CodeBlock 等“泛用组件”收口

泛用组件的 `any` 往往来自：

- props 的“过度泛化”（例如 `variant?: any`）；
- 直接把第三方库回传对象当成 `any`；
- 对定时器、回调等类型不清晰。

处理方式：

- 对有限枚举值使用 union（如 `variant`）；
- 对回调/组件类型使用 `React.ComponentType<...>`；
- 对定时器使用 `ReturnType<typeof setTimeout>`；
- 对第三方库对象使用 `unknown` + type guard。

这些是“DDD-lite 之外”的工程卫生，但能显著减少 “any 粘合剂” 对整体类型系统的侵蚀。

## 6. 度量与验收（可重复）

推荐以 `docs/ddd/PLAN.md` 的方式持续记录、可重复验证：

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log(all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length)"
```

截至本工作树当前状态：`no-explicit-any warnings: 0`。

## 7. 风险、权衡与遗留建议

### 7.1 仍需关注的“类型断言点”

即使 `no-explicit-any` 归零，仍可能存在少量 `as unknown as ...` 的“过桥断言”。这通常是迁移期的必要妥协，但建议：

- 将断言集中在边界适配层（adapter / ACL）；
- 逐步用 schema/guard 替代断言，减少“静态正确但运行时不安全”的盲区。

### 7.2 Husky 提示（非阻塞但应纳入维护）

在提交过程中出现 Husky v10 兼容性提示（pre-commit 脚本两行将来会失败）。这不属于 DDD 重构本身，但建议在后续维护中修复，以免未来升级时阻断提交链路。

## 8. 附录：关键文档索引（推荐先读顺序）

1. `docs/ddd/README.md`：问题分析与 DDD-lite 方案说明（为何需要“边界与单一事实源”）
2. `docs/ddd/PLAN.md`：可执行的里程碑与度量方式（怎么做、怎么验收）
3. `docs/ddd/WS-CONTRACT.md`：WS 合约与边界规则（最关键的数据流）
4. `docs/ddd/type-migration-summary.md`：类型源迁移总结（如何统一到 `shared/models`）
