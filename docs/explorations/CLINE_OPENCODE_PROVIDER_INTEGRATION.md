# Cline CLI / OpenCode Provider 集成调研（可实施方案）

更新时间：2026-02-12  
调研范围：本机源码仓库 `~/Sources/cline`、`~/Sources/opencode`，以及当前项目后端 provider/WS 架构。

---

## 0. 背景与结论摘要

当前项目后端在“Provider 抽象层”已具备扩展点（`BaseProvider` + factory），但**真正的实时对话执行链路仍是硬编码分发**（WebSocket/Agent API 侧按 provider 分支调用不同实现）。因此引入新 provider 的工作量主要在：

1. 运行时（spawn/SDK/协议）接入 + WS 事件归一化；
2. 会话/历史（list/get messages）接入到现有 Sessions/Projects 体系（如需要）；
3. 权限/工具执行的安全模型对齐（是否支持“人审”）。

### 推荐结论（按性价比）

- **Cline：优先走 ACP（Agent Client Protocol）模式**，因为它天然支持通过协议向 client 发起 permission request 并等待回应；最适合对齐本项目现有的“Allow/Deny 权限弹窗”体验。
- **OpenCode：优先走 `opencode run --format json` 的 JSONL 事件流**实现运行时，历史用 `opencode session list --format json` + `opencode export <sessionID>`；交互式权限在 OpenCode 的 `run` 命令路径里默认会“自动拒绝 permission.asked”，更适合先做“只读/受限 agent”或走其 ACP 子系统（需要进一步评估其 ACP 实现是否具备与本项目 UI 对齐的权限交互能力）。

---

## 1. 本项目现有后端接入点（必须改的地方）

### 1.1 Provider 抽象层（可复用）

- Provider interface/抽象：`/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/server/providers/base-provider.ts`
- Provider factory/注册表：`/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/server/providers/index.ts`

### 1.2 实时对话运行时（当前是硬编码）

WebSocket chat 入口按 `type` 分发（claude/cursor/codex）：

- `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/server/index/ws-chat-handler.ts`

Agent API（HTTP SSE/非流式）也按 provider 分支调用：

- `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/server/routes/agent/agent-endpoint.ts`

结论：新增 provider（cline/opencode）必须至少新增：

- `ws-chat-handler.ts` 的新 `*-command` 消息类型分支；
- 对应运行时 wrapper（spawn/协议/SDK）；
- 前端发消息类型与 ProviderSelector 扩展（若要 UI 可选）。

---

## 2. Cline CLI 调研

仓库位置：`/Users/dingfei/Sources/cline`

### 2.1 CLI 可用模式

#### A) ACP 模式（推荐用于本项目集成）

- 入口：`cline --acp`（CLI 主入口在 `/Users/dingfei/Sources/cline/cli/src/index.ts`）
- ACP 模式入口：`/Users/dingfei/Sources/cline/cli/src/acp/index.ts`
- ACP agent wrapper：`/Users/dingfei/Sources/cline/cli/src/acp/AcpAgent.ts`

关键点：

- ACP 模式将 stdout 预留给 JSON-RPC/NDJSON 协议，日志重定向到 stderr（避免污染协议流）。
- permission 通过 ACP connection 的 `requestPermission()` 发给 client（`AcpAgent.ts` 中已 wiring）。

#### B) Plain text / JSON 输出模式（适合脚本化，但不如 ACP 完整）

- `cline task <prompt> --json`：输出 JSON lines（plain-text-task 会对消息进行 `process.stdout.write(JSON.stringify(message)+"\n")`）
  - 见 `--json` flag：`/Users/dingfei/Sources/cline/cli/src/index.ts`
  - 具体输出：`/Users/dingfei/Sources/cline/cli/src/utils/plain-text-task.ts`

注意：该模式更像“把内部消息 dump 出来”，但权限交互/会话协议能力不如 ACP 清晰。

### 2.2 会话/历史

- `cline history`：从 `StateManager` 的 `taskHistory` 读取并展示（Ink UI），见 `listHistory()`：
  - `/Users/dingfei/Sources/cline/cli/src/index.ts`

结论：若你想把 Cline 的“历史任务”纳入本项目的 Sessions 列表，需要：

- 明确 Cline taskId 与工作目录映射；
- 通过 Cline ACP 的 loadSession 能力（若可用）或直接读取其持久化状态目录（需要进一步确认其存储路径/结构是否稳定、是否适合依赖）。

---

## 3. OpenCode 调研

仓库位置：`/Users/dingfei/Sources/opencode`

### 3.1 CLI 运行时与事件流

OpenCode 的 `opencode` 命令实际会转发到平台二进制（node wrapper）：

- `/Users/dingfei/Sources/opencode/packages/opencode/bin/opencode`

#### A) `opencode run`（推荐：JSONL 事件流）

- 命令：`opencode run [message..] --format json [--session <id> | --continue]`
- 实现：`/Users/dingfei/Sources/opencode/packages/opencode/src/cli/cmd/run.ts`

关键点：

- `--format json` 时，会逐行输出 JSON（JSONL），形如：
  - `{ type, timestamp, sessionID, ...data }`
- 输出的事件类型包含（至少）：
  - `tool_use`（tool 完成时，输出 `part`）
  - `step_start` / `step_finish`
  - `text`（part.type === "text" 且 end）
  - `reasoning`（需 `--thinking`）
  - `error`
- `sessionID` 在 emit 时会带出，因此 **在本项目 WS 侧可以直接把 OpenCode sessionID 当作 sessionId**。

#### B) 权限与安全模型（集成风险点）

`run.ts` 中遇到 `permission.asked` 时会打印并自动 reject：

- `permission requested ...; auto-rejecting`
- 并调用 `sdk.permission.reply({ reply: "reject" })`

结论：如果希望本项目 UI“人审允许”OpenCode 的 tool 执行，`opencode run` 这条路径不适合直接做（除非你改 OpenCode 或切换到其 ACP 子系统）。

### 3.2 会话/历史能力

OpenCode 已暴露多条可脚本化命令：

- `opencode session list --format json`：列出 sessions
  - `/Users/dingfei/Sources/opencode/packages/opencode/src/cli/cmd/session.ts`
- `opencode export <sessionID>`：导出完整 session + messages/parts（JSON）
  - `/Users/dingfei/Sources/opencode/packages/opencode/src/cli/cmd/export.ts`
- `opencode import <file|url>`：可回灌（如果未来需要迁移/同步）
  - `/Users/dingfei/Sources/opencode/packages/opencode/src/cli/cmd/import.ts`

结论：将 OpenCode 历史接入本项目 Sessions UI 的成本相对可控（list + export 即可）。

### 3.3 OpenCode 的 ACP 子系统（备选）

OpenCode 也实现了 ACP server：

- 命令：`opencode acp [--cwd ...]`
- 实现：`/Users/dingfei/Sources/opencode/packages/opencode/src/cli/cmd/acp.ts`
- 说明：`/Users/dingfei/Sources/opencode/packages/opencode/src/acp/README.md`

README 明确指出当前限制：

- Streaming responses（未实现）
- Tool call reporting（不完整）
- Session persistence（load 恢复不完整）

结论：如果你追求“交互式权限/可控工具”，ACP 可能是方向，但需要额外验证其能力是否足够支撑 UI 体验（尤其 streaming + tool progress + permission loop）。

---

## 4. 可实施集成方案（按阶段）

下面方案默认目标：在本项目 UI 中新增 provider：`cline`、`opencode`，支持“实时对话 + abort + status”，并尽量复用现有消息渲染（当前前端主要按 `claude-*/cursor-*/codex-*` 前缀路由）。

### 4.1 Phase 1：Cline（ACP）最小可用集成（推荐先做）

目标：

- 能从 UI 发送消息、接收流式输出；
- 能弹 permission request 并 allow/deny；
- 能 abort；
- sessionId 可追踪（ACP newSession 返回）。

后端任务拆解：

1. 新增 `server/cline-acp.ts`（建议新文件）
   - spawn：`cline --acp`（cwd = projectPath）
   - 建立 ACP stdio NDJSON 通道
   - 实现 ACP client：至少 handle
     - initialize / newSession / prompt / cancel
     - requestPermission：转为本项目 WS `*-permission-request`
     - sessionUpdate：转为本项目 WS streaming 事件（建议映射到既有的 `claude-response` delta 结构，降低前端改动）
2. `server/index/ws-chat-handler.ts`
   - 新增消息类型 `cline-command`
   - 新增 `abort-session` 分支支持 provider=cline（复用现有 `session-aborted` 回包格式）
   - 新增 `check-session-status` 支持 provider=cline
3. 若需要 Agent API（HTTP）支持 cline：`server/routes/agent/agent-endpoint.ts` 增加 provider 分支

前端任务拆解：

1. Provider selector 支持 `cline`
2. `useMessageSubmit` 里增加 `cline-command` message type + options（cwd/projectPath/sessionId/resume 等）
3. permission UI：
   - 复用现有 `claude-permission-request/response` 机制，或新增 `cline-permission-request/response`
   - 后端做协议映射（allow/deny → ACP requestPermissionResponse）

风险点/验证点：

- ACP 的 sessionUpdate 到 UI 的映射规则需要明确（文本 chunk、工具调用、结束信号）。

### 4.2 Phase 1：OpenCode（`run --format json`）最小可用集成（建议先做“受限/只读”）

目标：

- UI 发送消息后，能看到 OpenCode 的 text/step/tool 事件流；
- 能 abort（尽量用 SIGTERM/kill 子进程）；
- sessionId 作为 OpenCode sessionID（来自 JSONL 事件）；
- 暂不做交互式 permission allow（因为 `permission.asked` 默认 auto-reject）。

后端任务拆解：

1. 新增 `server/opencode-cli.ts`
   - spawn：`opencode run --format json ...`
   - 逐行 parse JSONL，并映射为本项目 WS 事件
   - 维护 `activeOpencodeProcesses` map：用于 abort/status
2. `server/index/ws-chat-handler.ts`
   - 增加 `opencode-command` 分支
   - `abort-session` / `check-session-status` 增加 provider=opencode 分支

前端任务拆解：

1. Provider selector 支持 `opencode`
2. `useMessageSubmit` 增加 `opencode-command`
3. 消息渲染：
   - 推荐把 OpenCode 文本事件映射成 `claude-response`（与 Cursor 的做法一致），避免大改 messageHandlers

风险点/验证点：

- 新 session 的获取：`opencode run` 本身会创建 session，但 UI 需要稳定知道 sessionId
  - 建议实现时：**等第一条 JSONL 输出拿到 `sessionID` 后发送 `session-created`**，并把后续事件都挂在该 sessionId 下。

### 4.3 Phase 2：会话/历史接入（可选，按产品需要）

#### OpenCode 历史（推荐优先做，接口成熟）

- sessions list：`opencode session list --format json`
- messages：`opencode export <sessionID>`（完整 parts）

落地建议：

- 后端增加 REST API：`GET /api/opencode/sessions?projectPath=...`、`GET /api/opencode/sessions/:id/messages`
- 或统一进现有 `session-service/message-service`（需要把 provider 枚举、前端类型从 `'claude'|'cursor'|'codex'` 扩展）。

#### Cline 历史（需进一步确认存储/稳定性）

现有 CLI `cline history` 是 Ink UI 读 `StateManager` 的 `taskHistory`。如果要程序化：

- 方案 A：优先用 ACP 的 loadSession（如果可用且能恢复足够信息）
- 方案 B：直接读 Cline data dir（需要确认路径、结构、版本兼容风险）

### 4.4 Phase 3：权限/工具执行的统一体验（高成本项）

- Cline（ACP）：可做“人审允许”→ 完整对齐
- OpenCode（run）：默认 auto-reject permission.asked
  - 选项 1：接受 OpenCode 自身规则（配置一个“safe agent”禁用危险 tool）
  - 选项 2：切换 OpenCode ACP（但当前 README 指出 streaming/tool reporting/persistence 不完整，需要补齐或接受降级）
  - 选项 3：改 OpenCode（不建议作为集成前置）

---

## 5. 工期预估（粗略）

以“工程可交付”为准（含基础日志、错误处理、最小 UI）：

- Cline ACP MVP（跑对话/流式/权限弹窗/abort/status）：3–6 人日
- OpenCode run MVP（流式/abort/status，受限/只读）：2–4 人日
- OpenCode 历史（list + export 接入 UI）：4–8 人日
- Cline 历史（程序化列出/恢复）：4–10+ 人日（取决于 ACP loadSession/存储稳定性）
- “OpenCode 也做人审权限”对齐：不建议承诺；需二次调研其 ACP 能力或计划改 upstream

---

## 6. 未决问题（进入实施前需确认）

1. UI 侧 provider 是否允许出现更多枚举值（当前大量地方写死 `'claude'|'cursor'|'codex'`），是否接受一次性扩展为 string union + feature flag。
2. OpenCode 的“安全策略”目标是什么：只读/受限能否满足需求？是否必须支持写文件/跑命令？
3. 是否需要把 cline/opencode 的会话历史纳入现有 Projects/Sessions 侧栏，还是只做“当前会话运行时”即可。
