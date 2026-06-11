---
kind: plan
status: done
owner: dingfei
created: 2026-02-27
updated: 2026-03-06
archived_from: docs/ddd/next.md
---

# Message 模型清理 Next（单一类型宇宙专项）

更新时间：2026-03-06

目标：把“消息 Message 相关类型”收敛为单一事实源，消除前端/服务端散落的同名异义模型，避免 `role/type/content/timestamp/toolResult` 在多处重复定义后漂移。

本文可脱离会话上下文独立执行，作为本轮 Message 模型治理的唯一入口。

---

## 1. 问题背景与触发案例

已出现真实故障：会话加载时前端报错 `Invalid session messages response: ZodError`，路径落在 `messages[i].message.content`。

触发原因：

- 业务事实上允许 Claude/Codex 工具结果返回结构化数组（例如 tool_result content block）。
- 某些链路仍按“仅 string”假设处理 `content`。
- 类型定义与业务协议不一致，导致边界校验通过不了，最终影响加载与渲染。

关键结论：

- 不是“放宽业务”，而是“把错误的窄类型修正为正确联合类型”。
- `unknown` 只能作为边界临时兜底，不能在业务内部长期扩散。

---

## 2. 当前系统内 Message 模型盘点

### 2.1 类型宇宙内（权威模型）

以下模型应作为统一契约中心：

- `shared/models/core/message.ts`：领域消息模型（core）
- `shared/models/core/chat.ts`：聊天视图核心模型（core chat）
- `shared/models/api/messages.ts`：HTTP DTO（会话消息响应）
- `shared/models/ws/events.ts`：WS 事件消息模型
- `shared/models/ws/commands.ts`：WS 命令模型

### 2.2 类型宇宙外（重复定义/漂移风险）

以下文件存在本地自定义 Message 形状，需治理：

- `src/types/messageHandlers.ts`
- `src/utils/builtInCommands.ts`
- `src/features/chat/components/ChatInput/useMessageSubmit.ts`
- `src/types/ui-message.ts`
- `src/utils/messageConverter.ts`
- `src/utils/cursorMessageConverter.ts`
- `server/services/message-service.ts`
- `server/projects/claude-sessions.ts`
- `server/projects/codex-sessions.ts`
- `server/providers/base-provider.ts`

说明：

- `server/database/sessions.ts`、`server/repositories/message.ts` 这类存储/索引层模型可以保留局部定义，但必须与 DTO 出口隔离，不允许直接渗透到前端。

---

## 3. 现状数据流（必须先理解）

主链路（当前线上行为）：

1. provider/session 读取原始消息（Claude/Codex/Cursor）
2. 服务层整理：`server/services/message-service.ts`
3. API 出口统一：`server/index/api-routes.ts` 中 `toSessionMessageDto`
4. 前端入口校验：`src/features/chat/hooks/useMessageLoader.ts` 使用 `SessionMessagesResponseDtoSchema`
5. 前端展示转换：`src/utils/messageConverter.ts` -> UI 组件

治理原则：

- 边界宽、内部严：边界可兼容，业务层必须收敛到明确类型。
- 先统一出口，再收敛入口，最后清理局部重复类型。

---

## 4. 核心风险（为什么必须做）

1. 同名不同义：多个 `ChatMessage`/`Message` 同时存在，字段不一致。
2. 字段语义漂移：
   - `timestamp`: `Date | string | number` 混用
   - `role` 与 `type` 双轨
   - `content`: `string | array | unknown` 无统一约束
3. 临时兜底泄漏：`unknown` 从边界渗透到业务核心。
4. 修一个地方、另一个地方再炸：缺少统一 mapper 与 contract test。

---

## 5. 实施总方案（分阶段，可独立推进）

### Phase A：先稳住契约出口（高优先级）

目标：所有 API `/messages` 响应都以 `SessionMessageDtoSchema` 为准。

实施：

1. 在 `server/index/api-routes.ts` 的 DTO 构造路径统一走 `toSessionMessageDto`。
2. 对 DTO 输出执行 schema parse/safeParse（失败记录结构化日志，不静默吞）。
3. 明确 `content` 的协议：支持 `string | 结构化 content parts`（与 provider 真实返回对齐）。

验收：

- `useMessageLoader` 处不再出现 `Invalid session messages response`。
- `npm run check` 通过。

### Phase B：前端收敛单一消息类型（最高收益）

目标：UI 层只保留一套消息类型（以 `@shared/models` 的 `ChatMessage`/相关衍生为中心）。

实施（按顺序）：

1. 消除重复类型定义：
   - `src/types/messageHandlers.ts`
   - `src/utils/builtInCommands.ts`
   - `src/features/chat/components/ChatInput/useMessageSubmit.ts`
2. 将上述本地 `ChatMessage` 改为 shared 类型或 `Pick/Partial` 明确派生类型。
3. 保留一个前端唯一适配点（建议在 `src/utils/messageConverter.ts`），禁止组件内自行“再定义消息模型”。

验收：

- 搜索不到新的本地 `interface ChatMessage`（允许 shared 导入和明确命名的 VM）。
- `MessageComponent`、`ChatInput`、handler 链路类型一致。

### Phase C：收紧内容块类型，减少 unknown 扩散

目标：`content` 结构从 `unknown[]` 逐步收敛为 discriminated union。

实施：

1. 在 API DTO 层定义 `ToolResultContentPart`（至少要求 `type`，并支持 `text`）。
2. 在 converter 中提供集中提取逻辑（例如 `extractToolResultText`），组件不直接解析裸结构。
3. 仅保留边界层 `unknown`，业务层禁止透传。

验收：

- `unknown` 使用位置集中在 parse 前/边界 guard，不进入 UI 组件 props。

### Phase D：服务端 provider 归一化（防回归）

目标：provider 返回差异被统一在服务端，不把格式差异抛给前端。

实施：

1. `server/services/message-service.ts` 引入统一 normalize（provider -> DTO-ready）。
2. `server/projects/*-sessions.ts` 仅做 provider 原始读取与基础解析，不直接决定前端格式。
3. 将 `message?: unknown` 逐步收敛成明确结构。

验收：

- 前端不再含 provider-specific 分支来修补消息结构。

---

## 6. 详细执行清单（可直接开工）

每步建议“1~2 个紧耦合文件 + `npm run check`”。

### Step 1：建立审计基线（必须先做）

执行命令：

```bash
rg -n "interface\s+ChatMessage|type\s+ChatMessage|interface\s+.*Message|type\s+.*Message" src server shared
rg -n "message\.content|toolResult|isToolUse|role:|type:" src server shared
npm run check
```

输出到新报告：`docs/ddd/REFACTOR-AUDIT-<YYYY-MM-DD>.md`。

### Step 2：统一前端 ChatMessage 类型入口

目标文件：

- `src/types/messageHandlers.ts`
- `src/utils/builtInCommands.ts`
- `src/features/chat/components/ChatInput/useMessageSubmit.ts`

动作：

- 删除本地重复 `ChatMessage` 定义。
- 改为导入 shared 类型，必要时声明带名称语义的派生类型（例如 `SubmitDraftMessage`），避免继续使用通用 `Message` 命名。

### Step 3：固定 DTO -> UI 的单点转换

目标文件：

- `src/features/chat/hooks/useMessageLoader.ts`
- `src/utils/messageConverter.ts`

动作：

- `useMessageLoader` 只做获取与 schema 校验。
- 所有结构补偿（如 tool_result 数组提取）集中到 converter，不在组件散落处理。

### Step 4：收紧 API/content block 模型

目标文件：

- `shared/models/api/messages.ts`
- （可选）`shared/models/core/message.ts`（仅在确认 core 语义需要升级时）

动作：

- 优先改 API DTO，避免 core 过早全局放宽。
- 若升级 core，必须用 discriminated union 限制仅 `tool_result` 支持结构化 content。

### Step 5：服务端归一化与 contract test

目标文件：

- `server/services/message-service.ts`
- `server/index/api-routes.ts`
- 新增/更新消息契约测试文件（按现有测试目录规范）

动作：

- 增加典型样本测试：
  - `message.content` 为 string
  - `tool_result.content` 为结构化数组
  - 混合消息 + 分页返回
- 断言 API 输出可被 `SessionMessagesResponseDtoSchema` 通过。

---

## 7. 实现注意点（必须遵守）

1. 不改变 runtime 行为优先：先类型收敛与边界校验，再谈重构结构。
2. 不把 `unknown` 当“最终类型”：边界可用，业务层必须收窄。
3. 不在组件层解析协议细节：组件只接消费型字段（如字符串内容/结构化工具结果摘要）。
4. 不在 core 层做“为了兼容某个接口”的放宽，除非确认领域语义升级。
5. 任何新增本地 Message 类型都必须说明“为何不是 shared 类型派生”。

---

## 8. 完成定义（Definition of Done）

满足以下条件才可视为本专项完成：

1. 前端主聊天链路只保留一个 Message 主类型入口（shared + 明确派生）。
2. `SessionMessagesResponseDtoSchema` 对历史会话（含 tool_result 数组）稳定通过。
3. `npm run check` 持续通过。
4. 关键会话手工验证通过（加载无 ZodError，消息渲染正确）。
5. 审计报告更新并记录“删除了哪些重复模型，剩余哪些例外及原因”。

---

## 9. 进度记录模板（每次改动后更新）

复制以下模板追加到本文件底部：

```md
### Progress - YYYY-MM-DD HH:mm

- Scope:
  - <修改文件 1>
  - <修改文件 2>
- What changed:
  - <类型收敛点>
  - <迁移点>
- Validation:
  - `npm run check` => pass/fail
  - 手工验证：<会话ID/页面路径/结果>
- Risk/Follow-up:
  - <剩余风险>
  - <下一步>
```

---

## 10. 参考

- `docs/ddd/PLAN.md`
- `docs/ddd/WS-CONTRACT.md`
- `docs/ddd/REFACTOR-AUDIT-2026-03-05.md`
- `docs/ddd/next-archive-2026-03-05.md`

### Progress - 2026-03-06 10:59

- Scope:
  - `docs/ddd/REFACTOR-AUDIT-2026-03-06.md`
  - `src/types/ui-message.ts`
  - `src/types/messageHandlers.ts`
  - `src/utils/builtInCommands.ts`
  - `src/features/chat/components/ChatInput/useMessageSubmit.ts`
  - `src/features/chat/components/ChatInput/index.tsx`
  - `src/utils/messageConverter.ts`
  - `src/features/chat/hooks/useMessageLoader.ts`
  - `shared/models/api/messages.ts`
  - `server/index/api-routes.ts`
  - `server/__tests__/message-contract.test.ts`
- What changed:
  - 清理 3 个目标文件中的本地 `ChatMessage` 重复定义，统一改为从 `src/types/ui-message.ts` 派生类型。
  - API `/messages` 出口新增 DTO 级 safeParse（单条 + 整包），失败时写结构化日志并返回安全兜底。
  - `RawMessage` 收敛到 `SessionMessageDto` 派生，tool result 文本提取继续集中在 converter。
  - 新增消息契约测试，覆盖 string content、tool_result 结构化数组、混合分页 payload。
  - 新增审计报告：`docs/ddd/REFACTOR-AUDIT-2026-03-06.md`。
- Validation:
  - `npm run check` => pass
  - `node --experimental-vm-modules node_modules/.bin/jest message-contract.test.ts --runInBand --testTimeout=120000` => pass
  - 手工验证：未执行（需在真实历史会话页面验证无 `Invalid session messages response: ZodError`）
- Risk/Follow-up:
  - `src/features/chat/components/ChatInput/index.tsx` 仍存在局部消息别名（已改为统一来源，但命名可继续收敛）。
  - Phase D（provider -> service normalize）尚未完全落地，需继续在 `server/services/message-service.ts` 与 `server/projects/*-sessions.ts` 统一。
