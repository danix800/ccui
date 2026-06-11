---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/explorations/codex-msg-structure.md
---

# OpenAI Codex CLI 会话消息结构分析

> 基于对实际 SQLite 数据库、JSONL 文件及辅助配置的逆向分析。

## 1. 存储架构概览

Codex CLI 采用 **SQLite + JSONL** 双层存储，SQLite 存元数据，JSONL 存完整对话事件流。

### 文件布局

```
~/.codex/
├── state_5.sqlite                          # 元数据数据库（线程、日志、任务等）
├── config.toml                             # 用户配置（模型、代理、API Key）
├── .codex-global-state.json                # 全局 UI 状态（Electron 持久化）
├── auth.json                               # 认证凭据
├── AGENTS.md                               # 全局 Agent 指令（可为空）
├── rules/default.rules                     # 预审批命令规则
├── memories/                               # 记忆文件（可为空）
├── skills/.system/                         # 内置技能（skill-creator, skill-installer）
├── shell_snapshots/                        # Shell 快照（可为空）
├── sessions/                               # 活跃会话 JSONL
│   └── YYYY/MM/DD/
│       └── rollout-<timestamp>-<uuid>.jsonl
├── archived_sessions/                      # 归档会话 JSONL（扁平目录）
│   └── rollout-<timestamp>-<uuid>.jsonl
└── vendor_imports/skills/                  # 外部技能导入
```

### JSONL 格式

每行一个 JSON 对象，按时间顺序追加写入（append-only）。**纯顺序存储，无树结构，无 parentUuid 链**。

每行固定 3 个顶层字段：

```json
{"timestamp": "2026-02-14T02:35:54.405Z", "type": "...", "payload": {...}}
```

---

## 2. JSONL 事件类型 (type)

全部 JSONL 文件中仅存在 **4 种**顶层事件类型（加 1 种仅在 SDK 版本出现的 `ghost_snapshot`）：

| type             | 说明                                                  | 占比      |
| ---------------- | ----------------------------------------------------- | --------- |
| `response_item`  | API 级别的消息/工具调用/推理                          | ~41%      |
| `event_msg`      | UI/生命周期事件（token 计数、推理摘要、任务生命周期） | ~41%      |
| `turn_context`   | 轮次上下文快照（每次 API 调用前都重发）               | ~18%      |
| `session_meta`   | 会话元数据（仅出现一次，在文件首行）                  | 1 次/文件 |
| `ghost_snapshot` | Git 状态快照（仅 SDK v0.75 版本）                     | 罕见      |

### 2.1 `session_meta` — 会话元数据

**始终是 JSONL 文件的第一行**，每文件仅一条。

```jsonc
{
  "timestamp": "2026-02-14T02:35:54.405Z",
  "type": "session_meta",
  "payload": {
    "id": "019c5a01-34a5-75f2-a5eb-8dd222b387a9", // UUID v7
    "timestamp": "2026-02-14T02:35:54.405Z",
    "cwd": "/Users/dingfei/Sources/claude-code",
    "originator": "Codex Desktop", // 或 "codex_sdk_ts"
    "cli_version": "0.100.0-alpha.10",
    "source": "vscode", // "vscode" | "exec"
    "model_provider": "openai",
    "base_instructions": {
      // v0.99+
      "text": "You are GPT-5.2 running in the Codex CLI...",
    },
    // v0.75 使用 "instructions" 而非 "base_instructions"
    "git": {
      "commit_hash": "abc123...",
      "branch": "main",
      "repository_url": "https://github.com/...",
    },
  },
}
```

**`source` 值**：

- `"vscode"` — VS Code 扩展启动
- `"exec"` — CLI 终端 / SDK 子进程

**`originator` 值**：

- `"Codex Desktop"` — VS Code 桌面应用
- `"codex_sdk_ts"` — SDK 编程调用（AI Master 子 agent）

### 2.2 `response_item` — API 消息和工具调用

OpenAI Responses API 的原始数据项。通过 `payload.type` 进一步区分：

| payload.type              | 说明                                      | 占比 |
| ------------------------- | ----------------------------------------- | ---- |
| `function_call`           | 标准工具调用（exec_command, update_plan） | ~33% |
| `function_call_output`    | 标准工具调用结果                          | ~33% |
| `reasoning`               | 推理过程（含加密内容）                    | ~28% |
| `message`                 | 消息（user/developer/assistant）          | ~7%  |
| `custom_tool_call`        | 自定义工具调用（apply_patch）             | <1%  |
| `custom_tool_call_output` | 自定义工具调用结果                        | <1%  |

#### 2.2.1 `message` — 消息

```jsonc
{
  "type": "response_item",
  "payload": {
    "type": "message",
    "role": "developer", // "developer" | "user" | "assistant"
    "content": [
      { "type": "input_text", "text": "..." }, // developer/user 用 input_text
      // { "type": "output_text", "text": "..." }  // assistant 用 output_text
      // { "type": "input_image", ... }             // 用户图片输入
    ],
    "id": null, // 始终为 null（不用于消息链接）
  },
}
```

**角色 (role)**：

| role        | 含义                                      | content 类型                |
| ----------- | ----------------------------------------- | --------------------------- |
| `developer` | 系统/开发者指令（权限、上下文、协作模式） | `input_text`                |
| `user`      | 用户输入或环境上下文                      | `input_text`、`input_image` |
| `assistant` | AI 回复                                   | `output_text`               |

> **注意**：Codex 使用 OpenAI 的 `developer` 角色代替传统的 `system` 角色。

#### 2.2.2 `function_call` — 标准工具调用

```jsonc
{
  "type": "response_item",
  "payload": {
    "type": "function_call",
    "name": "exec_command", // 工具名称
    "arguments": "{\"cmd\":\"ls -la\",\"yield_time_ms\":20000}", // JSON 字符串
    "call_id": "call_14JQrTZE4YI6ICv4e0QIiENa", // 关联 ID
    "id": null,
  },
}
```

**已知工具名称**：

- `exec_command` / `shell_command`（v0.75 用后者） — 执行 Shell 命令
- `update_plan` — 更新任务计划
- `apply_patch` — 文件编辑（通过 `custom_tool_call`）

#### 2.2.3 `function_call_output` — 标准工具结果

```jsonc
{
  "type": "response_item",
  "payload": {
    "type": "function_call_output",
    "call_id": "call_14JQrTZE4YI6ICv4e0QIiENa", // 关联回 function_call
    "output": "Chunk ID: b646c5\nWall time: 0.6441 seconds...",
    "id": null,
  },
}
```

**工具调用与结果的关联**：通过 `call_id` 字符串匹配，无树状链接。

#### 2.2.4 `custom_tool_call` / `custom_tool_call_output` — 自定义工具

用于 `apply_patch`（文件编辑），与标准工具格式略有不同：

```jsonc
// 调用
{
  "type": "custom_tool_call",
  "status": "completed",
  "call_id": "call_VKbYHhNHUmKMmlEcZDC3aBPC",
  "name": "apply_patch",
  "input": "*** Begin Patch\n*** Add File: src/new.ts\n..."
}

// 结果
{
  "type": "custom_tool_call_output",
  "call_id": "call_VKbYHhNHUmKMmlEcZDC3aBPC",
  "output": "{\"output\":\"Success. Updated the following files:...\"}"
}
```

#### 2.2.5 `reasoning` — 推理过程

```jsonc
{
  "type": "response_item",
  "payload": {
    "type": "reasoning",
    "summary": [
      {
        "type": "summary_text",
        "text": "**Planning to locate env vars**\n\nI'm aiming to find...",
      },
    ],
    "content": null, // 始终为 null
    "encrypted_content": "gAAAAABpj9_DjGx7Fei5FaY...", // Base64 加密的实际推理
    "id": null,
  },
}
```

- `summary` — 用户可见的推理摘要（可以为空数组）
- `encrypted_content` — 加密的完整推理链（OpenAI 服务端加解密）
- `content` — 始终为 null

### 2.3 `event_msg` — 生命周期和 UI 事件

通过 `payload.type` 区分子类型：

| payload.type      | 说明                                     | 占比 |
| ----------------- | ---------------------------------------- | ---- |
| `token_count`     | Token 使用统计                           | ~75% |
| `agent_reasoning` | 推理文本（与 reasoning 的 summary 对应） | ~19% |
| `user_message`    | 原始用户输入                             | ~2%  |
| `task_started`    | 轮次开始（v0.100+）                      | ~1%  |
| `agent_message`   | AI 最终回复文本                          | ~1%  |
| `task_complete`   | 轮次结束（v0.100+）                      | ~1%  |
| `turn_aborted`    | 轮次中断                                 | 罕见 |

#### `token_count` — Token 使用统计

每次 API 调用后追加一条。

```jsonc
{
  "type": "event_msg",
  "payload": {
    "type": "token_count",
    "info": {
      "total_token_usage": {
        "input_tokens": 3121250,
        "cached_input_tokens": 2846208,
        "output_tokens": 25102,
        "reasoning_output_tokens": 13389,
        "total_tokens": 3146352
      },
      "last_token_usage": {
        "input_tokens": 134397,
        "cached_input_tokens": 133888,
        "output_tokens": 466,
        "reasoning_output_tokens": 161,
        "total_tokens": 134863
      },
      "model_context_window": 258400
    },
    "rate_limits": { "limit_id": "codex", ... }
  }
}
```

#### `task_started` / `task_complete` — 轮次生命周期（v0.100+）

```jsonc
// 轮次开始
{
  "type": "task_started",
  "turn_id": "019c5f11-...",
  "model_context_window": 258400,
  "collaboration_mode_kind": "default"
}

// 轮次结束
{
  "type": "task_complete",
  "turn_id": "019c5f11-...",
  "last_agent_message": "AI 的最终回复文本"
}
```

#### `turn_aborted` — 轮次中断

```jsonc
{
  "type": "turn_aborted",
  "turn_id": "019c5f11-...",
  "reason": "interrupted",
}
```

#### `user_message` — 原始用户输入

```jsonc
{
  "type": "user_message",
  "message": "帮我分析一下这个文件",
  "images": [],
  "local_images": [],
  "text_elements": [],
}
```

#### `agent_reasoning` / `agent_message` — AI 可见输出

```jsonc
// 推理摘要（与 reasoning.summary 对应，纯文本）
{ "type": "agent_reasoning", "content": "**Analyzing file structure**\n\n..." }

// 最终回复（与 assistant message 的 output_text 对应）
{ "type": "agent_message", "content": "这个文件是..." }
```

### 2.4 `turn_context` — 轮次上下文快照

**每次 API 调用前都会追加一条**，包含完整的配置快照。一个轮次中可能出现多条（每次工具调用后会重新发一次）。

```jsonc
{
  "type": "turn_context",
  "payload": {
    "turn_id": "019c5a01-d81a-7631-b84c-24f21afc8996", // v0.100+
    "cwd": "/Users/dingfei/Sources/project",
    "approval_policy": "on-request", // "on-request" | "never"
    "sandbox_policy": {
      "type": "workspace-write", // 或 "danger-full-access"
      "writable_roots": ["/Users/dingfei/Sources/project"],
      "network_access": false,
      "exclude_tmpdir_env_var": false,
      "exclude_slash_tmp": false,
    },
    "model": "gpt-5.2-codex",
    "personality": "pragmatic",
    "collaboration_mode": {
      "mode": "default",
      "settings": {
        "model": "gpt-5.2-codex",
        "reasoning_effort": "high",
        "developer_instructions": "...",
      },
    },
    "effort": "high",
    "summary": "auto",
    "user_instructions": "...",
    "developer_instructions": "...",
    "truncation_policy": { "mode": "tokens", "limit": 10000 },
  },
}
```

### 2.5 `ghost_snapshot` — Git 快照（仅 SDK v0.75）

仅在 SDK 调用（`originator: "codex_sdk_ts"`）的会话中出现。记录会话开始时的 Git 状态，用于回滚文件变更。

```jsonc
{
  "type": "ghost_snapshot",
  "payload": {
    "ghost_commit": {
      "id": "42d14b58...",
      "parent": "47b7ea64...",
      "preexisting_untracked_files": [],
      "preexisting_untracked_dirs": [],
    },
  },
}
```

---

## 3. 会话生命周期

### 3.1 会话事件序列（v0.100+）

```
[1]  session_meta                          ← 会话开始，仅一次
[2]  response_item (developer)             ← 权限指令
[3]  response_item (developer)             ← 应用上下文
[4]  response_item (user)                  ← AGENTS.md / 技能指令
[5]  response_item (user)                  ← 环境上下文
[6]  response_item (developer)             ← 权限（重复注入）
[7]  response_item (developer)             ← 协作模式
─── 第一轮 ───────────────────────────────────
[8]  event_msg (task_started)              ← 轮次开始，含 turn_id
[9]  response_item (user)                  ← 用户消息
[10] event_msg (user_message)              ← 原始用户文本
[11] turn_context                          ← 上下文快照
[12] event_msg (token_count)               ← Token 统计
[13] event_msg (agent_reasoning)           ← 推理摘要文本
[14] response_item (reasoning)             ← 推理（含加密内容）
[15] response_item (function_call)         ← 工具调用
[16] event_msg (token_count)               ← Token 统计
[17] response_item (function_call_output)  ← 工具结果
[18] turn_context                          ← 上下文快照（每次工具调用后重发）
     ... 重复 [12]-[18] 直到任务完成 ...
[N]  event_msg (agent_reasoning)           ← 最终推理
[N+1] response_item (reasoning)            ← 最终推理块
[N+2] event_msg (agent_message)            ← AI 最终回复文本
[N+3] response_item (assistant)            ← 结构化回复
[N+4] event_msg (token_count)              ← 最终 Token 统计
[N+5] event_msg (task_complete)            ← 轮次结束，含 turn_id
─── 轮次间隙（多轮时） ──────────────────────
[M]  response_item (developer) × 3-7       ← 重新注入系统上下文
─── 第二轮 ───────────────────────────────────
[M+1] event_msg (task_started)             ← 新轮次开始
     ... 重复上述模式 ...
```

### 3.2 轮次间的上下文重注入

**关键特征**：在多轮会话中，每个 `task_complete` 和下一个 `task_started` 之间，系统会重新注入 3-7 条 developer/user 消息，包含：

- 权限指令 (`developer`)
- 应用上下文 (`developer`)
- 协作模式 (`developer`)
- AGENTS.md 技能指令 (`user`)
- 环境上下文 (`user`)

**与 Claude Code 的区别**：Claude Code 在 JSONL 中不重复注入系统上下文；Codex 每轮都完整重发。

### 3.3 版本间的差异

| 特性                      | v0.75.0 (SDK)   | v0.99.0             | v0.100.0            |
| ------------------------- | --------------- | ------------------- | ------------------- |
| session_meta 指令字段     | `instructions`  | `base_instructions` | `base_instructions` |
| 工具名称                  | `shell_command` | `exec_command`      | `exec_command`      |
| `task_started/complete`   | 无              | 无                  | 有                  |
| `turn_id` 在 turn_context | 无              | 无                  | 有                  |
| `agent_reasoning` 事件    | 无              | 无                  | 有                  |
| `ghost_snapshot`          | 有（SDK 特有）  | 未见                | 未见                |
| 协作模式                  | 未见            | 有                  | 有                  |

---

## 4. 工具调用模式

### 4.1 工具调用与结果的关联

通过 `call_id` 字符串匹配，格式为 `"call_<随机字母数字>"`。

```
response_item (function_call)        call_id="call_ABC123"
  ↓ （JSONL 顺序）
response_item (function_call_output)  call_id="call_ABC123"  ← 匹配
```

### 4.2 标准工具 vs 自定义工具

| 分类       | 类型                                           | 工具名称                      | 用途                 |
| ---------- | ---------------------------------------------- | ----------------------------- | -------------------- |
| 标准工具   | `function_call` / `function_call_output`       | `exec_command`, `update_plan` | Shell 执行、计划管理 |
| 自定义工具 | `custom_tool_call` / `custom_tool_call_output` | `apply_patch`                 | 文件编辑             |

**自定义工具的区别**：多了 `status` 字段（值为 `"completed"`），`input` 代替 `arguments`（且不是 JSON 字符串，而是原始文本）。

### 4.3 工具调用循环模式

典型的工具使用循环：

```
reasoning            ← AI 思考
function_call        ← 发起工具调用
token_count          ← API 统计
function_call_output ← 工具结果
turn_context         ← 重新发送上下文
token_count          ← API 统计
reasoning            ← AI 继续思考
... （重复直到完成）
```

### 4.4 并行工具调用

从分析的数据来看，工具调用是**串行的** — 每次只发一个 `function_call`，等待 `function_call_output` 后才发下一个。未观察到同一轮中多个并行 `function_call` 的情况。

---

## 5. 消息链接机制

### 5.1 无树结构

**Codex 的 JSONL 是纯顺序的**：

- 所有 `response_item` 的 `id` 字段始终为 `null`
- 没有 `parentUuid`、`parentId`、`replyTo` 等引用字段
- 没有 rewind 分叉或 compact 压缩
- 消息顺序完全由 JSONL 行号决定

### 5.2 轮次 (Turn) 边界

轮次通过 `turn_id`（UUID）标识，出现在：

- `event_msg/task_started` — 轮次开始
- `turn_context` — 上下文快照
- `event_msg/task_complete` 或 `event_msg/turn_aborted` — 轮次结束

### 5.3 与 Claude Code 的关键区别

| 特性         | Claude Code                                     | Codex                             |
| ------------ | ----------------------------------------------- | --------------------------------- |
| 消息链接     | `uuid` + `parentUuid` 树结构                    | 纯顺序，无链接                    |
| 分叉支持     | Rewind 分叉、Compact 分叉、并行工具分叉         | 无分叉                            |
| Compact/压缩 | `compact_boundary` 事件 + 摘要注入              | 无                                |
| Rewind/回退  | `file-history-snapshot` + 分叉                  | 无                                |
| 工具调用关联 | `tool_use_id` 在 `tool_result` content block 中 | `call_id` 在独立 response_item 中 |
| 子 Agent     | 独立 JSONL 文件 + 主文件中的引用                | 独立 JSONL 文件，无主文件引用     |

---

## 6. SQLite 数据库结构

数据库路径：`~/.codex/state_5.sqlite`

### 6.1 核心表

#### `threads` — 会话线程

| 列名                 | 类型    | 说明                        |
| -------------------- | ------- | --------------------------- |
| `id`                 | TEXT PK | UUID                        |
| `rollout_path`       | TEXT    | JSONL 文件路径              |
| `created_at`         | INT     | 创建时间（epoch）           |
| `updated_at`         | INT     | 更新时间（epoch）           |
| `source`             | TEXT    | `"vscode"` \| `"exec"`      |
| `model_provider`     | TEXT    | `"openai"`                  |
| `cwd`                | TEXT    | 工作目录                    |
| `title`              | TEXT    | 会话标题                    |
| `sandbox_policy`     | TEXT    | JSON 格式的沙箱策略         |
| `approval_mode`      | TEXT    | `"never"` \| `"on-request"` |
| `tokens_used`        | INT     | 使用的 Token 数             |
| `has_user_event`     | INT     | 是否有用户事件              |
| `archived`           | INT     | 0=活跃, 1=归档              |
| `archived_at`        | INT     | 归档时间（epoch）           |
| `git_sha`            | TEXT    | Git 提交哈希                |
| `git_branch`         | TEXT    | Git 分支名                  |
| `git_origin_url`     | TEXT    | Git 远程 URL                |
| `cli_version`        | TEXT    | CLI 版本号                  |
| `first_user_message` | TEXT    | 首条用户消息（用于搜索）    |
| `agent_nickname`     | TEXT    | Agent 昵称                  |
| `agent_role`         | TEXT    | Agent 角色                  |
| `memory_mode`        | TEXT    | `"enabled"`                 |

**`rollout_path`** 指向 JSONL 文件。归档后路径从 `sessions/YYYY/MM/DD/` 变为 `archived_sessions/`。

#### `logs` — 运行日志

| 列名              | 类型    | 说明                                              |
| ----------------- | ------- | ------------------------------------------------- |
| `id`              | INT PK  | 自增 ID                                           |
| `ts`              | INT     | 时间戳（epoch）                                   |
| `ts_nanos`        | INT     | 纳秒精度                                          |
| `level`           | TEXT    | `TRACE` \| `DEBUG` \| `INFO` \| `WARN` \| `ERROR` |
| `target`          | TEXT    | Rust 模块路径（如 `codex_core::state_db`）        |
| `message`         | TEXT    | 日志内容                                          |
| `module_path`     | TEXT    | 模块路径                                          |
| `file`            | TEXT    | 源文件                                            |
| `line`            | INT     | 行号                                              |
| `thread_id`       | TEXT FK | 关联的线程 ID                                     |
| `process_uuid`    | TEXT    | 进程 UUID（格式 `pid:NNNNN:uuid`）                |
| `estimated_bytes` | INT     | 预估字节数                                        |

**日志级别分布**：TRACE 55%, DEBUG 26%, WARN 10%, INFO 8%, ERROR <1%

**主要日志来源**（Rust 模块）：

- `codex_core::state_db` — 状态数据库操作
- `codex_core::config_loader` — 配置加载
- `codex_app_server::codex_message_processor` — 消息处理
- `codex_api::sse::responses` — SSE 响应流
- `codex_core::shell_snapshot` — Shell 快照（ERROR 来源）

#### `thread_dynamic_tools` — 线程动态工具

| 列名           | 类型 | 说明                |
| -------------- | ---- | ------------------- |
| `thread_id`    | TEXT | 关联线程            |
| `position`     | INT  | 工具位置序号        |
| `name`         | TEXT | 工具名称            |
| `description`  | TEXT | 工具描述            |
| `input_schema` | TEXT | JSON 格式的输入模式 |

复合主键 `(thread_id, position)`。类似 MCP 的动态工具注册机制，但当前无数据。

#### `stage1_outputs` — 记忆/摘要管道

| 列名                                    | 类型       | 说明               |
| --------------------------------------- | ---------- | ------------------ |
| `thread_id`                             | TEXT PK FK | 关联线程           |
| `source_updated_at`                     | INT        | 源数据更新时间     |
| `raw_memory`                            | TEXT       | 原始记忆提取       |
| `rollout_summary`                       | TEXT       | 会话摘要           |
| `generated_at`                          | INT        | 生成时间           |
| `rollout_slug`                          | TEXT       | 会话标识 slug      |
| `usage_count`                           | INT        | 使用次数           |
| `last_usage`                            | INT        | 最后使用时间       |
| `selected_for_phase2`                   | INT        | 是否被选入第二阶段 |
| `selected_for_phase2_source_updated_at` | INT        | 第二阶段选择时间   |

**两阶段记忆管道**：

1. Phase 1：从会话 rollout 中提取 `raw_memory` 和 `rollout_summary`
2. Phase 2：从 Phase 1 输出中筛选进入更高层次的记忆

当前无数据，系统尚未产出记忆。

#### `agent_jobs` / `agent_job_items` — 批量 Agent 任务

`agent_jobs` — 批量任务定义：

| 列名                  | 类型    | 说明          |
| --------------------- | ------- | ------------- |
| `id`                  | TEXT PK | 任务 ID       |
| `name`                | TEXT    | 任务名称      |
| `status`              | TEXT    | 状态          |
| `instruction`         | TEXT    | 指令          |
| `output_schema_json`  | TEXT    | 输出模式      |
| `input_csv_path`      | TEXT    | 输入 CSV 路径 |
| `output_csv_path`     | TEXT    | 输出 CSV 路径 |
| `auto_export`         | INT     | 自动导出      |
| `max_runtime_seconds` | INT     | 最大运行时间  |

`agent_job_items` — 批量任务的单个项：

| 列名                 | 类型 | 说明          |
| -------------------- | ---- | ------------- |
| `job_id` + `item_id` | TEXT | 复合主键      |
| `row_index`          | INT  | CSV 行索引    |
| `row_json`           | TEXT | 行数据        |
| `status`             | TEXT | 状态          |
| `assigned_thread_id` | TEXT | 分配的线程 ID |
| `result_json`        | TEXT | 结果数据      |

**架构模式**：CSV 行级并行处理 — 每行分配一个独立线程（Map-Reduce 模式）。

#### `jobs` — 后台任务队列

通用后台任务队列，支持租约（lease）和重试机制。当前无数据。

#### `backfill_state` — 回填状态

单行表（PK 约束 id=1），记录历史会话到 SQLite 的回填迁移进度。当前状态 `complete`。

### 6.2 迁移历史（`_sqlx_migrations`）

18 次迁移，揭示功能演进：

1. threads → logs → 线程-日志关联 → 动态工具
2. CLI 版本追踪 → 记忆管道 → 首条消息搜索
3. 回填状态 → rollout slug → 进程 UUID
4. Agent 昵称/角色 → 批量任务 → 记忆使用统计 → Phase 2 选择

---

## 7. 辅助文件

### 7.1 `config.toml` — 用户配置

```toml
model = "gpt-5.2"
model_reasoning_effort = "medium"

[model_providers.custom_proxy]
name = "MuleRouter"
base_url = "https://example.com/v1"
env_key = "sk-..."
stream_max_retries = 10
```

支持自定义模型提供商代理。

### 7.2 `.codex-global-state.json` — UI 全局状态

Electron 持久化的 UI 状态：

```jsonc
{
  "prompt-history": ["用户历史提示词..."],        // 最近 ~20 条
  "terminal-open-by-key": {},                     // 终端打开状态
  "agent-mode": "auto",                          // Agent 模式
  "skip-full-access-confirm": true,              // 跳过完全访问确认
  "seen-model-upgrade-list": ["gpt-5.3-codex"],  // 已见的模型升级
  "electron-saved-workspace-roots": [...],        // 工作区路径
  "appearanceTheme": "system",                   // 主题
  "sidebar-width": 280                           // 侧边栏宽度
}
```

### 7.3 `rules/default.rules` — 预审批规则

```
prefix_rule(pattern=["git", "add"], decision="allow")
prefix_rule(pattern=["git", "commit"], decision="allow")
```

持久化的命令前缀审批规则。用户批准后自动添加。

### 7.4 技能系统 (`skills/`)

```
~/.codex/skills/.system/
├── skill-creator/
│   ├── SKILL.md           # 技能定义（frontmatter + 指令）
│   ├── agents/openai.yaml # UI 元数据（名称、描述、图标）
│   ├── scripts/           # 可执行脚本
│   ├── references/        # 参考文档
│   └── assets/            # 图标、模板
└── skill-installer/
    └── ... (同上结构)
```

`agents/openai.yaml` 格式：

```yaml
interface:
  display_name: 'Skill Creator'
  short_description: 'Create or update a skill'
  icon_small: './assets/skill-creator-small.svg'
  icon_large: './assets/skill-creator.png'
```

---

## 8. 特殊机制分析

### 8.1 无 Rewind / Compact 机制

Codex JSONL 中**不存在**任何 rewind、compact、压缩或回退事件。会话是纯追加的线性流，无法回退到历史节点。

**与 Claude Code 的对比**：

- Claude Code：97% 的会话包含 rewind 分叉，支持 `/compact` 手动压缩和自动压缩
- Codex：0% rewind，0% compact，纯线性

### 8.2 上下文截断策略

Codex 使用 `truncation_policy` 代替 compact：

```json
{ "mode": "tokens", "limit": 10000 }
```

这表明 Codex 在 API 层面通过截断旧消息来管理上下文窗口，而非在 JSONL 层面压缩。

### 8.3 子 Agent / Sidechain

- **无主文件内嵌**：子 agent 的对话不会出现在主 JSONL 中
- **独立 JSONL 文件**：SDK 启动的子 agent（`originator: "codex_sdk_ts"`）创建独立的 rollout 文件
- **`ghost_snapshot`**：SDK 子 agent 特有的 Git 状态快照，用于会话结束后回滚文件变更
- **与 Claude Code 的区别**：Claude Code 在主 JSONL 中保留 `Agent` 工具调用的痕迹（tool_use → progress → tool_result），Codex 无此机制

### 8.4 归档机制

- `threads` 表中 `archived` 字段标记归档状态（0→1）
- JSONL 文件从 `sessions/YYYY/MM/DD/` 移动到 `archived_sessions/`（扁平目录）
- `archived_at` 记录归档时间
- 归档不改变 JSONL 文件内容

### 8.5 shell_snapshots

Shell 快照目录当前为空。日志中有 `codex_core::shell_snapshot` 的 ERROR 记录（"Shell snapshot validation failed"），表明该功能存在但不稳定。可能用于在工具执行前后捕获 shell 环境状态。

---

## 9. 双轨事件流架构

Codex 的一个显著架构特征是**双轨事件流**：

### API 轨道 (`response_item`)

直接映射 OpenAI Responses API 的数据项：

- `message` (developer/user/assistant)
- `function_call` / `function_call_output`
- `custom_tool_call` / `custom_tool_call_output`
- `reasoning`

### UI/生命周期轨道 (`event_msg`)

客户端/CLI 层面的事件：

- `task_started` / `task_complete` / `turn_aborted` — 轮次生命周期
- `token_count` — Token 消耗统计
- `agent_reasoning` — 推理文本的纯文本版本
- `agent_message` — AI 回复的纯文本版本
- `user_message` — 用户输入的原始文本

**关键观察**：`agent_reasoning` 和 `agent_message` 是 `reasoning.summary` 和 `assistant.output_text` 的**纯文本镜像**，分别在两个轨道中各存一份。这种冗余设计可能是为了让 UI 层无需解析 API 格式即可显示内容。

---

## 10. 与 Claude Code 的完整对比

| 维度               | Claude Code                                                                                            | Codex                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| **存储格式**       | 纯 JSONL                                                                                               | SQLite（元数据）+ JSONL（事件）                               |
| **消息链接**       | `uuid` + `parentUuid` 树结构                                                                           | 纯顺序，无链接                                                |
| **事件类型数**     | 8 种（user, assistant, system, progress, queue-operation, last-prompt, result, file-history-snapshot） | 4 种（session_meta, response_item, event_msg, turn_context）  |
| **角色**           | user, assistant                                                                                        | developer, user, assistant                                    |
| **工具调用格式**   | Anthropic `tool_use` / `tool_result` content block                                                     | OpenAI `function_call` / `function_call_output` response item |
| **工具关联方式**   | `tool_use_id` 在 content block 中                                                                      | `call_id` 在独立 response_item 中                             |
| **推理可见性**     | 无推理块（思考过程不在 JSONL 中）                                                                      | `reasoning` 块含加密推理 + 公开摘要                           |
| **Rewind**         | 支持，97% 会话有分叉                                                                                   | 不支持                                                        |
| **Compact**        | 支持（手动 + 自动）                                                                                    | 不支持（使用 API 层截断代替）                                 |
| **子 Agent**       | 独立 JSONL + 主文件引用                                                                                | 独立 JSONL，无主文件引用                                      |
| **上下文管理**     | JSONL 层 compact 压缩                                                                                  | API 层 truncation_policy 截断                                 |
| **轮次边界**       | `queue-operation` + `last-prompt`                                                                      | `task_started` + `task_complete`                              |
| **Token 统计**     | `result` 事件（每轮一次）                                                                              | `token_count` 事件（每次 API 调用一次）                       |
| **文件编辑**       | `tool_use: Edit/Write` 在 content block 中                                                             | `custom_tool_call: apply_patch` 独立 response item            |
| **系统上下文注入** | 一次性注入                                                                                             | 每轮重新注入 3-7 条 developer 消息                            |
| **后台任务**       | `run_in_background` + `task-notification`                                                              | 未见                                                          |
| **自动继续**       | `"Continue from where you left off."` 模式                                                             | 未见                                                          |
| **Git 状态追踪**   | 无                                                                                                     | `ghost_snapshot`（SDK 版本）+ session_meta.git                |
| **批量任务**       | 无                                                                                                     | `agent_jobs` / `agent_job_items`（CSV 行级并行）              |
| **记忆系统**       | 外部 CLAUDE.md / memory 文件                                                                           | 两阶段记忆管道（`stage1_outputs`）                            |
| **日志系统**       | 无内置                                                                                                 | Rust 结构化日志（`logs` 表）                                  |

---

## 11. 已分析的会话

### rollout-2026-02-14T10-35-54 (419 行, 2.4M)

- **版本**：v0.100.0-alpha.10, source=vscode
- **事件分布**：response_item ~200, event_msg ~150, turn_context ~65
- **工具调用**：大量 exec_command，少量 apply_patch（custom_tool_call）
- **多轮次**：多个 task_started/task_complete 周期
- **推理**：包含加密推理块 + 公开摘要

### rollout-2026-02-12T19-07-17 (278 行, 964K)

- **版本**：v0.99.0-alpha.23, source=vscode
- **特征**：无 task_started/task_complete（老版本），无 agent_reasoning 事件
- **工具调用**：exec_command 为主

### rollout-2026-02-15T09-32-08 (483 行, 1.7M, 归档)

- **版本**：v0.100.0-alpha.10, source=vscode
- **最大归档会话**：重度工具使用（多次 exec_command 循环）
- **包含 custom_tool_call**：apply_patch 文件编辑

### rollout-2026-02-15T09-47-35 (393 行, 1.5M, 归档)

- **版本**：v0.100.0-alpha.10, source=vscode
- **多轮次会话**：多个 turn 边界

### rollout-2026-02-14T23-09-41 (101 行, 64K)

- **版本**：v0.75.0, source=exec
- **SDK 子 Agent**：originator="codex_sdk_ts"
- **特有事件**：`ghost_snapshot` Git 快照
- **工具名称差异**：使用 `shell_command` 而非 `exec_command`

### rollout-2026-02-14T23-15-40 (108 行, 392K, 归档)

- **版本**：v0.100.0-alpha.10, source=vscode
- **多轮次 + 中断**：包含 `turn_aborted` 事件
- **重复上下文注入**：清晰展示轮次间的 developer 消息重注入模式

### rollout-2026-02-12T19-04-14 (14 行, 44K, 归档)

- **版本**：v0.99.0-alpha.23
- **最小会话**：单轮"你好"，无工具调用
- **基线参考**：展示最简单的会话结构

---

_分析完成。_
