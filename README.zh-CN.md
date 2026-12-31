<div align="center">
  <img src="public/logo.svg" alt="Claude Code UI" width="64" height="64">
  <h1>Claude Code UI</h1>
  <p>面向 <a href="https://docs.anthropic.com/en/docs/claude-code">Claude Code</a>、<a href="https://docs.cursor.com/en/cli/overview">Cursor CLI</a>、<a href="https://developers.openai.com/codex">Codex</a>、<a href="https://opencode.ai">OpenCode</a> 和 DeepSeek Harness (DSH) 的本地/远程 Web 界面。</p>
</div>

[English](./README.md) | [中文](./README.zh-CN.md)

> [!IMPORTANT]
> **非官方 fork。** 本仓库（`ccui`）是 [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui)（CloudCLI / Claude Code UI）的独立 fork，基于上游 **v1.16.3** 快照（GPL-3.0）。此后仓库做了深度重写：后端改为 TypeScript，agent 执行抽象为 provider 层，数据库结构、API、UI 和测试基础设施都已与上游分道扬镳。Git 历史也已被**压缩并重建**，与上游没有任何共同提交。
>
> 它**不是**上游可以无缝替换的版本，也不会自动包含上游在 v1.16.3 之后新增的能力（例如 Electron 桌面端、插件系统、Browser Use 和 Antigravity provider 均不在此仓库）。如需官方项目，请前往 [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui)。
>
> 本 fork 与 Siteboon AI B.V. 无关，也未获其背书。

## 新实现的亮点

### Agent 与会话

- **DeepSeek Harness（DSH）provider（PoC）** —— 在同一个聊天界面中使用 DSH：由 ACP 驱动的交互式会话、将 DSH 权限模式映射到其沙箱策略、发现历史 DSH 会话，以及大纲视图。
- **五 provider 抽象** —— Claude Code、Cursor CLI、Codex、OpenCode 和 DSH 共用 `server/providers/` 下的会话与聊天层。
- **会话大纲** —— 支持 Claude、OpenCode 和 DSH 会话。

### 分享

- **公开会话分享（MVP）** —— 可为会话生成只读公开链接。Token 为 128 位，链接 7 天后过期，可轮换或撤销；公开页面带 `noindex` 标记。

### 分诊与自动化

- **Conductor Hub、Triage Inbox 和 Scheduler** —— 收集卡住会话发出的信号，在 Inbox 中分诊，并可在界面中定时或自动化任务。Hub 和 Inbox 是独立页面（`/hub`、`/inbox`）。

### 工作区

- **浮动工作台** —— 可在聊天旁打开 Notebook、Canvas、Memory、Hub、Scheduler 和 Terminal 面板。
- **聊天增强** —— turn review 卡片、书签和文本转语音（TTS）。

### 知识与 agent 工具

- **内置 Python MCP server**（`mcp-server/`） —— 向外部 agent 暴露会话、调度、知识、考古（archaeology）、代码情报、harness、笔记本和通知等工具。
- **知识沉淀与整合、代码情报、archaeology** —— 用于保存和查询项目知识的内置工具。
- **钉钉通知** —— 支持向钉钉发送通知。

### 工程

- **后端 TypeScript 重写** —— 基线的 JavaScript 后端已重写为 TypeScript；项目现有 2,075 个被追踪文件（基线 167 个），SQLite 表结构为 27 张表（基线 3 张）。
- **测试基础设施** —— Jest（后端）、Vitest（前端）、Playwright E2E，以及 `nl-tests/` 中的自然语言 E2E 套件。
- **更安全的默认值** —— HTTP 服务默认只监听 `127.0.0.1`，并统一使用结构化日志。
- **开发 harness** —— 基于 worktree 的开发管理器、AI Master，以及由 feature list 驱动的 Generator/Evaluator/Validator 编排 harness（`server/harness`）。

## 与上游的差异

与上游 v1.16.3 快照对比：

| | 上游 v1.16.3 | 本 fork |
| --- | --- | --- |
| Git 历史 | 上游提交历史 | 压缩并重建；无共同提交 |
| 后端 | JavaScript | TypeScript 重写 |
| Agent provider | Claude Code、Cursor CLI、Codex | 增加 OpenCode 和 DeepSeek Harness（PoC） |
| SQLite 结构 | 3 张表 | 27 张表 |
| 被追踪文件数 | 167 | 2,075 |
| 新增能力 | — | 公开会话分享、Conductor Hub / Triage Inbox / Scheduler、会话大纲与浮动工作台、知识/MCP 工具等 |
| 许可证 | GPL-3.0 | GPL-3.0（沿用同一份 `LICENSE`） |

未包含更新版上游的以下能力：Electron 桌面端、插件系统、Browser Use、Antigravity provider，以及多语言 UI/README（本 fork 仅提供英文和简体中文）。Cursor CLI、Codex、MCP 和 TaskMaster AI 支持仍然保留。

DSH provider 和公开会话分享等功能在上文标记为 PoC/MVP。

## 截图

> [!NOTE]
> 以下截图来自上游 v1.16.3 基线，尚未针对本 fork 重新截取；Hub、Inbox 和会话分享等新界面未包含在内。

<div align="center">

<table>
<tr>
<td align="center">
<h3>桌面视图</h3>
<img src="public/screenshots/desktop-main.png" alt="Desktop Interface" width="400">
<br>
<em>聊天界面与项目概览</em>
</td>
<td align="center">
<h3>移动端</h3>
<img src="public/screenshots/mobile-chat.png" alt="Mobile Interface" width="250">
<br>
<em>响应式移动端布局</em>
</td>
</tr>
</table>

</div>

## 环境要求

- **Node.js 20 或更高版本**（参见 `.nvmrc`）
- **Python 3.10+ 或 `uv`**（`npm install` 期间会运行内置 MCP server 的安装脚本）
- 至少安装并配置一个 agent CLI：
  - [Claude Code](https://docs.anthropic.com/en/docs/claude-code)
  - [Cursor CLI](https://docs.cursor.com/en/cli/overview)
  - [Codex](https://developers.openai.com/codex)
  - [OpenCode](https://opencode.ai)
  - DeepSeek Harness (DSH) —— 实验性功能；如 `dsh` 不在 `PATH` 中，请设置 `DSH_CLI_PATH`

## 快速开始

```bash
git clone https://github.com/danix800/ccui.git
cd ccui
npm install
cp .env.example .env
npm run dev
```

`npm run dev` 会同时启动后端和 Vite 开发服务器，端口从 3000（后端）和 5173（前端）开始自动寻找可用端口并打印 URL。如需生产构建（不启动 Vite），运行 `npm start`（会先构建前端）。停止可用 `npm run dev:stop` 或 `npm run prod:stop`，查看状态用 `npm run dev:status`。

> [!WARNING]
> 本 fork 没有发布到 npm。不要使用 `npx @siteboon/claude-code-ui`、`npm install -g @siteboon/claude-code-ui` 或 `cloudcli update` —— 这些命令安装/更新的都是**上游**包。

## 配置

配置从 `.env` 读取（复制 `.env.example`）。服务默认只绑定 `127.0.0.1`；仅在确实需要对外暴露时才设置 `HOST=0.0.0.0`。`npm run dev` 和 `npm start` 会从 3000 开始寻找第一个可用端口并打印地址。其他配置项（数据库路径、日志、语音识别、agent CLI 路径等）见 `.env.example`。DSH provider 还支持 `DSH_CLI_PATH` 和 `DSH_DEFAULT_PROVIDER`。

## 安全

- 工具白名单初始为空；请在 **Tools Settings** 中只启用需要的工具。
- HTTP 服务默认绑定 `127.0.0.1`。只有在了解暴露风险、并在前面加好鉴权/反向代理后，才设置 `HOST=0.0.0.0`。
- 公开会话分享链接为只读、使用 token 校验、7 天后过期，并可轮换或撤销；公开页面带 `noindex` 标记。请仅分享你愿意公开的会话。
- DSH 权限模式会映射到 DSH 的沙箱策略；使用 bypass 模式前请确认映射符合你的环境。

## 保留的上游核心功能

- 多 agent 聊天，支持流式输出和工具/权限提示
- Shell 终端、文件浏览器/编辑器与 Git 集成
- 会话管理与历史记录
- 在 UI 中管理 MCP server
- 可选的 TaskMaster AI 集成
- 响应式移动端 / PWA 体验

## 架构

- **前端** —— React 18、Vite、Tailwind CSS、CodeMirror（`src/`）
- **后端** —— Node.js、Express、WebSocket、SQLite（`better-sqlite3`）（`server/`，TypeScript）
- **Agent provider** —— `server/providers/{claude,cursor,codex,opencode,dsh}`
- **MCP server** —— Python（`mcp-server/`）
- **测试** —— Jest + Vitest + Playwright，以及 `nl-tests/`

## 开发

```bash
npm run check      # 类型检查 + lint + prettier 检查
npm test           # 后端（Jest）+ 前端（Vitest）
npm run e2e        # Playwright
```

开发流程与约定见 `AGENT.md` 和 `docs/`。

## 许可证

GNU General Public License v3.0 —— 详见 [LICENSE](LICENSE)。

Claude Code UI / CloudCLI 最初由 Siteboon AI B.V. 及其贡献者在 [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui) 开发。本 fork 基于上游 v1.16.3，沿用相同的 GPL-3.0 许可证。`package.json` 中的 license 已修正为 `GPL-3.0-only`，与 `LICENSE` 文件保持一致。

上游自 v1.27.1 起已改为 AGPL-3.0-or-later 并附带额外条款（见上游 LICENSE 和 NOTICE）。本 fork 基于 GPL-3.0 的 v1.16.3 快照；如果引入更新的上游代码，请重新审查并更新许可证。

## 致谢

- [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui) —— 原项目
- Claude Code、Cursor CLI、Codex、OpenCode、DeepSeek Harness —— agent CLI
- React、Vite、Tailwind CSS、CodeMirror、TaskMaster AI —— 库与集成

## 贡献与支持

本 fork 独立维护，不跟踪上游。欢迎在 [danix800/ccui](https://github.com/danix800/ccui) 提交 issue 或 PR。请勿将本 fork 特有的问题反馈给上游项目。
