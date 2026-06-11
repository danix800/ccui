---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-03.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-03-03  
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

输出（2026-03-03，本工作树）：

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

输出（2026-03-03，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：0
- `Record<string, any|unknown>`：69
- `@ts-ignore|eslint-disable|biome-ignore`：0

---

## 1) 结论摘要（要点）

1. **WS contract 继续保持单一事实源**：`shared/models/ws/{events,commands}.ts` 为 canonical；UI/server 边界均在 parse 后尽早收敛。
2. **“Message” 同名不同义风险已被阶段性缓解，但仍需迁移调用点**：已存在 `UiMessage` / `ProviderMessage` / `DbMessage` 前缀名与兼容别名，但仍需持续推进“只在一个语义域内使用一个名字”。
3. **主要剩余债务集中在开放形状而非断言**：断言热点已清空；`Record<string, unknown>` 仍高（69），且多处出现在 route/config/adapter 边界与少量 UI 工具类中。
4. **shared/models 导入 specifier 仍存在分叉**：server 侧存在 `../../shared/models/...` 的相对导入（约 27 处，16 个文件），存在“类型身份分叉”的长期风险（同一类型通过不同 specifier 导入）。

---

## 2) A. 单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否是唯一契约源？

结论：**WS inbound events 与 outbound commands 都是。**

- Inbound events（canonical）：
  - `shared/models/ws/events.ts`
  - UI 边界：`src/utils/websocket.ts`（`safeParseWsEvent` + `WebSocketMessage = WsEvent & { _receivedAt }`）
- Outbound commands（canonical）：
  - `shared/models/ws/commands.ts`（`WsCommandSchema` / `WsCommand` / `safeParseWsCommand`）
  - Server 边界：`server/index/ws-chat-handler.ts`（`safeParseWsCommand` 后进入分发逻辑）

### A2) `src/types/**` 是否仍在制造“第二套入口”？

结论：**仍有薄别名层，但目前基本是“重导出/别名”而非平行定义。**

- `src/types/components.d.ts`：
  - `export type Project = ...`
  - `export type Session = ...`
  - `export type Message = UiMessage`（兼容别名）

---

## 3) B. 重复/分散类型源（Duplication & Fragmentation）

### 3.1 “Message” 并行定义（同名不同义）

当前主要语义域：

- Domain message（canonical）：`shared/models/core/message.ts`（`export type Message = ...`）
- UI message：`src/types/components.d.ts`（`UiMessage` + `Message` 兼容别名）
- Provider message：`server/providers/base-provider.ts`（`ProviderMessage` + `Message` 兼容别名）
- DB indexing message：`server/database/sessions.ts`（`DbMessage` + `Message` 兼容别名）

建议：继续把调用点迁移到 `UiMessage` / `ProviderMessage` / `DbMessage`，并逐步让 “裸 `Message`” 只保留在 domain（或最终移除兼容别名）。

---

## 4) C. 开放形状（Open Shapes）治理重点

### 4.1 index signature（0 个）

命中文件（每个文件至少 1 处）：(none)

### 4.2 `Record<string, any|unknown>` hotspot（Top）

复现命令：

```bash
rg -n "Record<string, (any|unknown)>" src server shared | cut -d: -f1 | sort | uniq -c | sort -nr | head -n 20
```

结果（2026-03-03，本工作树；仅列出命中数 >= 2）：

- 2：`server/index/api-routes.ts`（剩余的唯一 >= 2 hotspot）

其余命中均为 1（包括 `src/types/unknown-record.ts` 与少量 legacy 类型声明/工具函数）。

---

## 5) D. shared/models 导入路径（specifier）一致性

### 5.1 现状（server 侧相对导入）

复现命令：

```bash
rg -n "from ['\\\"]\\.{2,}/.*shared/models" server | wc -l
rg -n "from ['\\\"]\\.{2,}/.*shared/models" server | cut -d: -f1 | sort | uniq | wc -l
```

输出（2026-03-03，本工作树）：

- 相对 specifier 命中：27
- 涉及文件数：16

建议：在 server 侧确认是否允许使用 `@shared/models`（tsconfig paths / bundler / node runtime 兼容），若允许则逐步统一；若暂不允许，至少在同一子系统内保持一致（避免同一类型同时来自 alias 与相对路径）。

---

## 6) 可执行修复清单（每次 1 文件 + `npm run check`）

> 目标：不改变 runtime 行为；优先把开放形状集中到 `UnknownRecord`/`extra`，减少“直接使用 `Record<string, unknown>`”在核心链路中的扩散与噪音。

当前 `Record<string, any|unknown>` 已降至 **69**。继续清理建议优先处理唯一的 >= 2 hotspot：

1. `server/index/api-routes.ts`
   - 目标：收敛 route typing 的开放形状（优先用 `UnknownRecord`/更窄结构）。
   - 验证：`npx prettier --write server/index/api-routes.ts && npm run check`

---

## 7) 本日变更（2026-03-03）

- `src/features/chat/components/MessageComponent.tsx`：收敛局部 `Record<string, unknown>` 为 `UnknownRecord` + 更窄的解析函数（行为不变）。
- `src/features/chat/components/FileHandlerUtils.tsx`：收敛 `Record<string, unknown>` 为 `UnknownRecord` + `isUnknownRecord`（行为不变）。
- `server/routes/mcp/servers.ts`：收敛 route typing 的开放形状（行为不变）。
- `server/routes/internal/sessions.ts`：收敛 route typing 的开放形状（行为不变）。
- `server/routes/cursor/sessions.ts`：收敛 route typing 的开放形状（行为不变）。
- ✅ 批量收敛：引入集中 `UnknownRecord`（`src/types/unknown-record.ts`、`server/utils/unknown-record.ts`）并迁移多个 UI/server 边界文件；`Record<string, any|unknown>` 现为 **69**（行为不变）。
