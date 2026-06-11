---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-05.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-03-05  
范围：`shared/models/**`、`src/types/**`、`src/**`、`server/**`  
约束：不改变 runtime 行为；仅做类型/边界/断言收敛与验证增强建议（必要时新增 type guard / zod schema，但不改变逻辑分支）。

本报告基线与 `docs/ddd/next.md` 对齐：在 `eslint src server` 的 `@typescript-eslint/no-explicit-any = 0` 基础上，持续审计“类型宇宙单一事实源”、重复/分散类型源，以及开放形状（index signature / `Record<string, unknown>`）是否仍在向核心依赖容器（deps/context/hook return）扩散。

---

## 0) 基线与扫描口径（可复现）

### 0.1 门禁（建议先跑）

```bash
npm run check
```

### 0.2 ESLint（与 `npm run check` 同口径：`eslint src server`）

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

输出（2026-03-05，本工作树）：

- `@typescript-eslint/no-explicit-any`：0
- eslint errors：0
- eslint warnings：0

### 0.3 债务计数（范围：`src server shared`）

```bash
rg -n "\\bas unknown as\\b" src server shared | wc -l
rg -n "\\bas unknown\\b" src server shared | wc -l
rg -n "\\[key: string\\]: (any|unknown)" src server shared | wc -l
rg -n "Record<string, (any|unknown)>" src server shared | wc -l
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared | wc -l
rg -n "from ['\\\"][^'\\\"]*types/components['\\\"]" src | wc -l
rg -n "ProjectViewModel as UiProjectViewModel|SessionListItem as UiSessionListItem" src | wc -l
```

输出（2026-03-05，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：0
- `Record<string, any|unknown>`：0
- `@ts-ignore|eslint-disable|biome-ignore`：0
- `from ...types/components`：0
- `as UiProjectViewModel/UiSessionListItem`：0

---

## 1) 结论摘要（要点）

1. **P1（alias cleanup）已完成**：`src/**` 调用点不再出现 `UiProjectViewModel/UiSessionListItem` 的“本地别名宇宙”，统一直接依赖 `@shared/models` 的 `ProjectViewModel/SessionListItem`。
2. **P2（入口治理）已推进到“组件 props 为主”**：`src/types/components.d.ts` 退出“通用类型入口”角色（调用点不再从 `types/components` 获取 view-model/通用 UI 类型）。
3. **unknown/过桥断言/逃生舱指标稳定**：`as unknown as` / `as unknown` / `Record<string, any|unknown>` / `@ts-ignore` 等依然为 0；治理重点继续聚焦“类型源统一策略与命名边界”，避免同名不同义在调用点复发。

---

## 2) A. 单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否是唯一契约源？

结论：**WS inbound events 与 outbound commands 都是（保持）。**

- Inbound events（canonical）：`shared/models/ws/events.ts`
  - UI 边界：`src/utils/websocket.ts`（`safeParseWsEvent` + `WebSocketMessage = WsEvent & { _receivedAt }`）
- Outbound commands（canonical）：`shared/models/ws/commands.ts`
  - Server 边界：`server/index/ws-chat-handler.ts`（`safeParseWsCommand` 后进入分发逻辑）

---

## 3) B. 重复/分散类型源（Duplication & Fragmentation）

### 3.1 “Message” 并行定义（同名不同义）

当前主要语义域：

- Domain message（canonical）：`shared/models/core/message.ts`（`export type Message = ...`）
- UI message：`src/types/ui-message.ts`（`UiMessage`）
- Provider message：`server/providers/base-provider.ts`（`ProviderMessage`）
- DB indexing message：`server/database/sessions.ts`（`DbMessage`）

结论：**兼容别名已退出，剩余工作重点转向“调用点语义边界”与命名一致性（例如 `Project/Session/WebSocketMessage`）。**

---

## 4) C. 开放形状（Open Shapes）治理重点

### 4.1 index signature（0 个）

命中文件（每个文件至少 1 处）：(none)

### 4.2 `Record<string, any|unknown>` hotspot（0 处）

复现命令：

```bash
rg -n "Record<string, (any|unknown)>" src server shared | cut -d: -f1 | sort | uniq -c | sort -nr | head -n 20
```

结果（2026-03-05，本工作树）：

- (none)

---

## 5) 可执行修复清单（每次 1 文件 + `npm run check`）

> 目标：不改变 runtime 行为；优先减少“多套同名概念/薄别名”风险与重复工具函数，而不是为指标刷分。

1. `src/utils/websocket.ts`
   - 目标：将 `WebSocketMessage` 的命名进一步语义化（例如 `InboundWsEventWithMeta`），并确认所有调用点的 import/alias 一致（避免与 terminal WS / 其他 message 概念混淆）。
   - 验证：`npx prettier --write src/utils/websocket.ts && npm run check`

2. `src/types/components.d.ts`
   - 目标：继续收敛职责边界，确保仅包含“组件 props/组件相关类型”；避免新增对 `@shared/models` 的薄别名与再导出（防止第二入口回潮）。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`

3. `src/types/messageHandlers.ts`
   - 目标：将 `LoadingProgress` 的结构与 `WsSystemProgressEventSchema` 的字段语义对齐（例如 `step/currentProject`、`message` 的命名），并将 legacy 字段保持在最小范围（适配层集中）。
   - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`

---

## 6) 本日变更（2026-03-05）

- `src/types/components.d.ts`：移除 `Message` 兼容别名，仅保留 `UiMessage`。
- `src/types/components.d.ts`：新增 `UiProject/UiSession`（view model），并将 `Project/Session` 作为 deprecated 兼容别名（行为不变）。
- `src/types/components.d.ts`：移除 `Project/Session` 兼容别名导出，仅保留 `UiProject/UiSession`（行为不变）。
- `src/types/components.d.ts`：引入更语义化的 `UiProjectViewModel/UiSessionListItem`，并将 `UiProject/UiSession` 标记为 deprecated 兼容别名（行为不变）。
- `server/providers/base-provider.ts`：移除 `Message` 兼容别名，仅保留 `ProviderMessage`。
- `server/database/sessions.ts`：移除 `Message` 兼容别名，仅保留 `DbMessage`，并同步调整 `messageIndexDb.indexMessage/indexMessages` 入参类型。
- `src/utils/websocket.ts`：移除 `WebSocketMessage` 兼容别名导出，仅保留 `InboundWsEventWithMeta`（行为不变）。
- `src/types/components.d.ts`：移除对 `ProjectViewModel/SessionListItem/User` 的 re-export（改为模块内私有别名），降低“第二入口”风险（行为不变）。
- `src/features/chat/types.ts`：移除对 `@shared/models` domain types 的 re-export，调用点改为直接从 `@shared/models` 导入（行为不变）。
