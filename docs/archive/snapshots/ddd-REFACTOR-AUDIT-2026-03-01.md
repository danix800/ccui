---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-01.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-03-01  
范围：`shared/models/**`、`src/types/**`、`src/**`、`server/**`  
约束：不改变 runtime 行为；仅做类型/边界/断言收敛与验证增强建议（必要时新增 type guard / zod schema，但不改变逻辑分支）。

本报告基线与 `docs/ddd/next.md`（2026-02-28 版）对齐：在 `eslint src server` 的 `@typescript-eslint/no-explicit-any = 0` 基础上，继续审计“类型宇宙单一事实源”、重复/分散类型源，以及开放形状（index signature / `Record<string, unknown>`）是否仍在向核心依赖容器（deps/context/hook return）扩散。

---

## 0) 基线与扫描口径（可复现）

### 0.1 ESLint（与 `npm run check` 同口径：`eslint src server`）

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

输出（2026-03-01，本工作树）：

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

输出（2026-03-01，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：67
- `Record<string, any|unknown>`：142
- `@ts-ignore|eslint-disable|biome-ignore`：0

---

## 1) 结论摘要（要点）

1. **WS inbound events（server → client）基本已收敛到 `shared/models/ws/events.ts`**：UI 侧 `src/utils/websocket.ts` 的 `WebSocketMessage = WsEvent & { _receivedAt }` 已作为入站消息的统一形态。
2. **WS commands（client → server）仍缺少 canonical 契约层**：`server/index/ws-chat-handler.ts` 仍以本地 `IncomingMessage` union + 仅检查 `type: string` 的 `isIncomingMessage` 作为入站命令门。
3. **“同名不同义”风险仍存在，且主要集中在 `Message` / `WebSocketMessage`**：同名类型在 `shared/models`、`src/types`、`src/utils` 与 `server/**` 同时存在；建议以“命名带前缀 + 单一导入 specifier”作为后续收敛主线。
4. **主要债务已经从“过桥断言”迁移到“开放形状扩散”**：`as unknown as` / `as unknown` 已清零，但 index signature / `Record<string, unknown>` 仍大量存在，且部分已进入 Context 值与 hooks 的返回值/依赖容器（风险更高）。

---

## 2) A. 单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否是唯一契约源？

结论：**WS inbound events 是；WS commands 不是。**

- Inbound contract（canonical）：`shared/models/ws/events.ts`（`WsEventSchema` / `WsEvent`）
- UI 边界收敛：`src/utils/websocket.ts`（runtime `safeParseWsEvent`，并统一为 `WebSocketMessage`）
- Commands（缺失 canonical）：
  - server 入站：`server/index/ws-chat-handler.ts`（`type IncomingMessage = ...`）
  - UI 出站：多个本地 message/command 类型（chat、terminal、taskmaster 等子系统各自定义）

### A2) `src/types/**` 是否仍在制造“第二套入口”？

结论：**是（薄别名层 + 命名风险）。**

- `src/types/components.d.ts`：
  - `export type Project = ProjectViewModel`
  - `export type Session = SessionListItem`
  - 同文件还定义了 `export interface Message`（UI message），与 `shared/models/core/message.ts` 的 `Message` 同名，存在误用风险。

---

## 3) B. 重复/分散类型源（Duplication & Fragmentation）

### 3.1 重点并行定义（需后续统一命名与导入）

- `Message`：
  - Canonical（domain-ish）：`shared/models/core/message.ts`（`MessageSchema` / `Message`）
  - UI（同名不同义）：`src/types/components.d.ts`（`export interface Message`）
  - Grouping helper（open shape）：`src/utils/messageGrouping.ts`（`export interface Message { ...; [key: string]: unknown }`）
  - Provider abstraction：`server/providers/base-provider.ts`（`export interface Message { message: unknown; ... }`）
  - DB indexing：`server/database/sessions.ts`（`export interface Message { ... }`）

- `WebSocketMessage`：
  - Inbound（canonical）：`src/utils/websocket.ts`（`WebSocketMessage = WsEvent & { _receivedAt }`）
  - Outbound / other：多个子系统以本地命名承接（建议统一用 `*WsCommand` / `*WsMessage` 前缀，避免与 inbound 混淆）。

### 3.2 导入路径不统一（潜在“类型身份分叉”）

全仓库同时存在 `@shared/models` 与相对路径的导入方式，建议 UI 侧逐步统一到 `@shared/models`，避免“同形但不兼容”的并行类型实例。

---

## 4) C. 开放形状（Open Shapes）治理重点

当前主要风险不是 `any`，而是：

- index signature / `Record<string, unknown>` 进入 Context 值、hook deps、hook return，导致下游类型持续变宽；
- 由于导入 specifier 不一致导致的“类型身份分叉”，迫使下游引入 cast 或 adapter。

建议下一批按“核心依赖容器优先”连续刷（每次 1 文件 + `npm run check`）：

1. `src/features/taskmaster/contexts/TaskMasterContext.tsx`
   - 目标：移除 Context value 类型中的 index signature；优先复用 `@shared/models` 的 `ProjectViewModel` / `ProjectTaskMasterInfo`；把不可避免的开放字段迁移到 `extra?: Record<string, unknown>`（如确有需求）。
   - 验证：`npx prettier --write src/features/taskmaster/contexts/TaskMasterContext.tsx && npm run check`
2. `src/hooks/useCommandHandling.ts`
   - 目标：收敛 command 相关开放形状（尤其是 deps/返回值），避免扩散到核心命令链路。
   - 验证：`npx prettier --write src/hooks/useCommandHandling.ts && npm run check`
3. `src/features/chat/hooks/useSessionLoader.ts`
   - 目标：收敛 hook return/deps 的开放形状，避免进入 chat 主链路。
   - 验证：`npx prettier --write src/features/chat/hooks/useSessionLoader.ts && npm run check`
4. `src/features/chat/components/MessageComponent.tsx`
   - 目标：收敛 render path 的开放形状与“任意键访问”，将非结构化字段集中到 `extra`。
   - 验证：`npx prettier --write src/features/chat/components/MessageComponent.tsx && npm run check`

---

## 5) 可执行修复清单（按“每次 1 文件”拆分）

> 每步：只改 1 个文件（或紧耦合对）→ `npx prettier --write <file>` → `npm run check`（必须 0 errors）。

### Batch 1：开放形状收敛（Context/hook 主链路优先）

1. `src/features/taskmaster/contexts/TaskMasterContext.tsx`（优先）
2. `src/hooks/useCommandHandling.ts`
3. `src/features/chat/hooks/useSessionLoader.ts`
4. `src/features/chat/components/MessageComponent.tsx`

### Batch 2：WS commands 契约层（结构性收益最大，需多步）

1. `server/index/ws-chat-handler.ts`
   - 目标：引入 `shared/models/ws/commands.ts`（schema + type）并在 boundary `safeParse`；逐步替换本地 `IncomingMessage`。
2. `src/**` 的 chat/terminal 发送端
   - 目标：发送端改用 canonical command 类型（或最小别名层），避免 `type: string` 泛化与命名冲突。
