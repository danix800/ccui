---
kind: plan
status: done
owner: dingfei
created: 2026-03-06
updated: 2026-03-06
archived_from: docs/ddd/REFACTOR-AUDIT-2026-03-06.md
---

# Message 模型治理审计（2026-03-06）

日期：2026-03-06  
范围：`src/**`、`server/**`、`shared/**`  
对应入口：`docs/ddd/next.md`

---

## 1) 扫描基线（可复现）

执行命令：

```bash
rg -n "interface\s+ChatMessage|type\s+ChatMessage|interface\s+.*Message|type\s+.*Message" src server shared
rg -n "message\.content|toolResult|isToolUse|role:|type:" src server shared
npm run check
```

结果：

- `npm run check` 通过（typecheck/lint/format:check 全绿）。
- 命中大量历史 `Message` 相关定义；本轮优先按 `next.md` Step 2 指定目标收敛。
- 关键风险仍集中在：`src/types/messageHandlers.ts`、`src/utils/builtInCommands.ts`、`src/features/chat/components/ChatInput/useMessageSubmit.ts`、`server/index/api-routes.ts` 的 DTO 边界。

---

## 2) 本轮已执行的收敛项

### 2.1 前端 ChatMessage 入口收敛（Step 2）

- 新增统一前端消息类型：`src/types/ui-message.ts`
  - `AppChatMessage`（UI 运行态消息）
  - `AppChatMessageType`
- 清理局部重复定义并改为导入共享派生类型：
  - `src/types/messageHandlers.ts`：删除本地 `interface ChatMessage`，改用 `AppChatMessage`
  - `src/utils/builtInCommands.ts`：删除本地 `interface ChatMessage`，改用 `Pick<UiMessage, 'role' | 'content'>`
  - `src/features/chat/components/ChatInput/useMessageSubmit.ts`：删除本地 `interface ChatMessage`，改用 `AppChatMessage`

### 2.2 DTO -> UI 边界职责（Step 3）

- `src/features/chat/hooks/useMessageLoader.ts`
  - 保持 loader 仅做 fetch + schema 校验。
  - 去除 Claude/Codex 路径中的 `as never` 强转，直接返回 schema 通过后的 DTO。
- `src/utils/messageConverter.ts`
  - `RawMessage` 改为基于 `SessionMessageDto` 派生，减少前端自定义协议形状漂移。
  - tool result 文本提取仍集中在 `extractToolResultText`，组件层不解析裸 content parts。

### 2.3 API content block/契约出口加固（Step 4 + Phase A）

- `shared/models/api/messages.ts`
  - 显式导出 `ToolResultTextPartSchema`、`ToolResultContentPartSchema` 及对应类型。
  - 保持 `type` 必填、`text` 可选的 content part 约束。
- `server/index/api-routes.ts`
  - `/messages` 出口统一从 `toSessionMessageDto` 升级到 `toValidatedSessionMessageDto`。
  - 新增 `sendSessionMessagesResponse`，对整包响应执行 `SessionMessagesResponseDtoSchema.safeParse`。
  - schema 失败时记录结构化日志并返回安全兜底 `{ messages: [] }`，避免静默漂移。

### 2.4 契约测试补充（Step 5）

- 新增：`server/__tests__/message-contract.test.ts`
  - 覆盖场景：
    - `message.content` 为 `string`
    - `tool_result.content` 为结构化数组
    - 混合消息 + 分页响应
    - 缺失 `type` 的 content part 被拒绝

---

## 3) 剩余项与例外

- `src/features/chat/components/ChatInput/index.tsx` 仍有 `SubmitChatMessage` 局部类型（未在本轮 Step 2 指定文件列表内处理）。
- `server/services/message-service.ts`、`server/projects/*-sessions.ts` 仍保留 provider/service 局部消息模型（符合 `next.md` Phase D 的后续治理范围）。
- 仍需补充一次手工会话回归（真实历史会话含 tool_result 数组）验证 UI 无 `ZodError`。

---

## 4) 本轮结论

- 已完成 `next.md` 的关键前置：统一三处前端 `ChatMessage` 本地定义、加强 API DTO 出口 schema 校验、补充契约测试。
- 当前消息链路更接近“边界宽、内部严”：边界兼容结构化 content parts，内部通过 shared DTO + converter 单点收敛。
