# CCUI DDD 重构后续审计 – Next Task Prompt（Type Universe / Duplication / 万能类型）

目的：在 `feature/refactoring` 分支的 DDD-lite 重构已经把 `src/` 与 `server/` 范围内 `@typescript-eslint/no-explicit-any` 清到 **0 warnings** 的基础上，继续审计与推进“类型宇宙”是否真正统一、是否仍存在重复/分散/多重类型源，以及是否仍存在过度的万能类型/开放形状/过桥断言导致类型信息蒸发。

## 0) 当前扫描结果（2026-02-27，来自本工作树）

### 0.1 ESLint（以 `npm run check` 同口径：`eslint src server`）

- `@typescript-eslint/no-explicit-any` warnings：**0**

复现命令：

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log(all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length)"
```

### 0.2 “万能类型/开放形状/逃生舱”粗扫描（范围：`src server shared`）

- `as unknown as`：**104**
- `[key: string]: any|unknown`：**75**
- `Record<string, any|unknown>`：**142**
- `@ts-ignore|eslint-disable|biome-ignore`：**3**

Top `as unknown as`（按文件命中数）：

- `src/features/chat/components/MessageComponent.tsx`（25）
- `src/features/chat/components/ChatInterface.tsx`（8）
- `server/index/ws-chat-handler.ts`（7）
- `server/index/file-operations.ts`（7）
- `server/claude-sdk/stream-handler.ts`（7）

注意：`as any` 仍有少量命中，但主要集中在 `server/__tests__/**` 与 `shared/models/tools/registry.ts`（不一定进入 `eslint src server` 的检查口径）；后续需要判断是否要把“shared”也纳入 lint scope 或单独治理。

复现命令（按需调整范围）：

```bash
rg -n "\\bas unknown as\\b" src server shared
rg -n "\\[key: string\\]: (any|unknown)" src server shared
rg -n "Record<string, (any|unknown)>" src server shared
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared
```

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

## 2) 工作方式（必须）

- 先审计、后修复：先写报告再做代码改动。
- 修复阶段严格执行：
  - 每次只改 **1 个文件**（或紧耦合对）。
  - 每步后运行 `npm run check`，必须保持通过（0 errors）。
  - 只对触及文件跑 `npx prettier --write <file>`。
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
