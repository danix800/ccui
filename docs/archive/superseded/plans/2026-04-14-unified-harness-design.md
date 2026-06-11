---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-unified-harness-design.md
---

# 统一 Harness Engineering 架构设计

## 背景

现有 harness 设计（P0-P3）存在以下问题：

1. **存储不统一** — completion.json / evaluation-report.json 用文件系统，feature_lists 用 SQLite，adapter 配置用 YAML
2. **接口不统一** — Agent 需要感知底层存储方式（读文件 vs 调 MCP tool）
3. **角色绑定** — Evaluator 编排逻辑硬编码在服务端，只有 AI Master 能触发
4. **模块分散** — P0 在 `server/evaluator/`，P1/P2/P3 各自独立，缺乏统一入口

## 设计目标

| 约束                 | 具体含义                                                  |
| -------------------- | --------------------------------------------------------- |
| 统一存储             | 所有 harness 数据走 SQLite，Agent 不接触文件系统          |
| 统一接口             | Agent 只通过 MCP tools 读写，不感知底层实现               |
| 会话同质化           | 任何 session 可通过 `<role>` 标记成为 Generator/Evaluator |
| 保留 AI Master       | AI Master 保持现状不动，harness 模块是增量添加            |
| Observability 通用化 | `query_observability` 任何角色都能用                      |

---

## Section 1: 角色体系

三种角色：

| 角色          | 谁创建                        | 提示词来源                                                 | 权限         |
| ------------- | ----------------------------- | ---------------------------------------------------------- | ------------ |
| **Planner**   | 用户手动启动                  | Knowledge Store 中的 harness 工作流模式                    | 完整         |
| **Generator** | Planner 调用 `create_session` | `<role>generator</role>` → 服务端注入 `roles/generator.md` | `bypass_all` |
| **Evaluator** | Planner 调用 `create_session` | `<role>evaluator</role>` → 服务端注入 `roles/evaluator.md` | `auto_safe`  |

**Planner 不需要专门的角色注入。** 它是用户直接交互的 session，通过 Knowledge Store 中的 harness 工作流 pattern 获取指导。

**典型工作流：**

```
Planner:
  1. create_feature_list(session_id, features)
  2. create_session(initial_message="<role>generator</role>\n\n## 任务\n...")
  3. 等待 Generator send_message 回调
  4. get_report(session_id=generator_id, type='completion')
  5. create_session(initial_message="<role>evaluator</role>\n\n## 评审\n...")
  6. 等待 Evaluator send_message 回调
  7. get_report(session_id=evaluator_id, type='evaluation')
  8. 决策：合并 or 迭代（创建 Generator V2）
```

---

## Section 2: 统一数据模型

所有 harness 数据进 SQLite，共 3 张表（+ 1 张已有的 observability_adapters 配置表）。

### 表 1: `feature_lists`

```sql
CREATE TABLE IF NOT EXISTS feature_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    project_path TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 表 2: `feature_items`

```sql
CREATE TABLE IF NOT EXISTS feature_items (
    id TEXT PRIMARY KEY,
    feature_list_id TEXT NOT NULL REFERENCES feature_lists(id),
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'pending',  -- pending | in_progress | completed | blocked | skipped
    acceptance_criteria TEXT,
    notes TEXT,
    completed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_feature_items_list ON feature_items(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_feature_items_status ON feature_items(status);
```

### 表 3: `harness_reports`

统一存储 completion 和 evaluation 报告，取代文件系统中的 completion.json / evaluation-report.json：

```sql
CREATE TABLE IF NOT EXISTS harness_reports (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,             -- 产出该报告的 session
    type TEXT NOT NULL,                   -- 'completion' | 'evaluation'
    related_session_id TEXT,              -- evaluation → 被评审的 generator session
    feature_list_id TEXT REFERENCES feature_lists(id),
    payload TEXT NOT NULL,                -- JSON blob
    recommendation TEXT,                  -- 'approve' | 'require_fix' | 'human_review'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_reports_session ON harness_reports(session_id);
CREATE INDEX IF NOT EXISTS idx_harness_reports_type ON harness_reports(type);
```

### MCP Tools 清单

| Tool                  | 用途                          | 操作                                     |
| --------------------- | ----------------------------- | ---------------------------------------- |
| `create_feature_list` | 创建功能清单                  | INSERT feature_lists + feature_items     |
| `update_feature`      | 更新单项状态                  | UPDATE feature_items                     |
| `get_feature_list`    | 读取清单（含状态过滤）        | SELECT feature_items                     |
| `get_feature_stats`   | 聚合统计                      | SELECT COUNT GROUP BY status             |
| `submit_completion`   | Generator 提交交付报告        | INSERT harness_reports (type=completion) |
| `submit_evaluation`   | Evaluator 提交评审报告        | INSERT harness_reports (type=evaluation) |
| `get_report`          | 读取 completion 或 evaluation | SELECT harness_reports                   |
| `query_observability` | 查询运行时数据                | HTTP → 外部 API                          |

---

## Section 3: 模块结构

所有 harness 代码收敛到 `server/harness/`：

```
server/harness/
├── roles/
│   ├── generator.md              # Generator 系统提示词模板
│   └── evaluator.md              # Evaluator 系统提示词模板
├── role-injector.ts              # 检测 <role> 标记，读取模板，替换
├── database/
│   ├── schema.sql                # feature_lists + feature_items + harness_reports
│   └── harness-db.ts             # 统一 CRUD
├── routes/
│   └── harness.ts                # REST API
├── observability/
│   ├── adapters/                 # 适配器配置文件
│   └── query-router.ts           # 路由到正确的适配器
└── index.ts                      # 导出 router + role-injector
```

### 与现有代码的关系

| 现有文件                      | 处置                                   |
| ----------------------------- | -------------------------------------- |
| `server/evaluator/`           | 标记废弃，harness 模块稳定后再清理     |
| `shared/types/evaluator.ts`   | 保留并扩展为 `shared/types/harness.ts` |
| `.ccui/evaluator/config.yaml` | 不再需要，触发规则由 Planner 自行决定  |
| AI Master 相关文件            | 全部保留不动                           |

**要点：** 服务端不含编排逻辑。`harness-db.ts` 是纯 CRUD，`role-injector.ts` 是纯字符串替换。所有"智能"在 session 提示词里。

---

## Section 4: `<role>` 注入机制

### 实现

`role-injector.ts` 在 `create_session` 流程中拦截 `initial_message`：

```typescript
const ROLE_PATTERN = /<role>(generator|evaluator)<\/role>/;

export function injectRolePrompt(initialMessage: string): string {
  const match = initialMessage.match(ROLE_PATTERN);
  if (!match) return initialMessage;

  const role = match[1];
  const templatePath = path.join(__dirname, 'roles', `${role}.md`);
  const template = fs.readFileSync(templatePath, 'utf8');

  return initialMessage.replace(ROLE_PATTERN, template);
}
```

### 调用点

在 MCP server 的 `create_session` handler 中，将 `initial_message` 传入 REST API 之前执行 `injectRolePrompt()`。

### Session Metadata

注入时在 session metadata 中记录 `harnessRole`，供 tool executor 判断是否 auto-allow harness tools：

```typescript
if (match) {
  sessionMetadata.harnessRole = match[1]; // 'generator' | 'evaluator'
}
```

---

## Section 5: Planner 指导 — Knowledge Store

Planner 的 harness 工作流知识存入 Knowledge Store：

```
category: pattern
scope: project:<project_id>
title: "Harness Engineering 工作流"
content: |
  当需要编排多 session 开发时：
  1. create_feature_list(session_id, features) 创建功能清单
  2. create_session(initial_message 含 <role>generator</role>) 启动 Generator
  3. 等待回调，get_report(type=completion) 查看交付报告
  4. create_session(initial_message 含 <role>evaluator</role>) 启动 Evaluator
  5. get_report(type=evaluation) 查看评审结果
  6. 决策：合并或创建 Generator V2 迭代

  可用 tools: create_feature_list, update_feature, get_feature_list,
  get_feature_stats, submit_completion, submit_evaluation, get_report,
  query_observability
```

普通 session 不主动检索此条 knowledge。Planner 在用户表达规划意图时自然匹配到。

---

## 整体架构图

```
用户启动 session (= Planner)
    │
    ├── Knowledge Store 提供 harness 工作流指导
    │
    ├── create_feature_list() ──────────────────┐
    │                                            │
    ├── create_session(<role>generator</role>)   │
    │       │                                    ▼
    │       │   ┌─────────────────────────── SQLite ────────────────────┐
    │       │   │  feature_lists  │  feature_items  │  harness_reports  │
    │       │   └────────────────────────────────────────────────────────┘
    │       │         ▲                ▲                    ▲
    │       ▼         │                │                    │
    │   Generator ────┘                │                    │
    │       │  update_feature()        │                    │
    │       │  query_observability()   │                    │
    │       │  submit_completion() ────┼────────────────────┘
    │       │  send_message(回调)      │
    │       ▼                          │
    ├── get_report(completion)       │
    │                                  │
    ├── create_session(<role>evaluator</role>)
    │       │                          │
    │       ▼                          │
    │   Evaluator ─────────────────────┘
    │       │  get_feature_list()
    │       │  query_observability()
    │       │  submit_evaluation() ────────────────────────┘
    │       │  send_message(回调)
    │       ▼
    ├── get_report(evaluation)
    │
    └── 决策：合并 | 迭代 | 人工审批
```

---

## 实现优先级（按依赖排序）

| 阶段        | 任务                                                  | 依赖           |
| ----------- | ----------------------------------------------------- | -------------- |
| **Phase 1** | 类型定义 (`shared/types/harness.ts`)                  | 无             |
| **Phase 1** | 数据库 schema + CRUD (`harness-db.ts`)                | 类型定义       |
| **Phase 1** | REST API (`routes/harness.ts`)                        | CRUD           |
| **Phase 2** | MCP tools（feature list + reports）                   | REST API       |
| **Phase 2** | `<role>` 注入 (`role-injector.ts`)                    | 无             |
| **Phase 2** | 角色模板 (`roles/generator.md`, `roles/evaluator.md`) | 无             |
| **Phase 3** | auto-allow 逻辑（harness session 识别）               | role-injector  |
| **Phase 3** | Knowledge Store entry（Planner 指导）                 | MCP tools 完成 |
| **Phase 3** | Observability adapter + query_observability           | REST API       |
| **Phase 4** | 集成验证 + 文档                                       | 全部           |
