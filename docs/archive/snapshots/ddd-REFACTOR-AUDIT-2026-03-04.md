---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-04.md
---

# CCUI DDD 重构后续审计（Type Universe / Duplication / 万能类型）

日期：2026-03-04  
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

输出（2026-03-04，本工作树）：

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

输出（2026-03-04，本工作树）：

- `as unknown as`：0
- `as unknown`：0
- `[key: string]: any|unknown`：0
- `Record<string, any|unknown>`：0
- `@ts-ignore|eslint-disable|biome-ignore`：0

---

## 1) 结论摘要（要点）

1. **边界断言/unknown 泄漏已阶段性收敛**：`as unknown as` / `as unknown` 清零；入口层（WS/HTTP/DB/文件 JSON）已能做到“unknown 承接 + 早收敛”。
2. **开放形状剩余债务非常集中**：`Record<string, any|unknown>` 仅剩 1 处，且为局部 UI guard helper；后续治理重点更应转向“多套同名类型/薄别名/平行宇宙”的迁移计划与 DoD。
3. **shared/models 导入 specifier（server）已无相对路径分叉**：`server/**` 内 `../../shared/models` 这类相对导入计数为 0，类型身份分叉风险显著下降。
4. **“Message / WebSocketMessage”同名不同义风险可控但仍需长期去别名**：domain（`shared/models`）与 UI/provider/DB 的语义边界已通过前缀名与兼容别名阶段性缓解，但仍建议持续把调用点迁移到语义前缀类型。

---

## 2) A. 单一事实源（Single Source of Truth）

### A1) `shared/models/**` 是否是唯一契约源？

结论：**WS inbound events 与 outbound commands 都是。**

- Inbound events（canonical）：`shared/models/ws/events.ts`
  - UI 边界：`src/utils/websocket.ts`（`safeParseWsEvent` + `WebSocketMessage = WsEvent & { _receivedAt }`）
- Outbound commands（canonical）：`shared/models/ws/commands.ts`
  - Server 边界：`server/index/ws-chat-handler.ts`（`safeParseWsCommand` 后进入分发逻辑）

---

## 3) B. 重复/分散类型源（Duplication & Fragmentation）

### 3.1 “Message” 并行定义（同名不同义）

当前主要语义域（保持与 2026-03-03 报告一致）：

- Domain message（canonical）：`shared/models/core/message.ts`（`export type Message = ...`）
- UI message：`src/types/components.d.ts`（`UiMessage` + `Message` 兼容别名）
- Provider message：`server/providers/base-provider.ts`（`ProviderMessage` + `Message` 兼容别名）
- DB indexing message：`server/database/sessions.ts`（`DbMessage` + `Message` 兼容别名）

建议：继续把调用点迁移到 `UiMessage` / `ProviderMessage` / `DbMessage`，并逐步让 “裸 `Message`” 最终仅保留在 domain（或移除兼容别名）。

---

## 4) C. 开放形状（Open Shapes）治理重点

### 4.1 index signature（0 个）

命中文件（每个文件至少 1 处）：(none)

### 4.2 `Record<string, any|unknown>` hotspot（0 处）

复现命令：

```bash
rg -n "Record<string, (any|unknown)>" src server shared | cut -d: -f1 | sort | uniq -c | sort -nr | head -n 20
```

结果（2026-03-04，本工作树）：

- (none)

---

## 5) D. shared/models 导入路径（specifier）一致性

### 5.1 server 侧相对导入（0 处）

复现命令：

```bash
rg -n "from ['\\\"]\\.{2,}/.*shared/models" server | wc -l
rg -n "from ['\\\"]\\.{2,}/.*shared/models" server | cut -d: -f1 | sort | uniq | wc -l
```

输出（2026-03-04，本工作树）：

- 相对 specifier 命中：0
- 涉及文件数：0

---

## 6) 可执行修复清单（每次 1 文件 + `npm run check`）

> 目标：不改变 runtime 行为；优先减少“多套同名类型/薄别名”风险与重复工具函数，而不是为指标刷分。

1. `src/components/ModalsAndOverlays.tsx`
   - ✅ 完成（2026-03-04）：将 `isRecord(value): value is Record<string, unknown>` 调整为 `UnknownRecord`（mapped type），与仓库内“UnknownRecord 统一策略”对齐（行为不变）。
   - 验证：`npx prettier --write src/components/ModalsAndOverlays.tsx && npm run check`

---

## 7) 本日变更（2026-03-04）

- `Record<string, any|unknown>`：本工作树扫描计数降至 **0**。
- `server/**` 内 `shared/models` 相对导入计数：**0**（specifier 分叉风险下降）。
- `shared/models/ws/events.ts`：`projects.updated.projects` 从 `unknown[]` 收敛为 `ProjectListItemSchema[]`（入口层收敛，行为不变）。
- `src/types/messageHandlers.ts`：handler deps 的 projects/progress 从 `unknown` 收敛为具体类型，并移除无调用点的 `WebSocketMessageType` 兼容别名（行为不变）。
- `src/features/chat/hooks/useAppWebSocket.ts`：移除 handler deps adapter 中的 `unknown` cast（行为不变）。
- `src/types/components.d.ts`：移除文件内自定义 `UnknownRecord`，改为复用 `src/types/unknown-record.ts`（减少重复类型源，行为不变）。
