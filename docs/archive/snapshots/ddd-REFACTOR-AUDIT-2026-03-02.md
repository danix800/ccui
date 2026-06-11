---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-02.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-03-02  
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

输出（2026-03-02，本工作树）：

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
```

输出（2026-03-02，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：0
- `Record<string, any|unknown>`：123
- `@ts-ignore|eslint-disable|biome-ignore`：0

---

## 1) 结论摘要（要点）

1. **WS contract 基本已形成单一事实源**：
   - Inbound events（server → client）：`shared/models/ws/events.ts`（schema/type）+ `src/utils/websocket.ts`（`safeParseWsEvent` + `_receivedAt` 包装）
   - Outbound commands（client → server）：`shared/models/ws/commands.ts`（schema/type）+ `server/index/ws-chat-handler.ts`（`safeParseWsCommand` 边界收敛）+ UI `sendMessage(message: WsCommand)` 链路
2. **“WebSocketMessage” 同名冲突已明显收敛**：目前主要剩余的是 _terminal 子系统_ 的 `TerminalWsMessage`（与 chat ws 概念不同，但命名上仍需强调边界）。
3. **主要剩余债务集中在“开放形状”而非断言**：`as unknown as` / `as unknown` 已清零，但 `Record<string, unknown>` 仍高（123），且热点目前集中在少数 UI utils 与 route/config 相关类型附近。
4. **“Message” 仍存在多套并行定义（同名不同义）**：虽然已引入 `UiMessage`/`ProviderMessage`/`DbMessage` 等前缀别名，但部分文件仍保留 `export interface Message`（风险主要在误用与导入混淆）。

---

## 2) A. 单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否是唯一契约源？

结论：**WS inbound events 与 outbound commands 都是。**

- Inbound events（canonical）：
  - `shared/models/ws/events.ts`
  - UI 边界：`src/utils/websocket.ts`（`safeParseWsEvent` + `WebSocketMessage = WsEvent & { _receivedAt }`）
- Outbound commands（canonical）：
  - `shared/models/ws/commands.ts`（`WsCommandSchema` / `WsCommand` / `safeParseWsCommand`）
  - Server 边界：`server/index/ws-chat-handler.ts`（`safeParseWsCommand` 后进入 `switch (data.type)`）
  - UI 出站：`sendMessage(message: WsCommand)`（`src/utils/websocket.ts` / `src/contexts/useWebSocketContext.ts` 等链路）

### A2) `src/types/**` 是否仍在制造“第二套入口”？

结论：**仍有“薄别名层”，但主要风险已被前缀别名缓解。**

- `src/types/components.d.ts`：
  - `export type Project = ProjectViewModel`
  - `export type Session = SessionListItem`
  - 同文件仍存在 `export interface Message`（UI message），与 `shared/models/core/message.ts` 的 domain `Message` 同名，建议后续逐步迁移调用点到 `UiMessage`（并将 `Message` 降级为兼容别名或移除）。

---

## 3) B. 重复/分散类型源（Duplication & Fragmentation）

### 3.1 `Message` 并行定义（同名不同义）

当前至少存在以下并行导出：

- Domain message（canonical）：`shared/models/core/message.ts`（`export type Message = ...`）
- UI message（同名不同义）：`src/types/components.d.ts`（`export interface Message { ... }`，同时已引入 `UiMessage` 别名）
- Provider message：`server/providers/base-provider.ts`（仍有 `export interface Message`，同时已引入 `ProviderMessage` 别名）
- DB indexing message：`server/database/sessions.ts`（仍有 `export interface Message`，同时已引入 `DbMessage` 别名）

建议下一阶段主线：**保留兼容别名，但逐步把“同名类型”收敛为“带前缀的唯一名称”。**

### 3.2 `WebSocketMessage` 并行定义（同名不同义）

当前仓库内主要定义点为：

- Inbound（chat，canonical）：`src/utils/websocket.ts`（`export type WebSocketMessage = WsEvent & { _receivedAt: number }`）
- UI type alias（兼容别名）：`src/types/messageHandlers.ts`（`export type WebSocketMessageType = UiWebSocketMessage`）
- Terminal 子系统：`src/hooks/terminal/useTerminal.ts`（`interface TerminalWsMessage`）
- Codex transformer：`server/utils/codexEventTransformer.ts`（`type CodexWsMessage = ...`）

---

## 4) C. 开放形状（Open Shapes）治理重点

### 4.1 index signature（0 个文件）

命中文件（每个文件至少 1 处）：(none)

建议：优先从 **公共入口/依赖容器** 下手（provider/db/repository 层、以及 UI 的公共 props 类型），将不可避免的开放字段集中到 `extra?: Record<string, unknown>`。

### 4.2 `Record<string, any|unknown>` hotspot（Top 5）

按文件命中数（2026-03-02）：

- `src/features/chat/components/MessageComponent.tsx`：3
- `src/features/chat/components/FileHandlerUtils.tsx`：3
- `server/routes/mcp/servers.ts`：3
- `server/routes/internal/sessions.ts`：3
- `server/routes/cursor/sessions.ts`：3

建议：这类热点优先做“边界收敛 + 局部归一化”（例如：把解析结果先收为 `unknown`，通过 zod/guard 生成一个最小稳定结构，再让其余字段进入 `extra`）。

---

## 5) 可执行修复清单（每次 1 文件 + `npm run check`）

> 说明：以下是“下一阶段可以直接开刷”的具体文件清单（每项都不应改变 runtime 行为）。

0.（每次都执行）验证门：

```bash
npx prettier --write <file> && npm run check
```

### 5.1 收敛 `Message` 同名类型（命名清晰化）

状态：✅ 已完成（2026-03-02；详见 `docs/ddd/next.md` 的“同名不同义”阶段记录与验证命令）。

### 5.2 收敛 index signature（优先高风险层）

状态：✅ 已完成（2026-03-02；范围 `src server shared` 的 index signature 命中已归零）。

### 5.3 减少 `Record<string, unknown>` hotspot（Top 5）

按命中数（建议顺序）：

1. `src/features/chat/components/MessageComponent.tsx`
2. `src/features/chat/components/FileHandlerUtils.tsx`
3. `server/routes/mcp/servers.ts`
4. `server/routes/internal/sessions.ts`
5. `server/routes/cursor/sessions.ts`
