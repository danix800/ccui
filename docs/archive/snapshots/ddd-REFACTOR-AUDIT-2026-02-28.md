---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-02-28.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-02-28  
范围：`shared/models/**`、`src/types/**`、`src/**`、`server/**`  
约束：不改变 runtime 行为；仅做类型/边界/断言收敛与验证增强建议（必要时新增 type guard / zod schema，但不改变逻辑分支）。

本报告基线与 `docs/ddd/next.md` 对齐：在 `eslint src server` 的 `@typescript-eslint/no-explicit-any = 0` 基础上，继续审计“类型宇宙单一事实源”、重复/分散类型源，以及 `unknown` 泄漏/双重断言/开放形状等债务。

---

## 0) 基线与扫描口径（可复现）

### 0.1 ESLint（与 `npm run check` 同口径：`eslint src server`）

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

输出（2026-02-28，本工作树）：

- `@typescript-eslint/no-explicit-any`：0
- eslint errors：0
- eslint warnings：0

### 0.2 债务计数（范围：`src server shared`）

```bash
rg -n "\\bas unknown as\\b" src server shared | wc -l
rg -n "\\bas unknown\\b" src server shared | wc -l
rg -n "\\[key: string\\]: (any|unknown)" src server shared | wc -l
rg -n "Record<string, (any|unknown)>" src server shared | wc -l
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared | wc -l
```

输出（2026-02-28，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：67
- `Record<string, any|unknown>`：142
- `@ts-ignore|eslint-disable|biome-ignore`：0

---

## 1) 结论摘要（要点）

1. **`shared/models/**` 已是“跨端事件契约”的单一事实源（WS inbound events）**：`shared/models/ws/events.ts`定义`WsEventSchema` discriminated union，`shared/models/ws/validators.ts`提供`parseWsEvent/safeParseWsEvent`；UI 侧 `src/utils/websocket.ts`在 runtime 边界使用`safeParseWsEvent`，并将消息统一为 `WebSocketMessage = WsEvent & { \_receivedAt: number }`。
2. **“入站命令（client → server）”仍缺少 canonical 契约层**：`server/index/ws-chat-handler.ts` 的 `IncomingMessage`（如 `abort-session` / `claude-command` / `codex-command` 等）是 server 内部自定义 union；UI 侧也存在本地 outbound/terminal WS message 类型（如 `src/features/chat/components/StatusBar.tsx` 的 `ChatWsCommand`、`src/hooks/terminal/useTerminal.ts` 的 `TerminalWsMessage`）来发送命令/承接消息，命名与 `WsEvent` 容易混淆。
3. **存在多处“薄别名层”与“平行宇宙”风险**：
   - 薄别名层：`src/types/components.d.ts` 把 `ProjectViewModel` 重命名为 `Project`、把 `SessionListItem` 重命名为 `Session`；可保留但要避免“同名不同义”扩散。
   - 平行宇宙：`src/types/messageHandlers.ts` 自定义了 `ChatMessage/TokenBudget/PermissionRequest/MessageHandlerDeps`，同时 `src/features/chat/types.ts` 也在同文件内定义了（但目前未被使用的）`MessageHandlerDeps` 与（被使用的）`TokenBudget`；这些结构若继续演进，极易与 `@shared/models` 的 `WsEvent` / `PermissionRequest` / `token.budget` 语义分叉。
   - 死代码/危险占位：`src/types/viewModels.ts` 内的 `toChatMessageVM/toSessionVM/toProjectVM` 目前是 `throw new Error('Not implemented...')`，且在代码库内没有引用；这类文件若被误用，会把“类型文件”变成 runtime 地雷。
4. **当前主要债务集中在“开放形状 + 类型源分散/命名冲突”**：`as unknown as` / `as unknown` 已清零；但 `[key: string]` / `Record<string, unknown>` 仍广泛存在，且部分已经进入“核心依赖容器”（deps/context/hook return），会把下游推向开放形状或隐性断言。

---

## 2) A. 类型宇宙是否单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否已成为唯一契约源？

结论：**WS inbound events（server → client）基本是；WS commands（client → server）不是。**

证据（WS inbound events）：

- 契约定义：`shared/models/ws/events.ts`（`WsEventSchema`、`WsEvent`）
- 运行时校验入口：`shared/models/ws/validators.ts`（`safeParseWsEvent/parseWsEvent`）
- UI 边界收敛：`src/utils/websocket.ts`（使用 `safeParseWsEvent`；`WebSocketMessage = WsEvent & { _receivedAt }`）

补充（“类型宇宙”分层的正确信号）：

- `shared/models/index.ts` 明确把 **UI/API 边界的 view models**（`ProjectListItem/ProjectViewModel/SessionListItem/...`）作为统一出口 re-export。
- `shared/models/internal.ts` 明确标注 **server-only** 的 domain/DB-ish 模型出口（`ProjectSchema/Project`、`SessionSchema/Session`），避免 UI 误用。

证据（WS commands 缺少 canonical）：

- server 入站命令 union：`server/index/ws-chat-handler.ts`（`IncomingMessage`：`abort-session`、`claude-command`、`codex-command`、`claude-permission-response` 等）
- UI 侧本地命令类型：
  - `src/features/chat/components/StatusBar.tsx`（本地 `interface ChatWsCommand { type: string; ... }` 用于发送 abort）
  - `src/hooks/terminal/useTerminal.ts`（本地 `interface TerminalWsMessage { type: string; ... }` 用于 terminal ws）

### A2) `src/types/**` 是否仍在制造“第二套入口”？

结论：**是（薄别名层 + 命名风险）。**

证据：

- `src/types/components.d.ts`：`export type Project = ProjectViewModel`、`export type Session = SessionListItem`，并额外定义 UI `Message`（用 `extra?: Record<string, unknown>` 承载扩展字段）。

补充：`src/types/viewModels.ts` 当前没有被引用，且内含 runtime `throw` 的占位实现，建议在后续清理中删除或迁移到 docs（或改为纯 `type`/`interface` 文件且移除 runtime 导出）。

建议（不要求本轮立刻改动）：

- 长期：避免用 `Project/Session/Message` 这类“高碰撞名”做 UI 别名，优先 `ProjectListItem` / `SessionListItem` / `UiMessage` 等显式命名。
- 短期：让别名层只做 re-export，不再引入开放形状（将 `[key: string]` 收敛到 `extra?: Record<string, unknown>`）。

### A3) `server/**` 是否仍存在并行的 `WebSocketMessage` / `Message` / `Session` 等类型源？

结论：**是，但需区分“跨端契约”和“内部消息”。**

证据（并行定义）：

- `shared/models/core/message.ts`：`MessageSchema` / `Message`
- `server/providers/base-provider.ts`：`export interface Message { ... }`（provider 内部）
- `server/database/sessions.ts`：`export interface Message { ... }`（DB 相关）
- `server/utils/codexEventTransformer.ts`：内部 `type CodexWsMessage = ...`（Codex SDK event transformer 输出；后续会被上层包装成 `{ type: 'codex-response', data: ... }` 发送，不应被当作 `WsEvent`）

---

## 3) B. 重复/分散/多重类型源（Duplication & Fragmentation）

### 3.1 核心概念的 canonical（推荐）

- Project：
  - UI/API 边界：`shared/models/core/project.ts`：`ProjectListItem`（`ProjectViewModel` 是 back-compat alias）
- Session：
  - UI/API 边界：`shared/models/core/session.ts`：`SessionListItem`
- WsEvent（server → client）：
  - `shared/models/ws/events.ts`：`WsEvent`

### 3.2 需要重点治理的“平行宇宙”

- `PermissionRequest`：
  - Canonical：`shared/models/core/chat.ts`（`PermissionRequestSchema` / `PermissionRequest`）
  - 并行定义：`src/types/messageHandlers.ts`（自定义 `PermissionRequest`）
- `WebSocketMessage` 命名冲突：
  - Canonical（inbound）：`src/utils/websocket.ts` 的 `WebSocketMessage = WsEvent & { _receivedAt }`
  - 并行（outbound commands / other WS）：`src/features/chat/components/StatusBar.tsx`（`ChatWsCommand`）、`src/hooks/terminal/useTerminal.ts`（`TerminalWsMessage`）、`server/utils/codexEventTransformer.ts`（`CodexWsMessage`）
- `MessageHandlerDeps` 重复：
  - Canonical（建议）：`src/types/messageHandlers.ts`（其被 `src/handlers/messageHandlers/**` 与 `src/features/chat/hooks/useMessageProcessor.ts` 使用）
  - 并行（当前未被引用，建议删除）：`src/features/chat/types.ts`（`export interface MessageHandlerDeps`）
- UI Message 语义分叉：
  - Canonical（domain-ish）：`shared/models/core/message.ts`：`MessageSchema` / `Message`
  - UI 自定义 open shape：`src/types/components.d.ts`：`export interface Message { ...; extra?: Record<string, unknown> }`
  - 其他局部 Message：`src/utils/messageGrouping.ts`、`src/utils/messageUtils.ts` 等（命名上与 domain Message 冲突，建议后续改为 `UiMessage*`）

---

## 4) C. 万能类型与过桥断言（Unknown leaks / Double assertions / Open shapes）

### 4.1 观察

- `as unknown as` / `as unknown` 已清零，说明“过桥断言”风险已从主干路径移除。
- 当前风险更偏向：
  - **开放形状进入核心依赖容器**（deps/context/hook return），导致下游类型持续变宽；
  - **同名不同义/命名冲突**（尤其是 `WebSocketMessage`、`Message`）让契约边界不清晰，容易在扩展时分叉。

### 4.2 风险点

- `src/types/components.d.ts` 的 UI `Message` 若继续提供“任意键访问”，会让开放形状进入组件依赖链（并且与 `@shared/models` 的 `Message` 同名，误用风险高）；建议仅通过 `extra` 承载非结构化字段。
- `src/types/messageHandlers.ts` 的 `MessageHandlerDeps` 包含多个 `unknown[]/unknown`（例如 `updateProjectsFromWebSocket`、`loadSessionMessages`），属于典型“核心依赖容器”泄漏点；这类结构一旦变宽，就会把下游推向断言。
- `src/features/chat/types.ts` 的 `TokenBudget` 目前被 `src/hooks/useCommandHandling.ts` 引用，且带索引签名（`[key: string]: unknown`）；建议后续对齐 `shared/models/ws/events.ts` 的 `WsTokenBudgetEvent`（`used/limit/remaining`）并明确字段语义。

---

## 5) 可执行修复清单（严格按“每次 1 文件”）

> 每步：只改 1 个文件 → `npx prettier --write <file>` → `npm run check`。

### Batch A：过桥断言（已完成）

- 状态：`as unknown as = 0` 且 `as unknown = 0`（`src server shared`）。

### Batch B：统一“WS commands”的契约（建议后续拆小步）

> 这是结构性收益最大的方向，但需要多步；建议先做低风险的“命名与引用收敛”，再逐步引入 `shared/models/ws/commands.ts`。

1. `src/features/chat/components/StatusBar.tsx`
   - 目标：把本地 `interface WebSocketMessage` 改名为 `ChatWsCommand`（或 `OutboundChatCommand`），避免与 `WsEvent`/inbound `WebSocketMessage` 混淆。
   - 验证：`npx prettier --write src/features/chat/components/StatusBar.tsx && npm run check`
2. `src/hooks/terminal/useTerminal.ts`
   - 目标：把本地 `interface WebSocketMessage` 改名为 `TerminalWsCommand`（或 `TerminalWsMessage`），并将 `type` 字面量收窄到实际使用集合。
   - 验证：`npx prettier --write src/hooks/terminal/useTerminal.ts && npm run check`

### Batch C：开放形状收敛（核心依赖容器优先）

1. `src/types/components.d.ts`
   - 目标：将 UI `Message` 的 `[key: string]: unknown` 收敛为 `extra?: Record<string, unknown>`（或拆分 union），避免 open shape 扩散。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`
2. `src/types/messageHandlers.ts`
   - 目标：用 `@shared/models` 的 `PermissionRequest` 替换本地定义（或至少对齐字段并避免 open shape 进入 `MessageHandlerDeps`）。
   - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`

### Batch D：清理死代码/重复导出（低风险）

1. `src/features/chat/types.ts`
   - 目标：删除未被引用的 `export interface MessageHandlerDeps`，并让 `TokenBudget` 对齐 shared 的 token budget 语义（必要时拆成 `UiTokenBudget` 以免误解）。
   - 验证：`npx prettier --write src/features/chat/types.ts && npm run check`
2. `src/types/viewModels.ts`
   - 目标：若确认无引用，则删除该文件；或至少移除 runtime `throw` 的导出函数，避免误用。
   - 验证：`npm run check`（删除文件不需要 Prettier）
