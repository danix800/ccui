---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/explorations/opencode-slash-commands.md
---

# OpenCode Slash 命令完整参考

> 基于 OpenCode 源码分析（`~/Sources/opencode/packages/opencode/src/`）。

## 1. 命令系统架构

OpenCode 有两套命令体系：

| 类型            | 触发方式              | 处理位置                                  | 说明                    |
| --------------- | --------------------- | ----------------------------------------- | ----------------------- |
| **TUI 命令**    | 输入 `/name` 或快捷键 | 前端 TUI 直接处理                         | 控制 UI 行为、会话操作  |
| **Server 命令** | 输入 `/name [args]`   | 发送到后端 `sdk.client.session.command()` | 执行提示模板、技能、MCP |

### TUI 命令注册

- **全局命令**：`cli/cmd/tui/app.tsx` — 不依赖会话上下文
- **会话命令**：`cli/cmd/tui/routes/session/index.tsx` — 需要在会话中
- **输入命令**：`cli/cmd/tui/component/prompt/index.tsx` — 编辑器/技能选择

### Server 命令来源

定义在 `command/index.ts`，包含三类：

1. **内置命令**：`init`、`review`
2. **自定义命令**：配置文件中 `command` 字段定义
3. **MCP 命令**：从 MCP server 的 prompts 自动生成
4. **Skill 命令**：从 `.opencode/` 和全局 skill 目录加载

### 命令解析流程

```
用户输入 "/foo args"
  ├── 检查 TUI 命令注册表 → 匹配则直接执行 UI 操作
  └── 检查 Server 命令（sync.data.command）
        → 匹配则调用 sdk.client.session.command()
        → 替换模板中的 $1, $2, $ARGUMENTS 后作为用户消息发送
```

---

## 2. TUI Slash 命令完整列表

### 2.1 会话管理

| 命令        | 别名                   | 快捷键      | 说明                     |
| ----------- | ---------------------- | ----------- | ------------------------ |
| `/sessions` | `/resume`, `/continue` | `<leader>l` | 切换会话（打开会话列表） |
| `/new`      | `/clear`               | `<leader>n` | 创建新会话               |
| `/rename`   | —                      | `Ctrl+R`    | 重命名当前会话           |
| `/share`    | —                      | 无          | 复制/创建分享链接        |
| `/unshare`  | —                      | 无          | 移除分享链接             |

> `<leader>` 默认为 `Ctrl+X`，即 `<leader>l` = `Ctrl+X` 然后 `L`

### 2.2 会话历史操作

| 命令        | 别名         | 快捷键      | 说明                                   |
| ----------- | ------------ | ----------- | -------------------------------------- |
| `/compact`  | `/summarize` | `<leader>c` | 压缩/摘要当前会话（减少上下文占用）    |
| `/undo`     | —            | `<leader>u` | 回退到上一条用户消息（revert）         |
| `/redo`     | —            | `<leader>r` | 撤销回退（unrevert），仅在 undo 后可用 |
| `/fork`     | —            | 无          | 从指定消息分叉创建新会话               |
| `/timeline` | —            | `<leader>g` | 跳转到会话中的特定消息                 |

### 2.3 Agent 和模型

| 命令       | 别名 | 快捷键             | 说明                                     |
| ---------- | ---- | ------------------ | ---------------------------------------- |
| `/models`  | —    | 有（通过命令面板） | 切换模型                                 |
| `/agents`  | —    | 有                 | 切换 agent（build/explore/plan/general） |
| `/mcps`    | —    | 有                 | 开关 MCP server                          |
| `/connect` | —    | —                  | 连接新的 provider                        |

### 2.4 显示控制

| 命令          | 别名                 | 快捷键 | 说明                 |
| ------------- | -------------------- | ------ | -------------------- |
| `/timestamps` | `/toggle-timestamps` | —      | 切换消息时间戳显示   |
| `/thinking`   | `/toggle-thinking`   | —      | 切换 AI 思考过程显示 |

### 2.5 输入辅助

| 命令      | 别名 | 快捷键 | 说明                     |
| --------- | ---- | ------ | ------------------------ |
| `/editor` | —    | —      | 打开外部编辑器编写长提示 |
| `/skills` | —    | —      | 浏览和选择可用技能       |

### 2.6 导出

| 命令      | 别名 | 快捷键      | 说明                                 |
| --------- | ---- | ----------- | ------------------------------------ |
| `/copy`   | —    | `<leader>y` | 复制整个会话 transcript 到剪贴板     |
| `/export` | —    | `<leader>x` | 导出会话 transcript 为 markdown 文件 |

### 2.7 系统

| 命令      | 别名          | 快捷键 | 说明         |
| --------- | ------------- | ------ | ------------ |
| `/status` | —             | —      | 查看系统状态 |
| `/themes` | —             | —      | 切换颜色主题 |
| `/help`   | —             | —      | 显示帮助     |
| `/exit`   | `/quit`, `/q` | —      | 退出应用     |

### 2.8 仅快捷键（无 slash 命令）

以下操作只能通过快捷键或命令面板触发，没有对应的 slash 命令：

| 操作                        | 快捷键      | 说明                   |
| --------------------------- | ----------- | ---------------------- |
| Toggle sidebar              | —           | 切换侧边栏显示         |
| Toggle code concealment     | —           | 切换代码折叠           |
| Toggle tool details         | —           | 切换工具调用详情       |
| Toggle scrollbar            | —           | 切换滚动条             |
| Page up/down                | —           | 翻页                   |
| Go to parent/child session  | —           | 在子 agent 会话间导航  |
| Copy last assistant message | `<leader>y` | 仅复制最后一条 AI 回复 |
| Delete session              | `Ctrl+D`    | 删除当前会话           |
| Interrupt                   | `Escape`    | 中断 AI 执行           |

---

## 3. Server Slash 命令

### 3.1 内置命令

| 命令      | 说明                                                        |
| --------- | ----------------------------------------------------------- |
| `/init`   | 创建/更新项目的 AGENTS.md 文件                              |
| `/review` | 审查代码变更（默认未提交的更改，支持指定 commit/branch/PR） |

`/review` 的 `subtask: true` 表示它在子 agent 中执行。

### 3.2 自定义命令

在 `opencode.json` 或 `.opencode/opencode.jsonc` 中定义：

```jsonc
{
  "command": {
    "test": {
      "description": "Run tests",
      "template": "Run the test suite for $1",
      "agent": "build",
      "model": "anthropic/claude-sonnet-4-6",
      "subtask": false,
    },
  },
}
```

模板变量：

- `$1`, `$2`, ... — 位置参数
- `$ARGUMENTS` — 所有参数

### 3.3 MCP 命令

从配置的 MCP server 自动发现 prompts 并注册为命令。

### 3.4 Skill 命令

`.opencode/` 目录下的 skill 自动注册为可用命令。在 TUI 中可通过 `/skills` 浏览，也可直接 `/skill-name` 调用。

---

## 4. 与 Claude Code CLI 命令的对比

### 4.1 功能对照

| 功能      | Claude Code             | OpenCode                          |
| --------- | ----------------------- | --------------------------------- |
| 压缩      | `/compact`              | `/compact`（别名 `/summarize`）   |
| 回退      | `/rewind`（选择回退点） | `/undo`（回退到上一条用户消息）   |
| 撤销回退  | 无（rewind 不可撤销）   | `/redo`（撤销 undo）              |
| 分叉      | 无（rewind 即分叉）     | `/fork`（创建新会话副本）         |
| 跳转      | 无                      | `/timeline`（跳转到任意消息）     |
| 模型切换  | `/model`                | `/models`                         |
| 导出      | 无                      | `/export`（Markdown 文件）        |
| 复制      | 无                      | `/copy`（剪贴板）                 |
| 代码审查  | 无内置                  | `/review`（内置命令）             |
| 初始化    | 无                      | `/init`（生成 AGENTS.md）         |
| 技能      | `/skill-name` 直接调用  | `/skills`（浏览）或 `/skill-name` |
| 清屏/新建 | `/clear`                | `/new`（别名 `/clear`）           |
| 退出      | 无（Ctrl+C）            | `/exit`（别名 `/quit`, `/q`）     |

### 4.2 回退机制对比

| 维度     | Claude Code `/rewind`          | OpenCode `/undo`               |
| -------- | ------------------------------ | ------------------------------ |
| 选择粒度 | 可选择任意历史消息             | 自动选择上一条 user 消息       |
| 数据保留 | 非破坏性（旧分支保留在 JSONL） | 破坏性（cleanup 后删除旧消息） |
| 可撤销   | 不可（但旧分支仍在）           | 可（`/redo` 在 cleanup 前）    |
| 文件恢复 | file-history-snapshot          | Git snapshot revert            |
| 分叉     | rewind 自动形成消息树分叉      | 需单独用 `/fork` 创建新会话    |

### 4.3 压缩机制对比

| 维度     | Claude Code `/compact`                 | OpenCode `/compact`                           |
| -------- | -------------------------------------- | --------------------------------------------- |
| 自动触发 | 有（context 接近满时）                 | 有（`compaction.auto` 配置）                  |
| 手动触发 | `/compact`                             | `/compact` 或 `/summarize`                    |
| 摘要生成 | 压缩为 user 消息（`isCompactSummary`） | 使用专用 compaction agent 生成 assistant 消息 |
| 旧消息   | 保留但不加载                           | 保留在数据库中                                |
| 增量修剪 | 无                                     | prune 机制（自动清除旧工具输出）              |

---

_分析日期：2026-03-19_
