# Scheduler `target_session` 模式错误处理

**日期**: 2026-06-05
**Worktree**: `feature/scheduler-target-errors`
**作用域**: 调度器 `target_session` execution mode 的失败检测、自动暂停、UI 感知

## 背景

调度任务的 `execution_mode = 'target_session'` 模式下，任务每次触发都向一个固定的 `app_session_id` 发送 `send_msg`。

目前的错误处理缺陷（详见对话调研记录）：

1. **创建/更新时不校验 target_session_id**：可以用编造的 id 创建调度任务，问题被推迟到运行时才暴露。
2. **运行时失败不收敛**：session 不存在或被删除时，`sendMessage` 抛 HTTP 500，仅写 `job_runs.error` + 服务器日志；job 仍是 `active`，下一个 cron tick 继续重试，UI 看上去一切正常。
3. **UI 不可见**：用户无法在调度面板上看到"最近一次执行结果"，failure 状态需要点进 run 历史才能发现。

`sticky_session` 模式有自带 fallback（创建新会话顶替），不在本次修复范围。

## 设计决策

| #   | 决策点                    | 选择                                      | 理由                                                         |
| --- | ------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| D1  | 自动暂停的状态语义        | 复用 `paused` + 新增 `paused_reason` 字段 | 状态机不变，UI 上靠字段区分手动/系统暂停                     |
| D2  | 失败阈值                  | 固定 3 次连续失败                         | 简单，无配置面                                               |
| D3  | 连续失败计数来源          | 动态查 `job_runs`，不加缓存计数列         | 一致性强，单查询成本可接受                                   |
| D4  | UI 状态来源               | `listJobs` SQL JOIN `job_runs` 一次性带出 | 避免 N+1                                                     |
| D5  | 创建校验范围              | 仅 `target_session` 模式                  | `sticky_session` 的 `target_session_id` 是可选初始绑定，不验 |
| D6  | `skipped` 语义            | 中性，既不 +1 也不重置                    | `skipped` 是 "上次还在跑而跳过"，不是失败信号                |
| D7  | session 删除时的 job 处理 | **不级联**、**不静默暂停**                | agent 可调 update 重新指向新会话；失败由计数器机制接管       |

## Schema 改动

```sql
-- 新字段 1：暂停原因
ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;
-- 取值: NULL（active 时）| 'manual' | 'consecutive_failures'

-- 新字段 2：上次恢复时间戳，用于计数重置点
ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT NOT NULL DEFAULT (datetime('now'));
```

为什么需要 `last_resumed_at`：连续失败计数走动态 SQL（D3），如果不限定时间窗口，用户手动 resume 一个 auto-paused job 之后，前 3 次失败的 `job_runs` 还在表里，下一次触发立刻又超阈值。`last_resumed_at` 在状态从非 `active` 转为 `active` 时刷新（包括创建、用户 resume、agent 经过 update_job 重新激活）。

## 后端改动

### 1. `server/database/scheduler.ts`

**新增类型**：

```ts
export type PausedReason = 'manual' | 'consecutive_failures';

export interface ScheduledJob {
  // ... existing fields
  paused_reason: PausedReason | null;
  last_resumed_at: string;
}

export interface ScheduledJobWithRuntime extends ScheduledJobWithHuman {
  last_run_status: RunStatus | null;
  last_run_at: string | null;
  last_run_error: string | null;
}
```

**新增/修改函数**：

```ts
// 计算连续失败数（从 last_resumed_at 开始，被任意 completed run 打断则归零）
function countConsecutiveFailures(jobId: string): number;

// 状态变更走统一入口，自动维护 paused_reason 和 last_resumed_at
function setJobStatus(id: string, status: JobStatus, reason?: PausedReason | null): void;
//   active   -> reason 必须 null；同时更新 last_resumed_at = now()
//   paused   -> reason 必填（'manual' 或 'consecutive_failures'）
//   completed-> reason 必须 null

// listJobs 改为 LEFT JOIN job_runs 子查询，返回 ScheduledJobWithRuntime[]
function listJobs(projectPath?: string): ScheduledJobWithRuntime[];
function getJob(id: string): ScheduledJobWithRuntime | null; // 同样带 runtime 字段
```

**`createJob` 校验**（D5）：

```ts
if (params.execution_mode === 'target_session') {
  if (!params.target_session_id) {
    throw new Error('target_session_id is required for target_session mode');
  }
  const exists = db
    .prepare('SELECT 1 FROM app_sessions WHERE app_session_id = ? AND project_path = ?')
    .get(params.target_session_id, params.project_path);
  if (!exists) {
    throw new Error(
      `target_session '${params.target_session_id}' not found in project '${params.project_path}'`
    );
  }
}
```

**`updateJob` 校验**：

- 当 `execution_mode` 改为 `target_session`，或 `target_session_id` 显式变更时，跑同样校验。
- 内部调用 `setTargetSessionId`（sticky_session fallback 用）**不**走该校验，因为是程序产生的新 session id，必然存在。

### 2. `server/services/scheduler.ts`

`fireJob` 的 catch 块之后追加：

```ts
} catch (err) {
  const errorMsg = err instanceof Error ? err.message : String(err);
  updateJobRun(runId, 'failed', undefined, errorMsg);
  log.error('job fire failed', { jobId: job.id, name: job.name, error: errorMsg });

  // NEW: 连续失败自动暂停
  const failures = countConsecutiveFailures(job.id);
  if (failures >= FAILURE_THRESHOLD) {
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    log.warn('job auto-paused after consecutive failures', {
      jobId: job.id,
      failures,
      threshold: FAILURE_THRESHOLD,
    });
  }
  throw err;
}
```

常量：`const FAILURE_THRESHOLD = 3;`（文件顶层，便于测试覆盖）。

### 3. `server/routes/internal/scheduler.ts`

- POST `/scheduler` / PUT `/scheduler/:id`：依赖 `createJob` / `updateJob` 抛错经现有 try/catch 转为 400 + message。
- PUT `/scheduler/:id/status`（resume / pause 接口）：调用新签名的 `setJobStatus(id, status, reason?)`。前端 manual pause 时传 `reason='manual'`；resume 时传 `reason=null`。
- listJobs 路由响应自动包含 runtime 字段。

## 前端改动

### 1. `src/components/Scheduler/*`（具体组件名以代码为准）

**Job 卡片状态展示**（参考用户提供的截图，绿色圆点位置）：

| 条件                                                              | 圆点颜色     | 文字标记                       |
| ----------------------------------------------------------------- | ------------ | ------------------------------ |
| `status === 'active' && last_run_status !== 'failed'`             | 绿色（现状） | 无                             |
| `status === 'active' && last_run_status === 'failed'`             | 黄色         | "上次失败"（hover 显示 error） |
| `status === 'paused' && paused_reason === 'manual'`               | 灰色（现状） | "已暂停"                       |
| `status === 'paused' && paused_reason === 'consecutive_failures'` | 红色         | "⚠ 连续失败已暂停（点击恢复）" |
| `status === 'completed'`                                          | 蓝色（现状） | 无                             |

**Tooltip 信息**：失败状态下 hover 显示 `last_run_error`（截断到 200 字），点击展开完整。

**Resume 行为**：用户从 `consecutive_failures` 状态点 "恢复" → 调 status PUT 接口 → 后端清 `paused_reason` 并刷新 `last_resumed_at`。前端不需要额外确认弹窗（按用户偏好简化）。

### 2. API client / type sync

- 前端 ScheduledJob 类型加 `paused_reason`、`last_run_status`、`last_run_at`、`last_run_error`、`last_resumed_at`。

## 数据迁移

旧库的 `scheduled_jobs` 行：

- `paused_reason` 默认 NULL（active job 本来就该 NULL；现有 paused job 视为 'manual'，迁移时 backfill）
- `last_resumed_at` DEFAULT `datetime('now')`，老行迁移时取 `updated_at` 作为兜底

迁移 SQL（放进 init.sql ADD COLUMN 之后的一次性 UPDATE）：

```sql
UPDATE scheduled_jobs SET paused_reason = 'manual'
  WHERE status = 'paused' AND paused_reason IS NULL;
UPDATE scheduled_jobs SET last_resumed_at = COALESCE(updated_at, created_at)
  WHERE last_resumed_at IS NULL OR last_resumed_at = '';
```

注意：项目用 `init.sql` 的 `CREATE TABLE IF NOT EXISTS` + `ADD COLUMN`（已有先例可参考别的表迁移做法）。

## 测试

**回归测试（必须先红再绿）**：

1. `server/__tests__/regressions/scheduler-target-session-validation.test.ts`
   - 用不存在的 target_session_id 创建 target_session job → 400 + 明确错误
   - 用同 project 的合法 session id 创建 → 201
   - 同 id 但跨 project → 400
   - sticky_session 模式传不存在的 target_session_id → 不校验，正常创建
   - update job 把 execution_mode 切到 target_session 但 target_session_id 是无效值 → 400

2. `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts`
   - 模拟一个 target_session job，连续 fire 3 次失败 → 第 3 次后 status=paused, paused_reason='consecutive_failures'
   - 中间穿插一次 completed run → 计数归零，后续再 fail 3 次才暂停
   - skipped 不影响计数
   - 手动 resume 后 `last_resumed_at` 刷新，之前的失败 run 不再计入
   - sticky_session 模式连续失败**不**触发暂停（因为有 fallback，每次都会"成功"换新 session；本测试主要验证 target_session 才触发）

3. `server/__tests__/regressions/scheduler-list-runtime-fields.test.ts`
   - `listJobs` 返回 job 包含 last_run_status / last_run_at / last_run_error
   - 没有任何 run 时三字段为 null
   - 多个 run 时取最近一条

4. 前端可选：现有 Scheduler 组件测试加一条快照测试，覆盖红色 paused 状态的渲染。

## 非目标 / Out of Scope

- 不修改 `sticky_session` 模式的任何行为
- 不级联清理 session 删除时的相关 job
- 不引入 master_messages / WebSocket 主动通知；只靠 UI 拉取
- 不支持 per-job 自定义失败阈值

## 风险与缓解

- **风险**：动态计数 SQL 在 job_runs 表很大时变慢
  - **缓解**：`idx_job_runs_job ON job_runs(job_id, created_at)` 已存在；查询带 `fired_at > last_resumed_at` 过滤；LIMIT 不需要（COUNT 走索引扫描有界）
- **风险**：迁移 SQL 重复执行
  - **缓解**：SQLite `ADD COLUMN` 不幂等，但项目可能用了 try/catch 包装；按现有迁移模式实现，写计划时确认
- **风险**：用户 resume 后立刻又失败导致很快又被暂停
  - **可接受**：这是设计意图。3 次仍失败说明问题没解决
