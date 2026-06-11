---
kind: plan
status: done
owner: dingfei
created: 2026-03-05
updated: 2026-03-05
archived_from: docs/ddd/REFACTOR-AUDIT-2026-02-27.md
---

# CCUI DDD-lite 重构效果审计（Type Universe / Duplication / “万能类型”）

日期：2026-02-27  
范围：本报告聚焦 `shared/models/**`、`src/types/**`、`server/**` 三个层面的“类型宇宙统一性”、核心概念重复/分散、以及 `any/unknown/断言/开放形状` 等导致类型信息蒸发的问题。  
约束：不改变 runtime 行为；仅做类型、结构、边界收敛与验证增强建议（必要时可新增 type guard / zod schema，但不改变逻辑分支）。

本次口径基线（与 `docs/ddd/next.md` 对齐）：

```bash
# eslint（与 npm run check 口径一致：eslint src server）
npx eslint src server --format json --max-warnings 99999 > /tmp/eslint-src-server.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src-server.json','utf8'));const all=r.flatMap(f=>f.messages||[]);console.log('no-explicit-any',all.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length);console.log('errors',all.filter(m=>m.severity===2).length);console.log('warnings',all.filter(m=>m.severity===1).length);"
```

输出（2026-02-27，本工作树）：

- `@typescript-eslint/no-explicit-any`：0
- eslint errors：0
- eslint warnings：0

---

## 结论摘要（要点）

1. **跨端契约的 canonical 已基本确立在 `shared/models/**`**：`ProjectListItem/SessionListItem/Message/WsEvent`等核心类型已有 zod schema + type export，且在`src/`与`server/` 内确实被引用。
2. **仍存在“平行宇宙/多重类型源”风险**：UI 层通过 `src/types/**` 进行大量 re-export/别名（例如把 `ProjectViewModel` 重新命名为 `Project`），同时 server 内部仍保留了多套 `Message/WebSocketMessage` 定义，导致“同名不同义”与潜在 TS2719 的土壤仍在。
3. **“万能类型/过桥断言”仍是主要债务**：扫描统计显示 `as unknown as` 约 **150** 处（Top hotspot 在 `src/features/chat/components/ChatInterface.tsx`/`MessageComponent.tsx`），说明类型信息在 hook/适配层被频繁蒸发后靠断言补回。
4. **`no-explicit-any` 警告虽接近归零，但存在“逃生舱式规避”**：例如 `src/features/chat/components/Markdown.tsx:135-136` 通过 `eslint-disable` + `as any` 绕过。
5. **开放形状（索引签名/Record<string, unknown>）分布广**：`[key: string]: any|unknown` **82** 处、`Record<string, any|unknown>` **137** 处，且不少已越过边界进入业务/组件依赖类型（unknown 泄漏风险）。

---

## 类型宇宙现状（Single Source of Truth）

### 回答（docs/ddd/next.md：A. Single Source of Truth）

1. `shared/models/**` 是否已成为唯一契约源？
   - **Server → Client（WS 事件）基本是**：契约由 `shared/models/ws/events.ts` + `shared/models/ws/validators.ts` 定义与校验，server 侧通过 `server/ws/adapters/index.ts` 将 provider 原始事件收敛成 `WsEvent` 再发送，UI 侧在 `src/utils/websocket.ts` 使用 `safeParseWsEvent` 过滤非契约消息。
   - **Client → Server（WS 命令）尚未是**：目前缺少 `shared/models/ws/commands.ts` 之类的“入站命令契约”，导致 UI 侧（例如 `src/features/chat/components/StatusBar.tsx`）与 server 侧（`server/index/ws-chat-handler.ts`）各自持有局部类型/断言。
2. `src/types/**` 是否仍在制造第二套入口？
   - **是**：`src/types/components.d.ts` 把 `ProjectViewModel` 重新命名为 `Project`、把 `SessionListItem` 重新命名为 `Session`，与 `shared/models/core/project.ts` / `shared/models/core/session.ts` 中的 `Project` / `Session`（更偏 domain/持久化语义）形成“同名不同义”风险。
3. `server/**` 是否仍存在本地 `WebSocketMessage` / `Message` / `Session` 等并行类型源？
   - **是**：`Message` 在 `shared/models/core/message.ts`、`server/database/sessions.ts`、`server/providers/base-provider.ts` 等均有定义；此外 `server/utils/codexEventTransformer.ts` 内部也有 `WebSocketMessage`（注意：其输出是 provider 内部结构，后续会在 `server/ws/adapters/index.ts` 收敛为 `WsEvent`，不应被误认为跨端契约）。

### Canonical（推荐单一事实源）

**`shared/models/**` 是当前最接近 Single Source of Truth 的“契约源”\*\*：

- 核心列表/视图模型（UI 边界）：
  - `shared/models/core/project.ts`：`ProjectListItemSchema` + `ProjectListItem`，并提供 back-compat `ProjectViewModel` 别名。
  - `shared/models/core/session.ts`：`SessionListItemSchema` + `SessionListItem`。
- 核心消息（更偏 DB/域）：
  - `shared/models/core/message.ts`：`MessageSchema` + `Message`。
- WS 事件契约（跨端）：
  - `shared/models/ws/events.ts`：`WsEventSchema`（discriminated union）+ `WsEvent`。
  - `shared/models/ws/validators.ts`：`parseWsEvent/safeParseWsEvent` 等运行时校验入口。
- UI 侧 WS 边界实际在做校验：
  - `src/utils/websocket.ts`：使用 `safeParseWsEvent`，并把消息统一为 `WebSocketMessage = WsEvent & { _receivedAt: number }`。

结论：**跨端契约源已集中到 `shared/models/**`，且 WS 边界在 UI 侧有运行时校验落地（加分）。\*\*

### 仍存平行宇宙（证据）

1. **UI 侧仍存在第二套“类型入口”**：`src/types/**`（尤其 `src/types/components.d.ts`）会把 shared 类型重新命名/包装为更泛化的名字，例如：
   - `src/types/components.d.ts`：`export type Project = SharedProject;` 其中 `SharedProject` 实际是 `ProjectViewModel`（即 `ProjectListItem` 的别名），但“Project”这个名字在 `shared/models/core/project.ts` 中也存在（指 core domain Project）。
   - 这会制造“同名不同义”的语义陷阱：UI 写 `Project` 时到底是 core domain 还是 list item？
2. **Server 内仍有独立的 WS/消息类型宇宙**：
   - `server/utils/codexEventTransformer.ts`：定义了本地 `type WebSocketMessage = ...`（与 `shared/models/ws/WsEvent` 无直接绑定），属于 provider 内部事件结构；其输出不会直接作为跨端契约透出，而是在 `server/ws/adapters/index.ts` 中被转换为 `WsEvent`（例如 `codex-response` → `chat.delta`）。
3. **同名类型在多处出现（Message 典型）**：
   - `shared/models/core/message.ts`：`export type Message = ...`
   - `server/providers/base-provider.ts`：`export interface Message { ... }`
   - `server/database/sessions.ts`：`export interface Message { ... }`
   - `src/types/components.d.ts` / `src/utils/messageGrouping.ts` / 多个 hook 内：`interface Message { ... }`

结论：**当前“契约源”虽统一，但“类型入口/命名/适配”仍分散，存在持续回潮为平行宇宙的风险。**

---

## 重复类型清单（Duplication & Fragmentation）

> 说明：这里的“重复”包含两类：  
> A) **同一概念多处定义**（风险最大，可能引发 TS2719/不可赋值/认知负担）  
> B) **同名但不同概念**（语义冲突，长期也会演化为 A 类问题）

| 概念                                               | 定义位置（示例）                                                                                                                                                                               | 风险 | 推荐 canonical                                                                                   | 最小迁移建议                                                                                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project（UI 列表行/VM）                            | `shared/models/core/project.ts` (`ProjectListItem`/`ProjectViewModel`)；`src/types/components.d.ts` re-export 为 `Project`；`src/hooks/useProjects.ts` 里存在 `type Project = ProjectListItem` |   中 | `shared/models` 的 `ProjectListItem`（逐步减少 `ProjectViewModel`）                              | 新代码优先用 `ProjectListItem`/`ProjectViewModel` 显式命名；在 UI 层逐步把 `Project` 类型别名收敛为 `ProjectListItem`（先在单文件局部用 `import type { ProjectListItem as Project }` 过渡）。    |
| Session（UI 列表行）                               | `shared/models/core/session.ts` (`SessionListItem`)；`src/types/components.d.ts` re-export 为 `Session`                                                                                        |   中 | `shared/models` 的 `SessionListItem`                                                             | 同 Project：避免在 UI 里把 `SessionListItem` 叫 `Session`，减少“同名不同义”。                                                                                                                    |
| Message（域/DB vs UI message vs provider message） | `shared/models/core/message.ts`；`server/providers/base-provider.ts`；`server/database/sessions.ts`；`src/types/components.d.ts` 等                                                            |   高 | 需要“分域命名”策略：`DomainMessage`/`DbMessage`/`UiMessage`/`ProviderMessage`                    | **统一策略**：保留 canonical（shared/models 的 `Message`）作为跨端/持久化语义；其余同名类型逐步重命名（type-only），并在 import 处强制 alias（`import type { Message as DomainMessage } ...`）。 |
| WebSocketMessage（UI）                             | `src/utils/websocket.ts`、`src/contexts/useWebSocketContext.ts` 都定义 `WsEvent & { _receivedAt }`                                                                                             |   中 | `src/utils/websocket.ts`（UI runtime 边界） + `shared/models/ws`（合约）                         | 删除/合并重复定义：让 `useWebSocketContext` 直接 import `WebSocketMessage`（单文件改动即可）。                                                                                                   |
| WebSocketMessage（Codex provider）                 | `server/utils/codexEventTransformer.ts` 自定义 union                                                                                                                                           |   高 | 目标应收敛到 `shared/models/ws/WsEvent`（或明确“这是 provider 内部事件”，并且不会直接透出到 UI） | **最小迁移**：先在 transformer 输出处引入 `WsEvent`/schema 对齐一小段（例如把 `type` 改为符合 `WsEvent` 的 discriminant，或增加一层 adapter）。此项风险较高，建议最后做。                        |
| PermissionRequest / Permission events              | `shared/models/ws/events.ts` 有 permission.\* 事件；UI `src/types/messageHandlers.ts` 另定义 `PermissionRequest`（含开放索引签名）                                                             |   中 | `shared/models/ws`（事件） + UI 自己的 display/VM 类型（命名区分）                               | 将 UI 的 `PermissionRequest` 明确为 `PermissionRequestVM`，并把“开放字段”收敛到 `extra?: Record<string, unknown>`，避免 `[key: string]` 扩散。                                                   |

### 高风险结构问题提示（原因 + 推荐统一策略 + 最小迁移步骤）

**问题：大量“同名类型”存在于不同模块（尤其 Message / Project / Session），虽然当前 `npm run check` 通过，但未来很容易演化为 TS2719。**  
原因：TypeScript 是结构类型系统，但在以下情况下“同名类型来自不同模块”会突然变得不可赋值：

- 其中一个类型变为 branded/带私有字段，或出现 `unique symbol` brand。
- 其中一个类型通过 `.d.ts` 或双包（不同解析路径）被重复加载。
- 两侧表面字段相同，但某个字段的 union/可选性发生细微分叉。

推荐统一策略（不改 runtime）：

1. **跨边界（API/WS/持久化契约）类型只认 `shared/models/**`\*\*；
2. **UI/Provider/DB 内部类型必须在命名上显式分域**（`UiMessage`/`ProviderMessage`/`DbMessage`）；
3. **在边界使用 `unknown`，尽早通过 zod/type-guard 收敛到 canonical**，不要把 `unknown` 继续向下游透传。

最小迁移步骤：

1. 先把最容易的一处“逃生舱”去掉（`eslint-disable`/`as any`）。
2. 再合并明显重复的纯类型定义（如 UI 的 `WebSocketMessage` 重复）。
3. 最后对热点 `as unknown as` 进行“上游修复”（让 hook/adapter 的泛型/返回值变准），减少下游 cast。

---

## “万能类型”与逃生舱清单（Any / Unknown / Assertions / Open Shapes）

### 指标汇总（可复现扫描）

- `as unknown as`：**150**（主要集中在 UI chat 流）
- `as any`：**37**（主要在 tests；但存在 production 代码绕过：`src/features/chat/components/Markdown.tsx`）
- `@ts-ignore|eslint-disable|biome-ignore`：**4**（其中 1 处用于绕过 `no-explicit-any`）
- `[key: string]: any|unknown`：**82**
- `Record<string, any|unknown>`：**137**

### 热点表（按影响排序，含样例行号）

| 模式                                      | 文件（样例）                                             |                             风险 | 推荐修复                                                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------- | -------------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eslint-disable` + `as any`               | `src/features/chat/components/Markdown.tsx:135-136`      |         高（绕过规则，类型蒸发） | 用 `react-markdown` 的 `PluggableList/Pluggable` 类型替代 `any`，移除 disable。                                                                       |
| 大量 `as unknown as`（hook deps 桥接）    | `src/features/chat/components/ChatInterface.tsx:199+`    |   高（类型信息在 hook 边界丢失） | 优先修 hook 的入参/返回值/泛型，使调用处不需要双重断言；每次只收敛一个 hook 入口。                                                                    |
| 大量 `as unknown as`（渲染/权限适配）     | `src/features/chat/components/MessageComponent.tsx:128+` |                               高 | 同上：把 `UseMessage*Args` 改为可推导的函数签名，减少桥接。                                                                                           |
| WS 入站数据 `as unknown as`               | `server/index/ws-chat-handler.ts:185-202`                |             中（边界未充分收窄） | 在 WS JSON parse 后引入 discriminated union type-guard（不改分支），把每个 `data as unknown as X` 换为 `if (isX(data)) ...`。                         |
| 开放索引签名（UI 组件类型）               | `src/types/components.d.ts:47` / `:78`                   | 中（unknown 泄漏、下游类型变宽） | 将 `[key: string]: unknown` 收敛到 `extra?: Record<string, unknown>`，或拆分成 discriminated union。                                                  |
| 开放索引签名（handler deps）              | `src/types/messageHandlers.ts:59`                        |                               中 | 同上；尤其避免把 open shape 混入 `MessageHandlerDeps` 这类“核心依赖容器”。                                                                            |
| Record<string, unknown> 过多（WS 适配层） | `server/index/ws-connection-manager.ts:103+`             |                               中 | 保持边界 `unknown`，但将中间 `Record<string, unknown>` 的字段访问集中封装为 `getString/getObject` 等小 guard，避免到处 `as Record<string, unknown>`。 |

---

## 建议的下一步计划（严格按“每次 1 文件”推进）

> 约束回放：每步只改 1 个文件（或紧耦合对），每步后跑 `npm run check`；只对触及的文件跑 Prettier：`npx prettier --write <file>`。

### Batch 1（低风险，先清“逃生舱”）

1. `src/features/chat/components/Markdown.tsx`
   - 目标：移除 `eslint-disable @typescript-eslint/no-explicit-any` 与 `as any`。
   - 风险：低（类型修复）。
   - 验证：`npm run check`；`npx prettier --write src/features/chat/components/Markdown.tsx`

### Batch 2（低-中风险，收敛明显重复类型源）

1. `src/contexts/useWebSocketContext.ts`（或其实际持有 `WebSocketMessage` 的文件）
   - 目标：不再重复定义 `WebSocketMessage`，改为 import `src/utils/websocket.ts` 的类型。
   - 风险：低（纯类型重定向）。
2. `src/types/messageHandlers.ts`
   - 目标：把 `PermissionRequest` 的 `[key: string]` 改为 `extra?: Record<string, unknown>`（或更具体字段），并修正依赖处的最小类型断言。
   - 风险：中（可能触发一两个调用点需要跟进）。
   - 验证：每文件单独推进并 `npm run check`。

### Batch 3（中风险，修 WS 入站边界的断言）

1. `server/index/ws-chat-handler.ts`
   - 目标：把 `data as unknown as X` 收敛为 type guard（不改分支逻辑）。
   - 风险：中（边界更严格可能暴露隐藏问题，但属于“验证增强”，符合目标）。
   - 验证：`npm run check`；`npx prettier --write server/index/ws-chat-handler.ts`

### Batch 4（高收益但高工作量，减少 UI 大热点 `as unknown as`）

优先顺序建议（每次只动 1 个文件，必要时紧耦合对）：

1. `src/features/chat/components/ChatInterface.tsx`（Top hotspot：51 处）
2. `src/features/chat/components/MessageComponent.tsx`（Top hotspot：25 处）
3. 反向追溯其 cast 来源的 hook 文件（例如 `src/hooks/useCommandHandling.ts`、`src/features/chat/hooks/*`），把 hook 签名做成可推导/可组合，逐步消除桥接断言。

验证：每步 `npm run check` + 仅对触及文件 `npx prettier --write <file>`。

---

## 附录：扫描命令与指标（可复现）

建议在 repo 根目录执行：

```bash
# 1) 断言热点
rg -n "\\bas unknown as\\b" src server shared

# 2) 开放形状
rg -n "\\[key: string\\]: (any|unknown)" src server shared
rg -n "Record<string, (any|unknown)>" src server shared

# 3) 逃生舱
rg -n "@ts-ignore|eslint-disable|biome-ignore" src server shared

# 4) 核心概念重复定义（粗扫）
rg -n "interface (Project|Session|SessionListItem|Message|WsEvent|WebSocketMessage)\\b|type (Project|Session|SessionListItem|Message|WsEvent|WebSocketMessage)\\b" src server shared

# 5) 基线校验
npm run check
```

本次审计扫描结果（统计口径：`src server shared`，仅 `*.ts/*.tsx/*.d.ts`）：

- `as unknown as`：150
- `as any`：37
- `any` token（粗口径，含注释/字符串可能）：135
- `@ts-ignore|eslint-disable|biome-ignore`：4
- `[key: string]: any|unknown`：82
- `Record<string, any|unknown>`：137
