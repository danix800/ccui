# AI Master 会话持久化设计

## 状态

**已实现** - 简化版本，复用左侧栏项目展示

## 背景

AI Master 是 Claude Code UI 中的多会话编排功能，可以控制和协调多个 Claude Code 会话。当前问题是 AI Master 的对话在页面刷新后会丢失，需要实现会话持久化。

## 核心原则

**不干扰 Claude Code 的数据目录**

- `~/.claude/projects/` 是 Claude Code (官方CLI) 自己创建和管理的目录
- Claude Code UI 只读取该目录的数据用于展示
- Claude Code UI 不应该直接在该目录下创建文件或目录

## 架构设计

### 会话存储机制

```
┌─────────────────────────────────────────────────────────────────┐
│                      AI Master (前端)                            │
│  - 用户输入指令                                                   │
│  - 展示对话历史                                                   │
└─────────────────────┬───────────────────────────────────────────┘
                      │ 发送消息 (WebSocket)
                      │ projectPath: ~/.claude-code-ui/ai-master/
                      ▼
┌─────────────────────────────────────────────────────────────────┐
│                   Claude Code UI Server                          │
│  - 接收 WebSocket 消息                                           │
│  - 调用 Claude Code SDK                                          │
└─────────────────────┬───────────────────────────────────────────┘
                      │ queryClaudeSDK()
                      │ cwd: ~/.claude-code-ui/ai-master/
                      ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Claude Code SDK/CLI                         │
│  - 执行任务                                                       │
│  - 自动管理会话存储                                               │
└─────────────────────┬───────────────────────────────────────────┘
                      │ 自动存储
                      ▼
┌─────────────────────────────────────────────────────────────────┐
│              ~/.claude/projects/                                 │
│  - -Users-xxx-.claude-code-ui-ai-master/                        │
│    - {session-id}.jsonl                                         │
│    - ...                                                        │
└─────────────────────────────────────────────────────────────────┘
```

### 目录结构

```
~/.claude-code-ui/
└── ai-master/           # AI Master 专用工作目录
    └── .gitkeep         # 保持目录存在

~/.claude/projects/
└── -Users-xxx-.claude-code-ui-ai-master/   # Claude Code 自动创建
    ├── {session-id-1}.jsonl                # 会话1
    ├── {session-id-2}.jsonl                # 会话2
    └── ...
```

### 关键点

1. **AI Master 工作目录**: `~/.claude-code-ui/ai-master/`
   - 由 Claude Code UI 创建（仅创建空目录）
   - 作为 AI Master 调用 Claude Code 时的 `projectPath`/`cwd`
   - 不存储会话数据

2. **会话存储目录**: `~/.claude/projects/-Users-xxx-.claude-code-ui-ai-master/`
   - 由 Claude Code 自动创建和管理
   - 存储 AI Master 的会话 JSONL 文件
   - Claude Code UI 只读取，不写入

3. **会话恢复**:
   - Claude Code UI 启动时读取项目列表（包括 AI Master 项目）
   - AI Master 组件加载时获取该项目的会话列表
   - 用户可以选择恢复历史会话或创建新会话

## 实现步骤

### 1. 服务端：确保 AI Master 工作目录存在

```javascript
// server/index.js 或专门的初始化文件
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

const AI_MASTER_WORKSPACE = path.join(os.homedir(), '.claude-code-ui', 'ai-master');

async function ensureAIMasterWorkspace() {
  await fs.mkdir(AI_MASTER_WORKSPACE, { recursive: true });
  return AI_MASTER_WORKSPACE;
}
```

### 2. 前端：AIMasterChat 使用固定工作目录

```javascript
// src/god-mode/AIMasterChat.jsx

const AI_MASTER_PROJECT_PATH = '~/.claude-code-ui/ai-master';

// 发送消息时使用 AI Master 工作目录
const sendMessage = async (message) => {
  sessionManager.current.sendCommand({
    type: 'claude-command',
    command: message,
    options: {
      projectPath: AI_MASTER_PROJECT_PATH,
      sessionId: currentSessionId,  // null 表示新会话，有值表示继续会话
      resume: !!currentSessionId,
      // ...其他选项
    }
  });
};
```

### 3. 前端：加载 AI Master 会话列表

```javascript
// 组件初始化时加载会话
useEffect(() => {
  const loadAIMasterSessions = async () => {
    // 通过现有 API 获取 AI Master 项目的会话
    const response = await fetch(`/api/projects/${encodeURIComponent(AI_MASTER_PROJECT_NAME)}/sessions`);
    const data = await response.json();
    setSessionHistory(data.sessions || []);
  };

  loadAIMasterSessions();
}, []);
```

### 4. 前端：会话选择和恢复

```javascript
// 恢复历史会话
const resumeSession = (sessionId) => {
  setCurrentSessionId(sessionId);
  // 加载会话消息
  loadSessionMessages(sessionId);
};

// 创建新会话
const createNewSession = () => {
  setCurrentSessionId(null);
  setMessages([]);
};
```

## 前端特殊处理（可选，后续实现）

1. **隐藏 AI Master 项目在普通项目列表中**
   - 在项目列表中过滤掉 AI Master 项目
   - 仅在 AI Master 界面中展示其会话

2. **AI Master 专属 UI**
   - 在 AI Master 面板中展示会话历史
   - 支持会话切换、删除等操作

## 优势

1. **完全复用 Claude Code 原生能力**
   - 会话存储格式与普通项目一致
   - 无需维护额外的存储逻辑

2. **数据一致性**
   - 所有会话都由 Claude Code 管理
   - 避免数据不同步问题

3. **简单可靠**
   - 最小化 Claude Code UI 的职责
   - 降低维护复杂度

## 注意事项

1. AI Master 工作目录 `~/.claude-code-ui/ai-master/` 应该在服务启动时自动创建
2. 编码后的项目名会是类似 `-Users-xxx-.claude-code-ui-ai-master` 的格式
3. 需要处理首次使用时项目不存在的情况（Claude Code 会自动创建）

## 已完成的实现（简化版）

### 设计原则

1. **复用现有 UI** - AI Master 项目像普通项目一样显示在左侧栏
2. **最小化改动** - 只需前端识别 AI Master 项目并做特殊处理
3. **不干扰 Claude Code** - 工作目录在 `~/.claude-code-ui/ai-master/`，会话自动存储到 `~/.claude/projects/`

### 服务端修改 (`server/index.js`)

1. **工作目录常量和初始化函数**
   ```javascript
   const AI_MASTER_WORKSPACE = path.join(os.homedir(), '.claude-code-ui', 'ai-master');

   async function ensureAIMasterWorkspace() {
     await fsPromises.mkdir(AI_MASTER_WORKSPACE, { recursive: true });
   }
   ```

2. **API 端点**
   - `GET /api/ai-master/workspace` - 返回 AI Master 工作目录路径

3. **服务启动时自动创建工作目录**

### 前端修改 (`src/components/Sidebar.jsx`)

1. **识别 AI Master 项目**
   ```javascript
   const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

   const isAIMasterProject = (project) => {
     const path = project.path || project.projectPath || '';
     return path.includes(AI_MASTER_PATH_MARKER);
   };
   ```

2. **特殊处理**
   - 置顶显示（排序时 AI Master 优先于 starred 项目）
   - 显示紫色 Brain 图标 + Sparkles 标记
   - 显示名称为 "AI Master"
   - 隐藏星标、编辑、删除按钮

### 删除的代码

- `src/god-mode/AIMasterChat.jsx` 的独立面板不再使用（保留文件供后续参考）
- Sidebar 底部的 "AI Master" 按钮已删除
- `showAIMaster` 状态已删除

### 工作流程

1. 服务启动 → 创建 `~/.claude-code-ui/ai-master/` 目录
2. 用户首次使用 AI Master → Claude Code 自动创建会话存储
3. 左侧栏自动显示 AI Master 项目（置顶 + 特殊图标）
4. 用户点击 AI Master 项目 → 进入会话，像普通项目一样使用
5. 刷新后 → 会话���动保留

## 下一步：扩展 AI Master 能力

重点在于通过 Claude Code 原生扩展机制增强 AI Master：

1. **CLAUDE.md** - 定义 AI Master 的角色和能力
2. **skills/** - 操控项目/会话的技能
3. **MCP** - 与 Claude Code UI 后端交互

这些配置文件放在 `~/.claude-code-ui/ai-master/` 目录下。
