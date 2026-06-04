# Spec: S3 — Event Bus

**Status:** spec (2026-06-04，与用户对齐)
**Sprint:** B（Conductor + Task Layer roadmap §6 S3）
**Author:** main session + user
**Related specs:**

- [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md)
- [Unified Task Layer S0-S2 Design](./2026-06-04-unified-task-layer-design.md)（已合并 e082f8fd）

---

## 1. 背景

Roadmap §6 把 S3 列为 "Event Bus（订阅 harness_events + scheduler 事件）"，解锁能力 = "Conductor 实时触发基础"。Roadmap §9 明确规定：

> **不允许跳阶段**：S3 Event Bus 没建好就不能写 Conductor agent，否则触发器靠 polling 会拖垮性能。

当前 CCUI server 端**没有任何 EventEmitter / pub-sub 抽象**（已用 grep 全库确认）。所有"事件源"都是直接 INSERT 数据表，消费者只能定期扫表。S3 必须在不污染现有写入路径的前提下，给后续 L4 Conductor 一个"事件流"接口：subscribe 一次，事件到达时 sub-second 回调，断线/重启后能从 cursor 续传。

## 2. 范围

### 2.1 In scope

- 新建 `events` 表 + DDL 迁移
- 6 个 source 的 emit hook（写时同步双写）
- in-process EventEmitter SDK（backfill + live 接力）
- `GET /api/events` 只读 HTTP 查询接口
- 90 天 retention + daily cleanup job（接入现有 scheduler）
- 单元测试（双写一致性、cursor 续传、并发 emit、cleanup 边界）

### 2.2 Out of scope（YAGNI）

- ❌ SSE / WebSocket 推送（S5 Conductor 跨进程化前不需要；那时再加）
- ❌ 跨进程 / multi-instance fan-out（CCUI 当前是 single Node 进程，IPC 没必要）
- ❌ 事件触发型 scheduler（MI-014，留给 S5）
- ❌ 事件过滤/路由 DSL（subscriber 自己在 callback 里 if 即可，6 source × 几十 type 不需要 DSL）
- ❌ 事件 schema validation（payload 用 JSON，type 是 free-form string；强 schema 会拖累 source 迭代）
- ❌ Event sourcing / replay-to-rebuild-state（events 表是"日志"不是"权威源"，原表才是）

## 3. 决策记录（与用户对齐 2026-06-04）

| #   | 决策                                                                                                    | 拒绝的选项                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | **Event 源 = 宽 (6 source)**：harness / scheduler / tasks / messages / session lifecycle / feature_item | 窄（只 harness+scheduler）—— S4 stuck-signals 会立刻撞墙要补 hook                                           |
| 2   | **存储 = 统一 events 表 + 双写**                                                                        | 不新建表 SDK fan-in 多源（subscriber 端复杂度爆炸）；轻量 tombstone 表（subscriber 要 join 拿 payload，慢） |
| 3   | **Retention = 90 天滑动 + daily cleanup**                                                               | 永久（备份/索引慢）；7 天（debug 回溯太短）                                                                 |
| 4   | **Delivery = in-process SDK + GET /api/events**                                                         | 纯 SDK（少 HTTP 调试入口）；SDK+HTTP+SSE（SSE speculative，S5 再加）                                        |

## 4. 架构

### 4.1 总览

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
  subgraph SOURCES["事件源（写入端）"]
    H["harnessDb.createEvent"]
    SCH["scheduler.createJobRun / updateJobRun"]
    TW["todo-write-recorder upsertFrame"]
    MM["master-messages createMessage / updateStatus"]
    SL["session lifecycle: orchestrator create/abort/complete"]
    FI["harnessDb.updateFeature (status 翻转)"]
  end

  subgraph BUS["S3 Event Bus"]
    EMIT["emitEvent(source, type, payload)"]
    TBL[("events 表<br/>append-only")]
    BUSEMITTER["EventEmitter<br/>(in-process)"]
  end

  subgraph CONSUMERS["消费者"]
    SDK["subscribe SDK<br/>backfill + live"]
    HTTP["GET /api/events"]
    CLEANUP["daily cleanup job<br/>(via scheduler)"]
  end

  H & SCH & TW & MM & SL & FI -->|"after-write hook"| EMIT
  EMIT -->|"1. INSERT row"| TBL
  EMIT -->|"2. emit('event', row)"| BUSEMITTER
  TBL -.->|"backfill SELECT id > cursor"| SDK
  BUSEMITTER -.->|"live callback"| SDK
  TBL -.-> HTTP
  CLEANUP -.->|"DELETE WHERE created_at < now-90d"| TBL

  style BUS fill:#1e3a8a,stroke:#60a5fa
  style EMIT fill:#7c2d12,stroke:#fb923c
```

### 4.2 强一致写入

`emitEvent` 是**同步**调用——同一 better-sqlite3 transaction 内：

1. `INSERT INTO events RETURNING id` 拿到 monotonic cursor
2. `eventEmitter.emit('event', row)` 在 transaction commit 后立即触发

**为什么 commit 后再 emit**：避免 callback 看到一条已发但 transaction rollback 时其实不存在的事件。better-sqlite3 是同步 API，所以 emit 调用挪到 `transaction()` 返回后即可。

```ts
const insertAndEmit = db.transaction((row: NewEvent) => {
  const inserted = db.prepare(INSERT_SQL).get(row) as EventRow;
  return inserted;
});
const row = insertAndEmit(input);
// transaction 已 commit
bus.emit('event', row);
```

## 5. Schema

### 5.1 events 表 DDL

```sql
CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  source       TEXT    NOT NULL CHECK (source IN (
                  'harness','scheduler','tasks','messages','session','feature_item'
                )),
  event_type   TEXT    NOT NULL,
  session_id   TEXT,
  project_path TEXT,
  source_pk    TEXT,
  payload      TEXT,
  created_at   INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
);
CREATE INDEX IF NOT EXISTS idx_events_id_source       ON events(id, source);
CREATE INDEX IF NOT EXISTS idx_events_session         ON events(session_id, id);
CREATE INDEX IF NOT EXISTS idx_events_project         ON events(project_path, id);
CREATE INDEX IF NOT EXISTS idx_events_created_at      ON events(created_at);
```

### 5.2 字段说明

| 字段           | 类型                     | 说明                                                                                          |
| -------------- | ------------------------ | --------------------------------------------------------------------------------------------- |
| `id`           | INTEGER PK AUTOINCREMENT | 单调递增 cursor，subscriber 只需要存这一个数字                                                |
| `source`       | TEXT NOT NULL CHECK      | 写错 source 名直接抛错，6 个枚举值固定                                                        |
| `event_type`   | TEXT NOT NULL            | source 内子类型，free-form。例：`feature_list_created` / `todo_completed` / `session_aborted` |
| `session_id`   | TEXT                     | 可选，关联 app_session_id；triage 按 session 过滤用                                           |
| `project_path` | TEXT                     | 可选，subscriber 按项目过滤用                                                                 |
| `source_pk`    | TEXT                     | 原表主键（混合类型故 TEXT），debug / join 取详情用                                            |
| `payload`      | TEXT                     | `JSON.stringify(...)`，schema 由 source+event_type 决定，bus 层不校验                         |
| `created_at`   | INTEGER                  | 毫秒时间戳，跟 master_messages / session_tasks 一致                                           |

### 5.3 索引选型

- `(id, source)`：subscriber `WHERE id > cursor AND source IN (...)`
- `(session_id, id)`：按 session 时间序列查询
- `(project_path, id)`：按项目时间序列查询
- `(created_at)`：cleanup `DELETE WHERE created_at < ?`

## 6. 6 个事件源 hook 点

每个 source 在写入完成后**同步**调用 `emitEvent`。表格列出落点（实现时按 file:line 找最新位置即可，因为 main 一直在动）：

| source             | 落点                                                                                                                                                                                          | event_type 候选                                                             | payload 关键字段                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| **`harness`**      | `server/harness/database/harness-db.ts` 的 `createEvent` 末尾——所有 harness 内 18 种 event_type 都经过这里，包一层即可                                                                        | 沿用 harness_events.event_type（19 种，见 shared/types/harness.ts:197-216） | feature_list_id / session_id / 原 payload              |
| **`scheduler`**    | `server/services/scheduler.ts` 中 `createJobRun` 和 `updateJobRun`                                                                                                                            | `job_started` / `job_completed` / `job_failed` / `job_skipped`              | job_id / status / error / fired_at / completed_at      |
| **`tasks`**        | `server/services/todo-write-recorder.ts` 的 `recordTodoWriteIfPresent`——upsert 后比对前后 status 决定 type                                                                                    | `todo_created` / `todo_in_progress` / `todo_completed` / `todo_abandoned`   | task_id / content / from_status / to_status            |
| **`messages`**     | `server/database/master-messages.ts` 的 `createMessage` 和 `updateStatus`                                                                                                                     | `message_created` / `message_status_changed`                                | message_id / type / priority / from_status / to_status |
| **`session`**      | `server/services/session-orchestrator.ts`（创建路径）+ `server/claude-sdk/core.ts:abortClaudeSDKSession`（abort 路径）+ `server/claude-sdk/message-loop.ts:handleQueryCompletion`（完成路径） | `session_created` / `session_aborted` / `session_completed`                 | app_session_id / model / project_path                  |
| **`feature_item`** | `server/harness/database/harness-db.ts:updateFeature` 检测 status 翻转后 emit                                                                                                                 | `feature_status_changed`                                                    | feature_id / feature_list_id / from_status / to_status |

**实现注意**：所有 emit 都必须**不阻塞主路径**——`emitEvent` 自身同步快（一个 INSERT + EventEmitter callback 链路），但如果某个 subscriber 的 callback 抛错，必须 catch + log，不能传播回 source 写入路径。具体做法见 §7.3。

## 7. SDK 设计

### 7.1 文件结构

```
server/services/event-bus/
├── index.ts            # 对外 API 入口（emitEvent / subscribe / 类型导出）
├── emit.ts             # emitEvent 实现 + 同步 INSERT + emit
├── subscribe.ts        # subscribe SDK：cursor backfill + live 接力
├── bus.ts              # 单例 EventEmitter + 全局事件类型注册
├── types.ts            # EventRow / NewEvent / EventSource / Subscription
└── __tests__/
    ├── emit.test.ts
    ├── subscribe.test.ts
    └── concurrent.test.ts
```

### 7.2 公共类型

```ts
export type EventSource =
  | 'harness'
  | 'scheduler'
  | 'tasks'
  | 'messages'
  | 'session'
  | 'feature_item';

export interface EventRow {
  id: number;
  source: EventSource;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: unknown; // JSON.parse 后
  created_at: number;
}

export interface NewEvent {
  source: EventSource;
  event_type: string;
  session_id?: string | null;
  project_path?: string | null;
  source_pk?: string | null;
  payload?: unknown;
}

export interface SubscribeOptions {
  sources?: EventSource[]; // 默认全部 6 种
  sessionId?: string; // 单 session 过滤
  projectPath?: string; // 单项目过滤
  since?: number; // cursor id；默认仅 live（不 backfill）
  signal?: AbortSignal; // 取消订阅
}

export interface Subscription {
  unsubscribe(): void;
  cursor: number; // 当前已交付到的 id
}
```

### 7.3 emit API

```ts
/**
 * 写入一条事件。同步：先 INSERT 再 emit。
 * 失败：INSERT 抛错 → 整个 source 的写入回滚（取决于调用方有没有包 transaction）。
 *       subscriber callback 抛错 → catch + log.error，不传染。
 */
export function emitEvent(input: NewEvent): EventRow;
```

### 7.4 subscribe API

```ts
/**
 * 订阅事件。
 * - since 给定 → 先 SQL backfill 所有 id > since 的历史事件（按 id 升序逐条 callback）
 * - 然后接力 in-process EventEmitter，新事件 sub-second 到达
 * - 过滤（sources / sessionId / projectPath）在 callback 前完成
 * - 同步推送顺序保证：backfill 完成才进 live；不会乱序
 */
export function subscribe(
  options: SubscribeOptions,
  onEvent: (event: EventRow) => void | Promise<void>
): Subscription;
```

**推送语义**：

- **At-least-once**：subscriber callback 抛错时不重发，但 emit→callback 链路本身可靠（同进程同步调用）
- **顺序**：单 subscriber 内严格按 id 升序
- **背压**：callback 同步执行，慢 callback 会拖慢 emit；S3 不解决，未来需要时加 queue（subscriber 自己加 setImmediate 包装也可）

### 7.5 HTTP 接口

```
GET /api/events
  ?sources=harness,tasks       # 可选；逗号分隔
  &session_id=...              # 可选
  &project_path=...            # 可选
  &since=12345                 # 可选；返回 id > since 的事件
  &until=99999                 # 可选；返回 id <= until
  &limit=100                   # 默认 100，max 1000
  &offset=0                    # 默认 0

Response 200:
{
  "events": [ {EventRow}, ... ],   // 按 id 升序
  "next_cursor": 67890,            // 最后一条 id，下次 since 用
  "has_more": true
}
```

鉴权：复用现有 `authenticate` 中间件（auth.db 那一套）。

## 8. Cleanup Job

### 8.1 调度

通过现有 scheduler 注册一个 `cron` 类型 job，每天 03:17 跑一次（避开 :00/:30 整点）：

```ts
// server/services/event-bus/cleanup.ts
export async function runEventCleanup(retentionDays = 90): Promise<{ deleted: number }> {
  const cutoff = Date.now() - retentionDays * 86400_000;
  const result = db.prepare('DELETE FROM events WHERE created_at < ?').run(cutoff);
  return { deleted: result.changes };
}
```

### 8.2 注册落点

在 server 启动时（`server/index.ts` 或 `server/database/connection.ts` 后续初始化阶段）通过 `schedulerDb.upsertJob` 注册一个 system-level 的 cron job：

```ts
schedulerDb.upsertJob({
  id: 'system.event-bus.cleanup',
  name: 'Event Bus 90d cleanup',
  schedule_type: 'cron',
  cron_expr: '17 3 * * *',
  handler: 'event-bus.cleanup',
  enabled: 1,
});
```

handler 派发在 `server/services/scheduler.ts` 的 dispatcher 里加一个分支（如果当前 dispatcher 不支持 system handler，则改为：cleanup 单独起一个 setInterval 在 server boot 时跑，每 24h 一次；选择由实现 plan 阶段决定）。

### 8.3 配置

加 `event_bus.retention_days` 配置项（默认 90），通过现有 `app_config` 表读取，跟 `task_extractor.*` 一致风格。

## 9. 错误处理

| 失败场景                                        | 行为                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| `emitEvent` INSERT 抛错（磁盘满 / schema 损坏） | 抛回调用方；source 写入路径决定是否回滚                                               |
| `EventEmitter.emit` 触发 callback 抛错          | bus 内部 try/catch，log.error，其他 subscriber 不受影响                               |
| `subscribe` backfill SELECT 抛错                | reject Subscription Promise（如果改为 async API） / 抛错（同步 API）；caller 决定重试 |
| HTTP `/api/events` 参数非法                     | 400，按现有 routes 风格用 zod 校验                                                    |
| HTTP 查询超时                                   | 默认 limit=100 上限 1000；大 limit 走 LIMIT 子句无 OFFSET 优化（用 id 范围）          |
| Cleanup job 删 0 行 / 报错                      | log.warn / log.error，不重试，下一天自然再跑                                          |

## 10. 测试策略

### 10.1 单元测试

| 测试                 | 验证点                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `emit.test.ts`       | INSERT 后 EventEmitter 同步触发；CHECK 约束生效（写错 source 抛错）；payload 序列化                               |
| `subscribe.test.ts`  | since=N backfill 顺序正确；live 接力无丢失；过滤参数（sources/sessionId/projectPath）生效；unsubscribe 后不再回调 |
| `concurrent.test.ts` | 100 并发 emit + 1 subscriber 全部收到且 id 单调；callback 抛错不影响其他 subscriber                               |
| `cleanup.test.ts`    | 90 天边界（>90d 删，=90d 留）；删除返回的 changes 计数正确                                                        |

### 10.2 集成回归（regressions/）

- `event-bus-harness-double-write.test.ts`：调用 `harnessDb.createEvent` 后 events 表多一行 source='harness'，event_type 和原 harness_events 一致
- `event-bus-tasks-status-transition.test.ts`：模拟 TodoWrite frame 翻转 pending→in_progress→completed，events 表三条新行
- `event-bus-cleanup-via-scheduler.test.ts`：scheduler 触发 system cleanup handler，events 表 >90d 行被删

### 10.3 Smoke（合并前）

worktree 自己的 dev server 上：

1. 起一个 PGE 子会话（触发 harness_events）→ `curl /api/events?source=harness` 看到新行
2. 跑一段含 TodoWrite 的对话 → `curl /api/events?source=tasks` 看到 todo\_\* 事件
3. 创建一个 master_messages → events 表对应 source=messages 行
4. 写一个 60 行小脚本订阅全 source 持续打印 1 分钟，对照 UI 操作确认事件全部到达

## 11. 性能预算

- **emit 同步开销**：1 次 INSERT (~50µs) + N subscriber callback (synchronous)。预计每天事件量 1-3k 条，峰值 100/s 远未到 SQLite 写瓶颈
- **subscribe backfill**：单游标 `WHERE id > ?`，命中 idx_events_id_source，几 ms 级
- **HTTP query**：默认 limit=100，命中索引，<10ms
- **Cleanup**：90 天后稳态 ~90k 行；每天 DELETE ~1-3k 行，<100ms

## 12. 迁移路径

1. DDL 加进 `server/database/init.sql` + `connection.ts` 的迁移函数（带 try/catch + log.warn 非致命）
2. 6 个 source 的 hook 一次性接入（同 PR）；每个 source 配套一个 regression 测试
3. 现有 source 数据（harness_events 已有几百行）**不回填**到 events 表——events 表只记录 S3 上线之后的事件。回填工具可选 v2 再做
4. 用户重启 dev server 后 hook 生效

## 13. 风险

| 风险                                            | 缓解                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 6 个 hook 改动覆盖面广，可能漏改某条写入路径    | 每个 source 配一个 regression 测试；review 时对照本表 §6 逐一核对                                                              |
| emit 同步执行，慢 subscriber 会拖慢 source 写入 | S3 文档明确"callback 必须 fast & non-blocking"；S4 stuck-signals 实现时如果发现回调慢，在 subscriber 侧加 setImmediate / queue |
| 双写不一致（INSERT 成功但 source 表 rollback）  | source 调用方负责把 emitEvent 放在自己 transaction 内；S3 SDK 提供 `emitEventInTransaction(db, ...)` 变体供需要的场景使用      |
| events 表无限增长（cleanup job 没跑 / 配置错）  | server 启动时强校验 system.event-bus.cleanup job 存在且 enabled；缺失则补建                                                    |

## 14. 验收 checklist

- [ ] DDL 落表，迁移幂等
- [ ] 6 个 source hook 全部接入，对应 regression 测试通过
- [ ] subscribe SDK：backfill + live + filter + unsubscribe 单测通过
- [ ] GET /api/events：分页 + 过滤 + 鉴权
- [ ] Cleanup job 注册成功，单测通过
- [ ] `npm run check` 全清
- [ ] worktree dev server smoke 4 步全过
- [ ] 文档：SDK 用法示例放进 `docs/architecture/event-bus.md` 或在本 spec §7 已足够

---

## 附：与 S4/S5 的衔接

- **S4 Stuck Signals**：直接 `subscribe({ sources: ['harness','scheduler','tasks','session'] })`，在 callback 里跑 idle/retry-loop/timeout 检测逻辑，命中后写 master_messages（也会反向触发 events 表 source=messages 行，闭环）
- **S5 Conductor Session**：常驻 master 会话内调一次 `subscribe`，把 EventRow 喂给 LLM judge，输出 triage 写 master_messages
- **S6 Triage Inbox UI**：用 `GET /api/events?source=messages` + 现有 master_messages REST 拼时间线
