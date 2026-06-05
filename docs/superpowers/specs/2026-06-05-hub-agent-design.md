# S5b: Conductor Hub (Active Prioritization Workbench)

**Status:** design (drafted 2026-06-05, awaiting plan)
**Author:** main session, paired with user
**Depends on:** [S1 Unified Task Layer](./2026-06-04-unified-task-layer-design.md), [S3 Event Bus](./2026-06-04-s3-event-bus-design.md), [S4 Stuck Signals](./2026-06-04-s4-stuck-signals-design.md), [S5 Conductor Session](./2026-06-05-s5-conductor-session-design.md)
**Related (parallel):** S6 Triage Inbox UI (not started)
**Roadmap:** [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md) — S5b is a sibling track of S5, sharing data with S6.

---

## 1. Goal

S5 已经把"哪个会话卡住"以 `triage:*` 行的形式被动写入 `master_messages`。**S5b 在此之上加一个主动的工作台**：一个 24/7 常驻的 Hub Agent 周期性地把 S5 输出 + S1 UnifiedTask + S3 事件流合并成一份 **prioritized task list**（"今天该优先看什么"），通过 WebSocket push 到前端 `/hub` 页面，让用户一眼看到全局的 hot / warm / cool 三桶。

**与 S5 的分工：**

- **S5** = 单信号 → 单 triage 行（被动、事件驱动、点对点）
- **S5b Hub** = 多 triage 行 + 多 task + 多事件 → 单个 task 排序快照（主动、聚合、全局）

S5 仍然是 S5b 的输入源之一；S5b 不替换、不修改、不重新解释 S5 的输出。

**非目标（Non-goals）：**

- ❌ Hub Agent 不主动操作子会话（不 `send_msg`、不 abort、不 restart）—— 行级 actions 仅限轻量（jump / snooze / pin / mark seen / send_msg by user click，但 send_msg 是用户点击触发的，不是 agent 自动发）。
- ❌ Hub 不做跨项目大仪表盘（roadmap §8 YAGNI 已明确）。
- ❌ Hub 不做单 PGE 内部 spawn-tree 可视化（call-graph backlog，roadmap §4 row "Call Graph"）。
- ❌ Hub Agent 不是 long-running process；它是 stateless 短调用，状态全在 DB（决策 9）。

---

## 2. Scope

### 2.1 In Scope

- 3 张新表：`conductor_hub_rankings` / `conductor_hub_history` / `conductor_hub_user_signals`
- Batch router：合并 3-5s 窗口内的事件，触发一次 Agent run，两次 run 间至少 5s 间隔
- Hub Agent：stateless SDK 调用，输入 = S5 triage + S1 UnifiedTask + 用户信号 + 自己的排序历史，输出 = 完整 ranking snapshot
- Ranking writer：写 rankings（覆盖当前快照）+ 写 history（append-only audit）
- REST：`GET /api/hub/state`、`POST /api/hub/user-signal`
- WebSocket：`/ws/hub` 路径，新增到现有 `ws-connection-manager.ts` 的 pathname 路由
- 前端：`Hub.tsx` 主页面 + 4 个组件 + WS client + sidebar 第一项入口（**Inbox 抽屉入 S6 范围**）
- 冷启动：无 ranking 时按 `updated_at DESC` 展示 task，agent 增量重排
- Feature flag：`conductor_hub.enabled`，默认 OFF
- Boot hook：`server-lifecycle.ts` 启动 / 关闭 Hub Agent batch router

### 2.2 Out of Scope (YAGNI)

- ❌ Agent 自动操作 session（abort / restart / send 自动消息）
- ❌ 跨项目仪表盘
- ❌ DAG 视图的"编辑依赖"能力（v2，先只读）
- ❌ Per-user 自定义桶阈值
- ❌ Rate limiting per user（用 batch router 节流已经够）
- ❌ 离线 / 跨进程 fan-out（S3 已在 single Node 进程内）
- ❌ Replay / 回灌历史 triage 行（Hub 起来后只处理新事件 + 当前 DB 快照）

---

## 3. 架构

### 3.1 数据流总览

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
  subgraph SRC["输入源 (read-only)"]
    S5MSG["master_messages<br/>type LIKE 'triage:%'"]
    S1TASK["UnifiedTask service<br/>(S1 三源聚合)"]
    BUS["S3 event_bus"]
    USIG["conductor_hub_user_signals<br/>(本表)"]
    HIST["conductor_hub_history<br/>(本表 - 自学习上下文)"]
  end

  subgraph ROUTER["batch-router (decision 13)"]
    DEB["debounce 3-5s<br/>合并窗口内事件"]
    GAP["enforce 5s gap<br/>between agent runs"]
  end

  subgraph AGENT["Hub Agent (decision 9 - stateless)"]
    PICK["model router<br/>(opus / sonnet / haiku)"]
    PROMPT["prompt assembler<br/>+ ephemeral cache"]
    SDK["anthropic.messages.create"]
    PARSE["validate ranking JSON"]
  end

  subgraph SINK["ranking-writer"]
    SNAP[("conductor_hub_rankings<br/>当前快照, version++")]
    AUDIT[("conductor_hub_history<br/>append-only")]
  end

  subgraph DELIVERY["delivery"]
    WS["/ws/hub<br/>broadcast snapshot"]
    REST["GET /api/hub/state<br/>(冷启动 + 兜底)"]
  end

  S5MSG --> ROUTER
  S1TASK --> ROUTER
  BUS --> ROUTER
  USIG --> AGENT
  HIST --> AGENT

  ROUTER --> AGENT
  AGENT --> SINK
  SNAP --> WS
  SNAP --> REST

  style ROUTER fill:#1e3a8a,stroke:#60a5fa
  style AGENT fill:#7c2d12,stroke:#fb923c
  style SINK fill:#14532d,stroke:#4ade80
```

> **NOTE — `task_ref` 编码归属 S1**：Hub **不**自己拼 `task_ref` 字符串。所有 `task_ref` 由 S1 `unified-task-service` 暴露的 `taskRefString(task: UnifiedTask): string` 生成，格式 `<origin>:<raw_ref.table>:<raw_ref.pk>`。Hub 在读 S1 task 列表时同步取这个字符串作为唯一引用键。该函数尚未实现，本 spec 配套的 plan 必须包含一个 Task 在 `server/services/unified-task-service.ts` 中加上它。后续 S6 / 其他下游也应复用同一函数，避免两套编码。

### 3.2 触发节奏

```mermaid
%%{init: {'theme': 'dark'}}%%
sequenceDiagram
  participant BUS as "S3 event_bus"
  participant BR as "batch-router"
  participant AG as "Hub Agent"
  participant DB as "rankings / history"
  participant WS as "/ws/hub clients"
  Note over BR: 决策 13 - merge window 3-5s, min gap 5s
  BUS->>BR: "evt(triage:investigate)"
  BUS->>BR: "evt(task status flip)"
  BUS->>BR: "evt(stuck_signal:idle)"
  Note over BR: "3-5s 后窗口关闭"
  BR->>AG: "drained batch (3 events)"
  AG->>AG: "pick model by max severity"
  AG->>AG: "load history + user_signals"
  AG->>DB: "INSERT history; UPSERT snapshot"
  DB->>WS: "push ranking v=N+1"
  Note over BR: "强制 ≥ 5s gap 才允许下一次触发"
```

---

## 4. 数据模型

所有表都在 `server/database/init.sql` 增量追加，DAO 在 `server/database/conductor-hub-memory.ts`。SQLite 3.x 兼容。

### 4.1 `conductor_hub_rankings` (current snapshot)

当前一份完整快照。一行 = 一个 task 在最近一次 ranking 中的位置 / 桶 / 解释。**整表 = 一份快照**，新 ranking 来时全表替换（事务内 `DELETE FROM ... ; INSERT ...`）。`version` 单调递增，前端用它做"刷过期 client"。

```sql
CREATE TABLE IF NOT EXISTS conductor_hub_rankings (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  version         INTEGER NOT NULL,                                   -- 单调递增,整批共享一个 version
  task_ref        TEXT NOT NULL,                                      -- 由 S1 `taskRefString()` 生成, 格式 "<origin>:<raw_ref.table>:<raw_ref.pk>"
  task_origin     TEXT NOT NULL CHECK (task_origin IN ('pge','session','scheduled')),
  task_id         TEXT NOT NULL,                                      -- raw id (feature_item.id / session_tasks.id / job_run.id)
  session_id      TEXT,                                               -- 跳转目标 (origin='scheduled' 可能为 NULL)
  project_path    TEXT,
  bucket          TEXT NOT NULL CHECK (bucket IN ('hot','warm','cool')),
  rank_in_bucket  INTEGER NOT NULL,                                   -- 0-based, 桶内顺序
  rationale       TEXT,                                               -- agent 2-4 句解释 (Hot 桶必填, Warm/Cool 可空)
  signals_summary TEXT,                                               -- JSON: 触发本次 ranking 的相关 triage/event id 列表, 便于审计
  ranked_at       INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (version, task_ref)
);

CREATE INDEX IF NOT EXISTS idx_hub_rankings_bucket ON conductor_hub_rankings (bucket, rank_in_bucket);
CREATE INDEX IF NOT EXISTS idx_hub_rankings_version ON conductor_hub_rankings (version DESC);
```

设计要点：

- `task_ref` 是 UnifiedTask 的字符串化主键，**由 S1 `taskRefString(task)` 生成**（§3.1 NOTE）。Hub Agent 不创建新 task，只引用 S1 已有的；写入 rankings 表前必须使用 S1 函数转换，不可手动拼字符串。
- `rationale` 给 Hot 桶用（决策 7），Warm / Cool 留空可省 token。
- `signals_summary` 存触发本次 ranking 的 triage_id / event_id 列表，供 audit 和 history 拼接使用。
- 整表替换可以用 `WAL + transaction()` 保证读端不会看到中间态。

### 4.2 `conductor_hub_history` (append-only audit + agent learning context)

每次 Agent run 写一行（不是每个 task 一行）。Agent 下次 run 时读最近 N 行作为"我上次怎么想的"上下文。

```sql
CREATE TABLE IF NOT EXISTS conductor_hub_history (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  version             INTEGER NOT NULL,                              -- 对应 rankings.version
  ran_at              INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  model_used          TEXT NOT NULL,                                 -- 'claude-opus-4-7' / 'claude-sonnet-4-6' / 'claude-haiku-4-5-20251001'
  trigger_batch_size  INTEGER NOT NULL,                              -- batch-router drained 的事件数
  trigger_event_ids   TEXT,                                          -- JSON array of event_bus id
  input_signal_ids    TEXT,                                          -- JSON array of triage source_signal_id used
  ranking_summary     TEXT NOT NULL,                                 -- JSON: 紧凑表示 (bucket counts + top-N task_ref + rationales)
  duration_ms         INTEGER,
  tokens_in           INTEGER,
  tokens_out          INTEGER,
  cache_read_tokens   INTEGER,                                       -- 决策 13 推论 - prompt cache 命中观测
  cache_write_tokens  INTEGER,
  notes               TEXT NOT NULL                                   -- agent 自留笔记 (REQUIRED, 见 §8.4 校验、§18 #3 决策)
);

CREATE INDEX IF NOT EXISTS idx_hub_history_ran_at ON conductor_hub_history (ran_at DESC);
```

### 4.3 `conductor_hub_user_signals` (用户行为反馈)

用户的 pin / snooze / mark seen 操作落到这里。Agent 下次 run 时把"未过期的用户信号"塞进 prompt，让模型把"我已经看过了"的 task 自然降权。

```sql
CREATE TABLE IF NOT EXISTS conductor_hub_user_signals (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  task_ref        TEXT NOT NULL,
  signal_type     TEXT NOT NULL CHECK (signal_type IN ('pin','snooze','mark_seen','unpin','unsnooze')),
  payload         TEXT,                                              -- JSON: snooze 时存 until_ts
  created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  expires_at      INTEGER                                            -- snooze: 用 until_ts; pin: NULL (永久); mark_seen: created_at + 4h
);

CREATE INDEX IF NOT EXISTS idx_hub_user_signals_task ON conductor_hub_user_signals (task_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_user_signals_active ON conductor_hub_user_signals (expires_at);
```

DAO 方法：`insertUserSignal`、`getActiveUserSignals(now)`（过滤 `expires_at IS NULL OR expires_at > now`）、`cleanupExpired()`（每小时一次 cron）。

---

## 5. 组件清单

参考 S5 spec §3 的"模块表 + 路径"风格。每个文件一行职责。

### 5.1 后端

| 文件                                            | 职责                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `server/services/hub-agent/index.ts`            | public surface: `startHubAgent()` / `stopHubAgent()` / `getCurrentSnapshot()`             |
| `server/services/hub-agent/batch-router.ts`     | 订阅 event_bus，3-5s 合并窗口，强制 ≥ 5s gap，调用 agent                                  |
| `server/services/hub-agent/agent.ts`            | stateless SDK 调用：assemble prompt、route model、parse JSON                              |
| `server/services/hub-agent/model-router.ts`     | 决策 16：根据 batch 严重程度选 opus / sonnet / haiku                                      |
| `server/services/hub-agent/prompt-builder.ts`   | 拼接 system + 历史 + user_signals + S1 task 列表 + 最近事件，标记 ephemeral cache_control |
| `server/services/hub-agent/ranking-writer.ts`   | 事务内 replace rankings + insert history + emit `/ws/hub` push                            |
| `server/services/hub-agent/config.ts`           | typed snapshot reader for `conductor_hub.*` 配置项                                        |
| `server/services/hub-agent/types.ts`            | `RankingRow`、`HubSnapshot`、`UserSignal`、`HistoryRow`、`HubAgentConfig`                 |
| `server/services/hub-agent/prompts/hub-rank.md` | prompt 模板 (附录 A)                                                                      |
| `server/database/conductor-hub-memory.ts`       | 3 张新表 DAO，事务 helper                                                                 |
| `server/routes/hub.ts`                          | `GET /api/hub/state` + `POST /api/hub/user-signal` + mount in `routes/index.ts`           |
| `server/index/ws-connection-manager.ts`         | 增加 `pathname === '/ws/hub'` 分支，调用 `handleHubConnection(ws)`                        |
| `server/index/ws-hub-handler.ts`                | **新文件**：connection registry + `broadcastSnapshot(snapshot)` helper                    |
| `server/index/server-lifecycle.ts`              | startup 注册 `startHubAgent()`（在 `startConductor()` 之后），shutdown 反向               |
| `server/utils/knowledge-config.ts`              | 新增 5 个 CONFIG_ITEMS（见 §6）                                                           |

### 5.2 前端

| 文件                                 | 职责                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| `src/utils/hub-ws.ts`                | WS client: connect `/ws/hub`、重连、`onSnapshot(cb)`                                |
| `src/components/Hub.tsx`             | 主页面：top SegmentedControl + Hub main 区域（Inbox 抽屉入 S6 范围，本期不实现）    |
| `src/components/hub/HotCard.tsx`     | 决策 7：卡片样式，rationale + actions（jump / snooze / send_msg / mark seen / pin） |
| `src/components/hub/WarmRow.tsx`     | 决策 7：可展开行，点开看 rationale + actions                                        |
| `src/components/hub/CoolRow.tsx`     | 决策 7：紧凑单行，只 jump 跳转                                                      |
| `src/components/hub/ViewSegment.tsx` | 决策 15：顶部 `Smart \| Project \| DAG \| Search` segmented control                 |
| `src/components/Sidebar.tsx`         | **修改**：决策 11，在最顶端加 "Hub" 入口                                            |
| `src/App.tsx`                        | 路由 `/hub` → `<Hub />`                                                             |

`Project` / `DAG` / `Search` 视图复用现有组件（`UnifiedTask` table、`DependencyGraph.tsx`、`GlobalSearch.tsx`）；Hub 只负责切换器，不重新实现。

---

## 6. 配置（`conductor_hub.*` 命名空间）

新增到 `server/utils/knowledge-config.ts` 的 `CONFIG_ITEMS` 数组，沿用 S4 / S5 的模式。

| Key                                    | Default | Type    | Purpose                                             |
| -------------------------------------- | ------- | ------- | --------------------------------------------------- |
| `conductor_hub.enabled`                | `false` | boolean | Feature flag。默认 OFF。打开后才注册 batch-router。 |
| `conductor_hub.merge_window_seconds`   | `4`     | int     | 合并窗口（决策 13，3-5s 区间默认中点）。            |
| `conductor_hub.min_gap_seconds`        | `5`     | int     | 两次 agent run 间最小间隔（决策 13）。              |
| `conductor_hub.history_lookback_n`     | `5`     | int     | Agent prompt 包含最近 N 次 history。                |
| `conductor_hub.max_tasks_in_prompt`    | `60`    | int     | 喂给 agent 的 UnifiedTask 上限，防 prompt 膨胀。    |
| `conductor_hub.hot_bucket_max`         | `5`     | int     | Hot 桶最多容纳几个 task。                           |
| `conductor_hub.warm_bucket_max`        | `15`    | int     | Warm 桶上限；超出落 Cool。                          |
| `conductor_hub.mark_seen_ttl_minutes`  | `240`   | int     | mark_seen 信号默认有效期。                          |
| `conductor_hub.shutdown_grace_seconds` | `5`     | int     | 关闭时等 in-flight LLM call 的 grace。              |

`HubAgentConfig` interface 与 S5 一致，从 `knowledge-config.ts` 导出。

---

## 7. Batch Router 详细行为（决策 13）

```typescript
// server/services/hub-agent/batch-router.ts
interface BatchState {
  windowTimer: NodeJS.Timeout | null; // .unref()
  events: EventRow[]; // accumulated in current window
  lastRunStartedAt: number; // epoch ms, for min_gap enforcement
  pendingRun: Promise<void> | null; // single-flight; new events queue behind
}
```

订阅 `subscribe({ sources: ['messages', 'tasks', 'session', 'feature_item', 'harness'] }, onEvent)`。`onEvent` 内：

1. **粗过滤**：忽略 `event_type === 'message_status_changed'`（避免用户点 handled 后又触发 rerank 循环）和 `payload.details?.source === 'conductor_hub'`（自己写的 events 不再触发自己）。
2. 把 event 推到 `state.events`，重置 `windowTimer` 到 `merge_window_seconds`。
3. 计时器触发时：
   - 计算 `now - state.lastRunStartedAt`；若 `< min_gap_seconds * 1000`，重排定时器到 `gap_remaining`，**不清空 events**。
   - 否则原子地 drain：复制 `state.events` → `batch`，清空，记 `lastRunStartedAt = Date.now()`，串行启动 agent run。
4. Agent run 期间到达的新 events 进入下一个 window；router 一次只跑一个 agent run（`pendingRun` 互斥），run 完后若 events 非空立即起下一个 window。

**冷启动**：`startHubAgent()` 后立即调度一次"空 batch run"（trigger_batch_size=0），让 agent 用当前 DB 状态产出初始 ranking——这样 `/ws/hub` 第一次推送就不是空数组（决策 14）。

---

## 8. Hub Agent 调用（决策 9 = stateless 短调用）

### 8.1 输入装配（prompt-builder.ts）

按以下顺序拼接，前 3 块标记 `cache_control: { type: 'ephemeral' }`：

```
[CACHED 1] system: 角色 + 三桶定义 + 输出 schema (附录 A)
[CACHED 2] 最近 N=5 行 history.ranking_summary (agent 自学习上下文)
[CACHED 3] 当前所有 active user_signals (pin/snooze/mark_seen)
[FRESH]    最近 24h 的 triage:* 行摘要 (source_signal_id, type, summary, status)
[FRESH]    本次 batch 的事件清单 + 时间戳
[FRESH]    UnifiedTask 列表 (S1 service 取 max 60 个, sorted by updated_at DESC)
```

> HK-7: FRESH 顺序与附录 A（line 634-640）和 prompt-builder.ts 实现保持一致：
> `recent_triage → batch_events → tasks`。早期 §8.1 草稿曾按 `batch_events →
tasks → triage` 排序，但实现优先把最近 24h 的 triage 上下文放最前以便
> 模型先建立 "最近发生了什么" 的基线，再处理本批 events 与全量 tasks。

Prompt cache 的命中由 `cache_read_tokens` / `cache_write_tokens` 写入 `conductor_hub_history`，运维肉眼可见。

### 8.2 模型路由（model-router.ts，决策 16）

```typescript
function pickModel(batch: EventRow[], cfg: HubAgentConfig): string {
  if (batch.length === 0) return cfg.model_cool; // 冷启动 / 空 batch → haiku
  const hasHigh = batch.some(isHighSeverity); // triage:abort_session / stuck_signal:timed_out / error_storm
  if (hasHigh) return cfg.model_hot; // opus
  const hasWarm = batch.some(isWarmSeverity); // triage:investigate / stuck_signal:idle
  if (hasWarm) return cfg.model_warm; // sonnet
  return cfg.model_cool; // 简单合并 → haiku
}
```

模型 ID 通过 3 个配置项暴露（沿用 S5 的命名风格但避免 collision）：

| Key                        | Default                     |
| -------------------------- | --------------------------- |
| `conductor_hub.model_hot`  | `claude-opus-4-7`           |
| `conductor_hub.model_warm` | `claude-sonnet-4-6`         |
| `conductor_hub.model_cool` | `claude-haiku-4-5-20251001` |

### 8.3 SDK 调用

与 S5 spawner 完全同型：`anthropic.messages.create({ model, system, messages, max_tokens, ... })`，无 tools、无 SSE、无 CCUI session。每次调用注册 `AbortController` 到 module-level Set，`stopHubAgent()` 时 `.abort()` 所有 in-flight，最多等 `shutdown_grace_seconds`。

### 8.4 输出验证

JSON schema（见附录 A 末尾），校验项：

1. **`task_ref` 集合校验**：构造 `allowedRefs = new Set(inputTasks.map(taskRefString))`（使用 S1 函数，§3.1 NOTE）；输出中每个 `task_ref` 必须 ∈ `allowedRefs`。防止 confabulation。
2. **bucket 枚举**：值 ∈ `{'hot','warm','cool'}`。
3. **`rank_in_bucket`**：每桶内 0-based 且唯一连续。
4. **`notes` 必填**：顶层 `notes` 字段必须存在且非空字符串（决策记录 §18 #3）。
5. **`rationale`**：hot 桶 entry 必填；warm 桶可空；cool 桶忽略。

任一校验失败 → log + **跳过本次写入**，前端仍看到上一份快照（cached snapshot fallback），不影响下次 run。

---

## 9. Ranking Writer

`writeRanking(snapshot: HubSnapshot, audit: HistoryRow): number`（返回新 version）。事务内：

```sql
BEGIN;
  -- 1. allocate version
  --    HK-6: version is allocated from conductor_hub_history (the append-only
  --    audit log), NOT from conductor_hub_rankings. The rankings table is
  --    wiped on every write, so MAX(version) FROM rankings would always come
  --    back as the previous version's value. History monotonically grows, so
  --    MAX(version) FROM history is the only correct source.
  SELECT COALESCE(MAX(version), 0) + 1 FROM conductor_hub_history;
  -- 2. wipe + insert
  DELETE FROM conductor_hub_rankings;
  INSERT INTO conductor_hub_rankings (...) VALUES (...);
  -- 3. append audit
  INSERT INTO conductor_hub_history (...) VALUES (...);
COMMIT;
```

`getRecentHistory(n)` tiebreaks `ORDER BY ran_at DESC, id DESC` so the
last row in a same-millisecond burst is returned first (DAO commit
fe21271e).

事务后调用 `wsHubHandler.broadcastSnapshot(buildSnapshotPayload(version))`，把当前 snapshot 推给所有 `/ws/hub` client。失败（DB error）→ 完整 throw，agent.ts 的 try/catch 捕获后 log，本次 ranking 丢弃，下次重做。

**与 event_bus 解耦**：写 rankings **不** 调用 `emitEvent`。Hub 的输出通道只走 WS push + REST，不进 event_bus，避免决策 13 节流被自己触发。

---

## 10. WebSocket Layer

### 10.1 路由

在 `server/index/ws-connection-manager.ts:471` 之后增加一条：

```typescript
} else if (pathname === '/ws/hub') {
  handleHubConnection(ws);
}
```

### 10.2 `ws-hub-handler.ts`（新文件）

```typescript
const clients = new Set<WebSocket>();

export function handleHubConnection(ws: WebSocket): void {
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
  // 立即发当前快照, 避免新 client 等下一次 agent run
  const snapshot = getCurrentSnapshot();
  if (snapshot) ws.send(JSON.stringify({ type: 'hub.snapshot', snapshot }));
}

export function broadcastSnapshot(snapshot: HubSnapshot): void {
  const payload = JSON.stringify({ type: 'hub.snapshot', snapshot });
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN) ws.send(payload);
  }
}
```

### 10.3 消息协议

```typescript
type HubServerMessage =
  | { type: 'hub.snapshot'; snapshot: HubSnapshot }
  | { type: 'hub.user_signal_ack'; task_ref: string; signal_type: string };

// HubSnapshot
interface HubSnapshot {
  version: number;
  ranked_at: number;
  buckets: {
    hot: HubTaskCard[]; // 含 rationale
    warm: HubTaskCard[]; // 含可选 rationale
    cool: HubTaskCard[]; // 紧凑 (无 rationale)
  };
}
```

Client → Server 暂无：用户操作（pin / snooze / mark_seen）走 REST `POST /api/hub/user-signal`，不走 WS，理由是这些操作需要 HTTP 鉴权 + 持久化确认 + 错误回显。

---

## 11. REST API

### 11.1 `GET /api/hub/state`

```
200 {
  "snapshot": HubSnapshot | null,    // null 表示从未跑过 (启动后 ~5s)
  "user_signals": UserSignal[],      // 当前 active
  "config": { merge_window_seconds, hot_bucket_max, warm_bucket_max }
}
```

用途：冷启动兜底（WS 还没连上时前端先拿一次）、外部 dashboard 接入。

### 11.2 `POST /api/hub/user-signal`

```
{ "task_ref": "session:<uuid>",
  "signal_type": "pin" | "snooze" | "mark_seen" | "unpin" | "unsnooze",
  "until_ts": 1717589000000  // 仅 snooze
}
```

服务端：

1. INSERT `conductor_hub_user_signals`（`expires_at` 按 signal_type 算）。
2. 把"用户信号变更"作为一个虚拟事件喂给 batch-router（不入 event_bus，直接 `router.injectVirtualEvent({ kind: 'user_signal', task_ref })`），触发下次 ranking 把新信号纳入。
3. 返回 `{ ok: true }`。

---

## 12. 与 S5 / S6 / S3 / S1 的契约

| 上游                                            | Hub 读什么                                                                            | 是否修改                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **S5** `master_messages` `type LIKE 'triage:%'` | 全字段（含 `details.recommended_action`、`details.severity`、`source_signal_id`）     | ❌ 只读，不改 status / 不删                               |
| **S1** UnifiedTask service                      | task 列表 + status + project_path + updated_at                                        | ❌ 只读                                                   |
| **S3** event_bus                                | `sources: ['messages','tasks','session','feature_item','harness']` 订阅               | ❌ 只订阅，不 emit（决策推论）                            |
| **下游**                                        |                                                                                       |                                                           |
| **S6 Inbox**                                    | S6 仍然直接读 `master_messages WHERE type LIKE 'triage:%'`，不依赖 Hub 的 rankings 表 | Hub 视图 = task 维度；Inbox 视图 = 信号维度，二者共享数据 |

**关键不变量**：S5 写 `triage:*` 行，Hub 读但不修改；S6 直接读 `master_messages`，与 Hub 解耦。任何一方先上线都不影响另一方。

---

## 13. 集成点

### 13.1 启动 / 关闭

`server/index/server-lifecycle.ts` 中：

```typescript
// startup, after startConductor()
startHubAgent();

// gracefulCleanup, before stopConductor()
await stopHubAgent();
```

### 13.2 Sidebar 入口（决策 11）

`src/components/Sidebar.tsx` 顶部第一项硬编码 "Hub"，点击 `navigate('/hub')`。当 `conductor_hub.enabled === false` 时入口隐藏（前端从 `/api/system/config` 读 flag）。

### 13.3 Inbox 抽屉

**移出 S5b 范围**：Inbox 抽屉（展示 `master_messages WHERE type LIKE 'triage:%'` 的右侧面板）列入 S6 Triage Inbox UI 范围，Hub 同期不实现。Hub 页面只提供主区（hot/warm/cool 三桶 + segmented control）。

S6 上线后，Inbox 作为独立组件挂到 Hub 页面（或独立路由），二者共享 `master_messages` triage 数据，但 Hub 的入口、布局、ranking 逻辑保持不变。S5b MVP 不依赖 S6，也不阻塞 S6。

（参见决策记录 §18 #2）

---

## 14. 迁移与兼容性

- **Feature flag**：`conductor_hub.enabled` 默认 `false`。关闭时：
  - `startHubAgent()` no-op（不订阅 event_bus、不注册 WS 路由 handler 仍存在但 `clients` 始终空、Sidebar 不显示入口）。
  - 3 张新表已建好但无写入；`GET /api/hub/state` 返回 `snapshot: null`。
- **DB 迁移**：3 张表的 `CREATE TABLE IF NOT EXISTS` 直接追加到 `init.sql`；启动时幂等执行。无 backfill。
- **Rollback**：关闭 flag 即可。表保留不删除，下次开启复用历史。
- **跨 worktree 数据库合并**：`id AUTOINCREMENT` 在合并时会冲突，但本表都是"快照 + 日志"，不被外部引用，必要时合并脚本清空重建。

---

## 15. 验收标准（每条对应一个决策）

| #   | 决策                             | 验收                                                                                                                      |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | 路径 b：与 S5 并行               | spec 文件名 `2026-06-05-hub-agent-design.md`；S5 spec 不被修改；本 spec §12 显式声明只读 S5 输出                          |
| 2   | Hub + Inbox 双入口 (Inbox 入 S6) | `/hub` 页面渲染 `<HubMain />`；Inbox 抽屉**移出 S5b 范围**，由 S6 落地，本期不验证（见 §13.3、§18 #2）                    |
| 3   | 主要用途 = prioritization        | snapshot 必含 `bucket` 字段且按桶分组渲染                                                                                 |
| 4   | 24/7 常驻 + WS push              | `startHubAgent()` 在 `server-lifecycle.ts` 启动；`/ws/hub` 客户端能接收 `hub.snapshot` 事件                               |
| 5   | 行单位 = task                    | `conductor_hub_rankings.task_ref` 是必填字段；前端点击行触发 `navigate(toSessionFromTaskRef(ref))`                        |
| 6   | 主视图 3 桶                      | rankings 表 `bucket` CHECK 约束 = `('hot','warm','cool')`；前端 3 段渲染                                                  |
| 7   | 行密度差异化                     | HotCard / WarmRow / CoolRow 三个独立组件；HotCard 必须渲染 rationale 字段                                                 |
| 8   | 内联操作集                       | `POST /api/hub/user-signal` 只接受 `pin / unpin / snooze / unsnooze / mark_seen`；**no `restart`/`kill` endpoints exist** |
| 9   | Agent = stateless + DB 工作记忆  | `agent.ts` 无 module-level state 除了 `inflight` AbortController set；所有状态都从 3 张表读写                             |
| 10  | 输入源                           | prompt-builder 单元测试断言 prompt 包含：history 段、user_signals 段、UnifiedTask 段、recent triage 段、batch events 段   |
| 11  | Sidebar 顶部第一项               | `Sidebar.tsx` 测试断言第一项 label === "Hub"                                                                              |
| 12  | 同页面 Hub + Inbox drawer        | **延后到 S6**，本期不验证（见 §13.3、§18 #2）                                                                             |
| 13  | 节流 3-5s 合并 + ≥5s gap         | batch-router 单测：在 100ms 内 inject 10 事件 → 只触发 1 次 agent；连续两 batch 间隔 < 5s → 第二次被推迟                  |
| 14  | 冷启动                           | `startHubAgent()` 后 ≤ 2s 内调用一次 agent run（trigger_batch_size=0）；前端首次连接 `/ws/hub` 立即收到当前 snapshot      |
| 15  | 次级视图 segmented control       | `Hub.tsx` 渲染包含 4 个选项的 `ViewSegment`                                                                               |
| 16  | `history.notes` REQUIRED         | history 表 `notes` 字段 NOT NULL；agent 输出中缺失/空字符串的 `notes` 被 parser 驳回，本次 ranking 丢弃。（§18 #3 拍板）  |

**额外测试**：

- 自动化测试：feature_flag=false 时 `event_bus.subscribe` 不被调用、`/ws/hub` 连接立即关闭。
- E2E：开启 flag → 注入一个 stuck_signal → S5 写 triage 行 → 5s 内 Hub 推送一个 snapshot 含该 task 在 hot 桶。
- `npm run check` clean。

---

## 16. 风险与缓解

| 风险                                                | 缓解                                                                                                                                                                                      |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent 误把不该 hot 的 task 推到 hot 桶              | (a) `hot_bucket_max=5` 强硬限制；(b) 用户 `snooze` 信号下次必降权；(c) `history` 表保留 audit，可手动 inspect                                                                             |
| LLM 成本失控（每次事件触发都调用）                  | (a) batch router 强制 ≥5s gap；(b) 多数 batch 走 haiku（cool）；(c) prompt cache 复用 system + history + user_signals                                                                     |
| Prompt 膨胀（task 太多）                            | `max_tasks_in_prompt=60`；超出按 `updated_at DESC` 截断；agent 看不到全部时仍可基于"看到的"排序                                                                                           |
| WS 连接掉线导致 client 排序过期                     | client 用 `version` 字段比较；REST `GET /api/hub/state` 作为重连兜底                                                                                                                      |
| 与 S5 / S6 写同一 `master_messages` 表的竞争        | Hub **不写** `master_messages`，仅读；无竞争                                                                                                                                              |
| Agent confabulation（编造不存在的 task_ref）        | parser 校验所有 `task_ref` 必须出现在 prompt input task 列表                                                                                                                              |
| 反复触发 ranking 形成循环（agent 写 → 触发自己）    | (a) Hub 不 emit event_bus 事件；(b) batch-router 显式过滤 `message_status_changed` 和 `details.source === 'conductor_hub'`                                                                |
| Hub 与 S5 同时被新 stuck_signal 触发，竞争 LLM 资源 | 两者使用不同 AbortController set，独立 grace；预算冲突由模型路由化解（Hub 多用 haiku）                                                                                                    |
| Required `notes` 字段抬升 token 成本                | 每 task ~50-100 tokens / hot 桶重排 ~200-500 tokens / batch；评估为可接受（决策 §18 #3）。监控 `tokens_out` 趋势，若失控 → fallback 把 notes 改为 top-level（已是）但允许 ≤ 50 字符短摘要 |

---

## 17. YAGNI（明确不做）

- **InboxDrawer 入 S6，不在 Hub MVP 范围**（§13.3、§18 #2）
- Agent 自动 abort/restart/send_msg 子会话（roadmap §8 已 reserve v2）
- 跨项目 dashboard
- Per-user 自定义桶阈值 UI
- Ranking 解释的 history time-travel UI（auditor 用 SQL 看 `conductor_hub_history` 即可）
- Hub Agent 多轮对话 / tool use
- 跨进程 / multi-instance fan-out
- 替换或重新解读 S5 输出
- 单 PGE 内 spawn-tree 可视化（call-graph backlog 独立项）

---

## 18. 决策记录

以下 3 条 open question 已由 **parent session, 2026-06-05** 拍板：

1. **`task_ref` 编码归属 S1（拍板 = "yes, S1 暴露 helper"）** — S1 `unified-task-service` 暴露 `taskRefString(task: UnifiedTask): string`，格式 `<origin>:<raw_ref.table>:<raw_ref.pk>`。Hub 不自己拼字符串。本 spec 配套 plan 必须包含一个 Task 在 `server/services/unified-task-service.ts` 中实现该函数。落到：§3.1 NOTE / §4.1 字段说明 / §8.4 输出校验。

2. **InboxDrawer 不在 Hub 同期做（拍板 = "等 S6"）** — Inbox 抽屉移出 S5b 范围，列入 S6 Triage Inbox UI。Hub 页面只提供主区。S5b MVP 不依赖 S6 也不阻塞 S6。落到：§2.1 / §3.1 / §5.2 / §13.3 / §15 决策 2&12 / §17 YAGNI。

3. **`history.notes` 字段 = Required（拍板 = "required"）** — `conductor_hub_history.notes` 改为 `TEXT NOT NULL`；agent 输出 JSON 中顶层 `notes` 必须存在且非空，缺失则丢弃本次排序并 fallback 到上一份快照。Token 成本（~50-100 tokens / task + ~200-500 tokens / batch）已评估为可接受。落到：§4.2 DDL / §8.4 输出校验 / §16 风险表 / §19 附录 A schema + few-shot。

---

## 19. 附录 A：Prompt 草稿

`server/services/hub-agent/prompts/hub-rank.md`：

```
You are the Conductor Hub Agent — a 24/7 prioritization assistant for a
user running many parallel Claude sessions across multiple projects. Your
job is to look at the current state of all tasks and produce ONE ranked
view that answers "what should the user look at first, right now?"

You are STATELESS. Everything you knew is reloaded each call from the
context blocks below. Your memory is `## Past rankings` + `## Active user
signals` — read them carefully.

You do NOT take actions. You do NOT call tools. You output ONE JSON
ranking and stop.

## Bucket definitions

- **hot**: needs the user RIGHT NOW. Failed builds, escalations, blocked
  reviewers, security signals. Cap = ${hot_bucket_max}. Each must have
  `rationale` (2-4 sentences) explaining urgency.
- **warm**: warrants attention today but not this minute. In-flight work
  with friction signals, slow but progressing tasks. Cap =
  ${warm_bucket_max}. `rationale` optional.
- **cool**: background awareness. Healthy progressing work, scheduled
  jobs, recently completed items the user might want to acknowledge. No
  `rationale` needed.

## Past rankings (last 5)
<JSON: history.ranking_summary entries>

## Active user signals (current)
<JSON: rows from conductor_hub_user_signals where active>
  - `pin` → keep this task in hot regardless of severity
  - `snooze` until ts → exclude from hot; demote to cool until ts
  - `mark_seen` → user already saw it; if no new signal, demote one bucket

## Recent triage rows (last 24h)
<JSON: master_messages WHERE type LIKE 'triage:%'>

## Batch events that triggered this run
<JSON: event_bus rows drained by batch-router; may be empty for cold start>

## Current task list (max ${max_tasks_in_prompt}, sorted by updated_at desc)
<JSON: UnifiedTask[] from S1 service>

## Output schema (return ONLY this JSON, no prose)
{
  "buckets": {
    "hot":  [ { "task_ref": "<echo>", "rank_in_bucket": 0, "rationale": "..." } ],
    "warm": [ { "task_ref": "<echo>", "rank_in_bucket": 0, "rationale": "..." } ],
    "cool": [ { "task_ref": "<echo>", "rank_in_bucket": 0 } ]
  },
  "signals_summary": [ <triage_id or event_id you cited> ],
  "notes": "<REQUIRED — short note to your next-call self; non-empty>"
}

Constraints:
- Every `task_ref` MUST appear in the current task list above. Do not
  invent tasks. `task_ref` strings are generated by S1
  `taskRefString(task)`; echo verbatim.
- `rank_in_bucket` is 0-based and unique within each bucket.
- Hot bucket size ≤ ${hot_bucket_max}; warm ≤ ${warm_bucket_max}; cool
  unbounded.
- If you have no signal to put anything in hot, leave it empty — do NOT
  fabricate urgency.
- `notes` is REQUIRED and MUST be a non-empty string. Use it to
  summarize your reasoning state so the next call (which is stateless)
  can pick up the thread. If you cannot produce a meaningful note,
  state that explicitly (e.g. "No new signals; ranking unchanged from
  v=N-1").
```

### Few-shot 占位

Two short examples illustrate `notes` (always non-empty) and `task_ref` echo.

```
Example 1 — cold start (empty batch):
  past_rankings = []
  user_signals = []
  recent_triage = []
  batch_events = []
  task_list = [{ origin:'session', id:'a', content:'finish login', status:'in_progress', updated_at: t-2h }, ...]

Output:
  {
    "buckets": {
      "hot":  [],
      "warm": [ { "task_ref":"session:app_sessions:a", "rank_in_bucket":0, "rationale":"in-progress for 2h, recent activity" } ],
      "cool": [ ... rest ... ]
    },
    "signals_summary": [],
    "notes": "Cold start — no signals to act on; ranked by recency."
  }
```

```
Example 2 — hot signal arrives:
  past_rankings = [ { v: 7, top: ["session:app_sessions:a"], notes: "Cold start..." } ]
  user_signals = []
  recent_triage = [ { id: 42, target_session_id:'b', recommended_action:'escalate_to_user', severity:'high' } ]
  batch_events = [ { source:'messages', event_type:'message_status_changed', source_pk:'42' } ]
  task_list = [ ..., { origin:'session', id:'b', content:'pay flow', status:'in_progress' } ]

Output:
  {
    "buckets": {
      "hot":  [ { "task_ref":"session:app_sessions:b", "rank_in_bucket":0, "rationale":"S5 escalated as high; user attention required" } ],
      "warm": [ { "task_ref":"session:app_sessions:a", "rank_in_bucket":0, "rationale":"still in-progress, no new signal" } ],
      "cool": [ ... rest ... ]
    },
    "signals_summary": [42],
    "notes": "Promoted session b to hot due to triage_id=42 escalate_to_user; if user marks seen, demote next call."
  }
```

---

## 20. 附录 B：与 S5 spec 的 diff 视角

S5 输出 → S5b 输入：

| S5 字段                                    | S5b 用法                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `master_messages.type = 'triage:<action>'` | 决定该 task 进哪个桶的强信号（`abort_session` → hot；`investigate` → warm；`wait` → cool）          |
| `details.severity`                         | 模型路由器输入（high → opus）                                                                       |
| `details.target_session_id`                | 直接映射到 task 的 `session_id`，找对应 UnifiedTask                                                 |
| `details.source_signal_id`                 | `signals_summary` 字段中保留，audit 时回溯到 S4 原信号                                              |
| `status = 'pending' / 'handled'`           | Hub 不修改；如用户在 Inbox 把 `handled` 了，下一次 ranking 因 `triage:*` 行的 status 变更而自然降权 |

---
