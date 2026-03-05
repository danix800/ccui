# CCUI DDD 重构后续审计 – Next（Type Universe / Duplication / 万能类型）

目的：持续推进“类型宇宙单一事实源”（以 `shared/models/**` 为契约中心），并把 `unknown` 严格限制在边界层，避免多重类型源/同名不同义/开放形状在 UI/service/deps 链路扩散。

本文是唯一任务入口；历史明细与旧队列已归档到 `docs/ddd/next-archive-2026-03-05.md`。

## 0) 当前基线（2026-03-05）

### 0.1 门禁

```bash
npm run check
```

### 0.2 ESLint（`eslint src server`）

- `@typescript-eslint/no-explicit-any`：0
- eslint errors：0
- eslint warnings：0

复现命令：

```bash
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

### 0.3 债务计数（`src server shared`）

目标：保持为 0（或持续下降）。

```bash
rg -n "\\bas unknown as\\b" src server shared | wc -l
rg -n "\\bas unknown\\b" src server shared | wc -l
rg -n "\\[key: string\\]: (any|unknown)" src server shared | wc -l
rg -n "Record<string, (any|unknown)>" src server shared | wc -l
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared | wc -l
```

### 0.4 类型入口治理（UI）

目标：避免 `src/types/components.d.ts` 成为“第二类型入口”。

```bash
rg -n "from ['\\\"][^'\\\"]*types/components['\\\"]" src | wc -l
rg -n "ProjectViewModel as UiProjectViewModel|SessionListItem as UiSessionListItem" src | wc -l
```

## 1) 里程碑（2026-03-05）

- ✅ P1（alias cleanup）：`src/**` 不再出现 `ProjectViewModel as UiProjectViewModel` / `SessionListItem as UiSessionListItem`；调用点直接依赖 `@shared/models` 的 `ProjectViewModel/SessionListItem`。
- ✅ P2（入口治理）：`src/**` 不再从 `src/types/components` 导入通用 UI 类型；`components.d.ts` 只承载组件 props，通用类型迁出：
  - `src/types/loading-progress.ts`
  - `src/types/ui-message.ts`
- ✅ P3（审计报告）：刷新并对齐 `docs/ddd/REFACTOR-AUDIT-2026-03-05.md`。

验证（建议每次里程碑提交前跑一次）：

```bash
npm run check
```

## 2) 下一步队列（每次 1 文件 + `npm run check`）

来源：`docs/ddd/REFACTOR-AUDIT-2026-03-05.md` 的“可执行修复清单”。

1. ✅ `src/utils/websocket.ts`（已完成，待统一提交）
   - 目标：继续收敛 WS inbound 类型命名与 import 一致性（避免与 terminal WS / outbound 概念混淆）。
   - 验证：`npx prettier --write src/utils/websocket.ts && npm run check`

2. ✅ `src/types/messageHandlers.ts`（已完成，待统一提交）
   - 目标：让 `LoadingProgress` 的结构与 `WsSystemProgressEventSchema` 语义对齐，legacy 适配集中在单点（例如 contract handler）。
   - 验证：`npx prettier --write src/types/messageHandlers.ts && npm run check`

3. ✅ `src/types/components.d.ts`（已完成，待统一提交）
   - 目标：持续守住职责边界：只包含组件 props/组件相关类型；避免新增 `@shared/models` 的薄别名与再导出（防止第二入口回潮）。
   - 验证：`npx prettier --write src/types/components.d.ts && npm run check`

## 3) 工作方式（必须）

- 先审计、后修复：先写清单再做代码改动。
- 修复阶段严格执行：
  - 每次只改 **1 个文件**（或紧耦合对）。
  - 每步后运行 `npm run check`，必须保持通过（0 errors）。
  - 只对触及文件跑 `npx prettier --write <file>`；如遇 `import/order` 警告，先 `npx eslint --fix <files...>` 再 `prettier`。
- 不改变 runtime 行为；只做类型、边界校验、类型收敛（必要时新增 type guard / zod schema，但不改变逻辑分支）。

## 4) 交付物

1. 新增或更新审计报告：`docs/ddd/REFACTOR-AUDIT-<YYYY-MM-DD>.md`（附可复现扫描命令与统计）。
2. `docs/ddd/next.md` 同步更新：里程碑、下一步队列、验证命令。

## 5) 参考

- `docs/ddd/REFACTOR-REVIEW-2026-02-27.md`
- `docs/ddd/REFACTOR-AUDIT-2026-03-05.md`
- `docs/ddd/WS-CONTRACT.md`
- `docs/ddd/PLAN.md`
- `docs/ddd/NEXT-2026-02-28.md`
