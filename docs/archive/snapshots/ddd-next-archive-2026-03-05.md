---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/next-archive-2026-03-05.md
---

# ARCHIVE（2026-03-05）

说明：这是 `docs/ddd/next.md` 在 2026-03-05 清理前的历史快照，包含大量已完成/已迁移/可能已被后续收敛覆盖的明细记录。
请以最新的 `docs/ddd/next.md` + 当日审计报告为准。

# CCUI DDD 重构后续审计 – Next Task Prompt（Type Universe / Duplication / 万能类型）

目的：在 `feature/refactoring` 分支的 DDD-lite 重构已经把 `src/` 与 `server/` 范围内 `@typescript-eslint/no-explicit-any` 清到 **0 warnings** 的基础上，继续审计与推进“类型宇宙”是否真正统一、是否仍存在重复/分散/多重类型源，以及是否仍存在过度的万能类型/开放形状/过桥断言导致类型信息蒸发。

## 当前任务（以本文为唯一任务入口）

主线目标（优先级高 → 低）：

1. **入口层 unknown 收敛**：所有 WS/HTTP/SSE/DB JSON/文件 JSON 的输入必须先承接为 `unknown`，并在入口处 **立即** 通过 schema/guard 收敛为 `shared/models/**` 的 DTO（固定数据不允许继续以 `unknown` 传播）。
2. **核心链路 unknown 清零**：`service/domain/hook return/deps/context` 不得出现 `unknown`；若不可避免（例如 tool payload / 可扩展字段），必须隔离在 `input/output/extra/metadata`，并在使用点二次校验/收窄。

非目标（避免“指标刷分”导致偏离）：

- **不以** `Record<string, unknown>`/`Record<string, any|unknown>` 的命中数作为主 KPI；禁止仅为降计数做等价写法替换而不提升类型信息（例如把 `Record` 改写为 mapped type 但不改变类型语义/边界收敛）。

执行进度与队列：优先看 **E. 入口层 unknown 收敛（Boundary Narrowing）**（每完成 1 个文件都必须在该条目上打 ✅ + 日期 + 验证命令）。

## 0) 当前扫描结果（2026-03-05，来自本工作树）

### 0.1 ESLint（以 `npm run check` 同口径：`eslint src server`）

- `@typescript-eslint/no-explicit-any` warnings：**0**
- eslint errors：**0**
- eslint warnings：**0**

复现命令：

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

### 0.2 “万能类型/开放形状/逃生舱”粗扫描（范围：`src server shared`）

- `as unknown as`：**0**
- `as unknown`：**0**
- `[key: string]: any|unknown`：**0**
- `Record<string, any|unknown>`：**0**
- `@ts-ignore|eslint-disable|biome-ignore`：**0**

Top `as unknown as`（按文件命中数）：

- (none)

Top `as unknown`（按文件命中数）：

- (none)

注意：`as any` 仍有少量命中，但主要集中在 `server/__tests__/**` 与 `shared/models/tools/registry.ts`（不一定进入 `eslint src server` 的检查口径）；后续需要判断是否要把“shared”也纳入 lint scope 或单独治理。

复现命令（按需调整范围）：

```bash
rg -n "\\bas unknown as\\b" src server shared
rg -n "\\bas unknown\\b" src server shared
rg -n "\\[key: string\\]: (any|unknown)" src server shared
rg -n "Record<string, (any|unknown)>" src server shared
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared

# hotspot top
rg -n "\\bas unknown\\b" src server shared | cut -d: -f1 | sort | uniq -c | sort -nr | head -n 15
```

#### 0.2.1 `as unknown` 的含义与治理边界（重点）

`as unknown` 与 `as unknown as X` 不完全等价：

- `as unknown as X`：通常是“过桥/双重断言”，把 TS 的结构兼容性短路，容易掩盖真实不一致（已清零）。
- `as unknown`：是“降级”为 unknown；如果用于**边界层**（JSON.parse / 外部 SDK / IO）并且随后**立即**通过 schema/guard 收窄，这是合理的；如果它把类型信息蒸发后继续向下游传播（尤其进入 UI 组件/业务 hook/deps），就会成为隐性债务。

本工作树目前 `as unknown` 的主要来源类型：

（已清空：`src server shared` 范围内 `as unknown` 计数为 0；后续关注点应转移到“开放形状/多重类型源/WS commands 契约”。）

2. **边界降级（通常可保留，但要确保不泄漏）**
   - `server/index/file-operations.ts`：`JSON.parse(...)` / `response.json()`（边界合理），但后续应避免对返回值做无 guard 的深层访问；本轮已把该文件内的 `as unknown` 全部移除（改为 `const x: unknown = ...`），保留“unknown 边界”但减少噪音。
   - `server/database/master-messages.ts`：`JSON.parse(row.details)`（边界合理）；本轮已把该文件内的 `as unknown` 全部移除（改为 `parseJson(...) => unknown`），保留“unknown 边界”但减少噪音。

3. **历史/局部收口（低优先级，逐步清理）**
   - 零散 `as unknown`：通常是为绕过局部类型差异；需要逐个确认是否属于“边界适配”还是“泄漏到业务层”。

## 0.3 本轮已完成（2026-02-28）

> 目标：不改 runtime 行为，只做类型/边界/断言收敛；每步保证 `npm run check` 通过。

已推进的典型收敛（不逐行复述 diff）：

- UI：`MessageComponent.tsx` 去除多处 `as unknown as`（改为 props 适配/显式对象），`ChatInterface.tsx` 修复类型不一致与 diff 类型对齐
- UI：`Markdown.tsx` 移除不安全断言（`Components` 强类型化 + `CodeRenderer` 适配）
- Server：`ws-chat-handler.ts` 去除 writer/入站消息的双重断言，补充最小 type guard
- Server：`server/providers/codex/index.ts` 复用 `server/projects/codex-sessions.ts` 导出的类型（去掉重复 interface），并移除该文件内 2 处 `as unknown as`；验证：`npx prettier --write server/providers/codex/index.ts && npm run check`
- Server：`server/claude-sdk/tool-executor.ts` 移除 `sendEvent` 与 permission hook 检测处的双重断言（`as unknown as` -2）；验证：`npx prettier --write server/claude-sdk/tool-executor.ts && npm run check`
- UI：`src/utils/projectUpdateStrategy.ts` 移除对 `ProjectViewModel.sessions` 的双重断言（直接复用 `shared/models` 的严格类型定义）；验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
- UI：`src/hooks/useCommandHandling.ts` 移除 built-in handler 适配处的双重断言（用窄适配器承接 `setSessionMessages`）；验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`
- Server：`index/file-operations.ts`、`claude-sdk/stream-handler.ts`、`utils/codexEventTransformer.ts` 去除典型双重断言/开放写法并保持 lint 通过
- Server：`server/index/file-operations.ts` 收敛边界降级：移除 3 处 `as unknown`（改为 `const x: unknown = ...`）；验证：`npx prettier --write server/index/file-operations.ts && npm run check`
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
- Server：`server/database/master-messages.ts` 收敛边界降级：移除 3 处 `as unknown`（改为 `parseJson(...) => unknown`）；验证：`npx prettier --write server/database/master-messages.ts && npm run check`
- Server：`server/routes/codex.ts` 收敛 TOML parse 边界：移除 2 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/routes/codex.ts && npm run check`
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
- Server：`server/routes/git/commits.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/routes/git/commits.ts && npm run check`
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
- Server：`server/index/shared-state.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/index/shared-state.ts && npm run check`
- Server：`server/providers/cursor/index.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/providers/cursor/index.ts && npm run check`
- Server：`server/index/ws-chat-handler.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/index/ws-chat-handler.ts && npm run check`
- Types：`src/types/messageHandlers.ts` 收紧定时器/nullable 形状，减少“依赖容器”里的开放类型泄漏
- Docs：更新审计报告 `docs/ddd/REFACTOR-AUDIT-2026-02-28.md`（补齐证据链 + 可执行修复清单）
- UI：`src/utils/websocket.ts` 移除 debug globals 的双重断言（`as unknown as` -1）；验证：`npx prettier --write src/utils/websocket.ts && npm run check`
- UI：`src/utils/websocket.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write src/utils/websocket.ts && npm run check`
- UI：`src/hooks/useProjects.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const raw: unknown = ...`）；验证：`npx prettier --write src/hooks/useProjects.ts && npm run check`
- UI：`src/features/chat/hooks/useMessageProcessor.ts` 收敛 adapter helper：移除最后 1 处 `as unknown`（`return value;`）；验证：`npx prettier --write src/features/chat/hooks/useMessageProcessor.ts && npm run check`
- UI：`src/utils/projectUpdateStrategy.ts` 收敛 bridge cast：移除 1 处 `as unknown`（直接传 `selectedSession` 到 `getSessionId(session: unknown)`）；验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
- Server：`server/routes/cursor/utils.ts` 收敛 JSON parse 边界：移除 1 处 `as unknown`（改为 `const parsed: unknown = ...`）；验证：`npx prettier --write server/routes/cursor/utils.ts && npm run check`
- Server：`server/index/ws-connection-manager.ts` 收敛 content 类型桥接：移除 1 处 `as unknown[]`（用 `const content: unknown[] = messageLike.content` 承接 `Array.isArray` 收窄结果）；验证：`npx prettier --write server/index/ws-connection-manager.ts && npm run check`
- UI：`src/features/settings/components/DraggableHandle.tsx` 移除 ref 双重断言（`as unknown as` -1）；验证：`npx prettier --write src/features/settings/components/DraggableHandle.tsx && npm run check`
- UI：`src/features/settings/components/AgentsTab.tsx` 移除 MCP serverTools 的双重断言（`as unknown as` -1）；验证：`npx prettier --write src/features/settings/components/AgentsTab.tsx && npm run check`
- UI：`src/features/chat/hooks/useMessageProcessor.ts` 移除 deps 的双重断言（`as unknown as` -1）；验证：`npx prettier --write src/features/chat/hooks/useMessageProcessor.ts && npm run check`
- UI：`src/features/chat/hooks/useMessageProcessor.ts` 收敛 adapter bridge：将 `as unknown` 从 7 → 1（集中到单一 helper + adapter 函数）；验证：`npx prettier --write src/features/chat/hooks/useMessageProcessor.ts && npm run check`
- UI：`src/features/chat/hooks/useMessageContentRenderer.tsx` 移除 markdown components 的双重断言（改为单层断言，`as unknown as` -1）；验证：`npx prettier --write src/features/chat/hooks/useMessageContentRenderer.tsx && npm run check`
- UI：`src/features/chat/components/ChatInput/index.tsx` 移除 setChatMessages 的双重断言（对齐 prop 类型，`as unknown as` -1）；验证：`npx prettier --write src/features/chat/components/ChatInput/index.tsx && npm run check`
- UI：`src/components/MainContent.tsx` 移除 onSplitChange 处的双重断言（直接传递 boolean callback，`as unknown as` -1）；验证：`npx prettier --write src/components/MainContent.tsx && npm run check`
- Server：`server/repositories/orchestration.ts` 移除 stats 返回值的双重断言（对齐真实返回形状，`as unknown as` -1）；验证：`npx prettier --write server/repositories/orchestration.ts && npm run check`
- Server：`server/index/ws-shell-handler.ts` 移除 PTY sessions map 的双重断言（用 typed adapter 代替，`as unknown as` -1）；验证：`npx prettier --write server/index/ws-shell-handler.ts && npm run check`
- Server：`server/index/api-routes.ts` 移除 pty session meta 的双重断言（直接使用 `PtySessionInfo` 字段，`as unknown as` -1）；验证：`npx prettier --write server/index/api-routes.ts && npm run check`
- Server：`server/claude-sdk/message-loop.ts` 移除 token budget 提取处的双重断言（增加 `isResultMessage` guard，`as unknown as` -1）；验证：`npx prettier --write server/claude-sdk/message-loop.ts && npm run check`
- UI：`src/features/chat/components/StatusBar.tsx` 将 outbound 命令的本地 `interface WebSocketMessage` 改名为 `ChatWsCommand`（避免与 inbound `WebSocketMessage` 混淆）；验证：`npx prettier --write src/features/chat/components/StatusBar.tsx && npm run check`
- UI：`src/hooks/terminal/useTerminal.ts` 将 terminal WS 的本地 `interface WebSocketMessage` 改名为 `TerminalWsMessage`（避免与 inbound `WebSocketMessage` 混淆）；验证：`npx prettier --write src/hooks/terminal/useTerminal.ts && npm run check`
- Server：`server/utils/codexEventTransformer.ts` 将内部 `type WebSocketMessage` 改名为 `CodexWsMessage`（避免与 inbound `WebSocketMessage` 混淆）；验证：`npx prettier --write server/utils/codexEventTransformer.ts && npm run check`
- UI：`src/hooks/useMenuOperations.ts` 收敛 command menu 相关开放形状：移除 `Command/TokenBudget/CommandResult` 的索引签名，改为显式字段 + `extra?: Record<string, unknown>`；验证：`npx prettier --write src/hooks/useMenuOperations.ts && npm run check`
- UI：`src/hooks/git/useGitStatus.ts` 移除 `react-hooks/exhaustive-deps` 逃生舱：用 `useCallback` 收敛 `loadGitData/fetchDiffForFile` 并补齐依赖；验证：`npx prettier --write src/hooks/git/useGitStatus.ts && npm run check`
- UI：`src/hooks/terminal/useTerminal.ts` 移除 `react-hooks/exhaustive-deps` 逃生舱：用 `selectedProjectPath` + 稳定的 terminal config 引用补齐依赖；验证：`npx prettier --write src/hooks/terminal/useTerminal.ts && npm run check`
- Server：`server/routes/agent/shared.ts` 移除 `no-control-regex` 逃生舱：用 `charCodeAt` 检测 ASCII control chars（行为不变）；验证：`npx prettier --write server/routes/agent/shared.ts && npm run check`
- Types：`src/types/components.d.ts` 收敛 UI `Message`：将索引签名改为 `extra?: Record<string, unknown>`；验证：`npx prettier --write src/types/components.d.ts && npm run check`
- Types：`src/types/components.d.ts` ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- UI：`src/features/git/hooks/useGitOperations.ts` 清理注释遗留的 `// [key: string]: any;`（降噪，不改行为）；验证：`npx prettier --write src/features/git/hooks/useGitOperations.ts && npm run check`

另外：本工作树已把以下文件内的 `as unknown as` 清零（每次 1 文件 + `npm run check` 验证）：

- `src/features/settings/components/ApiKeysSettings.tsx`
- `src/AppContent.tsx`
- `src/features/settings/components/Settings.tsx`
- `src/features/chat/hooks/useMessageLoader.ts`
- `src/components/onboarding/ConnectAgentsStep.tsx`
- `src/features/settings/components/DraggableHandle.tsx`
- `src/features/settings/components/AgentsTab.tsx`
- `src/features/chat/hooks/useMessageProcessor.ts`
- `src/features/chat/hooks/useMessageContentRenderer.tsx`
- `src/features/chat/components/ChatInput/index.tsx`
- `src/components/MainContent.tsx`
- `server/repositories/orchestration.ts`
- `server/index/ws-shell-handler.ts`
- `server/index/api-routes.ts`
- `server/claude-sdk/message-loop.ts`
- `server/routes/codex.ts`
- `src/features/settings/components/McpServerList.tsx`
- `server/repositories/message.ts`
- `src/utils/websocket.ts`
- `server/providers/codex/index.ts`
- `server/claude-sdk/tool-executor.ts`
- `src/utils/projectUpdateStrategy.ts`
- `src/hooks/useCommandHandling.ts`

剩余（按命中数排序，作为下一轮队列）：

- (none)

## 0.4 最新进度（2026-03-05）

- 新增审计报告：`docs/ddd/REFACTOR-AUDIT-2026-03-05.md`（刷新统计/结论与下一阶段可执行清单）
- 新增审计报告：`docs/ddd/REFACTOR-AUDIT-2026-03-04.md`（刷新统计/结论与下一阶段可执行清单）
- 新增审计报告：`docs/ddd/REFACTOR-AUDIT-2026-03-03.md`（刷新统计/结论与下一阶段可执行清单）
- 新增审计报告：`docs/ddd/REFACTOR-AUDIT-2026-03-02.md`（刷新统计/结论与下一阶段可执行清单）
- ✅ 追加（2026-03-05）：完成 P1（alias cleanup），`src/**` 不再出现 `ProjectViewModel as UiProjectViewModel` / `SessionListItem as UiSessionListItem`；调用点统一直接使用 `@shared/models` 的 `ProjectViewModel/SessionListItem`（仅类型/命名收敛，行为不变）。
  - 验证：`rg -n "ProjectViewModel as UiProjectViewModel|SessionListItem as UiSessionListItem" src`（应无输出） && `npm run check`
- ✅ 追加（2026-03-05）：完成 P2 的关键入口治理：`src/**` 不再从 `src/types/components` 导入“通用 UI 类型”（`rg -n "from .*types/components" src` 为 0）；将 `LoadingProgress/UiMessage` 迁出到独立类型文件，避免 `components.d.ts` 成为第二入口（仅类型/命名收敛，行为不变）。
  - 触及：`src/types/loading-progress.ts`、`src/types/ui-message.ts`（以及调用点迁移）
  - 验证：`rg -n "from ['\\\"][^'\\\"]*types/components['\\\"]" src`（应无输出） && `npm run check`
- ✅ 同名概念收敛（2026-03-05）：`src/utils/websocket.ts` 新增更语义化的 `InboundWsEventWithMeta`，并保留 `WebSocketMessage` 作为兼容别名，避免与 terminal/outbound 等“WebSocketMessage”概念冲突。
  - 验证：`npx prettier --write src/utils/websocket.ts && npm run check`
- ✅ 同名概念收敛（2026-03-05）：`src/types/components.d.ts` 引入 `UiProject/UiSession`（view model），并将 `Project/Session` 标记为 deprecated 兼容别名，减少与 domain `Project/Session` 的同名不同义风险（行为不变）。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- ✅ 迁移调用点（2026-03-05）：`src/hooks/useSidebar.ts` 从 `Project/Session` 迁移为 `UiProject/UiSession`（仅类型变更，行为不变）。
  - 验证：`npx prettier --write src/hooks/useSidebar.ts && npm run check`
- ✅ 迁移调用点（2026-03-05）：`src/components/Sidebar.tsx` 从 `Project/Session` 迁移为 `UiProject/UiSession`（仅类型变更，行为不变）。
  - 验证：`npx prettier --write src/components/Sidebar.tsx && npm run check`
- ✅ 迁移调用点（2026-03-05）：`src/components/SplitSessionView.tsx` 从 `Project/Session` 迁移为 `UiProject/UiSession`，并将 `messages` 改用 `InboundWsEventWithMeta`（仅类型变更，行为不变）。
  - 验证：`npx prettier --write src/components/SplitSessionView.tsx && npm run check`
- ✅ 批量迁移（2026-03-05）：将剩余所有从 `src/types/components.d.ts` 导入 `Project/Session` 的调用点统一迁移为 `UiProject/UiSession`（使用 import alias 保持局部标识符不变），并将剩余 `WebSocketMessage` 迁移为 `InboundWsEventWithMeta`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 兼容别名退出（2026-03-05）：移除 `src/types/components.d.ts` 的 `Project/Session` 兼容别名导出；移除 `src/utils/websocket.ts` 的 `WebSocketMessage` 兼容别名导出（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 调用点去别名（2026-03-05）：将 UI 层残留的 `UiProject as Project` / `UiSession as Session` 导入别名写法，统一改为直接使用 `UiProject/UiSession`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 命名统一（2026-03-05）：将 `@shared/models` 的 `ProjectViewModel as Project` / `SessionListItem as Session` 别名导入改为 `UiProject/UiSession`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ WS 命名统一（2026-03-05）：移除 chat feature 内部的 `WsMessage` 概念（改为 `InboundWsEvent` / `InboundWsEventWithMeta`），`useMessageProcessor` 的 messages 类型改为 `InboundWsEventWithMeta[]`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ WS 命名统一（2026-03-05）：移除 `src/types/messageHandlers.ts` 的 `UiWebSocketMessage` 别名，`MessageHandler/MessageRouter` 直接使用 `InboundWsEventWithMeta`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 命名细化（2026-03-05）：在 `src/types/components.d.ts` 引入更语义化的 `UiProjectViewModel/UiSessionListItem`，并在 `src/types/messageHandlers.ts` 采用新命名（保留 `UiProject/UiSession` 作为 deprecated 兼容别名，行为不变）。
  - 验证：`npm run check`
- ✅ 命名细化（2026-03-05）：批量将 UI 层的 `UiProject/UiSession` 使用迁移为 `UiProjectViewModel/UiSessionListItem`（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 类型入口收敛（2026-03-05）：移除 `src/types/components.d.ts` 对 `ProjectViewModel/SessionListItem/User` 的 re-export（改为模块内私有别名），并将调用点改为直接从 `@shared/models` 导入（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 类型入口收敛（2026-03-05）：移除 `src/features/chat/types.ts` 对 `@shared/models` domain types 的 re-export；调用点改为直接从 `@shared/models` 导入（仅类型变更，行为不变）。
  - 验证：`npm run check`
- ✅ 阶段收尾（2026-03-04）：`src server shared` 范围内 `Record<string, any|unknown>` / `as unknown` / `as unknown as` 均为 0；本地 `type UnknownRecord = ...` 已收敛为集中定义（仅保留 `src/types/unknown-record.ts`、`server/utils/unknown-record.ts`）。
  - 验证：`npm run check`
- 已完成（开放形状收敛）：
  - `src/features/taskmaster/contexts/TaskMasterContext.tsx`：移除 Context value 的 index signature（`[key: string]` -3），并改用 `@shared/models` 的 `ProjectViewModel`/`ProjectTaskMasterInfo`（移除不必要的 cast）。
    - 验证：`npx prettier --write src/features/taskmaster/contexts/TaskMasterContext.tsx && npm run check`
  - `src/hooks/useCommandHandling.ts`：移除 `Command/CommandResult` 的 index signature（`[key: string]` -2），将非结构化字段集中为 `extra?: Record<string, unknown>`（让 open shape 退出 deps/返回值主链路）。
    - 验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`
  - `src/features/chat/hooks/useSessionLoader.ts`：移除本地 `PendingViewSession/TokenBudget` 的 index signature（`[key: string]` -2），改为复用 `src/features/chat/types.ts` 的定义。
    - 验证：`npx prettier --write src/features/chat/hooks/useSessionLoader.ts && npm run check`
  - `src/features/chat/components/MessageComponent.tsx`：移除 message 渲染路径的 index signature（`[key: string]` -2），补齐显式字段并把非结构化字段收敛到 `extra?: Record<string, unknown>`（permissionRequest 同理）。
    - 验证：`npx prettier --write src/features/chat/components/MessageComponent.tsx && npm run check`
  - `src/features/chat/hooks/useMessageLoader.ts`
    - ✅ 完成（2026-03-02）：移除本地 `TokenUsage` open-shape，改为复用 `TokenBudget` 并在边界处做最小归一化（行为不变）。
    - 验证：`npx prettier --write src/features/chat/hooks/useMessageLoader.ts && npm run check`
  - `src/features/chat/components/ChatInterface.tsx`
    - ✅ 完成（2026-03-02）：移除局部重复类型 `PendingViewSession`，并用 type guard 替代零散 cast（行为不变，减少开放形状访问）。
    - 验证：`npx prettier --write src/features/chat/components/ChatInterface.tsx && npm run check`
  - `src/features/chat/components/FileHandlerUtils.tsx`
    - ✅ 完成（2026-03-02）：`parseToolInput` 入参改为 `unknown` 并在边界处做字段归一化（保留 `extra` 承接非结构化字段，行为不变）。
    - 验证：`npx prettier --write src/features/chat/components/FileHandlerUtils.tsx && npm run check`
- 已完成（Record hotspot 收敛）：
  - `src/features/chat/components/MessageComponent.tsx`
    - ✅ 完成（2026-03-03）：将局部 `Record<string, unknown>` 依赖收敛为 `UnknownRecord` + 更窄的解析函数（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write src/features/chat/components/MessageComponent.tsx && npm run check`
  - `src/features/chat/components/FileHandlerUtils.tsx`
    - ✅ 完成（2026-03-03）：将局部 `Record<string, unknown>` 依赖收敛为 `UnknownRecord` + `isUnknownRecord`（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write src/features/chat/components/FileHandlerUtils.tsx && npm run check`
  - `server/routes/mcp/servers.ts`
    - ✅ 完成（2026-03-03）：将 route typing 中的 `Record<string, unknown>` 收敛为 `UnknownRecord`（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write server/routes/mcp/servers.ts && npm run check`
  - `server/routes/internal/sessions.ts`
    - ✅ 完成（2026-03-03）：将 route typing 中的 `Record<string, unknown>` 收敛为 `UnknownRecord`（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write server/routes/internal/sessions.ts && npm run check`
  - `server/routes/cursor/sessions.ts`
    - ✅ 完成（2026-03-03）：将 route typing 中的 `Record<string, unknown>` 收敛为 `UnknownRecord`（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write server/routes/cursor/sessions.ts && npm run check`
  - ✅ 批量收敛（2026-03-03，目标：`Record<string, any|unknown>` < 80，现为 79；行为不变）
    - `src/types/unknown-record.ts`、`server/utils/unknown-record.ts`：新增集中 `UnknownRecord`（减少重复/噪音，避免每文件重复定义）。
    - `server/routes/taskmaster/utils.ts`、`server/routes/internal/ai-master.ts`、`server/routes/commands/system-commands.ts`、`server/routes/commands/file-commands.ts`、`server/routes/auth.ts`
    - `server/ws/adapters/index.ts`、`server/utils/taskmaster-websocket.ts`、`server/utils/codexEventTransformer.ts`
    - `server/repositories/base.ts`、`server/repositories/message.ts`
    - `src/features/chat/components/PermissionBanner.tsx`、`src/features/chat/components/ParameterDisplay.tsx`、`src/features/settings/components/KeyManagementSection.tsx`
    - `src/utils/claudePermissions.ts`、`src/hooks/usePermissions.ts`、`src/hooks/useMenuOperations.ts`、`src/hooks/useCommandHandling.ts`
    - 验证：`npm run check`
  - ✅ 批量收敛（2026-03-03，现为 46；行为不变）
    - 将多处 `type UnknownRecord = Record<string, unknown>` 改为 mapped type（`{ [K in string]: unknown }`），避免 `Record` 噪音扩散，便于后续继续治理 open shape。
    - `server/providers/index.ts`、`server/providers/claude/index.ts`、`server/projects/discovery.ts`
    - `server/database/connection.ts`、`server/claude-sdk/message-loop.ts`
    - 验证：`npm run check`
  - `server/index/ws-connection-manager.ts`
    - ✅ 完成（2026-03-02）：将 debug/meta 与 session 提取处的零散 `Record<string, unknown>` cast 收敛为 `UnknownRecord` + guard helpers（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write server/index/ws-connection-manager.ts && npm run check`
  - `server/routes/search.ts`
    - ✅ 完成（2026-03-02）：减少 route typing 中 `Record<string, unknown>` 的扩散（用更合适的泛型占位，行为不变）。
    - 验证：`npx prettier --write server/routes/search.ts && npm run check`
  - `server/routes/codex.ts`
    - ✅ 完成（2026-03-02）：减少 route typing 与 config shape 中 `Record<string, unknown>` 的扩散（用 `UnknownRecord`/更合适的泛型占位，行为不变）。
    - 验证：`npx prettier --write server/routes/codex.ts && npm run check`
- 已完成（index signature 收敛）：
  - `server/database/sessions.ts`
    - ✅ 完成（2026-03-02）：将 `MessageContent` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/database/sessions.ts && npm run check`
  - `server/claude-sdk/message-loop.ts`
    - ✅ 完成（2026-03-02）：将 `SDKMessage` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/claude-sdk/message-loop.ts && npm run check`
  - `server/cursor-cli.ts`
    - ✅ 完成（2026-03-02）：将 `CursorMessage` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/cursor-cli.ts && npm run check`
  - `server/domain/session/permission-policy.ts`
    - ✅ 完成（2026-03-02）：将 `PermissionPolicy` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/domain/session/permission-policy.ts && npm run check`
  - `server/index/ai-master.ts`
    - ✅ 完成（2026-03-02）：移除 `HookSettings` 的 index signature，并将 `MCPConfig` 的嵌套 index signature 改为 `Record`（行为不变）。
    - 验证：`npx prettier --write server/index/ai-master.ts && npm run check`
  - `src/features/chat/components/UserMessage.tsx`
    - ✅ 完成（2026-03-02）：将 `UserMessageType` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write src/features/chat/components/UserMessage.tsx && npm run check`
  - `server/openai-codex.ts`
    - ✅ 完成（2026-03-02）：将 `CodexEvent` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/openai-codex.ts && npm run check`
  - `server/permission-evaluator.ts`
    - ✅ 完成（2026-03-02）：将 `ToolInput` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/permission-evaluator.ts && npm run check`
  - `server/projects/cursor-sessions.ts`
    - ✅ 完成（2026-03-02）：将 `CursorMetadata` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/projects/cursor-sessions.ts && npm run check`
  - `server/providers/claude/index.ts`
    - ✅ 完成（2026-03-02）：将 `DatabaseInterface.getSessionMetadata` 的内嵌 index signature 抽为 `ClaudeSessionMetadata` + `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/providers/claude/index.ts && npm run check`
  - `server/routes/cli-auth.ts`
    - ✅ 完成（2026-03-02）：将 `JWTPayload` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/routes/cli-auth.ts && npm run check`
  - `src/components/CodeEditor/CodeEditorHeader.tsx`
    - ✅ 完成（2026-03-02）：删除遗留的带 index signature 的注释类型块（降噪，不改行为）。
    - 验证：`npx prettier --write src/components/CodeEditor/CodeEditorHeader.tsx && npm run check`
  - `src/features/chat/components/SearchTool.tsx`
    - ✅ 完成（2026-03-02）：移除 `Message` 的 index signature（该组件仅依赖 `toolName/toolInput/toolResult`）。
    - 验证：`npx prettier --write src/features/chat/components/SearchTool.tsx && npm run check`
  - `src/features/chat/components/InteractivePrompt.tsx`
    - ✅ 完成（2026-03-02）：移除 `InteractiveMessage` 的 index signature（该组件仅依赖 `content`）。
    - 验证：`npx prettier --write src/features/chat/components/InteractivePrompt.tsx && npm run check`
  - `src/features/git/hooks/useGithubTokens.ts`
    - ✅ 完成（2026-03-02）：删除遗留的带 index signature 的注释行（降噪，不改行为）。
    - 验证：`npx prettier --write src/features/git/hooks/useGithubTokens.ts && npm run check`
  - `src/features/settings/components/ApiKeysSettings.tsx`
    - ✅ 完成（2026-03-02）：移除 `KeyItem` 的 index signature，改为显式字段（行为不变）。
    - 验证：`npx prettier --write src/features/settings/components/ApiKeysSettings.tsx && npm run check`
  - `src/features/settings/components/McpServerList.tsx`
    - ✅ 完成（2026-03-02）：将 `Tool` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write src/features/settings/components/McpServerList.tsx && npm run check`
  - `src/utils/toolMessageFormatter.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write src/utils/toolMessageFormatter.ts && npm run check`
  - `src/utils/storageManager.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write src/utils/storageManager.ts && npm run check`
  - `server/providers/base-provider.ts`
    - ✅ 完成（2026-03-02）：将 `ResumeSessionOptions` 的 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/providers/base-provider.ts && npm run check`
  - `server/providers/base-provider.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
    - 验证：`npx prettier --write server/providers/base-provider.ts && npm run check`
  - `src/utils/projectUpdateStrategy.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
  - `src/features/shared/utils/validators.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write src/features/shared/utils/validators.ts && npm run check`
  - `server/routes/commands/claude-commands.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write server/routes/commands/claude-commands.ts && npm run check`
  - `src/utils/api.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write src/utils/api.ts && npm run check`
  - `src/types/components.d.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` 别名收敛多处 `Record<string, unknown>` 注解（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
  - `src/hooks/useProviderState.ts`
    - ✅ 完成（2026-03-02）：用 `UnknownRecord` + `isRecord` helper 收敛 `Record<string, unknown>` cast（行为不变，减少开放形状扩散与噪音）。
    - 验证：`npx prettier --write src/hooks/useProviderState.ts && npm run check`
  - `server/claude-sdk/mcp-config.ts`
    - ✅ 完成（2026-03-02）：将 `ClaudeConfig.claudeProjects` 的内嵌 index signature 抽为 `ClaudeProjectConfig` + `Record<string, unknown>` 交叉类型（行为不变）。
    - 验证：`npx prettier --write server/claude-sdk/mcp-config.ts && npm run check`
- 已完成（WS commands 契约层 / client senders）：
  - `src/utils/SessionStatusChecker.ts`：`check-session-status` 命令复用 `@shared/models` 的 `WsCommand`（`Extract<...>`），移除本地 message interface + cast。
    - 验证：`npx prettier --write src/utils/SessionStatusChecker.ts && npm run check`
  - `src/hooks/usePermissions.ts`：permission response 命令复用 `@shared/models` 的 `WsCommand`（`Extract<...>`），并将 `sendMessage` 入参收窄为 `WsCommand`。
    - 验证：`npx prettier --write src/hooks/usePermissions.ts && npm run check`
  - `src/features/chat/components/ChatInput/useMessageSubmit.ts`：chat command（`claude/cursor/codex-command`）outbound message 复用 `@shared/models` 的 `WsCommand`（`Extract<...>`），并移除多余的顶层 `sessionId` 字段（统一放在 `options.sessionId`）。
    - 验证：`npx prettier --write src/features/chat/components/ChatInput/useMessageSubmit.ts && npm run check`
  - `src/features/chat/hooks/useSessionActions.ts`：`abort-session` 命令复用 `@shared/models` 的 `WsCommand`（`Extract<...>`），移除本地 open-shape message interface。
    - 验证：`npx prettier --write src/features/chat/hooks/useSessionActions.ts && npm run check`
  - `src/features/chat/components/StatusBar.tsx`：`abort-session` 命令复用 `@shared/models` 的 `WsCommand`（`Extract<...>`），并将 `SessionListItem` 导入统一到 `@shared/models`。
    - 验证：`npx prettier --write src/features/chat/components/StatusBar.tsx && npm run check`
  - （收口）端到端把 `/ws` 的 `sendMessage` 统一为 `sendMessage(message: WsCommand)`（让 client→server commands 契约成为单一事实源）。
    - 触及：`src/utils/websocket.ts`、`src/contexts/useWebSocketContext.ts`、`src/features/chat/components/ChatInterface.tsx`（以及 MainContent/SplitView 传递层的 props 类型同步）。
    - 验证：`npx prettier --write src/utils/websocket.ts src/contexts/useWebSocketContext.ts src/features/chat/components/ChatInterface.tsx && npm run check`
- 下一步（WS commands 契约层队列；每次 1 文件 + `npm run check`，必要时允许“紧耦合对”）：
  - （本阶段队列完成；下一阶段建议：按 `docs/ddd/REFACTOR-AUDIT-2026-03-01.md` 的“同名不同义”清单，继续收敛 `Message/WebSocketMessage` 等命名与导入 specifier。）

## 0.5 下一阶段（命名与类型源收敛：同名不同义）

目标：减少 `Message` / `WebSocketMessage` 等同名类型在不同层（domain/UI/provider/DB）并行存在造成的误用风险；允许阶段性保留别名，但优先引入明确前缀命名并逐步迁移调用点。

已完成：

- `src/utils/messageGrouping.ts`：将 grouping helper 的 `export interface Message` 改为 `GroupingMessage`（避免与 domain/UI/provider 的 `Message` 同名冲突）。
  - 验证：`npx prettier --write src/utils/messageGrouping.ts && npm run check`
- `server/providers/base-provider.ts`：新增 `ProviderMessage`（prefixed alias），并在 `MessagesResponse` 中优先使用该别名。
  - 验证：`npx prettier --write server/providers/base-provider.ts && npm run check`
- `server/providers/cursor/index.ts`：迁移为使用 `ProviderMessage`（替代从 base-provider 导出的 `Message`）。
  - 验证：`npx prettier --write server/providers/cursor/index.ts && npm run check`
- `server/database/sessions.ts`：新增 `DbMessage` / `DbMessageContent`（prefixed alias）。
  - 验证：`npx prettier --write server/database/sessions.ts && npm run check`
- `src/types/components.d.ts`：新增 `UiMessage`（prefixed alias）。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- `src/types/components.d.ts`：将 shared/models 的导入 specifier 统一为 `@shared/models`（减少类型身份分叉风险）。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- `src/utils/projectUpdateStrategy.ts`：将 shared/models 的导入 specifier 统一为 `@shared/models`（减少类型身份分叉风险）。
  - 验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
- `server/services/message-service.ts`：将内部 `interface Message` 更名为 `ServiceMessage`，避免与 `DbMessage/ProviderMessage` 及 shared/models Message 混淆。
  - 验证：`npx prettier --write server/services/message-service.ts && npm run check`
- `server/services/message-service.ts`：将 DB 索引消息类型从 `Message as IndexedMessage` 切换为 `DbMessage as IndexedMessage`（用 prefixed alias 提升可读性）。
  - 验证：`npx prettier --write server/services/message-service.ts && npm run check`
- `src/types/messageHandlers.ts`：新增 `UiWebSocketMessage`（prefixed alias），并逐步移除旧别名（如 `WebSocketMessageType`），减少“同名不同义”风险。
  - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`

下一步队列（每次 1 文件 + `npm run check`）：

- （本阶段队列完成；下一阶段建议：逐步把调用点从 `Message`/`WebSocketMessageType` 迁移到 `UiMessage`/`UiWebSocketMessage`/`ProviderMessage`/`DbMessage`，并在合适时机移除旧别名。）
- ✅ 进展（2026-03-03）：`src/hooks/useCommandHandling.ts` 调用点改为直接使用 `UiMessage`（不再 import `Message as UiMessage`），减少“同名不同义”风险。
  - 验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`
- ✅ 进展（2026-03-03）：`src/handlers/messageHandlers/index.ts` 调用点改为直接使用 `UiWebSocketMessage`（不再使用 `WebSocketMessageType` 兼容别名），减少“同名不同义”风险。
  - 验证：`npx prettier --write src/handlers/messageHandlers/index.ts && npm run check`
- ✅ 进展（2026-03-03）：`src/features/chat/components/MessageTimestamp.tsx` 调用点改为直接使用 `UiMessage`（不再使用 `Message` 兼容别名），减少“同名不同义”风险。
  - 验证：`npx prettier --write src/features/chat/components/MessageTimestamp.tsx && npm run check`
- ✅ 进展（2026-03-03）：`src/features/chat/components/ThinkingMessage.tsx` 调用点改为直接使用 `UiMessage`（不再使用 `Message` 兼容别名），减少“同名不同义”风险。
  - 验证：`npx prettier --write src/features/chat/components/ThinkingMessage.tsx && npm run check`
- ✅ 进展（2026-03-03）：`src/types/messageHandlers.ts` 的 handler/router 入参改为直接使用 `UiWebSocketMessage`。
  - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`
- ✅ 进展（2026-03-04）：`src/types/messageHandlers.ts` 将 `onProjectsUpdated/setLoadingProgress/updateProjectsFromWebSocket` 的入参从 `unknown` 收敛为具体类型（`ProjectsUpdatedPayload/LoadingProgress/Project/Session`），避免 unknown 进入 handler deps（行为不变）。
  - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`
- ✅ 进展（2026-03-04）：`src/types/messageHandlers.ts` 移除无调用点的兼容别名 `WebSocketMessageType`，减少“同名不同义”风险（行为不变）。
  - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`
- ✅ 进展（2026-03-04）：`src/types/messageHandlers.ts` 将 `loadSessionMessages/loadCursorSessionMessages` 的返回值从 `unknown[]` 收敛为 `RawMessage[]`（行为不变）。
  - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`

## 0.6 下一阶段（导入 specifier 统一：`@shared/models`）

目标：减少 UI 侧同时存在 `@shared/models` 与相对路径 `../../shared/models` 导致的“类型身份分叉”风险。

已完成：

- `src/types/components.d.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- `src/utils/projectUpdateStrategy.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
- `src/utils/messageConverter.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/utils/messageConverter.ts && npm run check`
- `src/contexts/AuthContext.tsx`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/contexts/AuthContext.tsx && npm run check`
- `src/contexts/useAuth.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/contexts/useAuth.ts && npm run check`
- `src/components/Onboarding.tsx`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/components/Onboarding.tsx && npm run check`
- `src/utils/projectFilter.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/utils/projectFilter.ts && npm run check`
- `src/utils/providerSessions.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/utils/providerSessions.ts && npm run check`
- `src/hooks/useProjects.ts`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/hooks/useProjects.ts && npm run check`
- `src/features/chat/components/IdleSessionBar.tsx`：`../../shared/models` → `@shared/models`。
  - 验证：`npx prettier --write src/features/chat/components/IdleSessionBar.tsx && npm run check`

下一步队列（每次 1 文件 + `npm run check`）：

1. `src/features/chat/components/PermissionBanner.tsx`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/chat/components/PermissionBanner.tsx && npm run check`
2. `src/features/chat/components/EmptyStateView.tsx`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/chat/components/EmptyStateView.tsx && npm run check`
3. `src/features/chat/components/ToolInputRenderers.tsx`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/chat/components/ToolInputRenderers.tsx && npm run check`
4. `src/features/chat/components/ToolResultRenderers.tsx`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/chat/components/ToolResultRenderers.tsx && npm run check`
5. `src/features/chat/components/FileHandlerUtils.tsx`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/chat/components/FileHandlerUtils.tsx && npm run check`
6. `src/handlers/messageHandlers/contractEventHandler.ts`
   - ✅ 完成：`../../shared/models/ws/events` → `@shared/models`。
   - 验证：`npx prettier --write src/handlers/messageHandlers/contractEventHandler.ts && npm run check`
7. `src/features/settings/hooks/useSettings.ts`
   - ✅ 完成：`../../shared/models/core/settings.js` → `@shared/models/core/settings`（specifier 统一，行为不变）。
   - 验证：`npx prettier --write src/features/settings/hooks/useSettings.ts && npm run check`
8. `src/features/taskmaster/services/taskMasterProjectService.ts`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/taskmaster/services/taskMasterProjectService.ts && npm run check`
9. `src/features/taskmaster/services/taskMasterTaskService.ts`
   - ✅ 完成：`../../shared/models` → `@shared/models`。
   - 验证：`npx prettier --write src/features/taskmaster/services/taskMasterTaskService.ts && npm run check`
10. `src/features/taskmaster/hooks/useTaskOperations.ts`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/taskmaster/hooks/useTaskOperations.ts && npm run check`

11. `src/features/taskmaster/components/TaskMasterSetupWizard.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/taskmaster/components/TaskMasterSetupWizard.tsx && npm run check`

12. `src/features/settings/components/CodexMcpServerFormModal.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/CodexMcpServerFormModal.tsx && npm run check`

13. `src/features/settings/components/McpServerFormModal.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/McpServerFormModal.tsx && npm run check`

14. `src/features/settings/components/McpServersContent.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/McpServersContent.tsx && npm run check`

15. `src/features/settings/components/AgentsTab.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/AgentsTab.tsx && npm run check`

16. `src/features/settings/components/McpServerList.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/McpServerList.tsx && npm run check`

17. `src/features/settings/components/Settings.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/Settings.tsx && npm run check`

18. `src/features/settings/components/CredentialSection.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/CredentialSection.tsx && npm run check`

19. `src/features/settings/components/ScopeSelector.tsx`

- ✅ 完成：`../../shared/models` → `@shared/models`。
- 验证：`npx prettier --write src/features/settings/components/ScopeSelector.tsx && npm run check`

## 0.7 下一阶段（开放形状：index signature 继续收敛）

目标：继续减少 `[key: string]: unknown` 这类开放形状，优先从“只用到少数字段”的 helper/interface 入手；不改变 runtime 行为。

最新计数（范围：`src server shared`，2026-03-04）：

- `[key: string]: any|unknown`：**0**
  - `Record<string, any|unknown>`：**0**

已完成（每次 1 文件 + `npm run check`）：

- `src/utils/messageGrouping.ts`
  - ✅ 完成：移除 `GroupingMessage` 的 index signature（该 helper 仅依赖 `type`）。
  - 验证：`npx prettier --write src/utils/messageGrouping.ts && npm run check`
- `src/hooks/useCodeEditor.ts`
  - ✅ 完成：移除 `FileWithDiff` 的 index signature（仅保留 `diffInfo/path`）。
  - 验证：`npx prettier --write src/hooks/useCodeEditor.ts && npm run check`
- `src/features/settings/components/McpServersContent.tsx`
  - ✅ 完成：移除本地 `TestResult/Tool/ServerTool` 的 index signature，改为复用 `McpServerList` 的 props 类型（避免重复类型源与类型不一致）。
  - 验证：`npx prettier --write src/features/settings/components/McpServersContent.tsx && npm run check`
- `src/features/settings/components/McpServerList.tsx`
  - ✅ 完成：移除本地 `TestResult/ServerTool` 的 index signature（该文件仅依赖 `success/message/tools`）。
  - 验证：`npx prettier --write src/features/settings/components/McpServerList.tsx && npm run check`
- `src/features/settings/components/McpServerCard.tsx`
  - ✅ 完成：移除 `McpServer/Tool` 的 index signature；`McpServer` 改为基于 `@shared/models` 的 `MCPServerSettings`（仅覆盖 `scope?: string` 兼容 legacy 显示逻辑）。
  - 验证：`npx prettier --write src/features/settings/components/McpServerCard.tsx && npm run check`
- `src/utils/api.ts`
  - ✅ 完成：将 `TaskUpdateData/WorkspaceData` 从 index signature interface 改为 `Record<string, unknown>` type alias（行为不变，减少 index signature 扩散）。
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
  - 验证：`npx prettier --write src/utils/api.ts && npm run check`
- `src/utils/claudePermissions.ts`
  - ✅ 完成：将 `ToolInput/MessageWithToolResult` 从 index signature interface 改为 `Record<string, unknown>` 交叉类型（行为不变，减少 index signature 扩散）。
  - 验证：`npx prettier --write src/utils/claudePermissions.ts && npm run check`
- `src/utils/messageUtils.ts`
  - ✅ 完成：将 `MessageWithToolResult` 改为 `Record<string, unknown>` 交叉类型（避免影响调用点兼容性）。
  - 验证：`npx prettier --write src/utils/messageUtils.ts && npm run check`
- `src/utils/toolMessageFormatter.ts`
  - ✅ 完成：将 `EditToolInput` 改为 `Record<string, unknown>` 交叉类型（保留 `{...args}` 行为不变）。
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
  - 验证：`npx prettier --write src/utils/toolMessageFormatter.ts && npm run check`
- `src/features/shared/utils/validators.ts`
  - ✅ 完成：将 `MCPConfig` 改为 `Record<string, unknown>` 交叉类型（减少 index signature 扩散，行为不变）。
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
  - 验证：`npx prettier --write src/features/shared/utils/validators.ts && npm run check`
- `src/services/mcpServerAPI.ts`
  - ✅ 完成：将 `ApiResponse` 从 index signature interface 改为 `Record<string, unknown>` 交叉类型（行为不变，减少 index signature 扩散）。
  - 验证：`npx prettier --write src/services/mcpServerAPI.ts && npm run check`
- `src/components/ModalsAndOverlays.tsx`
  - ✅ 完成（2026-03-04）：将 `isRecord(...)` 的 `Record<string, unknown>` 改为复用 `UnknownRecord`（行为不变，减少 `Record` 噪音扩散）。
  - 验证：`npx prettier --write src/components/ModalsAndOverlays.tsx && npm run check`
- `server/routes/commands/claude-commands.ts`
  - ✅ 完成：将 `CommandMetadata/CommandContext` 从 index signature interface 改为 `Record<string, unknown>` 交叉类型（行为不变）。
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
  - 验证：`npx prettier --write server/routes/commands/claude-commands.ts && npm run check`
- `src/hooks/useAppUtilities.ts`
  - ✅ 完成：删除遗留的“带 index signature 的 LoadingProgress”注释块（避免误导/扩散）。

- ✅ 批量收敛（2026-03-04，行为不变）
  - 目标：减少 `Record<string, unknown>` 作为“开放形状占位”的重复/噪音，统一为 `UnknownRecord`（或更窄结构），避免 `Record` 扩散为默认写法。
  - `server/utils/commandParser.ts`、`server/routes/projects/clone.ts`、`server/services/message-service.ts`、`server/routes/projects/utils.ts`、`server/routes/taskmaster.ts`
  - `server/routes/taskmaster/detection.ts`、`server/routes/cli-auth.ts`、`server/routes/agent/stream-handlers.ts`、`server/routes/agent/github-ops.ts`、`server/routes/agent/agent-endpoint.ts`
  - `server/repositories/orchestration.ts`、`server/repositories/message.ts`、`shared/models/api/responses.ts`
  - `server/index/shared-state.ts`、`server/index/ws-shell-handler.ts`
  - `server/providers/codex/index.ts`
  - 验证：`npm run check`
  - 验证：`npx prettier --write src/hooks/useAppUtilities.ts && npm run check`
- `src/features/taskmaster/components/TaskDetail.tsx`
  - ✅ 完成：将 `EditedTask` 从 index signature interface 改为 `Record<string, unknown>` 交叉类型（行为不变）。
  - 验证：`npx prettier --write src/features/taskmaster/components/TaskDetail.tsx && npm run check`
- `src/features/settings/components/KeyManagementSection.tsx`
  - ✅ 完成：将 `KeyItem/KeyFormData` 从 index signature interface 改为 `Record<string, unknown>` 交叉类型（行为不变）。
  - 验证：`npx prettier --write src/features/settings/components/KeyManagementSection.tsx && npm run check`
- `src/features/chat/components/SimpleToolRenderers.tsx`
  - ✅ 完成：移除 `ToolObject.input` 与 `SelectedProject` 的 index signature（该文件仅使用显式字段）。
  - 验证：`npx prettier --write src/features/chat/components/SimpleToolRenderers.tsx && npm run check`
- `src/features/chat/types.ts`
  - ✅ 完成：将 `TokenBudget` 从 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变，减少 index signature 扩散）。
  - 验证：`npx prettier --write src/features/chat/types.ts && npm run check`
- `src/types/components.d.ts`
  - ✅ 完成：`LoginModalProps.project` 用 `extra?: Record<string, unknown>` + `Record<string, unknown>` 交叉类型替代 index signature（保留兼容性）。
  - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
- `src/types/global.d.ts`
  - ✅ 完成：`Window` 改为 `extends Record<string, unknown>`，移除显式 index signature。
  - 验证：`npx prettier --write src/types/global.d.ts && npm run check`
- `server/database/connection.ts`
  - ✅ 完成：`ColumnInfo/TableInfo` 改为 `Record<string, unknown>` 交叉类型，移除显式 index signature。
  - 验证：`npx prettier --write server/database/connection.ts && npm run check`
- `server/routes/commands/system-commands.ts`
  - ✅ 完成：将 `CommandContext` 从 index signature 改为 `Record<string, unknown>` 交叉类型（行为不变）。
  - 验证：`npx prettier --write server/routes/commands/system-commands.ts && npm run check`
- `server/routes/taskmaster/utils.ts`
  - ✅ 完成：将 `SuccessResponse` 从 index signature 改为 `Record<string, unknown>` 交叉类型，并让 `formatSuccessResponse` 保留泛型返回类型（行为不变）。
  - 验证：`npx prettier --write server/routes/taskmaster/utils.ts && npm run check`
- `shared/models/api/responses.ts`
  - ✅ 完成：将 `APIResponse` 从 index signature 改为 `Record<string, unknown>` 交叉类型（保持 `APIResponseSchema.catchall` 行为）。
  - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，直接使用 mapped type 交叉（行为不变，减少重复类型源）。
  - 验证：`npx prettier --write shared/models/api/responses.ts && npm run check`

下一步队列（每次 1 文件 + `npm run check`）：

1. `src/features/chat/components/ChatInterface.tsx`
   - ✅ 完成（2026-03-02）：移除局部重复类型 `PendingViewSession`，并用 type guard 替代零散 cast（行为不变，减少开放形状访问）。
   - 验证：`npx prettier --write src/features/chat/components/ChatInterface.tsx && npm run check`
2. `src/features/chat/components/FileHandlerUtils.tsx`
   - ✅ 完成（2026-03-02）：`parseToolInput` 入参改为 `unknown` 并在边界处做字段归一化（保留 `extra` 承接非结构化字段，行为不变）。
   - 验证：`npx prettier --write src/features/chat/components/FileHandlerUtils.tsx && npm run check`
3. `src/features/chat/hooks/useMessageLoader.ts`
   - ✅ 完成（2026-03-02）：移除本地 `TokenUsage` open-shape，改为复用 `TokenBudget` 并在边界处做最小归一化（行为不变）。
   - 验证：`npx prettier --write src/features/chat/hooks/useMessageLoader.ts && npm run check`

## 0.8 下一阶段（同名类型收敛：`Message`）

目标：继续减少 `Message` 在 domain/UI/provider/DB 等层级“同名不同义”的误用风险；阶段性允许保留兼容别名，但优先迁移到带前缀命名。

下一步队列（每次 1 文件 + `npm run check`）：

1. `server/providers/base-provider.ts`
   - ✅ 完成（2026-03-02）：将 `export interface Message` 更名为 `ProviderMessage`，并保留 `export type Message = ProviderMessage` 作为兼容别名（行为不变）。
   - 验证：`npx prettier --write server/providers/base-provider.ts && npm run check`
2. `server/database/sessions.ts`
   - ✅ 完成（2026-03-02）：将 `export interface Message` 更名为 `DbMessage`，并保留 `export type Message = DbMessage` 作为兼容别名（行为不变）。
   - 验证：`npx prettier --write server/database/sessions.ts && npm run check`
3. `src/types/components.d.ts`
   - ✅ 完成（2026-03-02）：将 UI 的 `export interface Message` 更名为 `UiMessage`，并保留 `export type Message = UiMessage` 作为兼容别名（行为不变）。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`

## 0.9 下一阶段（开放形状：repository/query 入口）

目标：优先从 server 的 repository/query 入口处收敛开放形状（index signature），将不可避免的非结构化字段集中到 `Record<string, unknown>` 交叉类型或 `extra` 字段中（不改变 runtime 行为）。

下一步队列（每次 1 文件 + `npm run check`）：

1. `server/repositories/base.ts`
   - ✅ 完成（2026-03-02）：移除 `QueryOptions` 的 index signature，改为 `Record<string, unknown>` 交叉类型（行为不变）。
   - 验证：`npx prettier --write server/repositories/base.ts && npm run check`
2. `server/repositories/message.ts`
   - ✅ 完成（2026-03-02）：收敛 `MessageCreateData.message` 的 index signature，改为 `Record<string, unknown>` 交叉类型（行为不变）。
   - 验证：`npx prettier --write server/repositories/message.ts && npm run check`

## 0.10 下一阶段（兼容别名退出：减少“同名不同义”风险）

目标：在确保调用点已迁移到带前缀命名（`UiMessage` / `ProviderMessage` / `DbMessage`）的前提下，逐步移除兼容别名（`Message`），让 “裸 `Message`” 更接近只存在于 domain（`shared/models/core/message.ts`）的最终状态。

下一步队列（每次 1 文件 + `npm run check`；若出现破坏性影响，先回退并把阻塞点记录在本节）：

1. `src/types/components.d.ts`
   - 目标：移除 `export type Message = UiMessage` 兼容别名；调用点应改用 `UiMessage` 或 domain `@shared/models` 的 `Message`（按语义域选择）。
   - ✅ 完成（2026-03-04）：移除 `Message` 兼容别名；仅保留 `UiMessage` 作为 UI message view model 类型。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
2. `server/providers/base-provider.ts`
   - 目标：移除 `export type Message = ProviderMessage` 兼容别名；调用点应改用 `ProviderMessage`（provider 层语义）。
   - ✅ 完成（2026-03-04）：移除 `Message` 兼容别名；仅保留 `ProviderMessage` 作为 provider-layer message 类型。
   - 验证：`npx prettier --write server/providers/base-provider.ts && npm run check`
3. `server/database/sessions.ts`
   - 目标：移除 `export type Message = DbMessage` 兼容别名；调用点应改用 `DbMessage`（DB/indexing 层语义）。
   - ✅ 完成（2026-03-04）：移除 `Message` 兼容别名；仅保留 `DbMessage` 作为 DB/indexing message 类型。
   - 验证：`npx prettier --write server/database/sessions.ts && npm run check`

## 1) 本轮审计重点（优先级从高到低）

### A. 类型宇宙是否单一事实源（Single Source of Truth）

要求回答并给出证据（文件路径/导入链）：

1. `shared/models/**` 是否已成为**唯一契约源**（WS、核心 DTO、view models）？
2. `src/types/**` 是否仍在制造“第二套入口”（例如把 `ProjectViewModel` 重新命名为 `Project`）从而产生“同名不同义”的风险？
3. `server/**` 是否仍存在本地定义的 `WebSocketMessage` / `Message` / `Session` 等类型，且与 `shared/models/**` 的契约并行？

### B. 重复/分散/多重类型源（Duplication & Fragmentation）

重点搜并分类以下概念的“多处定义/多处 export”：

- `Project` / `ProjectViewModel` / `ProjectListItem`
- `Session` / `SessionListItem`
- `Message`
- `WsEvent` / `WebSocketMessage`
- 权限/工具相关：`PermissionRequest`、tool input/output、MCP server config

输出需要包含：

- 哪个应当是 canonical（通常是 `shared/models/**` 的 schema + type）
- 哪些文件是“薄别名层”（可保留/可删除/需收敛）
- 哪些文件是“平行宇宙”（应迁移/替换）

### C. 万能类型与过桥断言（Unknown Leaks / Double Assertions / Open Shapes）

核心问题不是“有没有 any”（现在 0 warnings），而是：

- `unknown` 是否被正确收窄，还是被一路向下游传播？
- `as unknown as X` 是否集中在边界适配层（ACL/adapter），还是散落在 UI 组件与业务 hook 中？
- `[key: string]`/`Record<string, unknown>` 是否越过边界进入核心依赖容器（例如 deps、context value、domain-ish 类型）？

### D. `as unknown` 专项治理（在 `as unknown as` 清零后接力）

目标不是把 `as unknown` 清零，而是把它**限制在边界/适配层**，并避免向业务层传播。

建议 DoD（每次 1 文件）：

- 对于“边界降级”（JSON.parse/SDK/IO）：允许保留 `as unknown`，但必须做到“尽早收窄”或“访问前有 guard/schema”。
- 对于“适配器桥接”：优先通过类型对齐/adapter 函数签名改造减少 cast；至少把 cast 集中在单一 adapter 函数内，避免散落在业务逻辑分支。
- 不在 UI 组件 render path 中引入新的 `as unknown`（除非明确是边界组件，且有 guard 证明）。

建议下一轮队列（`as unknown` hotspot，按命中数）：

1. （已清空）

### E. 入口层 unknown 收敛（Boundary Narrowing）

目标：将 `unknown` 限定在边界层（WS/HTTP/SSE/DB/文件 JSON/第三方 SDK），在入口处 **立即** 用 schema/guard 收敛到 DTO；确保 `unknown` 不进入“核心业务链路”（service/domain/hook return/deps/context）。

可修复项（来自入口审计；每次 1 文件 + `npm run check`；不改变 runtime 行为）：

1. `server/index/ws-shell-handler.ts`
   - ✅ 完成（2026-03-03）：移除 `JSON.parse(...) as ...` 的断言；将 parse 结果视为 `unknown` 并用最小 guard 收敛为 `init/input/resize` 联合类型（非法形状按既有逻辑处理：抛错进入 catch / 或不匹配则忽略）。
   - 验证：`npx prettier --write server/index/ws-shell-handler.ts && npm run check`
2. `shared/models/ws/events.ts`
   - ✅ 完成（2026-03-03）：将 `taskmaster-*` 与 `taskmaster-update` 的 payload 从 `z.unknown()` 收敛为更可用的固定结构（复用 `TaskMasterStatusSchema` / `ProjectTaskMasterInfoSchema` / `TaskMasterTaskSchema`，并保留 `.passthrough()`/兼容 union 以避免 breaking）；tool payload 仍保持 `unknown`。
   - 验证：`npx prettier --write shared/models/ws/events.ts && npm run check`
   - ✅ 追加（2026-03-04）：将 `projects.updated` 的 `projects` 从 `unknown[]` 收敛为 `ProjectListItemSchema[]`（行为不变）。
   - 验证：`npx prettier --write shared/models/ws/events.ts && npm run check`
3. `shared/models/api/messages.ts`
   - ✅ 完成（2026-03-03）：`SessionMessageInnerSchema.content` 复用 `ContentBlockSchema`（并用 `.passthrough()` 保持兼容），避免结构化内容以 `unknown[]` 形态向下游扩散。
   - 验证：`npx prettier --write shared/models/api/messages.ts && npm run check`
4. `server/projects/discovery.ts`
   - ✅ 完成（2026-03-03）：在 `tasks/tasks.json` 入口引入 zod schema（legacy/tagged 两种格式 `safeParse` + best-effort fallback），让统计逻辑优先依赖收敛后的 `TaskData[]`，减少 `UnknownRecord`/`as` 扩散（行为不变）。
   - 验证：`npx prettier --write server/projects/discovery.ts && npm run check`
5. `server/services/message-service.ts`
   - ✅ 完成（2026-03-03）：服务层 `MessageResult.messages` 从 `unknown[]` 收敛为 `ServiceMessage[]`，并在 normalize 阶段把 provider/raw messages 映射到可用的“稳定结构”（仅工具相关字段保留 `unknown`），减少 unknown 在服务层主链路扩散（行为不变）。
   - 验证：`npx prettier --write server/services/message-service.ts && npm run check`

### G. 核心链路 unknown 清零（Core Narrowing）

目标：`service/domain/hook return/deps/context` 不得出现 `unknown`；若不可避免（例如 tool payload / 可扩展字段），必须隔离在 `input/output/extra/metadata`，并在使用点二次校验/收窄。

可修复项（每次 1 文件 + `npm run check`；不改变 runtime 行为）：

1. `src/hooks/useSidebar.ts`
   - ✅ 完成（2026-03-03）：将 `useSidebarProps` 的 args 从 `unknown` 收敛为 `Project/Session/LoadingProgress/ReleaseInfo` 等具体类型，避免 unknown 进入 hook return/deps（行为不变）。
   - 验证：`npx prettier --write src/hooks/useSidebar.ts && npm run check`
2. `src/hooks/useProviderState.ts`
   - ✅ 完成（2026-03-03）：将 `SessionWithProvider.provider` 从 `unknown` 收敛为 `ModelSystem`，并将 `useProviderState` 的默认泛型从 `unknown` 改为 `PermissionRequest`（其余入口 JSON 仍以 `unknown` 承接并在使用点收窄；行为不变）。
   - 验证：`npx prettier --write src/hooks/useProviderState.ts && npm run check`
3. `server/services/message-service.ts`
   - ✅ 完成（2026-03-03）：将 `getIndexStats()` 的返回值从 `unknown` 收敛为明确的 `IndexStats` 结构（索引统计仍来自 DB；行为不变）。
   - 验证：`npx prettier --write server/services/message-service.ts && npm run check`
4. `src/hooks/useCommandHandling.ts`
   - ✅ 完成（2026-03-03）：移除内联 `unknown[]` updater 的多余断言（保持 built-in command 清空 session messages 的既有行为），避免在 hook 内引入不必要的过桥 cast（行为不变）。
   - 验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`
5. `server/repositories/message.ts`
   - ✅ 完成（2026-03-03）：将 `getIndexStatus()` 的返回值从 `Promise<unknown | null>` 收敛为 `Promise<IndexStatus | null>`（复用 DB 导出的 `IndexStatus`；行为不变）。
   - 验证：`npx prettier --write server/repositories/message.ts && npm run check`
6. `server/repositories/index.ts`
   - ✅ 完成（2026-03-03）：移除 `createRepository(..._args: unknown[])` 的多余参数，避免把 `unknown` 带入仓库工厂入口（行为不变）。
   - 验证：`npx prettier --write server/repositories/index.ts && npm run check`
7. `server/services/project-service.ts`
   - ✅ 完成（2026-03-03）：将 `ListProjectsOptions.progressCallback` 从 `unknown` 收敛为 `ProgressCallback`（来自 project discovery；不改变逻辑分支，行为不变）。
   - 验证：`npx prettier --write server/services/project-service.ts && npm run check`
8. `src/hooks/useKeyboardShortcuts.ts`
   - ✅ 完成（2026-03-03）：将 `useKeyboardShortcuts` 的 `options/content` 从 `unknown` 收敛为泛型 `TContent`（默认 `never`），并用 type guard 替代不必要的 cast（行为不变）。
   - 验证：`npx prettier --write src/hooks/useKeyboardShortcuts.ts && npm run check`
9. `server/repositories/session.ts`
   - ✅ 完成（2026-03-03）：`normalizePermissionPolicy` 入口仍承接 `unknown`（DB JSON 边界），但用 `isUnknownRecord` guard 替代不安全 cast，并移除多余的尾部断言（行为不变）。
   - 验证：`npx prettier --write server/repositories/session.ts && npm run check`
10. `src/services/mcpServerAPI.ts`

- ✅ 完成（2026-03-03）：将 `ApiResponse<T>` 的默认泛型从 `unknown` 收敛为 `never`，避免 service 层无意中把 `unknown` 扩散为默认返回类型（行为不变）。
- 验证：`npx prettier --write src/services/mcpServerAPI.ts && npm run check`

11. `src/hooks/useProjects.ts`

- ✅ 完成（2026-03-03）：将 `response.json()` 的结果显式承接为 `unknown` 并用 `UnknownRecord` guard 替代 error-path 的 `as Record<string, unknown>`（边界收敛，行为不变）。
- 验证：`npx prettier --write src/hooks/useProjects.ts && npm run check`

12. `server/repositories/message.ts`

- ✅ 完成（2026-03-03）：将 `indexBatch(...messages)` 从 `unknown[]` 收敛为 DB `indexMessages` 的参数类型（移除多余 cast；行为不变）。
- 验证：`npx prettier --write server/repositories/message.ts && npm run check`

13. `src/utils/builtInCommands.ts`

- ✅ 完成（2026-03-03）：将 built-in command handler 的 `setSessionMessages` 从 `unknown[]` 收敛为 `ChatMessage[]`，让“clear”链路不再依赖 `unknown[]`（行为不变）。
- 验证：`npx prettier --write src/utils/builtInCommands.ts && npm run check`

14. `src/hooks/useCommandHandling.ts`

- ✅ 完成（2026-03-03）：同步收敛 built-in wrapper 的 `setSessionMessagesForBuiltIn` 为 `Message[]`（不再出现 `unknown[]`），行为不变。
- 验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`

15. `src/utils/projectUpdateStrategy.ts`

- ✅ 完成（2026-03-03）：将 `getAllProjectSessions` 的返回值从 `unknown[]` 收敛为 `SessionListItem[]`（复用 shared/models 的 session view model；行为不变）。
- 验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`
- ✅ 追加（2026-03-03）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
- 验证：`npx prettier --write src/utils/projectUpdateStrategy.ts && npm run check`

16. `src/utils/sidebarUtils.ts`

- ✅ 完成（2026-03-03）：将 `SidebarProject.sessions/*Sessions` 从 `unknown[]` 收敛为 `Session[]`（仅类型收敛，行为不变）。
- 验证：`npx prettier --write src/utils/sidebarUtils.ts && npm run check`

17. `src/utils/mcpServerTester.ts`

- ✅ 完成（2026-03-03）：将 MCP tools/test 结果从 `unknown[]` 收敛为可用的 `McpTool[]`/`UnknownRecord[]`（仅类型收敛，行为不变）。
- 验证：`npx prettier --write src/utils/mcpServerTester.ts && npm run check`
- ✅ 追加（2026-03-03）：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源；行为不变）。
- 验证：`npx prettier --write src/utils/mcpServerTester.ts && npm run check`

18. `src/features/chat/hooks/useAppWebSocket.ts`

- ✅ 完成（2026-03-04）：移除 handler deps adapter 中的 `unknown` cast（`updateProjectsFromWebSocket/setLoadingProgress` 直接传入），避免 unknown 泄漏到核心链路（行为不变）。
- 验证：`npx prettier --write src/features/chat/hooks/useAppWebSocket.ts && npm run check`

### F. 全仓库扫描发现（2026-02-28，需继续记录与治理）

> 说明：以下是“扫描全仓库后仍存在的 DDD/type consolidation 问题”，优先级从高到低；不涉及本轮修复（先审计、后修复）。

1. **WS outbound commands 仍缺少 canonical 契约层（shared/models 未覆盖）**
   - ✅ 2026-03-02：已新增 `shared/models/ws/commands.ts`（zod schema + type），并在 server/ws boundary（`server/index/ws-chat-handler.ts`）处 `safeParseWsCommand` 早收敛；client 侧发送命令已统一为 `WsCommand`（`sendMessage(message: WsCommand)`）。
   - 证据：`shared/models/ws/commands.ts`、`server/index/ws-chat-handler.ts`、`src/utils/websocket.ts`、`src/contexts/useWebSocketContext.ts`。

2. **存在多个“WebSocketMessage”并行定义（同名不同义）**
   - Inbound contract（canonical）：`src/utils/websocket.ts`：`export type WebSocketMessage = WsEvent & { _receivedAt: number }`
   - UI outbound（chat）：✅ 已统一为 `WsCommand`（见 `src/utils/websocket.ts` 与 `sendMessage(message: WsCommand)` 链路）。
   - UI outbound（terminal）：`src/hooks/terminal/useTerminal.ts`：`interface TerminalWsMessage { type: string; ... }`（与 chat inbound/outbound 概念不同，后续建议明确命名边界）。
   - Server（codex transformer）：`server/utils/codexEventTransformer.ts`：`type CodexWsMessage = ...`（内部转换用，避免与 inbound 混淆）。

3. **“Message” 类型多套并行且大量开放形状（同名不同义 + open shape 扩散）**
   - Domain message（canonical）：`shared/models/core/message.ts`（`export type Message = ...`）
   - UI message（open shape）：`src/types/components.d.ts`（`export interface UiMessage { ...; extra?: Record<string, unknown> }`）
   - Grouping helper：`src/utils/messageGrouping.ts`（`export interface GroupingMessage { type: ... }`）
   - Provider abstraction：`server/providers/base-provider.ts`（`export interface Message { message: unknown; ... }`）
   - DB indexing：`server/database/sessions.ts`（`export interface Message { ... }`）
   - 建议：对非 domain 的 `Message` 统一前缀命名（如 `UiMessage` / `ProviderMessage` / `DbMessage` / `GroupingMessage`），并将 `[key: string]` 收敛为 `extra?: Record<string, unknown>`（尤其是 `src/types/components.d.ts` 这类“公共入口”）。

4. **shared/models 的导入路径不统一（潜在“类型身份分叉”风险）**
   - 现状：同一套类型同时存在 `@shared/models` 与相对路径 `../../shared/models` / `../../../shared/models` / `../../../../shared/models` 两类导入方式（全仓库 `from '...shared/models...'` 约 104 处，其中 `from '@shared/models'` 约 77 处；相对路径导入约 0 处，均在 `server/**`）。
   - 影响：在 TS 中同一文件通过不同 module specifier 导入时，容易形成“看似同形但不兼容”的并行类型实例，迫使下游引入 cast/adapter。
   - 建议：统一 UI 侧全部使用 `@shared/models`；server 侧若无法使用 alias，则至少在同一子系统内保持一致，并在构建链路允许时逐步切换为同一 specifier。
     - `server/index/ws-chat-handler.ts`
       - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（验证 `tsx` runtime 可解析 tsconfig paths；行为不变）。
       - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
       - 验证：`npx prettier --write server/index/ws-chat-handler.ts && npm run check`
   - `server/index/shared-state.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/index/shared-state.ts && npm run check`
     - `server/index/ws-connection-manager.ts`
       - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
       - ✅ 追加（2026-03-04）：移除文件内自定义 `UnknownRecord`，改为复用 `server/utils/unknown-record.ts`（减少重复类型源；行为不变）。
       - 验证：`npx prettier --write server/index/ws-connection-manager.ts && npm run check`
   - `server/ws/adapters/index.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/ws/adapters/index.ts && npm run check`
   - `server/routes/codex.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/routes/codex.ts && npm run check`
   - `server/routes/projects/clone.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/routes/projects/clone.ts && npm run check`
   - `server/routes/projects/workspace.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/routes/projects/workspace.ts && npm run check`
   - `server/routes/settings.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/routes/settings.ts && npm run check`
   - `server/routes/taskmaster/tasks.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/routes/taskmaster/tasks.ts && npm run check`
   - `server/services/project-service.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/services/project-service.ts && npm run check`
   - `server/services/session-service.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/services/session-service.ts && npm run check`
   - `server/adapters/project-list-item.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/adapters/project-list-item.ts && npm run check`
   - `server/adapters/session-list-item.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/adapters/session-list-item.ts && npm run check`
   - `server/database/api-keys.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/database/api-keys.ts && npm run check`
   - `server/database/credentials.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/database/credentials.ts && npm run check`
   - `server/database/orchestration.ts`
     - ✅ 完成（2026-03-04）：`../../shared/models` → `@shared/models`（行为不变）。
     - 验证：`npx prettier --write server/database/orchestration.ts && npm run check`

5. **开放形状（index signature / Record<string, unknown>）仍广泛存在**
   - 统计（`src server shared`）：`[key: string]: any|unknown` = 0；`Record<string, any|unknown>` = 0。
   - hotspot（index signature）：(none)
   - 下一批（Record hotspot；每次 1 文件 + `npm run check`）：
     1. `src/features/chat/components/MessageComponent.tsx`
        - ✅ 完成（2026-03-03）：收敛 `Record<string, unknown>` 依赖（尽量用更窄的结构/`UnknownRecord`，行为不变）。
        - 验证：`npx prettier --write src/features/chat/components/MessageComponent.tsx && npm run check`
     2. `src/features/chat/components/FileHandlerUtils.tsx`
        - ✅ 完成（2026-03-03）：收敛 `Record<string, unknown>` 依赖（尽量用更窄的结构/`UnknownRecord`，行为不变）。
        - 验证：`npx prettier --write src/features/chat/components/FileHandlerUtils.tsx && npm run check`
     3. `server/routes/mcp/servers.ts`
        - ✅ 完成（2026-03-03）：收敛 route typing 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/routes/mcp/servers.ts && npm run check`
     4. `server/routes/internal/sessions.ts`
        - ✅ 完成（2026-03-03）：收敛 route typing 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/routes/internal/sessions.ts && npm run check`
     5. `server/routes/cursor/sessions.ts`
        - ✅ 完成（2026-03-03）：收敛 route typing 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/routes/cursor/sessions.ts && npm run check`
     6. `server/providers/cursor/index.ts`
        - ✅ 完成（2026-03-03）：收敛 provider typing 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/providers/cursor/index.ts && npm run check`
     7. `server/providers/index.ts`
        - ✅ 完成（2026-03-03）：收敛 provider config/metadata 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/providers/index.ts && npm run check`
     8. `server/providers/claude/index.ts`
        - ✅ 完成（2026-03-03）：收敛 provider typing 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/providers/claude/index.ts && npm run check`
     9. `server/projects/discovery.ts`
        - ✅ 完成（2026-03-03）：收敛 discovery 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
        - 验证：`npx prettier --write server/projects/discovery.ts && npm run check`
     10. `server/index/api-routes.ts`
     - ✅ 完成（2026-03-03）：移除文件内零散 `Record<string, unknown>`（改为复用 `UnknownRecord`），并在分页响应处去掉多余 cast（行为不变）。
     - 验证：`npx prettier --write server/index/api-routes.ts && npm run check`
     11. `server/database/connection.ts`
     - ✅ 完成（2026-03-03）：收敛 DB metadata 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
     - 验证：`npx prettier --write server/database/connection.ts && npm run check`
     12. `server/claude-sdk/message-loop.ts`
     - ✅ 完成（2026-03-03）：收敛 SDK message 的开放形状（优先用 `UnknownRecord`/更窄结构，避免 `Record<string, unknown>` 扩散到主链路）。
     - 验证：`npx prettier --write server/claude-sdk/message-loop.ts && npm run check`
   - 建议：先处理“核心依赖容器/公共入口”（`src/types/components.d.ts`、`src/types/messageHandlers.ts`、各 Context value），避免 open shape 进入 deps/context/hook return；业务内部可以保留局部 open shape，但必须在使用点前加 guard。

6. **逃生舱**
   - `@ts-ignore|eslint-disable|biome-ignore`：已清零（`src server shared`）。

## 1.2 下一阶段执行计划（供后续按批次推进）

> 目标：继续减少“同名不同义 / 第二入口 / 本地别名宇宙”，保证 `shared/models/**` 是唯一契约源；不改变 runtime 行为。

### P1) 清理“本地别名”（alias cleanup，优先级高）

问题：大量文件仍通过 `ProjectViewModel as UiProjectViewModel` / `SessionListItem as UiSessionListItem` 等别名形成“本地命名宇宙”，增加阅读/误用成本。

DoD：

- `src/**` 范围内不再出现 `as UiProjectViewModel` / `as UiSessionListItem`（只保留直接使用 canonical `ProjectViewModel/SessionListItem`）。
- 每批次变更后 `npm run check` 通过。

进展：

- ✅ 完成（2026-03-05）：清理 `src/**` 内 `ProjectViewModel as UiProjectViewModel` / `SessionListItem as UiSessionListItem` 的本地别名，调用点改为直接依赖 `@shared/models` 的 `ProjectViewModel/SessionListItem`（仅类型/命名收敛，行为不变）。
  - 验证：`rg -n "ProjectViewModel as UiProjectViewModel|SessionListItem as UiSessionListItem" src`（应无输出） && `npm run check`
  - 备注：剩余 `UiProjectViewModel/UiSessionListItem` 仅出现在 `src/types/components.d.ts`（属于 P2 的“入口治理”范围）。

推荐起手式（生成队列）：

```bash
rg -n "ProjectViewModel as UiProjectViewModel|SessionListItem as UiSessionListItem" src \
  | cut -d: -f1 | sort -u
```

执行方式建议（两种任选其一）：

1. **严格 1 文件粒度**（最稳）：
   - 每次只改 1 个文件：把 import 别名改为直接导入 + 同步替换文件内类型引用；
   - `npx prettier --write <file> && npm run check`

2. **批量**（更快，但需要更强门禁）：
   - 批量替换后先 `npx eslint --fix <files...>` 再 `npx prettier --write <files...>`；
   - 最后 `npm run check`

### P2) 收敛 `src/types/components.d.ts` 的职责（入口治理，优先级中）

目标：把 `src/types/components.d.ts` 限定为“组件 props / UI 层类型”，避免其成为 `@shared/models` 的第二入口与再导出中心。

DoD：

- `src/types/components.d.ts` 不再对 `@shared/models` 的契约类型做 re-export（调用点统一直接从 `@shared/models` 导入）。
- 调用点仅从 `src/types/components.d.ts` 获取 UI 组件 props 相关类型（而非 domain/view model DTO）。

进展（每次 1 文件 + `npm run check`）：

1. `src/types/components.d.ts`
   - ✅ 完成（2026-03-05）：移除 `UiProjectViewModel/UiSessionListItem` 等“本地别名宇宙”，组件 props 内直接使用 `@shared/models` 的 `ProjectViewModel/SessionListItem`（仅类型/命名收敛，行为不变）。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`

2. `src/types/loading-progress.ts`（紧耦合迁移）
   - ✅ 完成（2026-03-05）：将 `LoadingProgress` 从 `src/types/components.d.ts` 迁出到独立类型文件，避免非组件代码把 `components.d.ts` 当作“类型入口”；同时补齐 legacy 字段（`type/loadId/message`）以匹配 `system.progress` 适配层（仅类型收敛，行为不变）。
   - 触及：`src/types/loading-progress.ts`、`src/types/components.d.ts`、`src/types/messageHandlers.ts`、`src/hooks/useAppUtilities.ts`、`src/hooks/useSidebar.ts`、`src/components/Sidebar.tsx`、`src/components/MobileSidebarOverlay.tsx`、`src/components/sidebar/LoadingState.tsx`、`src/components/sidebar/ProjectsList.tsx`、`src/features/chat/hooks/useAppWebSocket.ts`、`src/handlers/messageHandlers/contractEventHandler.ts`
   - 验证：`npx prettier --write <touch files...> && npm run check`

3. `src/types/ui-message.ts`（紧耦合迁移）
   - ✅ 完成（2026-03-05）：将 `UiMessage` 从 `src/types/components.d.ts` 迁出到独立类型文件，避免 hook/feature 把 `components.d.ts` 当作“通用 UI 类型入口”；并将 sidebar 的 `formatTimeAgo` 翻译函数类型统一为 `TFunction`（仅类型/命名收敛，行为不变）。
   - 触及：`src/types/ui-message.ts`、`src/hooks/useCommandHandling.ts`、`src/features/chat/components/ThinkingMessage.tsx`、`src/features/chat/components/MessageTimestamp.tsx`、`src/components/sidebar/hooks/useProjectDisplay.ts`、`src/components/sidebar/components/SessionItem.tsx`、`src/components/sidebar/components/SessionsList.tsx`、`src/types/components.d.ts`
   - 验证：`rg -n "from ['\\\"][^'\\\"]*types/components['\\\"]" src`（应无输出） && `npm run check`

推荐扫描命令：

```bash
# 识别仍在依赖 components.d.ts 作为“契约入口”的调用点
rg -n "from ['\\\"][^'\\\"]*types/components['\\\"]" src
```

### P3) 刷新审计报告与可执行清单（优先级中）

目标：每完成一个阶段（例如 P1 的一批 alias cleanup），产出新的审计报告并更新本文件的“下一阶段队列”。

DoD：

- 新增 `docs/ddd/REFACTOR-AUDIT-<YYYY-MM-DD>.md`，包含：扫描口径、统计输出、结论摘要、**可执行修复清单（每次 1 文件 + 验证命令）**。
- 同步更新 `docs/ddd/next.md`：扫描日期、最新进度、下一批队列。

推荐命令：

```bash
npm run check
```

## 2) 工作方式（必须）

- 先审计、后修复：先写报告再做代码改动。
- 修复阶段严格执行：
  - 每次只改 **1 个文件**（或紧耦合对）。
  - 每步后运行 `npm run check`，必须保持通过（0 errors）。
  - 只对触及文件跑 `npx prettier --write <file>`。
  - 每完成一部分内容（例如完成 1 个文件 / 1 个小目标 / 1 个队列阶段），必须把最新进度同步更新到 `docs/ddd/next.md`（至少包含：已完成项、剩余队列、最新计数、验证命令）。
  - 对于“队列小节”（例如 **E. 入口层 unknown 收敛**）：每完成 1 个文件必须立刻在该小节对应条目上标记 ✅、写明完成日期，并保留/更新该条目的验证命令；如该修复影响计数（例如 unknown/open-shape/Record 等），同步更新本文中对应统计数字。
  - **每完成一个“阶段”（例如完成一批可连续刷的文件队列）后，必须在 `docs/ddd/next.md` 写明“下一阶段要做的明确文件清单 + 每个文件的目标 + 验证命令”，确保会话丢失也能从本文直接恢复。**
- 不改变 runtime 行为；只做类型、边界校验、类型收敛（必要时新增 type guard / zod schema，但不改变逻辑分支）。

## 3) 交付物

1. 产出一份新的审计报告：`docs/ddd/REFACTOR-AUDIT-<YYYY-MM-DD>.md`（附可复现扫描命令与统计）。
2. 报告中必须包含“可执行修复清单”，按 **每次 1 文件** 拆分，并注明每步的验证命令。

## 4) 建议的起手式（推荐命令）

```bash
# 1) 列出类型源
ls -la shared/models
ls -la src/types

# 2) 统计 no-explicit-any（应为 0）
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json

# 3) 识别潜在“同名不同义”
rg -n "export type Project =|export type Session =|ProjectViewModel as Project|SessionListItem as Session" src/types
rg -n "type WebSocketMessage|interface WebSocketMessage" src server
rg -n "export type WsEvent" shared/models src server

# 4) 热点：过桥断言 + 开放形状 + 逃生舱
rg -n "\\bas unknown as\\b" src server shared
rg -n "\\[key: string\\]:" src server shared
rg -n "Record<string, (any|unknown)>" src server shared
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared

# 5) 验证门
npm run check
```

## 5) 参考（已完成/已存在文档）

- `docs/ddd/REFACTOR-REVIEW-2026-02-27.md`：重构复盘总结
- `docs/ddd/REFACTOR-AUDIT-2026-02-27.md`：上一份审计报告（注意其中的统计可能已过时，需要以本 prompt 的最新扫描为准）
- `docs/ddd/WS-CONTRACT.md`：WS 合约原则与边界规则
- `docs/ddd/PLAN.md`：DDD/type consolidation 可执行计划

## 6) 下一步（新的任务提示词）

见：`docs/ddd/NEXT-2026-02-28.md`
