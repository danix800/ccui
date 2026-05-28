# CCUI Scheduler Service — Design Spec

## Overview

CCUI 自有的后台任务调度器。独立于 Claude Code CLI 的 `scheduled_tasks.json`。持久化到 SQLite，服务重启后自动恢复，通过 MCP 工具暴露给系统内所有会话。

### 动机

1. Claude Code 的 `CronCreate` / `ScheduleWakeup` 依赖会话存活，CCUI 重启后任务丢失
2. 触发精度/可靠性不够
3. 仅限会话内使用，非全局系统能力

### 目标

- 支持 cron 定时 + one-shot 一次性任务
- 3 种执行模式：每次新建会话 / sticky 复用会话 / 指定已有会话
- 重叠保护 + 过期/限次
- MCP 工具 → REST API → 后端 SchedulerService
- 60s 轮询 tick，服务重启天然 catch-up

### 非目标（V2+）

- 事件驱动触发（webhook → fire）
- 链式任务（A 完成后触发 B）
- Shell command 执行（用会话 + prompt 代替）
- 并发限制（V1 不限制，但记录执行状态供未来使用）

---

## Architecture

```mermaid
%%{init: {'theme': 'dark'}}%%
graph LR
    subgraph "MCP / REST"
        A["MCP tools<br/>scheduler_*"]
        B["REST API<br/>/api/internal/scheduler"]
    end
    subgraph "Backend"
        C["SchedulerService<br/>setInterval 60s"]
        D["SQLite<br/>scheduled_jobs<br/>job_runs"]
    end
    subgraph "Execution"
        E["new_session()"]
        F["send_msg()"]
    end

    A -->|"HTTP"| B
    B -->|"CRUD"| D
    C -->|"tick: query"| D
    C -->|"fire"| E
    C -->|"fire"| F
    E -->|"result"| D
    F -->|"result"| D
```

**核心组件**：

| Component            | Responsibility                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SchedulerService** | 后端单例，`setInterval(60_000)` 轮询，服务启动时从 DB 加载并开始 tick                                                                                         |
| **SQLite tables**    | `scheduled_jobs`（任务定义）+ `job_runs`（执行记录）                                                                                                          |
| **REST API**         | CRUD + 查询历史，挂在 `/api/internal/scheduler`                                                                                                               |
| **MCP tools**        | `scheduler_create` / `scheduler_list` / `scheduler_get` / `scheduler_update` / `scheduler_delete` / `scheduler_pause` / `scheduler_resume` / `scheduler_runs` |

---

## Database Schema

### `scheduled_jobs` — Task Definition

```sql
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  project_path    TEXT NOT NULL,
  prompt          TEXT NOT NULL,

  -- Schedule
  schedule_type   TEXT NOT NULL CHECK(schedule_type IN ('cron', 'one_shot')),
  cron_expr       TEXT,
  next_fire_time  TEXT NOT NULL,

  -- Execution
  execution_mode  TEXT NOT NULL DEFAULT 'new_session'
                  CHECK(execution_mode IN ('new_session', 'sticky_session', 'target_session')),
  target_session_id TEXT,
  model           TEXT DEFAULT 'claude-sonnet-4-6',
  permission_mode TEXT DEFAULT 'auto_safe',

  -- Lifecycle
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK(status IN ('active', 'paused', 'completed')),
  skip_if_running INTEGER NOT NULL DEFAULT 1,
  expires_at      TEXT,
  max_runs        INTEGER,
  run_count       INTEGER NOT NULL DEFAULT 0,

  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_tick
  ON scheduled_jobs(status, next_fire_time);
```

### `job_runs` — Execution History

```sql
CREATE TABLE IF NOT EXISTS job_runs (
  id            TEXT PRIMARY KEY,
  job_id        TEXT NOT NULL REFERENCES scheduled_jobs(id) ON DELETE CASCADE,
  fired_at      TEXT NOT NULL,
  status        TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed', 'skipped')),
  session_id    TEXT,
  error         TEXT,
  completed_at  TEXT,

  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_job_runs_job ON job_runs(job_id, created_at);
```

**字段说明**：

- `next_fire_time`：tick 查询的核心字段。cron 任务写入时算好第一次；one-shot 直接存目标时间。
- `execution_mode`：
  - `new_session` — 每次触发创建新会话
  - `sticky_session` — 首次创建新会话并将 session_id 写回 `target_session_id`，后续复用
  - `target_session` — 向 `target_session_id` 指定的会话发消息
- `skip_if_running` — 查 `job_runs` 中同 job_id 且 status='running' 的记录，有则跳过本次触发
- `expires_at` / `max_runs` — 触发时检查，命中则标记 status='completed'

---

## SchedulerService

### 位置

`server/services/scheduler.ts`

### 类结构

```typescript
class SchedulerService {
  private tickInterval: ReturnType<typeof setInterval> | null = null;

  /** Start the 60s tick loop. Called from server-lifecycle.ts */
  start(): void;

  /** Stop the tick loop. Called during graceful shutdown. */
  stop(): void;

  /** Single tick: query due jobs, fire them, update DB. */
  private async tick(): Promise<void>;

  /** Fire a single job: create session or send message. */
  private async fireJob(job: ScheduledJob): Promise<void>;

  /** Calculate next fire time for a cron job, update DB. */
  private advanceNextFireTime(job: ScheduledJob): void;
}

const scheduler = new SchedulerService();
export default scheduler;
```

### Tick 逻辑

```
每 60 秒:
  1. now = new Date()
  2. SELECT * FROM scheduled_jobs WHERE status = 'active' AND next_fire_time <= now
  3. 对每个命中的 job:
     a. 检查 expires_at — 过期则标记 completed，跳过
     b. 检查 max_runs — run_count >= max_runs 则标记 completed，跳过
     c. 如果 skip_if_running — 查 job_runs 中同 job_id status='running'，有则插入 skipped 记录，跳过
     d. 插入 job_runs 记录 (status='running')
     e. 异步调用 fireJob(job)
     f. fireJob 完成后更新 job_runs (status='completed'/'failed')
     g. run_count++
     h. 如果 schedule_type='cron' → advanceNextFireTime(job)
        如果 schedule_type='one_shot' → 标记 job status='completed'
```

### fireJob 逻辑

```typescript
async fireJob(job: ScheduledJob): Promise<string | null> {
  switch (job.execution_mode) {
    case 'new_session':
      // POST /api/internal/sessions/create
      // 返回 appSessionId
      break;

    case 'sticky_session':
      if (job.target_session_id) {
        // POST /api/internal/sessions/{id}/message
      } else {
        // 首次: POST /api/internal/sessions/create
        // 拿到 appSessionId 后 UPDATE scheduled_jobs SET target_session_id = ?
      }
      break;

    case 'target_session':
      // POST /api/internal/sessions/{target_session_id}/message
      break;
  }
}
```

**注意**：fireJob 内部直接调用后端 session 路由的处理函数（进程内调用），不走 HTTP。复用 `server/routes/internal/sessions.ts` 中已有的会话创建/消息发送逻辑，但抽取为可复用的 service 函数。

### 重启 Catch-up

无需额外逻辑。服务重启后第一次 tick 查询 `next_fire_time <= now`，自然会捞到重启期间错过的任务。对于 recurring 任务，只会触发一次（最近的那次），不会补执行每一次错过的。

**advanceNextFireTime 注意**：如果 CCUI 停机较久，`next_fire_time` 可能远在过去。`advanceNextFireTime` 必须以 `now` 为基准调用 `getNextFireTime(cron, now)` 算出未来的下一次触发时间，而不是以旧的 `next_fire_time` 为基准递推——否则会算出仍在过去的时间，导致下一次 tick 重复触发。

### Cron 解析

复用现有的 `server/routes/internal/scheduled-tasks.ts` 中已有的 `parseCronExpression()`、`getNextFireTime()`、`cronToHuman()`。将这些函数提取到 `server/utils/cron.ts` 作为共享工具。

---

## REST API

### Endpoints

挂在 `router` 前缀 `/api/internal/scheduler`，受 `localhostOnly` 中间件保护。

| Method   | Path                | Description                                |
| -------- | ------------------- | ------------------------------------------ |
| `POST`   | `/jobs`             | 创建调度任务                               |
| `GET`    | `/jobs`             | 列出所有任务（支持 `?project_path=` 过滤） |
| `GET`    | `/jobs/:id`         | 获取单个任务详情                           |
| `PATCH`  | `/jobs/:id`         | 更新任务（prompt, cron_expr, name 等）     |
| `DELETE` | `/jobs/:id`         | 删除任务及其执行记录                       |
| `POST`   | `/jobs/:id/pause`   | 暂停任务                                   |
| `POST`   | `/jobs/:id/resume`  | 恢复任务（重算 next_fire_time）            |
| `POST`   | `/jobs/:id/trigger` | 手动触发一次（不影响正常调度）             |
| `GET`    | `/jobs/:id/runs`    | 查询执行历史（分页：`?limit=&offset=`）    |

### Request/Response 示例

**POST /jobs — 创建 cron 任务**

```json
{
  "name": "每日AI热点扫描",
  "project_path": "/Users/dingfei/Sources/claudecodeui/.claude-code-ui/ai-master",
  "prompt": "扫描今天的 AI 热点，输出 5-10 条精选条目",
  "schedule_type": "cron",
  "cron_expr": "0 10 * * *",
  "execution_mode": "sticky_session",
  "model": "claude-sonnet-4-6",
  "skip_if_running": true
}
```

**POST /jobs — 创建 one-shot 任务**

```json
{
  "name": "明天检查PR状态",
  "project_path": "/Users/dingfei/Sources/claudecodeui",
  "prompt": "检查所有打开的 PR 的 CI 状态，汇总报告",
  "schedule_type": "one_shot",
  "fire_at": "2026-05-29T12:00:00",
  "execution_mode": "new_session"
}
```

**GET /jobs Response**

```json
{
  "jobs": [
    {
      "id": "uuid",
      "name": "每日AI热点扫描",
      "project_path": "...",
      "prompt": "...",
      "schedule_type": "cron",
      "cron_expr": "0 10 * * *",
      "cron_human": "Daily at 10:00",
      "next_fire_time": "2026-05-29T10:00:00Z",
      "execution_mode": "sticky_session",
      "target_session_id": "app-xxx",
      "status": "active",
      "skip_if_running": true,
      "run_count": 5,
      "max_runs": null,
      "expires_at": null,
      "created_at": "2026-05-28T08:00:00Z",
      "updated_at": "2026-05-28T08:00:00Z"
    }
  ]
}
```

---

## MCP Tools

添加到 `mcp-server/scheduler_tools.py`，注册到 `server.py` 的 `_ACTIONS` 中。

### Tool List

| Action              | Parameters                                                                                                                                           | Description                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `scheduler_create`  | name, project_path, prompt, schedule_type, cron_expr?, fire_at?, execution_mode?, model?, permission_mode?, skip_if_running?, expires_at?, max_runs? | 创建调度任务               |
| `scheduler_list`    | project_path?                                                                                                                                        | 列出任务（可选按项目过滤） |
| `scheduler_get`     | job_id                                                                                                                                               | 获取任务详情               |
| `scheduler_update`  | job_id, 可更新字段                                                                                                                                   | 更新任务                   |
| `scheduler_delete`  | job_id                                                                                                                                               | 删除任务                   |
| `scheduler_pause`   | job_id                                                                                                                                               | 暂停任务                   |
| `scheduler_resume`  | job_id                                                                                                                                               | 恢复任务                   |
| `scheduler_trigger` | job_id                                                                                                                                               | 手动触发一次               |
| `scheduler_runs`    | job_id, limit?, offset?                                                                                                                              | 查询执行历史               |

### MCP 工具实现模式

与现有 `session_tools.py` 一致：

```python
# mcp-server/scheduler_tools.py

def get_tools(base_url, headers_fn, log_fn, from_project_path):
    async def scheduler_create(
        name: str,
        project_path: str,
        prompt: str,
        schedule_type: str,                    # 'cron' | 'one_shot'
        cron_expr: Optional[str] = None,
        fire_at: Optional[str] = None,
        execution_mode: str = 'new_session',
        model: str = 'claude-sonnet-4-6',
        permission_mode: str = 'auto_safe',
        skip_if_running: bool = True,
        expires_at: Optional[str] = None,
        max_runs: Optional[int] = None,
    ) -> str:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{base_url}/api/internal/scheduler/jobs",
                headers=headers_fn(),
                json={ ... }
            )
            return resp.json()

    # ... other tools follow same pattern

    return {
        "scheduler_create": scheduler_create,
        "scheduler_list": scheduler_list,
        # ...
    }
```

---

## File Structure

```
server/
  services/
    scheduler.ts            # SchedulerService singleton (tick loop, fire logic)
  database/
    scheduler.ts            # DB operations (CRUD for scheduled_jobs, job_runs)
  routes/internal/
    scheduler.ts            # REST API router
  utils/
    cron.ts                 # Extracted from scheduled-tasks.ts: parseCronExpression, getNextFireTime, cronToHuman

mcp-server/
  scheduler_tools.py        # MCP tool definitions

server/database/
  init.sql                  # Add scheduled_jobs + job_runs tables
```

### 与现有代码的关系

| Existing Code                                                  | Relation                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `server/routes/internal/scheduled-tasks.ts`                    | **不变**。继续读 `.claude/scheduled_tasks.json` 展示 Claude Code 原生任务。与新调度器无交叉。 |
| `server/routes/internal/scheduled-tasks.ts` 中的 cron 工具函数 | **提取到** `server/utils/cron.ts`，两边共享。                                                 |
| `server/index/server-lifecycle.ts`                             | **注册** scheduler.start() / scheduler.stop()                                                 |
| `mcp-server/server.py`                                         | **加载** scheduler_tools 模块                                                                 |
| `src/hooks/useScheduledTasks.ts`                               | **不变**。前端未来可增加新的 hook 展示 CCUI 调度器任务（V2 前端，不在本 spec 范围）。         |

---

## Sticky Session 行为

`sticky_session` 模式的完整行为：

1. **首次触发**：创建新会话，拿到 `appSessionId`，写回 `target_session_id`
2. **后续触发**：向 `target_session_id` 发消息
3. **会话不可用**（已结束/不存在）：创建新会话，更新 `target_session_id`
4. **检测方法**：发消息前通过 `getActiveClaudeSDKSessions()` 或查 DB 判断会话是否活跃。如果不活跃，fallback 到创建新会话。

---

## Error Handling

| Scenario                                            | Behavior                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 会话创建失败                                        | job_runs 记录 status='failed', error 字段记录原因。任务保持 active，下次 tick 继续尝试。           |
| 发送消息失败（会话不存在）                          | sticky_session: 自动 fallback 创建新会话。target_session: 记录 failed。                            |
| Cron 表达式无效                                     | 创建时校验，拒绝无效表达式。                                                                       |
| next_fire_time 算不出（cron 在未来 366 天内无匹配） | 标记 completed，记录 warning。                                                                     |
| Tick 执行中服务重启                                 | 下次启动 tick 会重新捞到。job_runs 中可能残留 status='running' 的记录——startup 时清理为 'failed'。 |

### Startup Cleanup

服务启动时执行一次清理：

```sql
UPDATE job_runs SET status = 'failed', error = 'server restarted during execution'
WHERE status = 'running';
```

---

## Security

- REST API 受 `localhostOnly` 中间件保护（仅限本机访问）
- MCP 工具通过 `AUTH_TOKEN` 鉴权（与现有 MCP 工具一致）
- `permission_mode` 控制会话的权限策略（默认 `auto_safe`，不自动绕过审批）

---

## Acceptance Criteria

### AC-1: Cron 定时任务的完整生命周期

| #   | 条件                                                           | 验证方法                                                                      |
| --- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1.1 | 通过 MCP `scheduler_create` 创建 cron 任务（如 `*/2 * * * *`） | 返回 job 对象，含 `id`、`status: 'active'`、`next_fire_time` 在未来 2 分钟内  |
| 1.2 | 等待至 `next_fire_time` 过去                                   | 查 `scheduler_runs`：出现 status='completed' 的记录，且 `session_id` 非空     |
| 1.3 | 验证会话已创建                                                 | 用 `session_msgs(app_session_id=<session_id>)` 能看到 prompt 内容作为首条消息 |
| 1.4 | 第二次触发后 `run_count` 递增                                  | `scheduler_get` 返回 `run_count: 2`，`job_runs` 中有 2 条 completed 记录      |
| 1.5 | `next_fire_time` 在每次触发后自动前推                          | 每次触发后 `scheduler_get` 的 `next_fire_time` 都比上一次大                   |

### AC-2: One-shot 一次性任务

| #   | 条件                                                | 验证方法                                                       |
| --- | --------------------------------------------------- | -------------------------------------------------------------- |
| 2.1 | 创建 one-shot 任务（`fire_at` = 当前时间 + 2 分钟） | 返回 `schedule_type: 'one_shot'`，`next_fire_time` = `fire_at` |
| 2.2 | 触发后 job 自动标记完成                             | `scheduler_get`：`status: 'completed'`，`run_count: 1`         |
| 2.3 | 触发后不再调度                                      | 等待额外 2 分钟，`scheduler_runs` 仍只有 1 条记录              |
| 2.4 | `fire_at` 在过去时创建被拒绝                        | REST 返回 400，错误消息包含 "must be in the future"            |

### AC-3: 三种执行模式

| #   | 条件                                  | 验证方法                                                                           |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| 3.1 | `new_session` 模式每次创建独立会话    | 连续两次触发后，`job_runs` 中的 `session_id` 不同                                  |
| 3.2 | `sticky_session` 首次创建新会话       | 首次触发后 `scheduler_get` 的 `target_session_id` 从 null 变为有值                 |
| 3.3 | `sticky_session` 后续复用同一会话     | 第二次触发的 `job_runs.session_id` 与 `target_session_id` 相同                     |
| 3.4 | `sticky_session` 会话失效后自动重建   | 手动 abort 掉 target session → 下次触发创建新会话 → `target_session_id` 更新为新值 |
| 3.5 | `target_session` 向指定会话发消息     | 创建任务时指定 `target_session_id` → 触发后该会话收到新消息                        |
| 3.6 | `target_session` 会话不存在时记录失败 | 指定一个不存在的 session_id → `job_runs` 记录 `status: 'failed'`，`error` 非空     |

### AC-4: 重叠保护 (skip_if_running)

| #   | 条件                                     | 验证方法                                                                                                                   |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 4.1 | `skip_if_running=true` 时上一次还在跑    | 创建 cron 任务（prompt 设计为需长时间执行），`*/1 * * * *`。第一次触发产生 running 记录，第二次 tick 时产生 `skipped` 记录 |
| 4.2 | skipped 记录可在 `scheduler_runs` 中查到 | `scheduler_runs` 返回含 `status: 'skipped'` 的条目                                                                         |
| 4.3 | `skip_if_running=false` 时不跳过         | 同样条件但 `skip_if_running=false`，两次都产生 `running` 记录                                                              |
| 4.4 | 跳过时 `next_fire_time` 仍前推           | 被 skip 后 `next_fire_time` 更新为下一个 cron 匹配时间，不会导致下一个 tick 再次命中同一个过期时间                         |

### AC-5: 过期和限次

| #   | 条件                                   | 验证方法                                                                                  |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------- |
| 5.1 | `max_runs=3` 的任务执行 3 次后自动完成 | `scheduler_get`：`status: 'completed'`，`run_count: 3`                                    |
| 5.2 | 完成后不再调度                         | 第 4 次 tick 时无新 run 记录                                                              |
| 5.3 | `expires_at` 过期后自动完成            | 设置 `expires_at` 为 1 分钟后，到期后 `scheduler_get`：`status: 'completed'`              |
| 5.4 | 两者同时设置时先到先触发               | `max_runs=100, expires_at=1分钟后`，到期时 job 被标记 completed 即使 run_count < max_runs |

### AC-6: 暂停和恢复

| #   | 条件                          | 验证方法                                                                             |
| --- | ----------------------------- | ------------------------------------------------------------------------------------ |
| 6.1 | 暂停后不再触发                | `scheduler_pause` → `status: 'paused'` → 过了 next_fire_time → 无新 run 记录         |
| 6.2 | 恢复后重算 next_fire_time     | `scheduler_resume` → `status: 'active'`，`next_fire_time` 基于当前时间重算（在未来） |
| 6.3 | 恢复后正常触发                | 恢复后等待 next_fire_time → 正常产生 run 记录                                        |
| 6.4 | 对 completed 的任务暂停被拒绝 | 返回 400，错误消息包含 "Cannot pause"                                                |
| 6.5 | 对非 paused 的任务恢复被拒绝  | 返回 400，错误消息包含 "Cannot resume"                                               |

### AC-7: 手动触发

| #   | 条件                                       | 验证方法                                                                     |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------- |
| 7.1 | `scheduler_trigger` 在下个 tick 内触发任务 | 调用后 60s 内产生新的 run 记录                                               |
| 7.2 | 手动触发不影响正常调度                     | 手动触发后 `next_fire_time` 仍按 cron 正常前推（不会因手动触发跳过下次定时） |
| 7.3 | 对 paused 的任务也可手动触发               | paused 状态下调用 trigger → 任务被执行（但 status 仍为 paused）              |

### AC-8: 更新任务

| #   | 条件                                   | 验证方法                                                                       |
| --- | -------------------------------------- | ------------------------------------------------------------------------------ |
| 8.1 | 更新 `prompt` 后下次触发使用新 prompt  | `scheduler_update(prompt=新内容)` → 下次触发的会话首条消息为新 prompt          |
| 8.2 | 更新 `cron_expr` 后重算 next_fire_time | `scheduler_update(cron_expr='0 10 * * *')` → `next_fire_time` 变为下一个 10:00 |
| 8.3 | 更新 `model` 后下次触发使用新模型      | `scheduler_update(model='claude-opus-4-6')` → 下次创建的会话使用 opus          |
| 8.4 | 空 payload 更新返回原对象不报错        | `scheduler_update(job_id=xxx)` 无其他参数 → 200，返回未修改的 job              |

### AC-9: 删除任务

| #   | 条件                     | 验证方法                                                |
| --- | ------------------------ | ------------------------------------------------------- |
| 9.1 | 删除任务后不再调度       | `scheduler_delete` → 该任务的后续 tick 不再触发         |
| 9.2 | 级联删除执行记录         | 删除后 `SELECT * FROM job_runs WHERE job_id = ?` 返回空 |
| 9.3 | 删除不存在的任务返回 404 | `scheduler_delete(不存在的id)` → 404                    |

### AC-10: 服务重启恢复

| #    | 条件                               | 验证方法                                                                                                      |
| ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 10.1 | 重启后所有 active jobs 仍在        | 重启前后 `scheduler_list` 返回相同任务列表                                                                    |
| 10.2 | 重启期间错过的任务在首次 tick 触发 | 创建 `*/1 * * * *` 的任务 → 停服 3 分钟 → 重启 → 首次 tick 触发一次（不是 3 次）                              |
| 10.3 | orphaned running runs 被清理       | 重启前人为制造 running 状态的 job_run → 重启后该 run 变为 `status: 'failed'`, `error` 包含 "server restarted" |
| 10.4 | `next_fire_time` 基于 now 重算     | 重启后 cron 任务的 `next_fire_time` 在当前时间之后（不是停机前的旧值）                                        |

### AC-11: Cron 表达式验证

| #    | 条件                       | 验证方法                                                               |
| ---- | -------------------------- | ---------------------------------------------------------------------- |
| 11.1 | 无效 cron 表达式创建被拒绝 | `cron_expr: "invalid"` → 400，error 包含 "Invalid cron expression"     |
| 11.2 | 字段数不对被拒绝           | `cron_expr: "* * *"` → 400，error 包含 "Expected 5 fields"             |
| 11.3 | 合法但无匹配时间被拒绝     | `cron_expr: "0 0 31 2 *"`（2月31日）→ 400，error 包含 "does not match" |
| 11.4 | 各种合法表达式均可创建     | `*/5 * * * *`、`0 9 * * 1-5`、`30 */2 * * *`、`0 0 1 * *` 均返回 201   |

### AC-12: MCP 工具完整性

| #    | 条件                   | 验证方法                                                                                 |
| ---- | ---------------------- | ---------------------------------------------------------------------------------------- |
| 12.1 | 9 个 MCP 工具全部注册  | `scheduler_create/list/get/update/delete/pause/resume/trigger/runs` 全部在 `_ACTIONS` 中 |
| 12.2 | MCP 工具可从会话中调用 | 在 CCUI 会话中调用 `ccui_action(action='scheduler_list')` → 返回正常结果                 |
| 12.3 | MCP 工具错误不崩溃     | 传入不合法参数 → 返回人类可读的错误消息，不抛异常                                        |

### AC-13: 代码质量

| #    | 条件                               | 验证方法                                                                                                 |
| ---- | ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 13.1 | `npm run check` 通过               | typecheck + lint + format 全通过                                                                         |
| 13.2 | 日志覆盖所有关键路径               | 任务创建/触发/跳过/失败/完成/过期/暂停/恢复/删除都有 log 输出                                            |
| 13.3 | 提取的 cron 工具函数不破坏现有功能 | 现有的 `GET /api/internal/scheduled-tasks` 仍然正常工作（返回 Claude Code 的 scheduled_tasks.json 内容） |
| 13.4 | 无安全漏洞                         | SQL 全部参数化，REST API 受 localhostOnly 保护，MCP 工具通过 AUTH_TOKEN 鉴权                             |

---

## Testing Strategy

以上验收标准的实施分三层：

1. **单元测试**（AC-11）：cron 解析、validateCronExpression、getNextFireTime 边界情况
2. **集成测试**（AC-1 至 AC-10）：SchedulerService tick + DB + REST API 的端到端流程。需要控制时间或使用短 cron 间隔（`*/1 * * * *`）
3. **MCP 测试**（AC-12）：Python 模块加载和工具调用

---

## V2 Considerations（仅记录，不实现）

- **事件驱动触发**：webhook endpoint → 查匹配规则 → fire job
- **链式任务**：job_runs 完成后检查 depends_on → 触发下游
- **并发限制**：全局/项目级 max_concurrent
- **前端 UI**：任务列表、执行历史、手动触发、暂停/恢复
- **延迟语法糖**：MCP 工具接受 `delay: "30m"` 自动转 one-shot
- **执行记录清理**：定时清理超过 N 天的 job_runs
