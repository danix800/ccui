# AI Master 跨会话协调机制设计

> 本文档记录关于 AI Master 跨 worktree/session 协调任务的思考和设计。

## 问题背景

当前 AI Master 可以：
- 监管项目/会话
- 向项目会话发起任务
- 指导执行、监管、测试效率/效果

但存在一个未解决的问题：**子会话如何向其他会话或 AI Master 反馈问题/请求协调？**

## 场景示例

假设在 `ai-master` worktree 中工作时，发现了一个前端问题：

1. `ai-master` 分支专注于 AI Master 功能开发
2. 前端问题应该在 `frontend` worktree 中处理更合适
3. 问题：如何协调这个跨 worktree 的任务？

## 当前局限

```
┌─────────────────┐
│   AI Master     │  ← 可以向下发起任务
│   (监管者)       │
└────────┬────────┘
         │ 单向
         ▼
┌─────────────────┐     ┌─────────────────┐
│  ai-master      │     │   frontend      │
│  session        │  ?  │   session       │
└─────────────────┘     └─────────────────┘
         │
         └─── 子 session 发现问题，如何协调到其他 session？
```

## 设计思考

### 方案 A: 子会话直接向 AI Master 报告

```
子 Session → 报告问题 → AI Master → 协调/调度 → 目标 Session
```

**优点**:
- 架构清晰，AI Master 作为中央协调者
- 所有决策经过 AI Master 审核

**缺点**:
- 可能成为效率瓶颈
- AI Master 需要持续在线

### 方案 B: 子会话之间直接通信

```
子 Session A ←→ 子 Session B
```

**优点**:
- 效率高，无需经过中间层

**缺点**:
- 缺乏统一监管
- 可能导致混乱

### 方案 C: 混合模式（推荐）

```
1. 紧急/简单问题: 子 Session 可直接创建 Issue 到目标项目
2. 复杂协调任务: 通过 AI Master 统一调度
3. AI Master 定期汇总和审核跨会话活动
```

## 实现要点

### 1. 消息传递机制

需要实现子 session 向 AI Master 发送消息的能力：

```javascript
// MCP 工具: report_to_master
async function report_to_master({
  type: 'issue_found' | 'help_needed' | 'task_completed',
  summary: string,
  details: object,
  suggested_target?: string  // 建议处理的 worktree/session
})
```

### 2. AI Master 任务队列

AI Master 需要维护一个任务/消息队列：

```javascript
// AI Master 可以查询的消息队列
const pendingMessages = [
  {
    from: 'ai-master-session',
    type: 'issue_found',
    summary: 'Frontend bug discovered',
    suggested_target: 'frontend',
    timestamp: '...'
  }
];
```

### 3. 任务委派机制

AI Master 收到消息后的处理流程：

1. 评估问题性质和紧急程度
2. 确定最佳处理 worktree/session
3. 创建或复用目标 session
4. 委派任务并设置监控
5. 跟踪完成状态

## 待讨论问题

1. **效率 vs 控制的平衡**: 子会话应该有多大的自主权？
2. **AI Master 可用性**: 如果 AI Master 不在线怎么办？
3. **优先级机制**: 如何处理多个并发的协调请求？
4. **审计和可追溯性**: 如何记录所有跨会话的协调活动？

## 下一步

- [x] 完成 AI Master sessionId 超时 bug 修复 ✅ (2026-01-30)
- [ ] 设计并实现 `report_to_master` MCP 工具
- [ ] 实现 AI Master 消息队列
- [ ] 测试跨会话协调流程

---

*创建时间: 2026-01-30*
*状态: 设计讨论中*
