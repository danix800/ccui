# Spec: S4 — Stuck Signals

**Status:** spec (2026-06-04，与用户对齐)
**Sprint:** C（Conductor + Task Layer roadmap §6 S4）
**Author:** main session + user
**Related specs:**

- [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md)
- [S3 Event Bus Design](./2026-06-04-s3-event-bus-design.md)（本 spec 的事件源）
- [Unified Task Layer S0-S2 Design](./2026-06-04-unified-task-layer-design.md)（session_tasks 是检测输入之一）

---

## 1. 背景

S3 Event Bus 已经把 6 个源的写入统一暴露为 `subscribe()` 流。Roadmap §6 把 S4 列为 "Stuck Signals（idle / retry-loop / timed-out）"，能力描述："常驻轻量检测器把卡住的会话写进 master_messages，Conductor MVP 看 inbox 就能 triage，不靠人盯。"

当前 CCUI 没有"会话健康度"概念。一个 Generator 子会话挂死、空转、循环重试、被 schedule 反复触发失败——这些只能事后翻 SLS 或 events 表才能发现。S5 Conductor 上线后会用 LLM 判别这些异常，但 MVP 期需要一个**纯规则**的快速检测层：

- 不依赖 LLM、不耗 Token、毫秒级完成判定
- 命中后写一条 `stuck_signal:*` 的 master_messages，让 inbox 立刻可见
- 会话恢复后自动把 pending 信号置 `handled`（自愈），避免 inbox 长尾噪声

S4 同时是 S5 Conductor 的输入预处理层：Conductor 会订阅 `source=messages` 看 `stuck_signal:*` 直接 triage，不需要从 0 推理"这个会话卡了多久"。

## 2. 范围

### 2.1 In scope

- 4 个检测器：`idle` / `retry_loop` / `timed_out` / `error_storm`
- 内存状态机：每检测器一个 Map，无新表
- 统一 Sink：写 master_messages，按 `(from_session_id, type)` UPSERT 语义去重
- 自愈通路：观察到会话恢复时把 pending 信号 `markHandled(..., 'recovered')`
- 配置层：复用 S2 task_extractor 的 `knowledgeDb.getConfig` + CONFIG_ITEMS 模式新增 6 个 `stuck_signals.*` 键
- Boot 单例 + `setInterval(1min)` tick；接入 `server-lifecycle.ts` graceful start/stop
- 4 个检测器的回归测试（regressions/） + Sink 去重单测

### 2.2 Out of scope（YAGNI）

- ❌ 自动 kill / restart 卡住会话（Conductor MVP 也不做，roadmap §7.3 明确留 S5+）
- ❌ 集群级 / 跨会话联合检测（"3 个 Generator 同时空转"——S5 LLM 视角看，不归 S4）
- ❌ Web UI / 桌面通知 / DingTalk push（S6 inbox 的事）
- ❌ 历史趋势 / 报表（events 表本身已经能 backfill 出来，不重复造）
- ❌ ML / LLM 判别（S5 Conductor session 的核心职责）
- ❌ 信号级联推理（如 `idle + error_storm` ⇒ "abandoned"）——单一规则命中就够 MVP 用
- ❌ Hot reload 配置变更（每次 tick 现读，不缓存，足够）
- ❌ 新增 schema / 表
- ❌ 跨进程协调（CCUI 单 Node 进程，全内存即可）

## 3. 决策记录（与用户对齐 2026-06-04）

| #   | 决策                                                                                                                                       | 拒绝的选项                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 1   | **检测器 = 4 个轻规则**（idle / retry_loop / timed_out / error_storm）                                                                     | 单一"通用 stuck"检测器（语义模糊，inbox 无法分流）；先做 1 个再扩（实现成本差异极小，4 个一次到位）   |
| 2   | **状态 = 全内存 Map**，无新表                                                                                                              | 新建 `stuck_signal_state` 表（cold start 重启需要恢复——但 ≤30min 自然 warm up，不值得加表）           |
| 3   | **去重 = (from_session_id, type) 复合键 UPSERT**，命中即 UPDATE summary/details                                                            | 每 tick 写新行（inbox 立刻被噪声淹没）；不去重靠 UI 折叠（污染数据语义）                              |
| 4   | **恢复 = 检测器观察到自愈后调 `markHandled(..., 'recovered')`**                                                                            | 让用户/Conductor 手动 dismiss（违背"自动化卡住信号"初衷）；TTL 超时自动 clean（无法表达"已恢复"语义） |
| 5   | **type 命名 = `stuck_signal:<subtype>`**（冒号分隔子类型）                                                                                 | 平铺 4 种 type（master_messages.type 列已经混杂，加前缀利于过滤）                                     |
| 6   | **priority：idle/retry_loop = normal；timed_out/error_storm = high**                                                                       | 全 normal（高严重信号被刷下去）；全 high（inbox 噪声）                                                |
| 7   | **配置 = `app_config.stuck_signals.*`**（机制复用 S2 `extractor.*`，每 tick 现读，缺键回落 in-code 常量）                                  | 启动时一次性加载（运维改阈值要重启）；新建 `stuck_signals_config` 表（一致性反复）                    |
| 8   | **作用域 = 所有 app_sessions**（PGE Generator/Evaluator + ad-hoc Claude SDK）                                                              | 仅 PGE（ad-hoc 也会挂死，inbox 同样需要触发）                                                         |
| 9   | **生命周期 = boot 单例 + 1min setInterval + S3 subscribe**                                                                                 | 每个 source 独立子模块独立订阅（重复连接 EventEmitter，难统一停止）                                   |
| 10  | **订阅源 = `harness / scheduler / tasks / session`，绝不订阅 `messages`**                                                                  | 全 6 source 订阅（Sink 写 master_messages → S3 emit `source=messages` → 自循环放大）                  |
| 11  | **文件布局：`server/services/stuck-signals/`** 一个目录，4 detector + detector.ts + sink + config + index 共 8 个 .ts，测试在 regressions/ | 散落在各 source 模块（与现有结构不一致，且耦合 source）                                               |

## 4. 架构

### 4.1 总览

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
  subgraph S3["S3 Event Bus"]
    BUS["subscribe({ sources: ['harness','scheduler','tasks','session'] })"]
  end

  subgraph S4["S4 Stuck Signal Detector（boot 单例）"]
    ENTRY["index.ts<br/>start/stop"]
    DET["detector.ts<br/>统一回调路由 + 1min tick"]
    IDLE["idle.ts<br/>Map&lt;sessionId, lastActivityMs&gt;"]
    RL["retry-loop.ts<br/>Map&lt;sessionId, Map&lt;taskId, flips[]&gt;&gt;"]
    TO["timed-out.ts<br/>Map&lt;sessionId, createdAtMs&gt;"]
    ES["error-storm.ts<br/>Map&lt;sessionId, failureTimestamps[]&gt;"]
    CFG["config.ts<br/>每 tick 现读"]
    SINK["sink.ts<br/>UPSERT by (sid,type)"]
  end

  subgraph MM["master_messages 表"]
    PEND[("pending: stuck_signal:*")]
    HAND[("handled: 'recovered'")]
  end

  BUS -->|"EventRow"| DET
  DET -->|"事件分发"| IDLE & RL & TO & ES
  DET -->|"timeTick(now)"| IDLE & TO
  CFG -.->|"读阈值"| IDLE & RL & TO & ES
  IDLE -->|"raiseSignal"| SINK
  RL   -->|"raiseSignal"| SINK
  TO   -->|"raiseSignal"| SINK
  ES   -->|"raiseSignal"| SINK
  IDLE -->|"clearSignal"| SINK
  RL   -->|"clearSignal"| SINK
  TO   -->|"clearSignal"| SINK
  ES   -->|"clearSignal"| SINK
  SINK -->|"UPSERT pending<br/>(去重)"| PEND
  SINK -->|"markHandled('recovered')"| HAND

  style S4 fill:#1e3a8a,stroke:#60a5fa
  style SINK fill:#7c2d12,stroke:#fb923c
  style BUS fill:#166534,stroke:#4ade80
```

### 4.2 检测器生命周期与 tick 模型

**Boot**：`server-lifecycle.ts` 在 `startEventCleanup()` 旁边新增 `startStuckSignals()`。`startStuckSignals` 干 3 件事：

1. `subscribe({ sources: ['harness','scheduler','tasks','session'] })`，单一 callback 把 EventRow 分发给 4 个 detector
2. `setInterval(timeTickAll, 60_000)`：仅 `idle` 与 `timed_out` 需要——它们的"卡住"是**时间过去**而不是"事件到达"，纯靠事件流无法触发。`.unref?.()` 让它不挡住 Node 退出
3. 注册到 graceful cleanup 链：`stopStuckSignals` 会 `subscription.unsubscribe()` 并 `clearInterval`

**事件回调**：S3 SDK 保证同步 in-process 回调。detector 内只做 Map 读写 + 一次 sink 调用，**严禁 await 长任务**。任何抛出都被 try/catch 吞掉并 log.warn——绝不能反向污染 S3 emit 路径（S3 spec §7.3 的契约）。

**Tick 回调**：`timeTickAll(now)` 同步遍历 idle.tick / timed_out.tick；两者各自扫自己的 Map（典型规模 ≤ 几十个活跃 session），耗时 << 1ms。

**Cold start**：4 个 Map 起始为空。idle/timed_out 在第一次相关事件到达时建条目；retry_loop/error_storm 在窗口内不积满阈值前不命中。**Warm-up 时间 ≤ max(timeout_minutes, idle_minutes, retry_loop_window, error_storm_window) = 30min**。这段时间内检测器静默，可接受。

### 4.3 Sink 去重契约

Sink 暴露两个方法，detector 只能通过 Sink 访问 master_messages：

```ts
sink.raiseSignal({
  sessionId: string,
  projectPath: string,
  subtype: 'idle' | 'retry_loop' | 'timed_out' | 'error_storm',
  priority: 'normal' | 'high',
  summary: string,        // 一行人话
  details: object,        // 子类型 schema，§5
}): void

sink.clearSignal({
  sessionId: string,
  subtype: 'idle' | 'retry_loop' | 'timed_out' | 'error_storm',
}): void
```

`raiseSignal` 的语义：

- 查 `(from_session_id, type='stuck_signal:'+subtype, status='pending')` 是否存在
- 命中 → UPDATE summary + details；details 内 `last_observed_at` / `tick_count` 递增
- 未命中 → INSERT 新行，details 内 `first_observed_at = last_observed_at = now`，`tick_count = 1`

`clearSignal` 的语义：

- 查同上唯一 pending 行
- 命中 → `markHandled(id, 'stuck-signal-detector', 'recovered')`（master-messages.ts 既有 API）
- 未命中（信号本来就没 raise） → no-op

**为什么不加 DB UNIQUE 约束**：master_messages 的语义是"消息流"，加 unique 会破坏其他类型消息的多行能力。S4 Sink 自己负责"先 SELECT 再决定 UPSERT"——天然窄路径，并发风险参 §9。

## 5. Schema

**不新增表，不改 schema**。Sink 写入的 master_messages 行结构：

| 列                  | 值                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `from_session_id`   | 卡住的 app_session_id                                                                      |
| `from_project_path` | 该 session 的 project_path                                                                 |
| `type`              | `stuck_signal:idle` / `:retry_loop` / `:timed_out` / `:error_storm`                        |
| `priority`          | `normal`（idle, retry_loop） / `high`（timed_out, error_storm）                            |
| `summary`           | 见各子类型                                                                                 |
| `details`           | JSON，schema 见下                                                                          |
| `suggested_target`  | NULL（S5 Conductor 决定 triage 去向）                                                      |
| `status`            | 初始 `pending`；恢复后 `handled`，handled_by=`stuck-signal-detector`, response=`recovered` |

### 5.1 `details` JSON 形状（按 subtype）

所有 subtype 共享公共字段：

```json
{
  "first_observed_at": 1717455600000, // epoch ms，首次 raise
  "last_observed_at": 1717455660000, // epoch ms，每次 UPDATE 刷新
  "tick_count": 2, // 命中过 raiseSignal 的次数（首次=1）
  "thresholds": {
    // 检测时的实际阈值（来自 config.ts 现读）
    "...": "..."
  }
}
```

子类型独占字段：

**`stuck_signal:idle`** — summary 范例：`Session app-xxx 已空闲 35 分钟（含 2 个 in_progress 任务）`

```json
{
  "in_progress_task_count": 2,
  "last_event_at": 1717453800000,
  "idle_minutes_observed": 35,
  "thresholds": { "idle_minutes": 30 }
}
```

**`stuck_signal:retry_loop`** — summary 范例：`Session app-xxx 的任务 "Run tests" 在 22 分钟内翻转 4 次`

```json
{
  "task_id": "task-abc",
  "task_content": "Run tests", // 取 session_tasks.content 截断 120 字
  "flip_count": 4,
  "window_minutes": 30,
  "flip_history": [
    { "from": "pending", "to": "in_progress", "at": 1717453000000 },
    { "from": "in_progress", "to": "completed", "at": 1717453400000 },
    { "from": "completed", "to": "in_progress", "at": 1717453900000 },
    { "from": "in_progress", "to": "pending", "at": 1717454300000 }
  ],
  "thresholds": { "k": 3, "window_minutes": 30 }
}
```

**`stuck_signal:timed_out`** — summary 范例：`Session app-xxx 启动 24 分钟仍未完成`

```json
{
  "created_at": 1717453800000,
  "elapsed_minutes": 24,
  "thresholds": { "timeout_minutes": 20 }
}
```

**`stuck_signal:error_storm`** — summary 范例：`Session app-xxx 在 10 分钟内累计 6 次失败事件`

```json
{
  "failure_count": 6,
  "window_minutes": 10,
  "failure_types": {
    // 计数明细
    "scheduler.job_failed": 3,
    "harness.session_timeout": 2,
    "harness.evaluator_handoff_stale": 1
  },
  "recent_failures": [
    // 最近 5 条，时间倒序
    { "source": "scheduler", "event_type": "job_failed", "at": 1717455600000, "source_pk": "42" },
    {
      "source": "harness",
      "event_type": "session_timeout",
      "at": 1717455300000,
      "source_pk": "1024"
    }
  ],
  "thresholds": { "count": 5, "window_minutes": 10 }
}
```

S5 Conductor LLM 读 details 就能完整重建上下文（不需要回查 events 表）。

## 6. 4 个检测器细则

每个 detector 实现 `onEvent(EventRow): void` 与可选 `tick(nowMs): void`。State Map 全部按 `Map<sessionId, ...>` 索引，离开会话生命周期（session_completed/aborted 事件到达）即从 Map 删除。

### 6.1 `idle.ts`

**State**:

```ts
Map<
  string /* sessionId */,
  {
    lastActivityMs: number;
    inProgressTaskIds: Set<string>; // 当前 in_progress 状态的 task_id 集合
    projectPath: string;
    raised: boolean; // 已经 raise 过且 pending（避免重复 raise）
  }
>;
```

**为什么用 `Set<task_id>` 而非整型 counter**：整数 counter 在三种场景下会漂移：(a) task 创建时即为 `in_progress`（没有 pending→in_progress 翻转事件），(b) 检测器在 session 中途启动、错过先前转换，(c) 事件被重投递导致双计。Set 按 task_id 去重，幂等且自校正——重复的 `todo_in_progress` 只插入一次；先于 `todo_in_progress` 到达的 `todo_completed` 会试图删除一个不存在的 key，是 no-op。`details.in_progress_task_count = set.size`。

**Trigger**:

- `onEvent(row)`：把 `lastActivityMs = now`；如果 `row.source==='tasks'` 且 `payload.task_id` 是字符串：
  - `event_type==='todo_in_progress'` → `inProgressTaskIds.add(task_id)`
  - `event_type ∈ {todo_completed, todo_abandoned}` → `inProgressTaskIds.delete(task_id)`

  如果之前 `raised=true` → `clearSignal` 且 `raised=false`（自愈：有新事件就不再 idle）

- `tick(now)`：扫 Map，对每条 `inProgressTaskIds.size > 0` 且 `(now - lastActivityMs) >= idle_minutes*60_000` 的，`raiseSignal`，`raised=true`

**默认阈值**: `idle_minutes = 30`

**Recovery 条件**: 任意属于该 session 的事件到达 → `clearSignal` + `raised=false`

**State 清理**: `session_completed / session_aborted` 事件到达后 `Map.delete(sessionId)`

### 6.2 `retry-loop.ts`

**State**:

```ts
Map<
  string /* sessionId */,
  {
    projectPath: string;
    tasks: Map<
      string /* taskId */,
      {
        flips: Array<{ from: string; to: string; at: number; content: string }>;
        raised: boolean;
      }
    >;
    // Sink dedup key is (sessionId, type='stuck_signal:retry_loop') — only one
    // pending row per session per subtype. raisedTaskId tracks which task currently
    // "owns" that row so we know when to clear (when that task's flips age out) and
    // when a second task on the same session should be skipped vs. an UPDATE refresh.
    raisedTaskId: string | null;
  }
>;
```

**Trigger**:

- `onEvent(row)`：仅处理 `source==='tasks'` 且 `event_type ∈ {todo_in_progress, todo_completed, todo_abandoned, todo_created}` 的（todo_created 算 pending→pending? 不，跳过 created；只统计真实状态翻转）。从 `row.payload` 解出 `task_id, from_status, to_status, content`，追加到 task 的 flips 数组
- 每次追加后清理 flips：丢弃 `at < (now - window_minutes*60_000)` 的旧记录
- 如果 `flips.length >= K` 且 `raised=false` → `raiseSignal`，`raised=true`
- 如果窗口清理后 `flips.length === 0` 且 `raised=true` → `clearSignal`，`raised=false`

**默认阈值**: `retry_loop_k = 3`, `retry_loop_window_minutes = 30`

**Recovery 条件**: 窗口内 flips 自然过期清零

**State 清理**: session_completed/aborted → 整个 sessionId 条目删除

**注意**：retry-loop 检测的颗粒度是单个 task_id；但 master_messages 去重 key 是 `(sessionId, type='stuck_signal:retry_loop')`——同一 session 内多个 task 同时陷入循环时，**最先达阈值的 task 拿到 pending 行**；后续 task 翻转只会 UPDATE 同一行的 details（但 details 只装一个 task 信息）。MVP 接受这个粗粒度；S5/S6 想做"每 task 一条信号"时再升级 dedup key。

### 6.3 `timed-out.ts`

**State**:

```ts
Map<
  string /* sessionId */,
  {
    createdAtMs: number;
    projectPath: string;
    raised: boolean;
    finished: boolean; // 收到 session_completed/aborted 后置 true
  }
>;
```

**Trigger**:

- `onEvent(row)`：
  - `source==='session' && event_type==='session_created'` → 写入 Map，`createdAtMs = row.created_at`（用事件持久化时间戳，而非 detector 处理时的 wall clock；保证 replay / backfill 时计时一致）
  - `source==='session' && event_type ∈ {session_completed, session_aborted}` → `finished=true`；如果 `raised=true` → `clearSignal`；随后 `Map.delete`
- `tick(now)`：扫 Map，对 `!finished && !raised && (now - createdAtMs) >= timeout_minutes*60_000` 的，`raiseSignal`，`raised=true`

**默认阈值**: `timeout_minutes = 20`

**Recovery 条件**: session_completed/aborted 事件到达

**State 清理**: 同上

### 6.4 `error-storm.ts`

**State**:

```ts
Map<
  string /* sessionId */,
  {
    projectPath: string;
    failures: Array<{
      source: 'harness' | 'scheduler';
      event_type: string;
      at: number;
      source_pk: string | null;
    }>;
    raised: boolean;
  }
>;
```

**判定哪些事件算 "failure"**（写死在 error-storm.ts 内的 set，便于审计）：

- `scheduler.job_failed`
- `harness.session_timeout`
- `harness.evaluator_handoff_stale`
- `harness.planner_orphaned`
- `harness.max_iterations_reached`
- `harness.completion_after_delete`

`auto_heal_triggered` 是恢复尝试，**不算 failure**；其他成功类（completion_submitted / approved / evaluation_submitted）也不算。

**Trigger**:

- `onEvent(row)`：若 `(row.source, row.event_type)` 在 failure set 内，追加到 failures。每次追加后清理 `at < (now - error_storm_window_minutes*60_000)` 的旧记录
- 若 `failures.length >= error_storm_count` 且 `raised=false` → `raiseSignal`，`raised=true`
- 若窗口清理后 `failures.length < error_storm_count` 且 `raised=true` → `clearSignal`，`raised=false`（恢复条件与触发条件对称：一旦 failure 数跌回阈值以下就视为风暴平息，无需等到完全清零；保留 raise=true 直到完全归零会让小波动后长期挂着 stale pending 行）

**默认阈值**: `error_storm_count = 5`, `error_storm_window_minutes = 10`

**Recovery 条件**: 窗口内 failures 自然过期清零

**State 清理**: session_completed/aborted → Map 条目删除（但 raised=true 时先 clearSignal）

## 7. Sink 去重语义

### 7.1 raiseSignal 路径

`sink.ts` 使用现有 `masterMessagesDb.createMessage` / `markHandled` API 并自管 SELECT。不绕过这两个函数，因为它们已经处理 S3 emit hook、handled_at 时间戳等横切。

```ts
function raiseSignal(input: RaiseInput): void {
  const fullType = `stuck_signal:${input.subtype}`;
  const existing = db
    .prepare(
      `
    SELECT id, details FROM master_messages
    WHERE from_session_id = ? AND type = ? AND status = 'pending'
    ORDER BY id DESC LIMIT 1
  `
    )
    .get(input.sessionId, fullType) as { id: number; details: string | null } | undefined;

  const now = Date.now();
  if (existing) {
    const prev = existing.details ? JSON.parse(existing.details) : {};
    const merged = {
      ...input.details,
      first_observed_at: prev.first_observed_at ?? now,
      last_observed_at: now,
      tick_count: (prev.tick_count ?? 0) + 1,
    };
    db.prepare(
      `
      UPDATE master_messages
      SET summary = ?, details = ?
      WHERE id = ?
    `
    ).run(input.summary, JSON.stringify(merged), existing.id);
    // 注意：不 emit message_status_changed —— status 没变。这避免 S3 event 风暴。
  } else {
    masterMessagesDb.createMessage(input.sessionId, input.projectPath, fullType, input.summary, {
      priority: input.priority,
      details: {
        ...input.details,
        first_observed_at: now,
        last_observed_at: now,
        tick_count: 1,
      },
    });
    // createMessage 内部已 emit message_created；S4 不再额外 emit
  }
}
```

### 7.2 clearSignal 路径

```ts
function clearSignal(sessionId: string, subtype: Subtype): void {
  const fullType = `stuck_signal:${subtype}`;
  const row = db
    .prepare(
      `
    SELECT id FROM master_messages
    WHERE from_session_id = ? AND type = ? AND status = 'pending'
    ORDER BY id DESC LIMIT 1
  `
    )
    .get(sessionId, fullType) as { id: number } | undefined;
  if (!row) return;
  masterMessagesDb.markHandled(row.id, 'stuck-signal-detector', 'recovered');
  // markHandled 内部已 emit message_status_changed
}
```

### 7.3 并发与一致性

检测器是 boot 单例，所有回调走同一 Node 进程的同一 EventEmitter——**不存在并发 race**。tick 与 onEvent 不会同帧执行（setInterval 与 emit 都是 Node event loop 上的串行任务）。better-sqlite3 同步 API 进一步保证 SELECT → UPDATE/INSERT 之间无窗口。

唯一并发风险：理论上**两个 ServerLifecycle 启动 / 测试并发**触发两次 `startStuckSignals` 会得到两个 detector 实例 → 重复 raise。`startStuckSignals` 自身要幂等：内部 `if (started) return`。

## 8. Configuration

### 8.1 键定义

新增 6 个键到 `server/utils/knowledge-config.ts` 的 `CONFIG_ITEMS` 数组（与 `extractor.*` 同一数组，同一存储）。**conceptual 命名空间** = `app_config.stuck_signals.*`，但实际 key 字符串遵循该文件已有的扁平风格：

| key                                        | env 变量                                   | 默认值 | 范围  | 说明                     |
| ------------------------------------------ | ------------------------------------------ | ------ | ----- | ------------------------ |
| `stuck_signals.idle_minutes`               | `STUCK_SIGNALS_IDLE_MINUTES`               | 30     | 1–240 | idle 检测阈值            |
| `stuck_signals.retry_loop_k`               | `STUCK_SIGNALS_RETRY_LOOP_K`               | 3      | 2–20  | 翻转计数阈值             |
| `stuck_signals.retry_loop_window_minutes`  | `STUCK_SIGNALS_RETRY_LOOP_WINDOW_MINUTES`  | 30     | 5–240 | 翻转窗口                 |
| `stuck_signals.timeout_minutes`            | `STUCK_SIGNALS_TIMEOUT_MINUTES`            | 20     | 1–240 | session 创建后未完成阈值 |
| `stuck_signals.error_storm_count`          | `STUCK_SIGNALS_ERROR_STORM_COUNT`          | 5      | 2–50  | 窗口内失败阈值           |
| `stuck_signals.error_storm_window_minutes` | `STUCK_SIGNALS_ERROR_STORM_WINDOW_MINUTES` | 10     | 1–120 | 失败计数窗口             |

### 8.2 读取语义

`config.ts` 暴露 `getStuckSignalsConfig(): StuckSignalsConfig`，内部完全复用 `knowledge-config.ts` 的 `readValue` + clamp 模式（参 `getTaskExtractorConfig` 实现）。**不缓存**——每次 tick 调用现读 6 个键。理由：tick 频率 1/min × 6 行 SELECT < 0.1ms，远小于其他开销；省一个 cache invalidation 维度。

缺键回落顺序与 task_extractor 一致：DB row → env var → in-code default。

### 8.3 不实现 hot reload

修改 config 表后**下一次 tick 自动生效**（最坏延迟 1min）。无需任何 invalidate 调用。这是相比 InjectionConfig（30s TTL cache）的简化。

## 9. 错误处理

| 失败场景                                         | 行为                                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| detector `onEvent` 抛错                          | bus 内部已有 try/catch + log.error（S3 §7.3 合同），不传染其他 subscriber；S4 自己额外 try/catch 收尾，记 log.warn 标 sessionId+subtype |
| `tick` 抛错                                      | setInterval 包 try/catch，log.warn，下一 tick 自然再跑                                                                                  |
| `sink.raiseSignal` SQL 抛错                      | catch + log.error 含 sessionId+subtype+SQL；不重试（下一 tick 或下一事件会再触发同一判定）                                              |
| `sink.clearSignal` SQL 抛错                      | catch + log.warn；信号变成"残留 pending"，等下一次该 sessionId 上其他事件触发时再尝试 clear                                             |
| `getStuckSignalsConfig` 抛错                     | catch + 返回 in-code defaults，log.warn                                                                                                 |
| `subscribe` 启动时抛错                           | log.error + 不启动 setInterval（degraded：服务可启动但无检测）；server-lifecycle 不挂                                                   |
| 重复 startStuckSignals                           | `if (started) return`；幂等                                                                                                             |
| Map 条目泄漏（session 没收到 completed/aborted） | §13 风险条；MVP 不缓解，依靠 server 重启 reset                                                                                          |

**核心契约**：S4 任何代码**绝不能**让 S3 emit 路径抛错。任何 sink/SQL 异常都被吞掉并降级为 log——卡住信号丢失可接受，污染主链路不可接受。

## 10. 测试策略

### 10.1 Sink 单测（`stuck-signals-sink.test.ts`）

| 用例                                                                            | 验证点                                                                      |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `raise → raise 同 (sid,subtype)`                                                | 第二次只 UPDATE，行数仍为 1；details.tick_count = 2；first_observed_at 不变 |
| `raise → clear → raise`                                                         | clear 后 status=handled；再次 raise INSERT 新行；first_observed_at = 新时刻 |
| `clear 无对应 pending`                                                          | no-op，无异常                                                               |
| `raise 两个不同 subtype`                                                        | 共存两行 pending，互不干扰                                                  |
| `raise 不同 sid 同 subtype`                                                     | 共存两行 pending，互不干扰                                                  |
| `raise 后另一 session 的 message_status_changed 事件不会误改本 session pending` | 隔离正确                                                                    |

### 10.2 检测器单测（每个 detector 一文件，regressions/）

`stuck-signals-idle.test.ts`：

- 30min 内无事件且 in_progress > 0 → raise
- raise 后新事件到达 → clear
- in_progress=0 时即使 idle 30min 也不 raise
- session_completed 后 Map 清空

`stuck-signals-retry-loop.test.ts`：

- 30min 内同 task 翻转 3 次 → raise
- 第 4 次翻转 → 同行 UPDATE，flip_history 增长
- 30min 后旧 flips 过期 → clear
- 不同 task 各自计数

`stuck-signals-timed-out.test.ts`：

- session_created 后 21min（用 fake timer）tick → raise
- session_completed 到达 → clear + Map 清空

`stuck-signals-error-storm.test.ts`：

- 10min 内 5 次 job_failed → raise
- 10min 内 4 次 job_failed + 1 次 session_timeout（混合源） → raise
- auto_heal_triggered 不计入
- 旧 failures 过期 → clear

### 10.3 集成回归（`stuck-signals-integration.test.ts`）

1 个端到端测试覆盖 4 个 signal 全路径：

1. 启动 `startStuckSignals()`
2. 手动 `emitEvent` 制造 4 类异常场景（含 fake timer 推动 tick）
3. 断言 master_messages 出现 4 行 pending，type 各异
4. 模拟恢复事件
5. 断言 4 行变成 handled，handled_by='stuck-signal-detector', response='recovered'
6. `stopStuckSignals()`，确认 setInterval 被清

**注意点**（参 S3 Phase 1 知识）：

- 文件必须在 `server/__tests__/regressions/` 下，否则 jest globs 不到
- 每文件用唯一 `TEST_SESSION_ID` 和 `TEST_PROJECT_PATH`，避免 jest maxWorkers=75% 并发污染同一 SQLite
- 用 `jest.useFakeTimers()` 推动时间，避免真等 30min

### 10.4 Smoke（合并前）

worktree dev server 上：

1. 起一个 Generator 子会话，10 分钟不操作 → 等 30min（或临时降阈值到 1min）→ `curl /api/master-messages?status=pending` 看到 `stuck_signal:idle`
2. 用 dev 工具反复翻转 todo（pending↔in_progress 3 次）→ 看到 `stuck_signal:retry_loop`
3. 起 session 不 abort 不 complete → 等 timeout → 看到 `stuck_signal:timed_out`
4. 制造 scheduler.job_failed × 5（重复触发一个会失败的 job）→ 看到 `stuck_signal:error_storm`
5. 恢复以上场景 → 4 行 inbox 变 handled

## 11. 性能预算

- **subscribe 回调**：单 EventRow → 4 detector 分发 + 至多 1 次 SELECT + 1 次 INSERT/UPDATE。同步 SQL 路径 < 200µs。S3 emit 是同步阻塞，所以这就是 emit→source 写入的额外延迟上限。
- **tick(1min)**：扫两个 Map（idle + timed_out），典型规模 ≤ 50 sessions × 几次比较 + 可能的 raise。整个 tick < 5ms。
- **内存**：4 个 Map 总条目 = O(活跃 session 数)。每条目 < 1KB（retry-loop 的 flips 数组在窗口内最多 ~几十条，每条 < 100B）。1000 个活跃 session 上限 < 1MB——远低于 Node 内存预算。
- **SQL 频率**：raise/clear 频率受限于 session 数 × 信号种类 × 翻转频率。预计每天 < 几百次 master_messages 写入。
- **emit 风暴**：raise → INSERT master_messages → S3 emit `source=messages` → **detector 不订阅 messages，不会反弹**（这是 §3 决策 #10 的硬约束）。UPDATE 路径完全不 emit（status 没变）。

## 12. 迁移路径

1. 新增 6 个 CONFIG_ITEMS 条目（无需 DDL；knowledge_config 表已存在）
2. 新建 `server/services/stuck-signals/` 目录与 8 个文件（index.ts / detector.ts / config.ts / sink.ts / idle.ts / retry-loop.ts / timed-out.ts / error-storm.ts）
3. `server-lifecycle.ts` 加 `startStuckSignals()` / `stopStuckSignals()` 两行（与 startEventCleanup 紧邻）
4. 用户重启 dev server 后生效
5. **Cold start 行为**：内存 Map 清空，需要 ≤30min warm-up；其间不会 raise，也不会误清除已有 pending 行（pending 行是上次启动 raise 的，新启动后下次匹配事件到达时才会 clearSignal，可接受）
6. **不回填**：events 表的历史事件不重放进 detector；S4 上线后只看新事件

## 13. 风险

| 风险                                                                                    | 缓解                                                                                                                                                         |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **反馈环**：意外订阅 `messages` 源 → raise 写 master_messages → S3 emit → 回到 detector | code review 时把 subscribe 参数列入 checklist；§3 决策 #10 + §11 双重强调；测试用例断言 subscribe options 内不含 'messages'                                  |
| **内存泄漏**：session 异常退出未发 session_completed/aborted，Map 条目永久残留          | MVP 接受（server 重启自然清）；future 加 `idle_minutes * 4` 后自动 evict 兜底（不属于本 spec）                                                               |
| **阈值误调**：默认值在某些工作流过敏 / 过钝                                             | 配置可动态调，1min 内生效；inbox 噪声大时直接调高 `*_minutes` / `count`                                                                                      |
| **retry_loop 粒度过粗**：同 session 多 task 同时循环，inbox 只看到 1 行                 | §6.2 末段说明；S6 inbox UI 阶段如需细化，改 dedup key 为 `(sid, type, task_id)` 即可                                                                         |
| **stuck_signal 噪声**：自愈频繁，inbox 出现 raise→handled→raise→handled 抖动            | UPSERT 语义已经压平：同一 pending 行只更新不新插；只有 clear 后下一次 raise 才会真正新插。如果还是抖，调高 `idle_minutes` / 增加 hysteresis（YAGNI，先观察） |
| **跨会话依赖被忽略**：A 等 B，A idle 但其实是 B 卡住                                    | S4 不做依赖图判别，S5 Conductor 看到两条 idle 自己拼上下文                                                                                                   |
| **检测器异常 silently 退出**                                                            | setInterval 包 try/catch；start 时记 log.info 含 6 个阈值；测试覆盖 onEvent 抛错路径                                                                         |

## 14. 验收 checklist

- [ ] `server/services/stuck-signals/` 8 个文件齐全
- [ ] 6 个 CONFIG_ITEMS 入册，env override 生效，缺值回落默认
- [ ] subscribe 参数 `sources` 明确**不含 `messages`**（code review 必查）
- [ ] 4 个 detector 单测全过（fake timer 推 tick）
- [ ] Sink 去重单测全过（同 sid+subtype UPSERT；不同 sid/subtype 互不影响；clear no-pending 不抛）
- [ ] 集成测试：4 个 signal 全链路 raise → handled
- [ ] `server-lifecycle.ts` 接入 start/stop（位于 startEventCleanup 旁）
- [ ] gracefulCleanup 调用 stopStuckSignals 后 setInterval / subscription 都释放
- [ ] `npm run check` 全清
- [ ] worktree smoke 5 步全过
- [ ] 文档：本 spec 完整即可（不再额外建 architecture/stuck-signals.md）

---

## 附：与 S5 / S6 的衔接

- **S5 Conductor Session**：常驻 master 会话 `subscribe({ sources: ['messages'] })`，过滤 `event_type==='message_created' && type.startsWith('stuck_signal:')`，把 details JSON 直接喂给 LLM judge。S5 输出 triage action（kill / restart / notify human）后调 `markHandled(..., 'conductor', '<action summary>')`——这会把 S4 raise 的同一行标记为 handled，inbox 自动清掉。S4 后续如果检测到该 session 再次出问题，会 raise 新行（status='pending'）；S5 据此感知"上次 triage 没解决"。
- **S6 Triage Inbox UI**：直接列 master_messages where `type LIKE 'stuck_signal:%' AND status='pending'`，按 priority + first_observed_at 排序。`details.thresholds` 给 UI 展示"为什么是 stuck"；`details.tick_count > 1` 可视化为"持续 N min"。recovery 路径自然让行从列表淡出。
