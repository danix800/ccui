# Git Worktree 多任务并行开发规范设计

## 背景

在使用 Claude Code 进行多任务并行开发时，存在以下问题：

1. **端口冲突** - 多个 worktree 同时运行 dev server 会端口冲突
2. **进程管理风险** - AI 无法区分哪个进程属于哪个 worktree，可能误杀其他 worktree 的进程
3. **AI Master 配置冲突** - AI Master 使用全局目录 `~/.claude-code-ui/ai-master/`，多实例会互相覆盖

## 设计目标

- 支持单人在多个 worktree 中同时开发不同功能
- 支持 AI（Claude Code）在不同 worktree 中并行工作
- 避免端口冲突和进程误杀
- AI Master 配置隔离

## 整体架构

```
项目根目录 (main 分支)/
├── .git/                          ← 真正的 git 仓库（唯一）
├── CLAUDE.md                      ← 项目级规范（提交到仓库）
├── .claude-code-ui/               ← 项目级 AI Master 配置（gitignore）
│   └── ai-master/
│       ├── CLAUDE.md
│       └── .mcp.json
├── .dev-server.json               ← 服务状态文件（gitignore）
├── .worktrees/                    ← worktree 存放目录（gitignore）
│   ├── feature-auth/              ← worktree 1
│   │   ├── .git                   ← 指向主仓库的链接文件
│   │   ├── node_modules/          ← 独立的依赖
│   │   ├── .dev-server.json       ← 该 worktree 的服务状态
│   │   └── ...
│   └── fix-bug-123/               ← worktree 2
│       └── ...
└── ...
```

## 详细设计

### 1. 服务状态文件 `.dev-server.json`

每个 worktree 根目录下的运行时状态文件（gitignore）。

**文件结构：**

```json
{
  "server": {
    "pid": 12345,
    "port": 3001,
    "startedAt": "2026-01-28T10:30:00Z",
    "worktree": "feature-auth",
    "command": "npm run dev"
  },
  "client": {
    "pid": 12346,
    "port": 5173,
    "startedAt": "2026-01-28T10:30:00Z"
  },
  "env": {
    "WORKTREE_NAME": "feature-auth",
    "WORKTREE_ID": "a1b2c3d4"
  }
}
```

**生命周期：**

| 事件 | 操作 |
|------|------|
| `npm run dev:start` | 创建/更新 `.dev-server.json` |
| `npm run dev:stop` | 删除 `.dev-server.json` |
| 进程异常退出 | 文件残留，下次启动时检测并清理 |

### 2. 开发服务管理脚本 `scripts/dev-manager.js`

统一管理开发服务的启动、停止、状态查询。

**npm scripts：**

```json
{
  "scripts": {
    "dev": "node scripts/dev-manager.js start",
    "dev:start": "node scripts/dev-manager.js start",
    "dev:stop": "node scripts/dev-manager.js stop",
    "dev:status": "node scripts/dev-manager.js status",
    "dev:raw": "concurrently --kill-others \"npm run server\" \"npm run client\""
  }
}
```

**核心逻辑：**

```
start 流程:
1. 检查 .dev-server.json 是否存在
   - 存在 → 检查 PID 是否存活
     - 存活 → 报错 "服务已运行在端口 xxxx"
     - 死亡 → 清理旧文件，继续
2. 扫描可用端口（server: 3000+, client: 5173+）
3. 设置环境变量 PORT / VITE_PORT / WORKTREE_NAME
4. 启动子进程 (concurrently)
5. 写入 .dev-server.json
6. 监听 SIGINT/SIGTERM，退出时清理

stop 流程:
1. 读取 .dev-server.json
2. 按 PID 发送 SIGTERM
3. 删除 .dev-server.json

status 流程:
1. 读取并展示 .dev-server.json 内容
2. 验证 PID 是否存活
```

### 3. AI Master 项目级配置

将 AI Master 工作空间从全局目录改为项目级目录。

**代码改动（server/index.js）：**

```javascript
// 改前：全局目录
const AI_MASTER_WORKSPACE = path.join(os.homedir(), '.claude-code-ui', 'ai-master');

// 改后：项目级目录
const AI_MASTER_WORKSPACE = path.join(projectPath, '.claude-code-ui', 'ai-master');
```

### 4. CLAUDE.md 规范内容

项目级 Claude Code 规范，提交到仓库，所有 worktree 共享。

**核心内容：**

```markdown
# Claude Code 项目规范

## Worktree 多任务开发规范

### 目录结构
- worktree 存放于 `.worktrees/` 目录
- 每个 worktree 有独立的 `.dev-server.json` 记录服务状态

### 开发服务管理（必读）

**启动服务**: `npm run dev` 或 `npm run dev:start`
**停止服务**: `npm run dev:stop`
**查看状态**: `npm run dev:status`

### 禁止操作

1. **禁止批量杀进程**: 不得使用 `pkill node`、`killall node`、
   `kill $(pgrep -f 'server/index.js')` 等批量操作
2. **禁止猜测端口**: 必须从 `.dev-server.json` 读取实际端口
3. **禁止猜测 PID**: 只能操作 `.dev-server.json` 中记录的 PID

### 正确做法

1. 操作前先运行 `npm run dev:status` 或读取 `.dev-server.json`
2. 停止服务只用 `npm run dev:stop`
3. 如需重启，先 stop 再 start
```

### 5. .gitignore 变更

```diff
  # AI specific
  .claude/
  .cursor/
  .roo/
  .taskmaster/
  .cline/
  .windsurf/
  .serena/
- CLAUDE.md
- .mcp.json
+ # Claude Code UI worktree support
+ .claude-code-ui/
+ .dev-server.json
+ .worktrees/
```

## 实施清单

| 文件 | 操作 | 说明 |
|------|------|------|
| `CLAUDE.md` | 新建 | 项目级 Claude Code 规范 |
| `scripts/dev-manager.js` | 新建 | 开发服务管理脚本 |
| `package.json` | 修改 | 添加 dev:start/stop/status 脚本 |
| `.gitignore` | 修改 | 移除 CLAUDE.md，添加新的忽略项 |
| `server/index.js` | 修改 | AI Master 工作空间改为项目级 |

## 实施顺序

1. 修改 `.gitignore`
2. 创建 `scripts/dev-manager.js`
3. 修改 `package.json` scripts
4. 创建 `CLAUDE.md`
5. 修改 `server/index.js` AI Master 路径

## 使用示例

### 创建 worktree 并启动开发

```bash
# 创建 worktree
git worktree add .worktrees/feature-auth -b feature/auth

# 进入 worktree
cd .worktrees/feature-auth

# 安装依赖
npm install

# 启动开发服务（自动分配端口）
npm run dev

# 查看服务状态
npm run dev:status
# 输出: Server running on port 3001, Client on port 5174

# 停止服务
npm run dev:stop
```

### 多 worktree 并行开发

```bash
# 终端 1: main 分支
cd /project
npm run dev
# Server: 3000, Client: 5173

# 终端 2: feature-auth worktree
cd /project/.worktrees/feature-auth
npm run dev
# Server: 3001, Client: 5174

# 终端 3: fix-bug worktree
cd /project/.worktrees/fix-bug
npm run dev
# Server: 3002, Client: 5175
```

### AI 操作规范

```bash
# AI 查看当前 worktree 服务状态
npm run dev:status

# 或直接读取状态文件
cat .dev-server.json

# AI 停止服务（安全方式）
npm run dev:stop

# AI 禁止使用的命令
pkill node           # ❌ 会杀死所有 worktree 的进程
killall node         # ❌ 同上
kill $(pgrep -f ...) # ❌ 可能误杀
```
