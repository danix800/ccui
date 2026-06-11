---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/explorations/opencode-msg-structure.md
---

# OpenCode 会话消息结构分析

> 基于对 OpenCode SQLite 数据库（`~/.local/share/opencode/opencode.db`，约 1.3GB）和源码（`~/Sources/opencode/packages/opencode/src/`）的逆向分析。

## 1. 存储架构

### 与 Claude Code 的根本区别

| 特性     | Claude Code                                  | OpenCode                                         |
| -------- | -------------------------------------------- | ------------------------------------------------ |
| 存储格式 | JSONL 文件（每会话一个文件）                 | SQLite 数据库（全局单库）                        |
| 消息结构 | 扁平 JSON 行，消息体内嵌 content             | 消息（message）+ 部件（part）分离，两张表        |
| 链式模型 | `uuid` + `parentUuid` 形成消息链/树          | `parentID` 仅连接 assistant→user，**无链式结构** |
| 子 agent | 独立 JSONL 文件（`subagents/`）              | 独立 session（`parent_id` 指向父会话）           |
| 工具结果 | 嵌入 user 消息的 `tool_result` content block | 嵌入 part 的 `state.output` 字段                 |
| 文件快照 | 无（仅 `file-history-snapshot` 条目）        | Git bare repo（`snapshot/` 目录）                |
| 辅助存储 | `tool-results/` 目录缓存大输出               | `storage/` 目录存 JSON 导出                      |

### 文件布局

```
~/.local/share/opencode/
├── opencode.db                    # 主数据库（SQLite，WAL 模式）
├── opencode.db-shm                # WAL 共享内存
├── opencode.db-wal                # WAL 日志
├── auth.json                      # 认证信息
├── bin/                           # 二进制工具
├── log/                           # 日志文件（按日期命名）
│   └── 2026-03-17T104558.log      # 格式：YYYY-MM-DDTHHMMSS.log
├── snapshot/                      # Git bare repo（每项目一个）
│   └── <project-id>/              # 项目 ID = worktree 路径的 SHA1
│       ├── HEAD, config, index    # 标准 git 结构
│       ├── objects/               # git 对象
│       └── refs/                  # git 引用
├── storage/                       # JSON 导出/备份
│   ├── message/<session-id>/      # 消息 JSON 导出
│   ├── part/<message-id>/         # 部件 JSON 导出
│   ├── session/<project-id>/      # 会话 JSON 导出
│   ├── session_diff/<session-id>/ # 会话 diff 记录
│   ├── todo/<session-id>.json     # 待办事项导出
│   └── project/<project-id>.json  # 项目 JSON 导出
└── tool-output/                   # 工具输出缓存（当前为空）
```

### 配置文件

```
~/.config/opencode/
├── opencode.json          # 全局配置（模型、provider、权限等）
└── config.json            # 备用配置路径

<project-root>/.opencode/
├── opencode.jsonc         # 项目级配置
├── agent/                 # 自定义 agent 定义
├── command/               # 自定义命令
├── tool/                  # 自定义工具
├── themes/                # 主题
└── glossary/              # 术语表
```

---

## 2. 数据库 Schema

### 2.1 核心表

#### `project` — 项目

```sql
CREATE TABLE project (
  id           TEXT PRIMARY KEY,    -- worktree 路径的 SHA1 哈希
  worktree     TEXT NOT NULL,       -- 项目根目录路径
  vcs          TEXT,                -- 版本控制类型（"git" 或 null）
  name         TEXT,                -- 项目名称（通常为 null）
  icon_url     TEXT,
  icon_color   TEXT,
  time_created INTEGER NOT NULL,    -- 毫秒时间戳
  time_updated INTEGER NOT NULL,
  time_initialized INTEGER,
  sandboxes    TEXT NOT NULL,       -- JSON
  commands     TEXT                 -- 自定义命令 JSON
);
```

特殊项目 ID：`"global"` 用于全局/临时会话。

#### `session` — 会话

```sql
CREATE TABLE session (
  id                TEXT PRIMARY KEY,    -- 格式：ses_<hex><随机字符串>
  project_id        TEXT NOT NULL,       -- FK → project.id
  parent_id         TEXT,                -- 子 agent 会话指向父会话 ID
  slug              TEXT NOT NULL,       -- 人类可读别名（如 "eager-moon"）
  directory         TEXT NOT NULL,       -- 工作目录路径
  title             TEXT NOT NULL,       -- 会话标题（自动生成或 AI 总结）
  version           TEXT NOT NULL,       -- OpenCode 版本号
  share_url         TEXT,                -- 分享 URL
  summary_additions INTEGER,             -- 累计新增行数
  summary_deletions INTEGER,             -- 累计删除行数
  summary_files     INTEGER,             -- 累计修改文件数
  summary_diffs     TEXT,                -- diff 摘要 JSON
  revert            TEXT,                -- revert 相关（当前无使用）
  permission        TEXT,                -- 权限覆盖 JSON 数组
  time_created      INTEGER NOT NULL,
  time_updated      INTEGER NOT NULL,
  time_compacting   INTEGER,             -- compact 中的时间戳（当前无使用）
  time_archived     INTEGER,             -- 归档时间戳（当前无使用）
  workspace_id      TEXT                 -- 工作区 ID（当前无使用）
);
```

**`parent_id` 用途**：子 agent 会话（`task` 工具创建的子会话）通过 `parent_id` 指向发起它的父会话。子会话有独立的消息流，不与父会话共享消息。

**`permission` 字段**：JSON 数组，用于限制子 agent 的工具权限：

```json
[
  { "permission": "todowrite", "action": "deny", "pattern": "*" },
  { "permission": "todoread", "action": "deny", "pattern": "*" },
  { "permission": "task", "action": "deny", "pattern": "*" }
]
```

**`slug` 格式**：两个英文单词组合，如 `"eager-moon"`、`"nimble-wizard"`、`"gentle-island"`。

**`version` 值**：从 `1.1.31` 到 `1.2.24`，以及 `"local"`（本地开发版本）。

#### `message` — 消息

```sql
CREATE TABLE message (
  id           TEXT PRIMARY KEY,    -- 格式：msg_<hex><随机字符串>
  session_id   TEXT NOT NULL,       -- FK → session.id（CASCADE DELETE）
  time_created INTEGER NOT NULL,    -- 毫秒时间戳
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL        -- JSON（见下文）
);
```

#### `part` — 消息部件

```sql
CREATE TABLE part (
  id           TEXT PRIMARY KEY,    -- 格式：prt_<hex><随机字符串>
  message_id   TEXT NOT NULL,       -- FK → message.id（CASCADE DELETE）
  session_id   TEXT NOT NULL,       -- 冗余字段，方便查询
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT NOT NULL        -- JSON（见下文）
);
```

### 2.2 辅助表

#### `todo` — 待办事项

```sql
CREATE TABLE todo (
  session_id   TEXT NOT NULL,       -- FK → session.id
  content      TEXT NOT NULL,       -- 待办内容
  status       TEXT NOT NULL,       -- "pending" | "in_progress" | "completed"
  priority     TEXT NOT NULL,       -- "low" | "medium" | "high"
  position     INTEGER NOT NULL,    -- 排序位置
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  PRIMARY KEY (session_id, position)
);
```

#### `workspace` — 工作区

```sql
CREATE TABLE workspace (
  id         TEXT PRIMARY KEY,
  branch     TEXT,
  project_id TEXT NOT NULL,
  type       TEXT NOT NULL,
  name       TEXT,
  directory  TEXT,
  extra      TEXT
);
```

当前数据中无记录，可能是预留功能。

#### `permission` — 项目权限

每个项目一条权限记录，`data` 为 JSON。当前数据中无记录。

#### `session_share` — 会话分享

存储分享链接信息（`id`、`secret`、`url`）。当前数据中无记录。

#### `control_account` — 账户

存储 OAuth 认证信息（`email`、`url`、`access_token`、`refresh_token`）。

---

## 3. 消息结构 (message.data)

### 3.1 `user` — 用户消息

```jsonc
{
  "role": "user",
  "time": {
    "created": 1769150842486, // 毫秒时间戳
  },
  "summary": {
    "title": "OpenClaw会话加载排查", // AI 生成的用户意图摘要
    "diffs": [
      // 附带的文件 diff（用户消息触发时的上下文）
      {
        "file": "shared/models/core/message.ts",
        "before": "...",
        "after": "...", // 可能缺少 after（仅记录了 before）
      },
    ],
  },
  "agent": "build", // 当前 agent 模式
  "model": {
    // 指定使用的模型
    "providerID": "google",
    "modelID": "gemini-3-pro-preview",
  },
  // 可选字段：
  "system": "...", // 自定义系统提示词（来自项目配置）
  "tools": {
    // 工具可用性覆盖
    "todowrite": false,
    "todoread": false,
    "task": false,
  },
}
```

**关键特征**：

- 用户消息**没有 `parentID`**，是独立的"轮次起点"
- `summary.title` 是 AI 自动生成的意图标题（用于会话列表显示）
- `summary.diffs` 记录用户发送消息时的未提交文件变更
- `system` 仅在项目配置了自定义系统提示时出现
- `tools` 仅在子 agent 会话中出现，用于禁用特定工具

### 3.2 `assistant` — 助手消息

```jsonc
{
  "role": "assistant",
  "time": {
    "created": 1769170805823, // 开始时间
    "completed": 1769170863330, // 完成时间
  },
  "parentID": "msg_beaf69eed001...", // 指向触发此回复的 user 消息
  "modelID": "claude-opus-4-5-20251101",
  "providerID": "anthropic",
  "mode": "explore", // agent 模式
  "agent": "explore", // agent 类型
  "path": {
    "cwd": "/Users/.../opencode/packages/opencode", // 工作目录
    "root": "/Users/.../opencode", // 项目根目录
  },
  "cost": 0.15391725, // 本次调用费用（美元）
  "tokens": {
    "input": 0, // 注意：某些 provider 的 input 可能为 0
    "output": 3176,
    "reasoning": 0,
    "cache": {
      "read": 106147,
      "write": 3431,
    },
  },
  "finish": "stop", // 结束原因
}
```

**`finish` 值分布**（3836 条 assistant 消息）：

| 值               | 数量       | 含义                      |
| ---------------- | ---------- | ------------------------- |
| `tool-calls`     | 2341 (61%) | 需要执行工具调用          |
| `unknown`        | 1012 (26%) | 未知/中间步骤             |
| `stop`           | 328 (9%)   | 正常完成                  |
| `""` (空)        | 153 (4%)   | 无结果（可能是中断）      |
| `content-filter` | 2 (<1%)    | 内容过滤触发（仅 OpenAI） |

**`mode` 和 `agent` 值**：`build`、`explore`、`plan`、`general`（空字符串也可能出现）。

**`providerID` 值**：`anthropic`、`google`、`openai`、`cloudflare-ai-gateway`、`opencode`。

**`modelID` 值**：`claude-opus-4-5`、`claude-opus-4-6`、`claude-sonnet-4-5`、`claude-sonnet-4-6`、`claude-haiku-4-5`、`gemini-2.5-pro`、`gemini-3-pro-preview`、`gpt-5`、`gpt-5.2`、`gpt-5.3-codex`、`big-pickle` 等。

---

## 4. 消息链结构

### 4.1 扁平 Turn 模型（与 Claude Code 的根本区别）

**Claude Code** 使用 `uuid` + `parentUuid` 将所有消息串成一棵树，assistant 消息链式指向前一条消息。

**OpenCode** 使用完全不同的模型：

```
user (无 parentID)           ← 轮次起点
├── assistant (parentID → user)   ← 第 1 步
├── assistant (parentID → user)   ← 第 2 步（同样指向 user！）
├── assistant (parentID → user)   ← 第 3 步
├── ...
└── assistant (parentID → user)   ← 第 N 步
```

**核心特征**：

- **用户消息没有 parentID**，每条 user 消息是一个独立的"轮次"
- **所有 assistant 消息都直接指向触发它的 user 消息**，而非链式串联
- **100% 的 assistant→user 指向**：3836 条 assistant 消息全部指向 user 消息，无一指向另一条 assistant
- 同一个 user 消息可有 1~346 条 assistant 子消息（中位数约 5）
- 消息的**时序排列**通过 `time_created` 确定，而非链式引用

### 4.2 多步骤执行

一个 user 请求可能触发多个 assistant 消息。每个 assistant 消息代表一个"步骤"（step），其内部由 parts 组成：

```
user "修复这个 bug"
  ├── assistant step 1: [step-start, text("让我看看"), tool(read), step-finish(tool-calls)]
  ├── assistant step 2: [step-start, tool(bash), step-finish(tool-calls)]
  ├── assistant step 3: [step-start, tool(apply_patch), step-finish(tool-calls)]
  └── assistant step 4: [step-start, text("已修复"), step-finish(stop)]
```

### 4.3 与 Claude Code 链式结构的对比

| 特性     | Claude Code                            | OpenCode                                      |
| -------- | -------------------------------------- | --------------------------------------------- |
| 消息关系 | 树结构（`parentUuid` 链）              | 扁平星形（所有 assistant→同一 user）          |
| 分叉点   | 通过 parentUuid 形成树分叉             | 无消息级分叉（session 级处理）                |
| 工具结果 | 独立的 user 消息（`tool_result`）      | 嵌入 tool part 的 `state.output`              |
| 并行工具 | 形成树分叉（多个 tool_use 子节点）     | 扁平：多个 tool parts 在同一 assistant 消息内 |
| 轮次边界 | `queue-operation` + `last-prompt` 标记 | user 消息即轮次边界                           |
| 活跃路径 | 从最新叶节点回溯 parentUuid            | 所有消息都可见（无分叉）                      |

---

## 5. Part 类型完整枚举

### 统计分布

| 类型          | 数量      | 占比  | 说明                                   |
| ------------- | --------- | ----- | -------------------------------------- |
| `step-finish` | 3683      | 27.8% | 步骤结束标记                           |
| `tool`        | 3162      | 23.9% | 工具调用及结果                         |
| `step-start`  | 2746      | 20.7% | 步骤开始标记                           |
| `reasoning`   | 2261      | 17.1% | 推理过程（思考）                       |
| `text`        | 1025      | 7.7%  | 文本输出                               |
| `patch`       | 300       | 2.3%  | 文件变更补丁                           |
| `file`        | 72        | 0.5%  | 文件附件（图片等）                     |
| `compaction`  | 0\*       | -     | 压缩标记（源码定义，当前数据未触发）   |
| `subtask`     | 0\*       | -     | 子任务标记（源码定义，当前数据未触发） |
| `retry`       | 0\*       | -     | 重试标记（源码定义，当前数据未触发）   |
| **总计**      | **13249** |       | \*0 表示数据库中无记录但源码中有定义   |

### 5.1 `step-start` — 步骤开始

标记一个 LLM 推理步骤的开始。

```jsonc
{
  "type": "step-start",
  "snapshot": "6e0d9fcd94a8250339b6bb644dc3abfc33819529", // git commit hash
}
```

`snapshot` 是快照仓库中的 git commit hash，记录步骤开始时的文件系统状态。

### 5.2 `step-finish` — 步骤结束

标记一个 LLM 推理步骤的结束，包含费用和 token 统计。

```jsonc
{
  "type": "step-finish",
  "reason": "tool-calls", // 结束原因
  "snapshot": "eeb5534b...", // git commit hash
  "cost": 0.013576, // 本步骤费用（美元）
  "tokens": {
    "input": 0,
    "output": 192,
    "reasoning": 0,
    "cache": {
      "read": 133575,
      "write": 2596,
    },
  },
}
```

**`reason` 值分布**（与 message.data.finish 一一对应）：

| 值               | 数量 | 含义                         |
| ---------------- | ---- | ---------------------------- |
| `tool-calls`     | 2341 | 需要执行工具，然后继续下一步 |
| `unknown`        | 1012 | 未知/中间态                  |
| `stop`           | 328  | 正常完成（对话结束）         |
| `content-filter` | 2    | 内容被过滤                   |

### 5.3 `text` — 文本输出

AI 的文本回复内容。

```jsonc
{
  "type": "text",
  "text": "让我来帮你分析这个问题。",
  "time": {
    // 可选
    "start": 1769222625826,
    "end": 1769222625826,
  },
}
```

`time` 字段有时为空（尤其是早期版本）。

### 5.4 `reasoning` — 推理过程

模型的思考过程（thinking/reasoning）。

```jsonc
// Anthropic/Google 模型：明文推理
{
  "type": "reasoning",
  "text": "**Responding to User Input**\n\nI've identified the user's language as Chinese...",
  "time": {
    "start": 1770984371704,
    "end": 1770984371705
  }
}

// OpenAI 模型：加密推理
{
  "type": "reasoning",
  "text": "",                        // 文本为空
  "metadata": {
    "openai": {
      "itemId": "rs_0c902dccb789...",
      "reasoningEncryptedContent": "gAAAAABpqXc7GMpC_..."  // 加密内容
    }
  }
}

// Google 模型：签名推理
{
  "type": "reasoning",
  "text": "思考内容...",
  "metadata": {
    "google": {
      "thoughtSignature": "CiUBjz1rX+wF4R/..."   // Base64 签名
    }
  }
}
```

**metadata 分布**：

- 无 metadata（Anthropic 原生）：41 条
- OpenAI metadata（加密推理）：2220 条

### 5.5 `tool` — 工具调用

包含工具名称、输入、输出和执行状态。这是 OpenCode 与 Claude Code 最大的结构差异之一——Claude Code 将工具调用（`tool_use`）和结果（`tool_result`）分为两条独立消息，而 OpenCode 将二者合并在一个 part 中。

```jsonc
{
  "type": "tool",
  "callID": "toolu_01VTD7Yjneo5bq77QGdEhLr6", // 工具调用 ID
  "tool": "bash", // 工具名称
  "state": {
    "status": "completed", // 执行状态
    "input": {
      // 工具输入参数
      "command": "git status",
      "description": "查看 git 状态",
      "workdir": "/Users/.../project", // bash 专有
      "timeout": 150000, // bash 专有
    },
    "output": "On branch main\n...", // 工具输出文本
    "title": "git status", // 显示标题（可选）
    "metadata": {
      // 元数据（可选）
      "truncated": false, // 输出是否被截断
      "output": "...", // 额外输出（bash 专有）
      "diagnostics": "...", // 诊断信息（write/edit）
      "answers": [["用户回答"]], // question 工具专有
      "openai": { "itemId": "fc_..." }, // OpenAI 专有元数据
    },
    "error": "Error: ...", // 错误信息（error 状态时）
    "time": {
      // 执行时间
      "start": 1769222626412,
      "end": 1769222627529,
    },
    "attachments": [
      {
        // 附件（截图等）
        "id": "prt_...",
        "sessionID": "ses_...",
        "messageID": "msg_...",
        "type": "file",
        "mime": "image/png",
        "url": "data:image/png;base64,...", // base64 内联
      },
    ],
    "raw": "...", // 原始输入（pending 状态，apply_patch）
  },
  "metadata": {
    // part 级元数据（可选）
    "openai": { "itemId": "fc_..." }, // OpenAI 专有
  },
}
```

**工具状态 (`state.status`)**：

| 状态        | 含义                              |
| ----------- | --------------------------------- |
| `completed` | 执行成功                          |
| `error`     | 执行出错（有 `state.error` 字段） |
| `running`   | 正在执行（长时间运行的命令）      |
| `pending`   | 等待执行（仅见于 apply_patch）    |

**工具名称分布**（按使用频次）：

| 工具               | 成功 | 错误 | 运行中 | 等待 | 说明                          |
| ------------------ | ---- | ---- | ------ | ---- | ----------------------------- |
| `bash`             | 1333 | 38   | 4      | -    | Shell 命令执行                |
| `read`             | 843  | 28   | 1      | -    | 读取文件                      |
| `grep`             | 310  | 6    | -      | -    | 搜索文件内容                  |
| `apply_patch`      | 268  | 16   | 1      | 1    | 应用补丁（OpenAI Codex 风格） |
| `glob`             | 105  | 4    | -      | -    | 文件模式匹配                  |
| `todowrite`        | 52   | -    | -      | -    | 写入待办事项                  |
| `webfetch`         | 30   | 12   | -      | -    | 获取网页内容                  |
| `edit`             | 22   | 1    | -      | -    | 编辑文件                      |
| `write`            | 3    | -    | -      | -    | 写入文件                      |
| `playwright_*`     | 35   | -    | -      | -    | 浏览器自动化（MCP）           |
| `claude-code-ui_*` | 22   | -    | -      | -    | Claude Code UI MCP 工具       |
| `skill`            | 6    | -    | -      | -    | 技能调用                      |
| `task`             | 5    | -    | -      | -    | 子 agent 任务                 |
| `question`         | 4    | -    | -      | -    | 向用户提问                    |

**特殊工具说明**：

- **`task`**（子 agent）：input 包含 `description`、`prompt`、`subagent_type`（如 `"explore"`）。执行时创建独立的子 session（`session.parent_id` 指向父会话），输出是子 agent 的最终总结。
- **`question`**（用户提问）：input 包含 `questions` 数组（每个含 `question`、`header`、`options`），output 包含用户的回答。metadata.answers 存储选项结果。
- **`skill`**（技能调用）：input 包含 `name`（技能名），output 是技能内容。
- **`apply_patch`**（补丁应用）：OpenAI Codex 模型专用，input 包含 `patchText`（unified diff 格式），与 Anthropic 的 `edit` 工具等价。

### 5.6 `patch` — 文件变更

记录文件修改的 git 快照。

```jsonc
{
  "type": "patch",
  "hash": "7a40509499777d0fb4cf9f8cb7d85a97b80f6904", // git commit hash
  "files": [
    // 被修改的文件列表
    "/Users/.../SmartInput.tsx",
  ],
}
```

每个 `patch` 对应 snapshot 仓库中的一次提交，可通过 `git show <hash>` 在 snapshot 仓库中查看具体 diff。

### 5.7 `file` — 文件附件

用户粘贴的图片等文件附件。

```jsonc
{
  "type": "file",
  "mime": "image/png",
  "filename": "clipboard", // 文件名
  "url": "data:image/png;base64,...", // base64 内联数据
}
```

当前仅观察到 `image/png` 类型，来源为剪贴板粘贴。

---

## 6. 一个完整轮次的结构

### 6.1 简单对话（无工具调用）

```
message[user]    : role=user, no parentID
  └── parts: [text("你好")]

message[assistant]: role=assistant, parentID→user
  └── parts: [step-start, reasoning("..."), text("你好！"), step-finish(stop)]
```

### 6.2 带工具调用的轮次

```
message[user]     : role=user, no parentID
  └── parts: [text("查看文件")]

message[assistant1]: parentID→user
  └── parts: [step-start, text("让我看看"), tool(read, completed), step-finish(tool-calls), step-start]
                                                                     ↑ 第 1 步结束             ↑ 第 2 步开始

message[assistant2]: parentID→user  (同一个 user!)
  └── parts: [step-start, tool(bash, completed), step-finish(tool-calls), step-start]

message[assistant3]: parentID→user  (同一个 user!)
  └── parts: [step-start, text("已完成"), step-finish(stop)]
```

**关键观察**：

- 一个 assistant 消息可以跨越多个步骤（step-start/step-finish 成对出现）
- step-finish(tool-calls) 后紧跟下一个 step-start（同一消息内或新消息开头）
- 工具输入和输出合并在同一个 `tool` part 中（不像 Claude Code 分开两条消息）

### 6.3 多轮对话

```
Turn 1:
  user_1 (no parentID)
    ├── assistant_1a (parentID→user_1)
    ├── assistant_1b (parentID→user_1)
    └── assistant_1c (parentID→user_1)

Turn 2:
  user_2 (no parentID)      ← 新轮次，独立起点
    ├── assistant_2a (parentID→user_2)
    └── assistant_2b (parentID→user_2)
```

轮次之间**没有消息级链接**——不像 Claude Code 需要通过 parentUuid 连接轮次。轮次的顺序完全由 `time_created` 确定。

---

## 7. 会话生命周期

### 7.1 当前数据中未触发的字段

基于当前数据（169 个会话），以下字段虽存在于 schema 中且**源码已完整实现**，但在分析的数据库中恰好未触发：

| 字段              | 当前状态  | 实际用途（源码确认）                                     |
| ----------------- | --------- | -------------------------------------------------------- |
| `time_compacting` | 全部 null | compact 进行中的时间戳，UI 用于显示"正在压缩"状态        |
| `time_archived`   | 全部 null | 会话归档时间戳                                           |
| `workspace_id`    | 全部 null | 工作区关联                                               |
| `revert`          | 全部 null | revert 状态 JSON（含 messageID、partID、snapshot、diff） |

### 7.2 子 Agent 会话

5 个会话有 `parent_id`（全部指向 2 个父会话），均为 `task` 工具创建的子 agent：

| 子会话标题                                 | 父会话 ID       | 说明                 |
| ------------------------------------------ | --------------- | -------------------- |
| 探索图片上传代码 (@explore subagent)       | ses_4150a5a4... | explore 类型子 agent |
| 调研主流AI聊天输入框 (@general subagent)   | ses_4150a5a4... | general 类型子 agent |
| 搜索权限配置功能 (@explore subagent)       | ses_402bbc03... | explore 类型子 agent |
| Analyze opencode architecture (@explore)   | ses_415352fc... | explore 类型子 agent |
| Analyze full monorepo structure (@explore) | ses_415352fc... | explore 类型子 agent |

子 agent 会话的 `permission` 字段通常设置为禁用 `todowrite`、`todoread`、`task`（防止子 agent 再创建子 agent）。

### 7.3 会话标题生成

- 新建会话默认标题："New session - {ISO时间}"
- AI 自动生成标题（基于首次对话内容）：如 "Greeting in Chinese conversation"
- 子 agent 标题包含 agent 类型标记：如 "探索图片上传代码 (@explore subagent)"

---

## 8. Compact（压缩）机制

> 源码位置：`packages/opencode/src/session/compaction.ts`

OpenCode **已完整实现**会话压缩，与 Claude Code 的 compact 功能类似但实现方式不同。

### 8.1 触发条件

- **自动触发**：当 token 数接近模型上下文窗口限制时（`isOverflow()` 检测）
- **手动触发**：用户可通过命令手动触发
- **可配置**：通过 `compaction.auto` 配置开关

```jsonc
// opencode.json 配置
{
  "compaction": {
    "auto": true, // 自动压缩（默认 true）
    "prune": true, // 自动修剪旧工具输出（默认 true）
    "reserved": 20000, // 预留 token 缓冲区（默认 20000）
  },
}
```

### 8.2 压缩流程

```
1. 检测到 token 溢出
2. 创建 user 消息，包含 compaction part（标记压缩事件）
3. 创建 assistant 消息（mode="compaction", agent="compaction"）
4. 使用专用 compaction agent 生成对话摘要
5. 摘要消息标记 summary=true
6. 如果溢出是由大文件导致，自动去除 media 附件
7. 可选：replay 最后一个用户消息（让 AI 继续中断的工作）
```

### 8.3 `compaction` Part 类型

```jsonc
{
  "type": "compaction",
  "auto": true, // 是否自动触发
  "overflow": true, // 是否因溢出触发（可选）
}
```

此 part 附加在 user 消息上，标记"从这里开始是压缩后的内容"。

### 8.4 Prune（修剪）机制

除了全量压缩，OpenCode 还有轻量级的 **prune** 操作：

- 从最新消息往前扫描，保护最近 40,000 tokens 的工具调用
- 超过保护范围的旧工具输出被清除（设置 `state.time.compacted` 时间戳）
- 被修剪的工具显示 `"[Old tool result content cleared]"`
- `skill` 工具受保护，不会被修剪
- 仅清除输出文本，保留工具元数据（名称、输入参数等）

### 8.5 与 Claude Code Compact 的对比

| 维度     | Claude Code                          | OpenCode                              |
| -------- | ------------------------------------ | ------------------------------------- |
| 标记     | `compact_boundary` 系统消息          | `compaction` part（附在 user 消息上） |
| 链断裂   | `parentUuid=null`，物理断链          | 无断链（扁平结构无需）                |
| 摘要     | `isCompactSummary=true` 的 user 消息 | `summary=true` 的 assistant 消息      |
| 旧消息   | 保留在文件中但不加载                 | 保留在数据库中                        |
| 增量修剪 | 无                                   | prune 机制（清除旧工具输出）          |
| 自动续接 | 无                                   | 可 replay 最后一个用户消息            |

---

## 9. Revert（回退）机制

> 源码位置：`packages/opencode/src/session/revert.ts`

OpenCode 的 revert 是**破坏性的截断式回退**，与 Claude Code 的 rewind（保留旧分支）根本不同。

### 9.1 Revert 流程

```
1. 用户选择回退到某条消息（或某个 part）
2. 记录 snapshot（回退前的文件快照 hash）
3. 收集目标之后所有消息中的 patch parts
4. 调用 Snapshot.revert(patches) 恢复文件到回退点的状态
5. 计算并保存 diff（记录回退涉及的文件变更）
6. 设置 session.revert 字段（存储回退状态）
```

### 9.2 `session.revert` 字段结构

```jsonc
{
  "messageID": "msg_...",     // 回退目标消息 ID
  "partID": "prt_...",        // 可选：回退到某个 part（部分回退）
  "snapshot": "abc123...",    // 回退前的文件快照 hash
  "diff": [...]               // 回退涉及的文件变更
}
```

### 9.3 Cleanup（清理）

当用户确认回退后，执行 `cleanup()`：

- **删除**目标 messageID 之后的所有消息（`DELETE FROM message`）
- 如果是 part 级回退，删除目标 part 及之后的 parts
- 发布 `Message.Removed` 和 `Part.Removed` 事件
- 清除 `session.revert` 字段

### 9.4 Unrevert（撤销回退）

支持 `unrevert()`：

- 使用保存的 `snapshot` 恢复文件到回退前的状态
- 清除 `session.revert` 字段
- **但已删除的消息无法恢复**（cleanup 后不可逆）

### 9.5 与 Claude Code Rewind 的关键区别

| 维度     | Claude Code Rewind                          | OpenCode Revert                          |
| -------- | ------------------------------------------- | ---------------------------------------- |
| 数据保留 | **非破坏性**：旧分支消息永久保留在 JSONL 中 | **破坏性**：cleanup 后删除旧消息         |
| 结构     | 新消息的 parentUuid 指向旧节点，形成树分叉  | 直接截断，无分叉（扁平结构）             |
| 文件恢复 | `file-history-snapshot` 记录                | Git snapshot 的 `revert()` + `restore()` |
| 多次回退 | 同一节点可多次分叉（N 叉树）                | 不适用（截断后只有一条路径）             |
| 可逆性   | 完全可逆（旧分支永在）                      | cleanup 前可 unrevert，cleanup 后不可逆  |

---

## 10. Fork（分叉）机制

> 源码位置：`packages/opencode/src/session/index.ts` (`Session.fork`)

OpenCode 的 fork 是**创建新会话**的操作，类似"另存为"。

### 10.1 Fork 流程

```
1. 指定源 session ID 和分叉点 messageID
2. 创建新 session（标题自动编号，如 "Fork 2"、"Fork 3"）
3. 复制源 session 中分叉点之前的所有消息和 parts
4. 为所有消息和 parts 生成新 ID
5. 更新 assistant 消息的 parentID 映射到新的 user 消息 ID
6. 新 session 完全独立，可继续不同方向的对话
```

### 10.2 与 Claude Code 的对比

Claude Code 没有独立的 "fork" 概念——rewind 本身就创建分叉（同一文件内的树分叉）。

OpenCode 将 "回退" 和 "分叉" 分为两个独立操作：

- **revert**：在原 session 上截断（破坏性）
- **fork**：创建新 session 副本（非破坏性）

用户可以先 fork 再 revert，实现"保留旧对话分支"的效果。

---

## 11. Snapshot 机制

### 11.1 快照仓库

`~/.local/share/opencode/snapshot/<project-id>/` 是一个 **Git 仓库**（非 bare repo），其 worktree 指向原始项目目录。

```
snapshot/<project-id>/
├── HEAD          → refs/heads/main
├── config        → core.worktree = /Users/.../project-root
├── index         → 追踪项目文件
├── objects/      → git 对象存储
├── refs/         → 分支引用
└── packed-refs   → 打包引用
```

### 11.2 工作原理

- 每个 `step-start` 和 `step-finish` 的 `snapshot` 字段是此仓库中的 git commit hash
- 每个 `patch` 的 `hash` 也是此仓库中的 commit
- 通过这些 hash 可以精确还原任意步骤时的文件状态
- 这实现了比 Claude Code 的 `file-history-snapshot` 更精细的文件历史追踪

### 11.3 与 Claude Code 的对比

| 特性     | Claude Code                                     | OpenCode                     |
| -------- | ----------------------------------------------- | ---------------------------- |
| 文件快照 | `file-history-snapshot` 条目（内联在 JSONL 中） | 独立 Git 仓库（`snapshot/`） |
| 粒度     | rewind 时创建                                   | 每个 step 都创建             |
| 回溯能力 | 仅 rewind 点                                    | 任意步骤                     |
| 存储效率 | 全文快照                                        | Git 增量存储                 |

---

## 12. Storage 目录

`~/.local/share/opencode/storage/` 包含数据库内容的 JSON 导出：

```
storage/
├── message/<session-id>/
│   └── <message-id>.json         # 单条消息的完整 JSON（含 parts 数组）
├── part/<message-id>/
│   └── <part-id>.json            # 单个 part 的 JSON
├── session/<project-id>/
│   └── <session-id>.json         # 会话元数据 JSON
├── session_diff/<session-id>.json
│   └── [{file, before, after}]   # 会话产生的文件变更记录
├── todo/<session-id>.json        # 待办事项导出
└── project/<project-id>.json     # 项目信息导出
```

### session_diff 内容

记录会话中每个文件修改的 before/after 全文：

```jsonc
[
  {
    "file": "src/components/SmartInput.tsx",
    "before": "// 修改前的完整文件内容...",
    "after": "// 修改后的完整文件内容...", // 可能缺少
  },
]
```

这提供了比 `patch` 更易于人类阅读的文件变更记录。

---

## 13. 日志系统

日志文件位于 `~/.local/share/opencode/log/`，按日期命名：

```
2026-03-17T104558.log
```

日志格式（结构化日志）：

```
INFO  2026-03-17T17:44:41 +286ms service=default version=local args=["session","delete","ses_..."] opencode
DEBUG 2026-03-17T17:44:41 +8ms service=config loading config from /Users/.../opencode.jsonc
```

字段：级别 | 时间戳 | 延迟 | service=组件 | 键值对 | 消息

---

## 14. 数据统计

### 14.1 全局统计

| 指标       | 数量    |
| ---------- | ------- |
| 项目数     | 11      |
| 会话数     | 169     |
| 消息数     | 4,403   |
| 部件数     | 13,249  |
| 待办事项   | 18      |
| 数据库大小 | ~1.3 GB |

### 14.2 消息分布

- **user 消息**：567 条（13%）
- **assistant 消息**：3,836 条（87%）
- **平均每个 user 消息触发 6.8 个 assistant 步骤**

### 14.3 每会话消息数

| 范围   | 说明                      |
| ------ | ------------------------- |
| 最多   | 566 条（ses_32ec4154...） |
| 第 2   | 507 条                    |
| 第 3   | 440 条                    |
| 中位数 | ~20 条                    |

---

## 15. 与 Claude Code 的完整对比

### 15.1 存储架构

| 维度     | Claude Code      | OpenCode         |
| -------- | ---------------- | ---------------- |
| 存储介质 | JSONL 文件       | SQLite 数据库    |
| 数据组织 | 按会话分文件     | 全局单库         |
| 查询能力 | 需全文解析       | SQL 查询         |
| 并发安全 | append-only 文件 | SQLite WAL       |
| 数据迁移 | 无（文件即数据） | Drizzle ORM 迁移 |

### 15.2 消息模型

| 维度     | Claude Code                            | OpenCode                          |
| -------- | -------------------------------------- | --------------------------------- |
| 消息链   | 树结构（uuid + parentUuid）            | 扁平星形（assistant→user）        |
| 内容结构 | 内嵌 content block 数组                | 分离为 part 表                    |
| 工具调用 | 拆分两条消息（tool_use + tool_result） | 合并在一个 part（input + output） |
| 系统消息 | 有（compact_boundary, progress 等）    | 无独立系统消息类型                |
| 元数据   | 分散在多种消息类型中                   | 集中在 session 表字段             |

### 15.3 分叉/Rewind 机制

| 维度     | Claude Code                                      | OpenCode                                                           |
| -------- | ------------------------------------------------ | ------------------------------------------------------------------ |
| Rewind   | parentUuid 形成树分叉，旧分支**保留**在 JSONL 中 | `revert` 截断式——**删除**目标之后的所有消息和 parts                |
| Fork     | 无独立概念（rewind 即分叉）                      | `fork` 创建**新 session**，复制消息到分叉点                        |
| Compact  | `compact_boundary` + 摘要用户消息                | `compaction` part 标记 + summary assistant 消息 + prune 旧工具输出 |
| 活跃路径 | 从叶节点回溯确定                                 | 无需确定（revert 直接删除旧消息）                                  |
| 文件恢复 | file-history-snapshot                            | Git snapshot 仓库 + `Snapshot.revert()`                            |
| 分叉保留 | 所有分支永久保留在文件中                         | revert 是破坏性的（删除消息），fork 保留在新 session               |

### 15.4 子 Agent

| 维度 | Claude Code                                | OpenCode                         |
| ---- | ------------------------------------------ | -------------------------------- |
| 存储 | 独立 JSONL（`subagents/agent-<id>.jsonl`） | 独立 session（`parent_id` 关联） |
| 标识 | `isSidechain: true`                        | `session.parent_id IS NOT NULL`  |
| 限制 | 共享主会话 sessionId                       | 独立 session，权限字段限制工具   |
| 进度 | progress 条目 + parentToolUseID            | 无独立进度机制                   |

---

## 16. ID 格式

| 实体                  | 前缀     | 示例                                       |
| --------------------- | -------- | ------------------------------------------ |
| Session               | `ses_`   | `ses_42a43023cffeUqX4wmrYF2BMpx`           |
| Message               | `msg_`   | `msg_beaf5a5bc001cLDcSzIqtUGtaA`           |
| Part                  | `prt_`   | `prt_bede2e0c80011XHlQ6mwb60Pi2`           |
| Tool Call (Anthropic) | `toolu_` | `toolu_01VTD7Yjneo5bq77QGdEhLr6`           |
| Tool Call (OpenAI)    | `call_`  | `call_DIxtubKsEZMeWc6xC8psH4wA`            |
| Project               | (SHA1)   | `4b0ea68d7af9a6031a7ffda7ad66e0cb83315750` |

---

_分析日期：2026-03-19_
