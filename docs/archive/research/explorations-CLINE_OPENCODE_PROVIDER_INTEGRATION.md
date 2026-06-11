---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-03-06
archived_from: docs/explorations/CLINE_OPENCODE_PROVIDER_INTEGRATION.md
---

# Cline CLI / OpenCode Provider 集成调研（DDD 后复核版）

更新时间：2026-03-06  
状态：设计完成，暂不实现  
调研范围：

- 当前仓库（DDD/contract-first 重构后）
- OpenCode CLI 现状（本机 `opencode` 1.2.19 实测）
- 旧文档（2026-02-12）有效性复核

---

## 0. 结论摘要（先看这个）

旧文档**部分失效、部分依然有效**。

### 0.1 仍然有效的判断

1. 新增 provider 仍需接入运行时（spawn/SDK）并在 `ws-chat-handler` 加分支。
2. OpenCode 的 `run --format json` 仍是最低成本的 MVP 入口。
3. OpenCode 在 `run` 路径下遇到权限请求会 auto-reject，不适合首版做人审 Allow/Deny。

### 0.2 已失效/需修正的判断

1. “前端主要按 `claude-* / cursor-* / codex-*` 路由”已失效。  
   当前前端 WebSocket 入站已切到统一契约 `WsEvent`。
2. 新 provider 的主要阻塞已从“前端消息处理器”变为“shared provider 枚举和 schema 尚写死三项”。
3. 运行时不应再新增 provider-specific 出站事件，应该直接落到 contract event。

### 0.3 现在是否可做 Opencode provider

可以。  
推荐方案：**先做 OpenCode（run/json）MVP，定位为受限执行模式**，按 contract-first 接入，不先做 ACP。

---

## 1. 重构后架构现状（与旧文档差异）

### 1.1 WebSocket 已 contract-first

关键事实：

- 前端入站在边界使用 `safeParseWsEvent` 解析并只消费 `WsEvent`：`src/utils/websocket.ts`
- 前端核心消息处理走 `handleWsEvent`：`src/handlers/messageHandlers/contractEventHandler.ts`
- 服务端 `WebSocketWriter` 会把旧 provider 事件适配成 contract：`server/index/ws-connection-manager.ts`
- provider 适配层：`server/ws/adapters/index.ts`

影响：

- 新 provider 首选直接发 `WsEvent`，避免继续扩散 `*-response` 旧格式。

### 1.2 运行时入口仍是分支分发

`server/index/ws-chat-handler.ts` 仍按 command type 分发（claude/cursor/codex），新增 provider 依然需要加分支。

### 1.3 provider 枚举仍广泛写死

以下位置目前只允许 `claude|cursor|codex`：

- `shared/models/ws/events.ts`
- `shared/models/core/session.ts`
- `shared/models/core/settings.ts`
- `shared/modelConstants.ts`
- 多处 server/src 的 provider normalize 与 union 类型

这也是新 provider 接入的第一道门槛。

---

## 2. OpenCode 现状复核（本机实测）

本机命令验证：

- `opencode --version` => `1.2.19`
- `opencode run "..." --format json` 会输出 JSONL 事件，包含 `sessionID`
- `opencode run --help` 支持 `--session` / `--continue` / `--model` / `--dir`
- `opencode session list --format json` 可列会话
- `opencode export <sessionID>` 可导出完整消息和 parts

### 2.1 JSONL 事件特征

常见事件（实测出现）：

- `step_start`
- `text`
- `tool_use`（`part.type=tool`, `callID`, `tool`, `state`）
- `step_finish`

### 2.2 权限行为

写文件测试触发：

- stderr 输出：`permission requested ...; auto-rejecting`
- 对应 tool 结果进入 error（拒绝执行）

结论：

- `run` 路径适合做受限模式 MVP。
- 不适合首版做人审交互权限闭环。

---

## 3. 旧文档有效性判定（逐条）

### 3.1 “新增 provider 要改 ws-chat-handler”

结论：仍有效。

### 3.2 “前端可通过映射 `claude-response` 降低改动”

结论：已过时。

应改为：

- 直接产出 `WsEvent`，前端无需 provider-specific handler。

### 3.3 “Provider 抽象层可复用”

结论：部分有效。

说明：

- `server/providers/base-provider.ts` 与 factory 在会话/消息 API 层可复用。
- 但实时 chat 主链路当前主要仍在 ws handler + runtime wrapper，并非仅靠 provider 抽象层自动接入。

### 3.4 “OpenCode 历史可通过 list/export 接入”

结论：仍有效，且可行性高。

---

## 4. 完整实现方案（暂不实施，作为设计基线）

本方案目标：

- 新增 provider：`opencode`
- 支持：实时对话、abort、status、active session 可见
- 与现有 app-session 映射兼容
- 不引入 provider-specific 前端路由

### 4.1 Phase A：契约与类型层先扩容（必须先做）

#### A1. shared contract 扩 provider 枚举

修改点：

- `shared/models/ws/events.ts`
- `shared/models/core/session.ts`
- `shared/models/core/settings.ts`
- `shared/modelConstants.ts`（`ModelSystem`）

统一新增 `opencode`。

#### A2. WS command 扩展

在 `shared/models/ws/commands.ts` 新增：

- `WsOpencodeCommandSchema`
- `type: 'opencode-command'`
- options 至少包含：`cwd|projectPath|sessionId|appSessionId|clientMessageId|model?`

#### A3. server/src 侧 provider normalize 扩展

涉及：

- `server/services/app-session-service.ts`
- `server/services/session-service.ts`
- `server/adapters/session-list-item.ts`
- 以及所有 `normalizeProvider/isModelSystem` 类函数

### 4.2 Phase B：运行时接入（OpenCode CLI Wrapper）

新增文件建议：`server/opencode-cli.ts`

职责：

1. 进程管理

- `spawn('opencode', ['run', ..., '--format', 'json'])`
- `cwd` 使用项目路径
- 维护 `activeOpencodeProcesses: Map<providerSessionId, ChildProcess>`

2. JSONL 解析

- stdout 按行切分
- 非 JSON 行忽略或 debug 记录
- stderr 作为诊断日志（不直接透传给 UI）

3. 事件映射（OpenCode -> WsEvent）

- 首次拿到 `sessionID`：发送 `session.created`
- `step_start`：发送 `session.status` (`isProcessing=true`)
- `text`：发送 `chat.message`（`role='assistant'`）
- `tool_use`：
  - 发送 `chat.tool_call`（从 `callID/tool/input` 构造）
  - 发送 `chat.tool_result`（从 `state.output/error/status` 构造）
- `step_finish`：
  - 发送 `session.status` (`isProcessing=false`)
  - 可选发送 `token.budget`（若可稳定提取 tokens）
- 进程异常/退出：发送 `error` + `session.status(false)`

4. 运行控制 API

- `runOpencode(...)`
- `abortOpencodeSession(sessionId)`
- `isOpencodeSessionActive(sessionId)`
- `getActiveOpencodeSessions()`

### 4.3 Phase C：ws-chat-handler 接线

修改：`server/index/ws-chat-handler.ts`

新增：

1. `case 'opencode-command'`

- 复用 app-session 逻辑：
  - `ensureAppSession`
  - `recordUserMessage`
  - app/provider session 绑定

2. `abort-session` 分支支持 `provider=opencode`

3. `check-session-status` 支持 `provider=opencode`

4. `get-active-sessions` 合并 opencode 活跃会话

额外建议：

- 对 `abort/check` 增加 appSessionId -> providerSessionId 解析，避免 ID 混用导致状态误判。

### 4.4 Phase D：前端最小接入

#### D1. Provider 选择与状态

- `src/features/chat/components/ProviderSelector.tsx` 增加 `opencode`
- `src/hooks/useProviderState.ts` 的 `isModelSystem` 扩 opencode
- localStorage 键可新增 `opencode-model`（可选）

#### D2. 发送命令

- `src/features/chat/components/ChatInput/useMessageSubmit.ts`
  - provider union 加 `opencode`
  - 新增 `sendMessage({ type: 'opencode-command', ... })`

#### D3. 消息渲染

- 不新增 provider-specific handler。
- 继续复用 `WsEvent` 路由即可。

### 4.5 Phase E：历史会话接入（可选）

可选两种路径：

1. 快速路径

- 新增 REST：
  - `GET /api/opencode/sessions?projectPath=...`
  - `GET /api/opencode/sessions/:id/messages`
- 数据源分别调用 `opencode session list --format json` 与 `opencode export`

2. 统一路径（推荐长期）

- 接入 `project discovery -> sessionService -> messageService` 现有聚合链路
- 让 `ProjectListItem.sessions` 原生包含 opencode 会话

### 4.6 Phase F：权限体验策略

首版策略：

- 采用 OpenCode `run` 默认 auto-reject 行为
- 产品文案标注为“受限执行模式”

后续增强（不作为首发前置）：

- 评估 OpenCode ACP 是否满足 streaming/tool report/persistence 要求
- 若不满足，考虑 upstream 协作而非本仓库 fork 改造

---

## 5. 里程碑与验收标准

### M1：命令可发、消息可看

- `opencode-command` 可发送
- 能收到 `chat.message` 与 `session.status`
- `npm run check` 通过

### M2：会话生命周期完整

- `session.created` 稳定
- abort 生效
- active sessions 包含 opencode

### M3：app-session 映射可靠

- 新会话可绑定 providerSessionId
- 刷新后可继续会话（通过 `sessionStorage providerSessionId:*` + 后端绑定）

### M4（可选）：历史接入

- 可查看历史 sessions
- 可加载历史 messages

---

## 6. 风险与对应策略

1. provider 枚举写死范围大，易漏改。

- 策略：先做类型层全局编译修复，再接 runtime。

2. OpenCode JSONL 事件形状未来可能变化。

- 策略：引入样本回放测试（golden fixtures）覆盖 text/tool/error/finish。

3. 权限 auto-reject 导致“看起来像失败”。

- 策略：UI/文档明确“受限模式”，避免误解为 bug。

4. appSessionId 与 providerSessionId 映射在 abort/check 路径可能不一致。

- 策略：在 ws-chat-handler 统一做映射转换。

---

## 7. 粗略工期（仅供排期）

- Phase A（shared+类型扩展）：0.5–1.5 人日
- Phase B/C（runtime + ws 接线）：1.5–3 人日
- Phase D（前端最小接入）：1–2 人日
- Phase E（历史接入）：2–5 人日

MVP（不含历史）：约 3–6 人日。

---

## 8. 本轮决定（2026-03-06）

1. 旧文档保留，但以本复核版为准。
2. 方案已确认可行，当前仅沉淀设计，不立即实现。
3. 实施优先级建议：OpenCode MVP（run/json）> 历史接入 > ACP 权限增强。
