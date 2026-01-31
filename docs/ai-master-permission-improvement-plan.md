# AI Master 系统改进规划

> 状态: ✅ 已完成
> 创建时间: 2026-01-31
> 相关分析: 基于 E2E 测试中发现的多项问题

---

## 缺陷总览与优先级

| 优先级 | 问题 | 严重程度 | 复杂度 | 状态 |
|--------|------|----------|--------|------|
| **P0** | AI Master MCP 工具需要用户审批 | 🔴 严重 | 低 | ✅ 已实现 |
| **P1** | 子会话默认使用 Sonnet 模型 | 🟠 中等 | 低 | ✅ 已实现 |
| **P2** | 权限 Hook 超时后无 UI 回退 | 🟠 中等 | 中 | ✅ 已实现 |
| **P3** | AI Master 无法持续监控 | 🔴 严重 | 高 | ✅ 已重新定位 |
| **P4** | 会话状态 UI 显示不清晰 | 🟡 次要 | 低 | ✅ 已实现 |

---

## 问题背景

### 现象
AI Master 在编排子会话时，子会话的 Edit 等操作权限请求超时失败。

### 详细时序分析（基于 bfe115f5 会话）

| 时间 (UTC) | 事件 |
|------------|------|
| 14:44:36 | AI Master 调用 `create_session(enable_permission_hook=true)` |
| 14:44:45 | 会话 bfe115f5 创建成功 |
| 14:44:58 | AI Master 说 "I'm monitoring..." **然后会话停止** |
| ~15:27 | bfe115f5 尝试 Edit types.ts，触发权限 hook |
| ~15:27 | Hook 写入 pending 文件，开始轮询等待 decision |
| ~15:28 | 55秒超时，无人响应 → **Permission request timed out** |

### 根本原因（双重问题）

**问题 1：AI Master 不是持续运行的进程**
- AI Master 是 LLM 会话，只在收到用户消息时才行动
- 说 "I'm monitoring" 只是文字承诺，会话实际已结束
- 没有后台进程持续轮询 `get_pending_permissions`
- 子会话的权限请求**根本没有人处理**

**问题 2：AI Master 的 MCP 工具需要用户审批**
- 即使 AI Master 在轮询，其 MCP 工具调用也需要 UI 用户审批
- `get_pending_permissions`、`respond_to_permission` 不在安全列表
- 形成循环依赖：
  ```
  子会话需要 AI Master 审批 Edit
      ↓
  AI Master 需要用户审批 get_pending_permissions
      ↓
  用户不在 → AI Master 超时 → 子会话超时
  ```

### 影响范围
- 只读任务（Read/Glob/Grep）: ✅ 正常工作（auto_safe 模式自动允许）
- 写入任务（Edit/Write）: ❌ 需要审批但无人响应

## 解决方案分析

### 方案对比

| 方案 | 解决问题1 | 解决问题2 | 复杂度 | 备注 |
|------|----------|----------|-------|------|
| A: 自动允许子会话编排工具 | ❌ | ✅ | 低 | 只解决问题2 |
| B: 后台轮询服务 | ✅ | ✅ | 高 | 需要架构改动 |
| C: 不使用 permission hook | ✅ | - | 低 | 放弃细粒度控制 |
| D: 用户手动轮询 | ❌ | ❌ | 低 | 用户体验差 |

### 推荐：方案 A + C 组合

**短期**（方案A）：让 AI Master 的 MCP 工具自动允许
- 即使 AI Master 停止后再恢复，也能正常调用 MCP 工具
- 需要用户提示 AI Master 继续监控

**中期**（方案C改进）：子会话使用 `permission_mode: auto_safe`
- 子会话的 Read/Glob/Grep 自动允许
- Edit/Write 仍需审批，但可以通过 UI 审批（回退机制）
- 不完全依赖 AI Master 实时轮询

**长期**（方案B）：后台权限审批服务
- 独立进程持续轮询 pending 目录
- 根据规则自动审批或推送通知
- 需要较大架构改动

## 当前采用的解决方案（方案A）

### 组合方案：分级权限 + AI Master 特殊处理

#### 第一部分：更新 permission-evaluator.js

**文件**: `server/permission-evaluator.js`

**改动**: 添加子会话协调工具到安全列表

```javascript
// 子会话协调工具 - 所有会话都可以安全使用
const SAFE_COORDINATION_TOOLS = [
    'mcp__claude-code-ui__report_to_master',
    'mcp__claude-code-ui__set_session_summary',
];

// 在 _evaluateMcpTool() 中添加检查
if (SAFE_COORDINATION_TOOLS.some(tool => toolName.startsWith(tool))) {
    return {
        decision: 'allow',
        reason: 'Coordination tool auto-allowed for cross-session communication'
    };
}
```

**理由**: 这些工具只用于向 AI Master 汇报状态，不会造成破坏性操作。

#### 第二部分：AI Master 会话特殊处理

**文件**: `server/claude-sdk.js` 的 `queryClaudeSDK` 函数

**改动**: 检测 AI Master 会话，注入编排工具到 allowedTools

```javascript
// 检测是否是 AI Master 会话
const isAIMasterSession = options.cwd?.includes('.claude-code-ui/ai-master');

if (isAIMasterSession) {
    const AI_MASTER_ORCHESTRATION_TOOLS = [
        // 项目和会话管理
        'mcp__claude-code-ui__list_projects',
        'mcp__claude-code-ui__add_project',
        'mcp__claude-code-ui__delete_project',
        'mcp__claude-code-ui__list_sessions',
        'mcp__claude-code-ui__get_active_sessions',
        'mcp__claude-code-ui__create_session',
        'mcp__claude-code-ui__send_message',
        'mcp__claude-code-ui__abort_session',
        'mcp__claude-code-ui__delete_session',

        // 权限管理
        'mcp__claude-code-ui__get_pending_permissions',
        'mcp__claude-code-ui__respond_to_permission',

        // 跨会话协调
        'mcp__claude-code-ui__get_pending_reports',
        'mcp__claude-code-ui__mark_report_handled',
        'mcp__claude-code-ui__get_message_stats',

        // 任务编排
        'mcp__claude-code-ui__create_orchestration_task',
        'mcp__claude-code-ui__update_orchestration_task',
        'mcp__claude-code-ui__list_orchestration_tasks',
        'mcp__claude-code-ui__get_ready_tasks',
        'mcp__claude-code-ui__get_orchestration_stats',
    ];

    sdkOptions.allowedTools = [
        ...(sdkOptions.allowedTools || []),
        ...AI_MASTER_ORCHESTRATION_TOOLS
    ];
}
```

**理由**: AI Master 是受信任的编排层，需要这些工具来管理多会话。

## 安全分析

### 改动后的权限矩阵

| 工具类型 | AI Master 会话 | 普通子会话 |
|---------|---------------|-----------|
| 协调工具 (report_to_master) | ✅ 自动允许 | ✅ 自动允许 |
| 编排工具 (create_session) | ✅ 自动允许 | ❌ 需要用户审批 |
| 读取工具 (Read/Glob) | ✅ 自动允许 (auto_safe) | ✅ 自动允许 (auto_safe) |
| 写入工具 (Edit/Write) | ❌ 需要用户审批 | ❌ 需要用户审批 |

### 风险评估

| 风险 | 等级 | 缓解措施 |
|-----|------|---------|
| 恶意 prompt 诱导 AI Master 创建大量会话 | 中 | AI Master CLAUDE.md 有明确指令约束 |
| 普通会话滥用协调工具 | 低 | report_to_master 只能发消息，不能执行操作 |
| AI Master 误审批危险操作 | 中 | 子会话的 Edit/Write 仍需文件 hook 或 UI 审批 |

## 实现步骤

1. [x] 更新 `server/claude-sdk.js` - 添加 AI Master 会话检测和工具注入（2026-01-31）
2. [x] 更新 `server/permission-evaluator.js` - 添加协调工具安全列表（2026-01-31）
3. [x] 修复 `src/components/ChatInterface.jsx` - 修复权限请求被错误丢弃的问题（2026-01-31）
   - **问题**: AI Master 的 Bash 权限请求因 `sessionId: null` 被错误过滤掉
   - **原因**: `isUnscopedPermissionRequest` 只检查 `pendingViewSessionRef.current`，但对已有会话（如 AI Master）此值为 `null`
   - **修复**: 增加 `isLoading` 检查，允许用户正在交互的会话接收无 sessionId 的权限请求
4. [ ] 测试验证:
   - [ ] AI Master 可以无超时调用 MCP 工具
   - [ ] AI Master 的 Bash 等原生工具权限请求正常显示 UI
   - [ ] 子会话可以正常使用 report_to_master
   - [ ] 普通会话仍需审批编排工具
5. [ ] 更新文档

## 相关文件

- `server/permission-evaluator.js` - 权限评估逻辑
- `server/claude-sdk.js` - SDK 集成和 canUseTool 实现
- `server/index.js` - AI Master 工作空间初始化
- `mcp-server/server.py` - MCP 工具定义
- `src/components/ChatInterface.jsx` - 前端权限请求处理和过滤

## 备选方案（已排除）

### 方案 A：全部 MCP 工具 auto-allow
- **排除原因**: 所有会话都有 MCP，会导致普通会话也能调用编排工具

### 方案 B：配置 settings.local.json
- **排除原因**: 该文件是 hooks 配置，不是 allowedTools 配置

### 方案 C：bypass_all 模式
- **排除原因**: 过于危险，跳过所有权限检查

## 方案限制说明

**本方案只解决问题2（AI Master MCP工具需要审批）**

即使实现本方案后，仍存在以下限制：
1. AI Master 仍需要用户发送消息才会轮询权限
2. 用户需要提示 AI Master 继续监控子会话
3. 没有持续的后台轮询机制

**临时解决办法**：用户在发起编排任务后，定期发送 "检查子会话状态并处理权限请求" 等消息给 AI Master。

**长期方案**：需要实现后台权限审批服务（方案B），这需要更大的架构改动。

---

## 附录：其他发现的问题

### 问题：子会话默认使用 Sonnet 模型（✅ 已解决）

**现状**：
```python
# mcp-server/server.py:147
model: Optional[str] = "claude-sonnet-4-20250514"
```

AI Master 调用 `create_session` 时如果不指定 model，默认使用 Sonnet。对于复杂实现任务，Sonnet 能力有限，可能导致：
- 代码质量不高
- 无法处理复杂逻辑
- 多次尝试失败

**已实现的解决方案**（2026-01-31）：

在 AI Master CLAUDE.md 中添加了 **Model Selection Guide**，指导 AI Master 根据任务复杂度选择模型：

| 复杂度 | 模型 | 适用场景 |
|--------|------|----------|
| 简单 | Haiku | 读取文件、格式化、简单搜索 |
| 中等 | Sonnet | 单文件修改、bug 修复、单元测试 |
| 复杂 | Opus | 多文件修改、架构设计、新功能实现 |

**决策规则**：
- 触及 3+ 文件的任务 → Opus
- 需要架构决策的任务 → Opus
- Sonnet 之前失败过的任务 → Opus
- 关键生产代码修改 → Opus

---

## 附录：P2 - 权限 Hook 超时后无 UI 回退（✅ 已解决）

### 问题描述

使用 `enable_permission_hook=true` 创建的会话，权限请求走文件 hook 路径：

```
会话需要权限 → ai-master-permission.py hook
    ↓
Hook 写入 pending 文件，等待 decision
    ↓
55秒超时，无人响应
    ↓
Hook 返回失败 → 会话收到 "Permission request timed out"
    ↓
❌ 没有回退到 UI 显示权限请求
```

### 影响

- 用户收到浏览器通知但看不到权限审批 UI
- 无法手动审批超时的权限请求
- 会话显示 "waiting_input" 但没有 Stop 按钮

### 已实现的解决方案（2026-01-31）

当文件 hook 超时时：

1. **取消原请求**: 发送 `claude-permission-cancelled` 取消 fileBasedHook 请求
2. **通知用户**: 发送 `claude-permission-timeout-fallback` 显示超时提示
3. **回退到 UI**: 继续执行标准 UI 权限审批流程

**修改的文件**:
- `server/claude-sdk.js`: 超时后取消原请求并发送通知
- `server/index.js`: 添加 `claude-permission-timeout-fallback` 到广播列表
- `src/components/ChatInterface.jsx`: 处理超时回退消息，显示提示通知

---

## 附录：P3 - AI Master 无法持续监控（✅ 已通过重新定位解决）

### 问题描述

AI Master 是 LLM 会话，不是持续运行的守护进程：
- 只在收到用户消息时才会执行代码
- 说 "I'm monitoring" 只是文字承诺
- 创建子会话后，AI Master 会话实际已结束
- 没有后台进程持续轮询 `get_pending_permissions`

### 核心认知

**LLM 不适合做实时监控**。这是架构层面的限制，不是 bug。

### 解决方案：重新定位 AI Master（2026-01-31）

不再试图让 AI Master 监控，而是改变其定位为 **"Fire and Forget" 编排者**：

| 原来的期望（错误） | 正确的定位 |
|-------------------|-----------|
| 持续监控子会话 | 一次性编排，然后结束 |
| 实时审批权限 | 设置好规则，让系统自动处理 |
| 等待任务完成 | 用户主动询问进度时才介入 |

### 实现的改动

1. **更新 AI Master CLAUDE.md**
   - 明确说明 "You are NOT a monitor"
   - 移除所有轮询/监控相关指导
   - 推荐使用 `permission_mode: "auto_safe"` + `enable_permission_hook: false`
   - 新的工作流：创建会话 → 告诉用户去 UI 查看 → 结束

2. **修改 create_session 默认参数**
   - `permission_mode` 默认改为 `"auto_safe"`（原为 `"manual"`）
   - `enable_permission_hook` 保持 `false`（不推荐使用）

3. **增强自动审批规则**
   - 添加更多安全的 Bash 命令到白名单
   - 包括：`git fetch`、`npm audit`、`docker ps`、lint/typecheck 命令等

### 新的工作流

```
用户: "实现 OAuth2 认证"
    ↓
AI Master (一次性):
  1. 分析任务复杂度 → 选择 Opus
  2. create_session(permission_mode: "auto_safe")
  3. 告诉用户: "已创建会话，你可以在 UI 中查看进度"
  4. 会话结束 ←（这是正常的！）
    ↓
子会话独立运行:
  - 安全操作 (Read/Glob) → 自动允许
  - 写操作 (Edit/Write) → UI 显示给用户审批
  - 危险操作 (rm -rf) → 自动拒绝
    ↓
用户: "任务完成了吗？"
    ↓
AI Master (新会话):
  1. get_active_sessions() → 查看状态
  2. 总结报告给用户
```

### 修改的文件

- `server/index.js`: 重写 AI_MASTER_CLAUDE_MD
- `mcp-server/server.py`: 修改 `create_session` 默认参数
- `server/permission-evaluator.js`: 扩展安全命令白名单

---

## 附录：P4 - 会话状态 UI 显示不清晰（✅ 已解决）

### 问题描述

- `waiting_input` 状态时没有 Stop 按钮
- 用户不知道会话是 "等待输入" 还是 "卡住了"
- 连续超时错误看起来像会话在运行

### 已实现的解决方案（2026-01-31）

1. **添加 "Session idle" 状态指示器**
   - 当会话不在加载状态时显示灰色状态条
   - 清晰标识会话处于空闲状态

2. **添加 "End Session" 按钮**
   - 即使会话不在加载状态也能结束会话
   - 用户可以强制结束卡住的会话

**修改的文件**:
- `src/components/ChatInterface.jsx`: 在 ClaudeStatus 组件下方添加空闲状态指示器和 "End Session" 按钮


