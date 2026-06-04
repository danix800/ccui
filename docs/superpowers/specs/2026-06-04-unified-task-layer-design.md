# Spec: Unified Task Layer (S0 / S1 / S2)

**Status:** spec, awaiting plan
**Author:** main session, paired with user
**Date:** 2026-06-04

**Roadmap context**: 这是 [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md) 的第一个 spec，覆盖 S0/S1/S2 三个阶段。

---

## 1. Goal

建立 CCUI 第一个跨会话、跨 PGE 边界的统一 Task 实体，作为后续 Conductor (S3-S6) 的输入基础。

具体来说：

- 当前 CCUI 看 task 必须打开 FloatingHarness 的某个 FL 详情，且只能看 PGE 流程内部的 `feature_items`；TodoWrite 列表只能在 session 里实时看，刷新页面就丢；ad-hoc 会话完全没有 task 概念。
- 完成 S0-S2 后，CCUI 后端将拥有一个 **统一可查询的 task 列表**，覆盖 (a) TodoWrite 项 (b) PGE feature_items (c) scheduler job_runs (d) LLM 从对话中抽取的 ad-hoc task。
- Conductor (S3-S6) 后续直接消费这个统一视图，不必关心数据来自哪里。

---

## 2. Scope

### In Scope

- **S0 — TodoWrite 持久化**：拦截前端 TodoWrite frame，落到新表 `session_tasks`。
- **S1 — 统一 Task 视图**：read-only service 层聚合三源（`feature_items` + `session_tasks` + `scheduler.job_runs`），暴露 REST + MCP 查询接口。
- **S2 — LLM Task Extractor**：扩展现有 `archaeology` pipeline，对无 TodoWrite frame 的会话用 haiku 模型抽取 ad-hoc task，写入 `session_tasks`（source='archaeology'）。

### Out of Scope

- Event Bus / scheduler 事件触发机制 (S3)
- Stuck Signals 检测器 (S4)
- Conductor agent 本身 (S5)
- Triage Inbox UI (S6)
- 跨 Task 依赖编辑 UI（数据模型预留 `parent_task_id`，UI 留后续）
- TodoWrite 历史会话回灌（懒加载即可，旧 frame 不补）

---

## 3. 数据模型

### 3.1 新表 `session_tasks`

```sql
CREATE TABLE IF NOT EXISTS session_tasks (
  id              TEXT PRIMARY KEY,                                  -- nanoid, server-generated
  session_id      TEXT NOT NULL,                                     -- app_session_id
  project_path    TEXT NOT NULL,                                     -- 冗余，避免 join sessions 表
  source          TEXT NOT NULL CHECK (source IN ('todowrite','archaeology','manual')),
  external_ref    TEXT,                                              -- TodoWrite frame uuid / archaeology run id / NULL
  content         TEXT NOT NULL,                                     -- imperative form
  active_form     TEXT,                                              -- present continuous form (nullable for non-todowrite)
  status          TEXT NOT NULL CHECK (status IN ('pending','in_progress','completed','abandoned')),
  parent_task_id  TEXT,                                              -- 自引用，支持聚合
  feature_item_id TEXT,                                              -- 反向关联 PGE feature_item（手动 / 抽取推断时填）
  ordinal         INTEGER NOT NULL DEFAULT 0,                        -- 列表序号（TodoWrite frame 内位置）
  created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  completed_at    INTEGER,
  FOREIGN KEY (parent_task_id) REFERENCES session_tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_session_tasks_session_id ON session_tasks(session_id);
CREATE INDEX IF NOT EXISTS idx_session_tasks_status ON session_tasks(status);
CREATE INDEX IF NOT EXISTS idx_session_tasks_source_session ON session_tasks(source, session_id);
```

设计要点：

- 用 `nanoid` 而非自增，避免跨 worktree 数据库合并时 id 冲突。
- `project_path` 冗余存储，让 Conductor 查询不必 join。
- `external_ref` 给 TodoWrite frame 关联 / archaeology 调用关联留口子，便于幂等去重。
- `parent_task_id` 自引用支持后续聚合（"这 5 个 todo 实际是一个 PR"），UI 留后续。
- `feature_item_id` 反向关联让 PGE 内的 generator 抽取出的 task 能落回到原 item，避免重复计数。

### 3.2 统一 Task 视图（read-only，不持久化）

不建物化视图，只在 service 层聚合：

```typescript
// server/services/unified-task-service.ts
interface UnifiedTask {
  origin: 'pge' | 'session' | 'scheduled';
  id: string; // pge: feature_item.id / session: session_tasks.id / scheduled: job_run.id
  session_id: string | null; // scheduled 类型可能为 null
  project_path: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed' | 'abandoned' | 'failed';
  source_table: 'feature_items' | 'session_tasks' | 'scheduler_job_runs';
  created_at: number;
  updated_at: number;
  // 原始记录指针，便于跳转
  raw_ref: { table: string; pk: string };
}
```

聚合逻辑：

- `feature_items` → `origin: 'pge'`，状态映射 `pending→pending` / `in_progress→in_progress` / `completed→completed` / `failed→abandoned`
- `session_tasks` → `origin: 'session'`，状态原样
- `scheduler.job_runs` → `origin: 'scheduled'`，状态映射 `queued→pending` / `running→in_progress` / `succeeded→completed` / 其余 `→abandoned`

---

## 4. 组件

### S0 — TodoWrite Persistence

- **触发点**：`src/components/TodoList.tsx`（commit `e25b67bd` 已经在接收 streaming frame，是天然入口）。在 frame 落到本地 state 的同一处增加 POST 调用。
- **后端路由**：新增 `server/routes/internal/session-tasks.ts`，方法 `POST /api/internal/session-tasks/upsert`，payload：
  ```typescript
  {
    session_id: string,
    project_path: string,
    frame_id: string,             // 用作 external_ref，前端生成（uuid v4）
    items: Array<{
      ordinal: number,
      content: string,
      active_form?: string,
      status: 'pending' | 'in_progress' | 'completed',
    }>
  }
  ```
- **同步策略**：frame 完整 **replace** 该 session 下所有 `source='todowrite'` 的 tasks。这是 TodoWrite 自身语义（一次 frame = 完整列表）。
- **稳定 id 推导**：服务端用 `sha1(session_id + ordinal + content)` 计算 `external_ref` 的子哈希，配合 `frame_id` 做幂等。这样同一个 todo 被反复 frame 写入时 id 稳定，不会让 `completed_at` 抖动。
- **失败处理**：POST 失败不阻塞 UI，本地 state 继续工作（degraded mode），下次 frame 重试 upsert。

### S1 — Unified Task Service

- **文件**：`server/services/unified-task-service.ts`
- **方法**：
  - `listAll(filters: { project_path?, status?, since?, limit?, offset? }): Promise<UnifiedTask[]>`
  - `getBySession(session_id): Promise<UnifiedTask[]>`
  - `getByFeatureList(fl_id): Promise<UnifiedTask[]>`
- **REST 暴露**：`GET /api/tasks?project_path=...&status=...`
- **MCP 暴露**：新增工具 `tasks_query`（在 `mcp-server/` 里加），参数与 REST 对齐，供 Conductor / 用户 LLM 查询。
- **性能**：三源 UNION ALL 后 SQL 层 ORDER BY + LIMIT；预期单 query <50ms（基于现有表数量级）。

### S2 — LLM Task Extractor

- **文件**：`server/archaeology/task-extractor.ts`（与现有 `archaeology` 的 knowledge extractor 并列，独立 pass）
- **模型**：`claude-haiku-4-5`（成本考虑，task 抽取信号密度低于 knowledge）
- **输入**：
  - 该 session 的 message tail（最近 N 条，N 由 budget 决定，初版 30 条）
  - 该 session 已有的 `session_tasks`（避免重复抽取）
- **输出**：JSON `{ tasks: [{content, active_form, status, ordinal, confidence}] }`，confidence < 0.6 丢弃
- **写入**：`source='archaeology'`，`external_ref=<run_id>`
- **门控条件**：
  - 仅对当前 session 内 `session_tasks where source='todowrite'` 为空的 session 跑（有 TodoWrite 就别多此一举）
  - feature flag `enable_task_extraction`，默认 OFF
  - 节流：每 session 每 30 分钟最多跑一次

#### 范围与节流控制

| 配置                              | 默认                 | 硬上限 | 用途                                                                                 |
| --------------------------------- | -------------------- | ------ | ------------------------------------------------------------------------------------ |
| `extractor_lookback_days`         | 14 天                | 30 天  | archaeology pass 只处理 session 的 `updated_at` 在该窗口内的会话，更老的会话不被扫到 |
| `extractor_max_sessions_per_tick` | 20                   | 100    | 单次 tick 处理上限，防突发负载                                                       |
| `extractor_enabled`               | false (feature flag) | -      | 默认关，稳定后默认开                                                                 |

幂等仍靠 `session_tasks.source='archaeology'` + 现有 `archaeology_progress` 表（`processed_up_to` 字段），不新增管理表。

- **Prompt 草稿**：见附录 A

---

## 5. 集成点

涉及修改：

- `src/components/TodoList.tsx`：增加 POST 调用，不改变 UI 行为
- `server/routes/internal/`：新增 session-tasks 路由
- `server/services/`：新增 unified-task-service
- `server/archaeology/`：新增 task-extractor pass
- `server/database/migrations/`：新增 `session_tasks` 表 DDL
- `mcp-server/`：新增 `tasks_query` 工具

**不动**（这些属 S3+）：

- `server/services/scheduler.ts`（事件触发是 S3）
- `server/database/master-messages.ts`（Conductor 输出是 S5）
- `server/harness/database/harness-db.ts`（events 订阅是 S3）

---

## 6. 迁移与兼容

- **新表无 schema breaking change**：`session_tasks` 是全新表，迁移仅 `CREATE TABLE`。
- **TodoWrite 持久化对老会话懒加载**：旧 frame 不回灌；只从功能上线之后的新 frame 开始写入。这避免回灌带来的脏数据风险。
- **archaeology task extractor 默认 opt-in**：feature flag `enable_task_extraction = false` 默认关闭，用户在 settings 里手动启用。这控制 LLM 成本爆炸风险。
- **MCP tool 向后兼容**：`tasks_query` 是新增工具，不替换现有任何 harness/code 工具。

---

## 7. 验收标准

### S0 — TodoWrite Persistence

- [ ] 在任一活跃 session 内触发 TodoWrite，DB 出现对应 `session_tasks` 行（source='todowrite'）
- [ ] 同一 todo 状态变化（pending → in_progress → completed），表内行被 update，不是新增
- [ ] 关闭浏览器、重启 dev server 后，`GET /api/tasks?session_id=...` 仍能拿到完整列表

### S1 — Unified Task Service

- [ ] 同一查询同时返回 PGE feature_items + session_tasks + scheduler job_runs 三源（构造 3 个测试 session 各一份）
- [ ] MCP tool `tasks_query` 可被现有 master / sub-Planner session 调用并返回正确数据
- [ ] PGE Planner session（有 feature_items）+ 普通 chat session（有 TodoWrite）的 task 在同一查询里浮现

### S2 — LLM Task Extractor

- [ ] 关闭 feature flag 时，archaeology pipeline 行为不变（无额外 LLM call、无额外 DB 写入）
- [ ] 开启 feature flag + 选一个无 TodoWrite 的 ad-hoc session，extractor 抽出 ≥ 1 个合理 task
- [ ] 人类阅读 3+ session 的抽取结果，确认"这就是我做的事" 至少有 2 个匹配
- [ ] 节流生效：同一 session 30 分钟内第二次触发 extraction 直接 short-circuit
- [ ] 范围控制生效：配置 `extractor_lookback_days=7` 后，`updated_at` 超过 7 天的会话不被处理；改成 30 后这些老会话才进入处理队列

---

## 8. 实施风险

| 风险                                             | 缓解                                                                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| TodoWrite frame 抖动（同一帧反复触发）产生重复行 | 服务端用 `sha1(session_id + ordinal + content)` 计算稳定子哈希，upsert 而非 insert                                                |
| LLM 抽取成本失控（每个 session 跑 haiku）        | (a) feature flag 默认 OFF (b) 仅对无 TodoWrite 的 session 跑 (c) 节流每 session 30 min 一次                                       |
| archaeology 现有 knowledge pipeline 被搅乱       | task extraction 作为 **独立 pass**，单独的入口函数 + 单独的 DB 写入路径，不复用 knowledge 抽取的 prompt / 输出 schema             |
| `session_tasks` 表无限增长                       | 暂不做归档；按当前用户量预估 100 session × 平均 5 task = 500 行/天，年增 ~18 万行，SQLite 完全可承受。S4 阶段再评估是否加 archive |
| TodoWrite 老会话不回灌导致用户困惑               | 在 S6 的 Triage Inbox UI 上加一条 banner "Tasks before <date> are not indexed"                                                    |

---

## 9. 后续阶段链接

- 上层 Roadmap：[Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md)
- 后续阶段 (S3-S6) spec：完成 S0-S2 验收 + 1-2 周观察后再启动
- Call Graph backlog（并行项，低优先级）：[full-conversation-call-graph.md](../backlog/full-conversation-call-graph.md)

---

## 附录 A：Task Extractor Prompt 草稿

```text
SYSTEM:
You are a task extraction assistant for Claude Code UI. Given a tail of conversation
between a human user and Claude, identify discrete, user-facing work items (tasks)
that the user is asking Claude to do or that Claude has committed to doing.

Output STRICT JSON matching this schema:
{
  "tasks": [
    {
      "content": "imperative form, <= 80 chars (e.g. 'Fix login redirect bug')",
      "active_form": "present continuous form, <= 80 chars (e.g. 'Fixing login redirect bug')",
      "status": "pending" | "in_progress" | "completed" | "abandoned",
      "ordinal": <integer, 0-indexed in the order tasks appear>,
      "confidence": <float 0..1, your confidence this is a real task vs noise>
    }
  ]
}

Rules:
- A task is a concrete action with a recognizable completion criterion.
  GOOD: "Add dark mode toggle to settings page"
  BAD:  "Discuss UI improvements" (too vague, not actionable)
- If Claude has already completed an action in the visible conversation, mark status='completed'.
- If Claude is mid-investigation, mark status='in_progress'.
- If the user asked but Claude hasn't started, mark status='pending'.
- If the user changed their mind or cancelled, mark status='abandoned'.
- Confidence < 0.6 means borderline; the caller will drop those.
- Do NOT invent tasks. Better to return empty than to hallucinate.
- Do NOT include tasks already present in the EXISTING_TASKS list below
  (they were extracted by previous runs; you only add NEW ones).
- Output ONLY the JSON object. No prose, no markdown fences.

USER:
EXISTING_TASKS (already in DB, do not re-extract):
{existing_tasks_json}

CONVERSATION_TAIL (most recent {N} messages):
{conversation_tail}

FEW-SHOT EXAMPLE 1:
Input messages:
  user: "登录后跳错页了，能修一下吗"
  assistant: "我看了一下，问题在 src/auth/redirect.ts line 42，已经改了。要不要顺便加个测试？"
  user: "加吧"
  assistant: "好的，写测试中..."

Expected output:
{
  "tasks": [
    {"content":"Fix login redirect bug in auth/redirect.ts","active_form":"Fixing login redirect bug","status":"completed","ordinal":0,"confidence":0.95},
    {"content":"Add regression test for login redirect fix","active_form":"Adding regression test","status":"in_progress","ordinal":1,"confidence":0.9}
  ]
}

FEW-SHOT EXAMPLE 2 (noise → empty):
Input messages:
  user: "今天天气真好"
  assistant: "确实，最近降温了"

Expected output:
{ "tasks": [] }

FEW-SHOT EXAMPLE 3 (cancelled task):
Input messages:
  user: "把日志改成 JSON 格式"
  assistant: "开始改..."
  user: "等等，先不改了，业务那边还没决定"

Expected output:
{
  "tasks": [
    {"content":"Switch logger output to JSON format","active_form":"Switching logger output to JSON","status":"abandoned","ordinal":0,"confidence":0.85}
  ]
}

Now extract from the actual conversation above.
```

实现注记：

- prompt 用 Anthropic SDK 的 prompt cache，system block + few-shot block 标 `cache_control: { type: 'ephemeral' }`，每次调用只传 `existing_tasks_json` + `conversation_tail`。
- haiku 输出超出 2k tokens 直接截断重试一次。
- 解析失败（JSON 不合法）记 warning log 并丢弃本次结果，不影响 archaeology 主流程。
