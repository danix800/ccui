# Scheduler V2 — Frontend UI + Job Runs Cleanup

## Overview

为 V1 调度器增加前端可视化界面和执行记录自动清理。

### 范围

1. **FloatingScheduler 面板** — 可拖拽浮动窗口，展示调度任务列表、执行历史、操作按钮
2. **项目列表标识** — 侧边栏项目行上显示调度任务指示器
3. **FAB 入口** — 右侧 FAB 栏新增"调度"按钮
4. **job_runs 清理** — 后端自动清理 30 天前的执行记录
5. **前端 API hook** — `useSchedulerJobs` 数据获取

### 非范围

- 前端创建/编辑调度任务（通过 MCP 工具操作）
- 事件驱动触发
- Claude Code 原生 scheduled_tasks.json 的展示（已有 ScheduledTasksPopover，保持不变）

---

## Architecture

```mermaid
%%{init: {'theme': 'dark'}}%%
graph LR
    subgraph "Frontend"
        A["FAB Button<br/>'调度'"]
        B["Project Header<br/>Indicator"]
        C["FloatingScheduler<br/>Panel"]
        D["useSchedulerJobs<br/>Hook"]
    end
    subgraph "Backend"
        E["REST API<br/>/api/internal/scheduler"]
        F["SchedulerService<br/>cleanup tick"]
    end

    A -->|"toggle"| C
    B -->|"click → open + filter"| C
    C -->|"data"| D
    D -->|"authenticatedFetch"| E
    F -->|"DELETE old runs"| E

    style A fill:#4a9eff,color:#fff
    style B fill:#4a9eff,color:#fff
    style C fill:#8b5cf6,color:#fff
    style D fill:#10b981,color:#fff
    style E fill:#f59e0b,color:#fff
    style F fill:#f59e0b,color:#fff
```

---

## 1. useSchedulerJobs Hook

### 文件

`src/hooks/useSchedulerJobs.ts`

### 接口

```typescript
export interface SchedulerJob {
  id: string;
  name: string;
  project_path: string;
  prompt: string;
  schedule_type: 'cron' | 'one_shot';
  cron_expr: string | null;
  cron_human: string | null;
  next_fire_time: string | null;
  execution_mode: 'new_session' | 'sticky_session' | 'target_session';
  target_session_id: string | null;
  model: string;
  permission_mode: string;
  status: 'active' | 'paused' | 'completed';
  skip_if_running: boolean;
  expires_at: string | null;
  max_runs: number | null;
  run_count: number;
  created_at: string;
  updated_at: string;
}

export interface JobRun {
  id: string;
  job_id: string;
  fired_at: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  session_id: string | null;
  error: string | null;
  completed_at: string | null;
}

export interface UseSchedulerJobsReturn {
  jobs: SchedulerJob[];
  loading: boolean;
  refresh: () => Promise<void>;
  pauseJob: (jobId: string) => Promise<void>;
  resumeJob: (jobId: string) => Promise<void>;
  triggerJob: (jobId: string) => Promise<void>;
  deleteJob: (jobId: string) => Promise<void>;
  getJobRuns: (jobId: string, limit?: number) => Promise<JobRun[]>;
}
```

### 行为

- 调用 `GET /api/internal/scheduler/jobs` 获取全量任务列表
- 轮询间隔 30s
- 智能刷新：计算最近的 `next_fire_time`，在其之前安排精确 refresh（复用 `useScheduledTasks` 的定时器模式）
- 操作方法（pause/resume/trigger/delete）调用对应 REST 端点后自动 refresh
- `getJobRuns` 按需调用（展开行时），不参与轮询

### 与 useScheduledTasks 的关系

两个 hook 完全独立：

- `useScheduledTasks` → Claude Code 的 `.claude/scheduled_tasks.json`（只读展示）
- `useSchedulerJobs` → CCUI 调度器的 SQLite 数据（CRUD 操作）

---

## 2. FloatingScheduler 面板

### 文件

`src/components/FloatingScheduler.tsx`

### 遵循 FloatingHarness 模式

- 可拖拽（`useDraggable`）
- 可调整大小（`useResizable`）
- 最小化/最大化/关闭
- localStorage 持久化位置和可见性
- Z-index 管理（`bringToFront()`）

### 面板结构

```
┌──────────────────────────────────────────────┐
│ ⏱ 调度任务  [3 active]     [_] [□] [×]      │  ← 标题栏（可拖拽）
├──────────────────────────────────────────────┤
│ 筛选: [全部 ▾]  项目: [全部 ▾]               │  ← 筛选栏
├──────────────────────────────────────────────┤
│ ● 每日AI热点扫描                              │
│   cron: 0 10 * * * (Daily at 10:00)          │
│   下次: 2h 15m | 已执行: 5次 | sticky        │
│   [⏸ 暂停] [▶ 触发] [🗑 删除]                │
│   ▼ 执行历史                                 │
│   ┌────────────────────────────────────────┐ │
│   │ 10:00 ✓ completed  app-xxx  (32s)     │ │
│   │ 10:00 ✓ completed  app-yyy  (28s)     │ │
│   │ 10:00 ⊘ skipped    —        —         │ │
│   └────────────────────────────────────────┘ │
├──────────────────────────────────────────────┤
│ ○ 明天检查PR状态               [已完成]       │
│   one_shot: 2026-05-29 12:00                 │
│   已执行: 1次 | new_session                   │
└──────────────────────────────────────────────┘
```

### 组件拆分

| 组件                | 文件                    | 职责                          |
| ------------------- | ----------------------- | ----------------------------- |
| `FloatingScheduler` | `FloatingScheduler.tsx` | 窗口容器（拖拽/缩放/标题栏）  |
| `SchedulerJobList`  | 同文件内                | 任务列表 + 筛选               |
| `SchedulerJobRow`   | 同文件内                | 单个任务行（信息 + 操作按钮） |
| `JobRunsHistory`    | 同文件内                | 展开的执行历史列表            |

### 任务行元素

| 元素     | 渲染规则                                                      |
| -------- | ------------------------------------------------------------- |
| 状态指示 | `●` 绿 = active, `◐` 黄 = paused, `○` 灰 = completed          |
| 名称     | 粗体文本                                                      |
| 调度信息 | cron: 表达式 + 可读文本; one_shot: 目标时间                   |
| 倒计时   | `next_fire_time` 转为 "Xh Ym" 格式，completed 时显示 "已完成" |
| 执行计数 | `run_count` / `max_runs`（无限时只显示 run_count + "次"）     |
| 执行模式 | `new_session` / `sticky` / `target` 标签                      |
| Model    | 仅当非默认值时显示                                            |
| 操作按钮 | 暂停(active时)/恢复(paused时), 触发(始终可用), 删除(始终可用) |

### 操作交互

| 操作 | 调用                     | UI 反馈                      |
| ---- | ------------------------ | ---------------------------- |
| 暂停 | `POST /jobs/:id/pause`   | 按钮变为"恢复"，状态徽章变黄 |
| 恢复 | `POST /jobs/:id/resume`  | 按钮变为"暂停"，状态徽章变绿 |
| 触发 | `POST /jobs/:id/trigger` | 短暂 loading 状态，刷新列表  |
| 删除 | `DELETE /jobs/:id`       | 确认对话框 → 从列表移除      |

### 执行历史行

| 元素     | 渲染                                                                |
| -------- | ------------------------------------------------------------------- |
| 触发时间 | `fired_at` 格式化为 HH:MM                                           |
| 状态图标 | ✓ completed (绿), ✗ failed (红), ⊘ skipped (灰), ◎ running (蓝动画) |
| 会话链接 | `session_id` 可点击 → 跳转到该会话                                  |
| 耗时     | `completed_at - fired_at` 格式化为 "Xs" 或 "Xm Ys"                  |
| 错误     | failed 时展开显示 `error` 文本                                      |

### 筛选

- **状态筛选**：全部 / 活跃 / 已暂停 / 已完成（前端过滤，不发请求）
- **项目筛选**：下拉列表，数据源是 jobs 中出现的 `project_path` 去重。选择后前端过滤。

---

## 3. 项目列表标识

### 文件

修改 `src/components/sidebar/components/DesktopProjectHeader.tsx`

### 行为

在现有 `ScheduledTasksPopover`（Claude Code 原生任务）旁边，增加 CCUI 调度器的指示器：

- 调用 `useSchedulerJobs` 获取当前项目的任务（按 `project_path` 过滤）
- 有 active 调度任务时显示 `Calendar` 图标（lucide-react）+ 绿色圆点
- 点击图标 → dispatch `toggle-scheduler` 自定义事件，事件 detail 携带 `{ projectPath }`。ChatInterface 监听此事件，打开面板并将 `filterProjectPath` 传给 FloatingScheduler。

### 与现有 Timer 图标的区分

| 指示器        | 图标                     | 数据源              | 含义                                  |
| ------------- | ------------------------ | ------------------- | ------------------------------------- |
| 现有 Timer    | `Timer` (lucide)         | `useScheduledTasks` | Claude Code 原生 scheduled_tasks.json |
| 新增 Calendar | `CalendarClock` (lucide) | `useSchedulerJobs`  | CCUI 调度器任务                       |

---

## 4. FAB 入口

### 文件

修改 `src/features/chat/components/ChatInterface.tsx`

### 行为

在现有 FAB 按钮列表中（任务按钮之后）新增：

```
调度  ⏱  ← 新按钮
```

- 状态变量：`showScheduler` / `setShowScheduler`
- localStorage key：`'showScheduler'`
- 自定义事件：`'toggle-scheduler'`（供项目列表标识触发）
- 翻译 key：`fab.scheduler`
- 图标：`CalendarClock`（与项目列表标识一致）
- 点击切换 `FloatingScheduler` 可见性

### FloatingScheduler 渲染

在 ChatInterface 中与其他浮动面板同级条件渲染：

```tsx
{
  showScheduler && (
    <FloatingScheduler
      visible={showScheduler}
      onClose={() => setShowScheduler(false)}
      onNavigateToSession={(sid) => onNavigateToSession('', sid)}
    />
  );
}
```

---

## 5. job_runs 清理

### 文件

修改 `server/services/scheduler.ts`

### 行为

在 SchedulerService 的 `tick()` 方法中增加低频清理逻辑：

```typescript
private lastCleanupAt = 0;
private readonly CLEANUP_INTERVAL = 24 * 60 * 60 * 1000; // 24h
private readonly RETENTION_DAYS = 30;

// 在 tick() 末尾:
if (Date.now() - this.lastCleanupAt > this.CLEANUP_INTERVAL) {
  this.cleanupOldRuns();
  this.lastCleanupAt = Date.now();
}
```

清理 SQL：

```sql
DELETE FROM job_runs
WHERE completed_at IS NOT NULL
  AND completed_at < datetime('now', '-30 days')
```

- 只清理已终结的记录（`completed_at IS NOT NULL`），不清理 `running` 状态的
- 清理后 log.info 记录删除行数
- 服务启动时不立即清理，等第一个 24h 后再执行（避免启动时额外负载）

### 环境变量

- `SCHEDULER_RETENTION_DAYS`：自定义保留天数，默认 30

---

## 6. 后端 REST API 补充

V1 已有完整的 CRUD API，V2 前端直接使用。唯一需要补充的：

### GET /api/internal/scheduler/jobs 增加 `cron_human` 字段

V1 的 `listJobs` 返回原始 `cron_expr` 但没有人类可读文本。前端需要 `cron_human` 字段。

修改 `server/database/scheduler.ts` 的 `listJobs` 和 `getJob`，调用 `cronToHuman(cron_expr)` 填充 `cron_human` 字段。

---

## Acceptance Criteria

### AC-1: FloatingScheduler 面板

| #    | 条件                         | 验证                                                   |
| ---- | ---------------------------- | ------------------------------------------------------ |
| 1.1  | 面板可通过 FAB 按钮打开/关闭 | 点击"调度"按钮 → 面板显示/隐藏                         |
| 1.2  | 面板可拖拽移动               | 拖拽标题栏 → 面板跟随移动                              |
| 1.3  | 面板可调整大小               | 拖拽边角 → 面板缩放                                    |
| 1.4  | 面板状态持久化               | 关闭页面 → 重新打开 → 面板位置/大小/可见性恢复         |
| 1.5  | 面板显示所有调度任务         | 创建多个任务 → 全部显示在列表中                        |
| 1.6  | 状态筛选正常工作             | 选择"活跃" → 只显示 active 任务                        |
| 1.7  | 项目筛选正常工作             | 选择特定项目 → 只显示该项目的任务                      |
| 1.8  | 暂停操作生效                 | 点击暂停 → 任务状态变为 paused，按钮变为"恢复"         |
| 1.9  | 恢复操作生效                 | 点击恢复 → 任务状态变为 active，倒计时重新显示         |
| 1.10 | 触发操作生效                 | 点击触发 → 60s 内产生新的 run 记录                     |
| 1.11 | 删除操作带确认               | 点击删除 → 确认对话框 → 确认后任务从列表消失           |
| 1.12 | 执行历史可展开               | 点击任务行的历史按钮 → 展开显示最近 10 条 run          |
| 1.13 | 会话链接可点击               | 点击 run 的 session_id → 导航到该会话                  |
| 1.14 | 倒计时实时更新               | next_fire_time 的倒计时每秒递减                        |
| 1.15 | 自动刷新                     | 任务被触发后列表自动更新（30s 内或触发时间前精确刷新） |

### AC-2: 项目列表标识

| #   | 条件                     | 验证                                                  |
| --- | ------------------------ | ----------------------------------------------------- |
| 2.1 | 有调度任务的项目显示图标 | 为项目创建调度任务 → 项目行出现 CalendarClock 图标    |
| 2.2 | 无调度任务的项目不显示   | 没有任务的项目 → 无图标                               |
| 2.3 | 点击图标打开面板并筛选   | 点击 → FloatingScheduler 打开，项目筛选自动选中该项目 |

### AC-3: FAB 入口

| #   | 条件                 | 验证                                      |
| --- | -------------------- | ----------------------------------------- |
| 3.1 | FAB 中出现"调度"按钮 | 展开 FAB → 看到调度按钮（在任务按钮之后） |
| 3.2 | 按钮状态与面板同步   | 面板打开时按钮高亮为蓝色                  |
| 3.3 | i18n 正确            | 中文显示"调度"，英文显示"Scheduler"       |

### AC-4: job_runs 清理

| #   | 条件                    | 验证                                         |
| --- | ----------------------- | -------------------------------------------- |
| 4.1 | 30 天前的记录被自动删除 | 插入 old 记录 → 等 cleanup tick → 记录被删除 |
| 4.2 | running 记录不被删除    | 有 running 状态的老记录 → cleanup 后仍存在   |
| 4.3 | 清理日志输出            | 清理执行后 log.info 包含删除行数             |

### AC-5: API 补充

| #   | 条件                      | 验证                                                     |
| --- | ------------------------- | -------------------------------------------------------- |
| 5.1 | GET /jobs 返回 cron_human | 创建 cron 任务 → GET 返回 `cron_human: "Daily at 10:00"` |

### AC-6: 代码质量

| #   | 条件                                | 验证                             |
| --- | ----------------------------------- | -------------------------------- |
| 6.1 | `npm run check` 通过                | typecheck + lint + format 全通过 |
| 6.2 | 现有 ScheduledTasksPopover 不受影响 | Claude Code 原生任务展示功能正常 |
| 6.3 | 无新增安全漏洞                      | API 调用使用 authenticatedFetch  |
