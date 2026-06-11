---
kind: spec
status: proposed
owner: dingfei
created: 2026-05-21
updated: 2026-05-21
supersedes: []
superseded_by: []
relates_to: []
---

# Spec: Cron Job Visibility in CCUI

**Status**: Proposed  
**Date**: 2026-05-21  
**Priority**: Medium

---

## 背景与动机

Claude Code 的 `CronCreate` 工具允许在 session 中创建定时任务。当 `durable: true` 时，任务会持久化到 `.claude/scheduled_tasks.json`，理论上可跨 session 存活。

然而用户目前在 CCUI 中完全看不到：

- 当前 session 有哪些 cron job
- 它们是否处于活跃状态
- 上次触发时间 / 下次触发时间
- 任务是否因 session 退出而停止

这导致用户不知道 cron job 是否还在运行，也无法管理它们。

---

## 生命周期调查结论

调查基于 CCUI 源码（2026-05-21）。

### Claude Code 子进程生命周期

| 事件                                        | 子进程行为                                             |
| ------------------------------------------- | ------------------------------------------------------ |
| 一轮对话结束（idle）                        | **继续存活**，保持 idle 等待下一条消息                 |
| WebSocket 断连（浏览器关闭）                | 子进程**继续存活**，只从 connectedClients 移除         |
| 浏览器 persistent query 超时（5min 无活动） | persistent query 关闭，但 session 仍在 activeSessions  |
| 显式 abort（`/abort-session`）              | 子进程 SIGTERM                                         |
| CCUI 服务关闭                               | `gracefulCleanup()` 对所有 activeSessions 发送 SIGTERM |

**结论**：cron job 在对话间隙（idle 状态）可以正常触发，但 **CCUI 重启后所有子进程都被杀掉**，cron 调度停止。

### CCUI 重启后的恢复机制

**CCUI 完全没有** `scheduled_tasks.json` 的加载/恢复逻辑。重启后：

1. 所有 Claude Code 子进程 SIGTERM
2. `activeSessions` Map 清空
3. 数据库中只有 session 元数据（标题、摘要），没有活跃进程状态
4. `.claude/scheduled_tasks.json` 文件存在，但没有任何机制读取并恢复调度

用户必须**手动打开新 session**，Claude Code REPL 重新启动后才会加载并恢复 scheduled_tasks.json 中的 cron job。

### Session 超时

- **浏览器 persistent query**：5 分钟空闲后超时（`BROWSER_KEEP_ALIVE_MS = 300000ms`）
- **Harness Generator**：30 分钟超时
- **Harness Evaluator**：15 分钟超时
- **普通对话 session**：无超时，会永久保持在 activeSessions（直到服务重启）

---

## 需求定义

### 目标

在 CCUI UI 中展示 cron job 的状态，让用户知道定时任务是否存在、是否活跃、何时触发。

### 用户故事

1. 作为用户，我想看到当前 session 中已注册的 cron job 列表
2. 作为用户，我想看到每个 cron job 的 cron 表达式和下次触发时间
3. 作为用户，我想知道 cron job 是否因 session 不活跃而暂停（需要手动恢复）
4. 作为用户，我想在 CCUI 重启后得到提示："有 N 个 durable cron job 等待恢复，打开对应 session 继续"

---

## 方案设计

### 数据来源

**`.claude/scheduled_tasks.json`**（存放在各 project path 下）

文件结构（从 Claude Code CLI 文档推断）：

```json
[
  {
    "id": "uuid",
    "cron": "50 10 * * *",
    "prompt": "...",
    "recurring": true,
    "durable": true,
    "createdAt": "...",
    "lastFiredAt": "...",
    "sessionId": "..."
  }
]
```

### 展示位置

**Option A（推荐）**：在 Session 详情面板增加 "Scheduled Tasks" 折叠区域  
**Option B**：全局 sidebar 的 "Cron Jobs" 标签页，展示所有 project 的任务

### 展示内容

每条 cron job 显示：

- Cron 表达式（人类可读，如 "每天 10:50"）
- Prompt 前 60 字符预览
- 状态：`active`（session 在线）/ `suspended`（session 不活跃）/ `pending-recovery`（CCUI 重启后）
- 下次触发时间（基于 cron 表达式计算）
- 上次触发时间（如果 `lastFiredAt` 存在）

### CCUI 重启恢复提示

服务启动时，扫描所有 project 下的 `.claude/scheduled_tasks.json`：

- 如有 durable 任务，在 session 列表旁显示提示 badge
- 点击后引导用户打开对应 session（Claude Code REPL 重启后自动恢复调度）

---

## 实现路径

### Phase 1：只读展示（低风险）

1. **后端**：新增 `GET /api/projects/:id/scheduled-tasks` 接口
   - 读取对应 project path 下的 `.claude/scheduled_tasks.json`
   - 返回任务列表 + 对应 session 是否活跃（查 activeSessions）

2. **前端**：在 Session 详情面板增加 Scheduled Tasks 卡片
   - 展示任务列表
   - 计算下次触发时间（可用 `cronstrue` 库做人类可读转换）

3. **重启提示**：服务启动时扫描 scheduled_tasks.json，写入内存；前端通过现有 status API 获取

### Phase 2：交互功能（可选）

- 支持从 UI 删除 cron job（写回 scheduled_tasks.json）
- 支持从 UI 手动触发一次 cron job（通过向对应 session 发消息）
- 历史触发记录

---

## 不在本 spec 范围内

- CCUI 自动恢复 cron 调度（不劫持 Claude Code CLI 内部机制）
- 跨 session 的 cron job 共享
- Cron job 编辑（修改表达式、prompt）

---

## 依赖与风险

| 风险                              | 说明                              | 缓解                               |
| --------------------------------- | --------------------------------- | ---------------------------------- |
| `scheduled_tasks.json` 格式未公开 | 依赖 CLI 内部格式，可能随版本变化 | 读取时做容错，字段缺失时降级展示   |
| session 与 cron job 的关联性      | 任务可能跨 session，关联不准确    | Phase 1 只展示文件内容，不强制关联 |
| 文件不存在                        | 没有 cron job 时文件不存在        | 接口返回空数组，前端不展示区域     |
