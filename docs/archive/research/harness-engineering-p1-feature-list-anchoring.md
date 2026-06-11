---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/harness-engineering/p1-feature-list-anchoring.md
---

# P1 Feature List 锚定 — 设计文档

## 概述

Feature List 锚定是一种**防止 Agent 过早宣布完成**的结构化进度跟踪机制。通过在 session 级别维护 JSON 格式的功能清单，AI Master 和 Evaluator 可以精确地了解 child session 的内部进度，并在验收时逐条验证。

### 问题背景

Anthropic 实证表明：Agent 倾向于自信地宣称任务完成——即使实际上遗漏了功能。当前 CCUI 的 AI Master 对 child session 内部进度是盲的：

- `initial_message` 中有 Acceptance Criteria（文本形式），但无结构化跟踪
- `orchestration_task` 跟踪 session 级任务，不是 session 内部的 feature 级别
- child session 完成后只能通过 `get_session_messages` 事后查看

### 核心价值

1. **防止过早完成**：Agent 必须逐条更新 feature 状态，不能在有 pending 项时宣布完成
2. **进度可见性**：AI Master 随时可查询 child session 的 feature 级进度
3. **Evaluator 联动**：Evaluator 可对照 feature list 逐条验证，发现「声称完成但实际未实现」的情况

---

## 架构

### 数据流

```
AI Master                    MCP Server               SQLite
    |                            |                       |
    |-- create_feature_list ---->|-- INSERT ------------->|
    |                            |                       |
    |-- create_session --------->| (child session 启动)   |
    |                            |                       |
    |   Child Session            |                       |
    |       |-- update_feature --|-- UPDATE ------------->|
    |       |   (逐个完成)       |                       |
    |       |                    |                       |
    |       |-- get_feature_stats|-- SELECT ------------->|
    |       |   (自检)           |                       |
    |                            |                       |
    |-- get_feature_list ------->|-- SELECT ------------->|
    |   (查看进度)               |                       |
    |                            |                       |
    |   Evaluator                |                       |
    |       |-- get_feature_list-|-- SELECT ------------->|
    |       |   (逐条验证)       |                       |
```

### 4 层实现

| 层级     | 职责                           | 文件                                     |
| -------- | ------------------------------ | ---------------------------------------- |
| 类型     | FeatureList / FeatureItem 定义 | `shared/types/feature-list.ts`           |
| 数据库   | CRUD 操作                      | `server/database/feature-list.ts`        |
| REST API | HTTP 端点                      | `server/routes/internal/feature-list.ts` |
| MCP Tool | Agent 调用接口                 | `mcp-server/server.py`                   |

---

## 数据模型

### SQLite Schema

```sql
CREATE TABLE IF NOT EXISTS feature_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    project_path TEXT,
    source TEXT DEFAULT 'ai_master',  -- ai_master | user | self
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS feature_items (
    id TEXT PRIMARY KEY,
    feature_list_id TEXT NOT NULL,
    seq INTEGER NOT NULL,              -- 排序序号
    name TEXT NOT NULL,                 -- 功能名称
    description TEXT,                   -- 详细描述
    status TEXT DEFAULT 'pending',      -- pending | in_progress | completed | blocked | skipped
    acceptance_criteria TEXT,           -- 验收标准
    notes TEXT,                         -- 完成备注 / 阻塞原因
    started_at DATETIME,
    completed_at DATETIME,
    FOREIGN KEY (feature_list_id) REFERENCES feature_lists(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_feature_lists_session
    ON feature_lists(session_id);

CREATE INDEX IF NOT EXISTS idx_feature_items_list
    ON feature_items(feature_list_id);

CREATE INDEX IF NOT EXISTS idx_feature_items_status
    ON feature_items(status);
```

### TypeScript 类型

```typescript
// shared/types/feature-list.ts

export interface FeatureItem {
  id: string;
  feature_list_id: string;
  seq: number;
  name: string;
  description?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';
  acceptance_criteria?: string;
  notes?: string;
  started_at?: string;
  completed_at?: string;
}

export interface FeatureList {
  id: string;
  session_id: string;
  project_path?: string;
  source: 'ai_master' | 'user' | 'self';
  items: FeatureItem[];
  created_at: string;
  updated_at: string;
}

export interface FeatureStats {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
  blocked: number;
  skipped: number;
  completion_rate: number; // completed / (total - skipped)
}

// CompletionJson 扩展
export interface FeatureListSnapshot {
  total: number;
  completed: number;
  blocked: number;
  skipped: number;
  items: Array<{
    name: string;
    status: string;
    notes?: string;
  }>;
}
```

---

## MCP Tool 接口

### Tool 1: `create_feature_list`

```python
@mcp.tool()
async def create_feature_list(
    session_id: str,
    features: list[dict],      # [{name, description?, acceptance_criteria?}]
    project_path: str = None,
    source: str = "ai_master"  # ai_master | user | self
) -> str:
    """
    为 session 创建功能清单，用于跟踪实现进度和防止过早完成。

    Args:
        session_id: 目标 session ID
        features: 功能列表，每项包含 name（必需）、description（可选）、acceptance_criteria（可选）
        project_path: 可选的项目路径
        source: 创建来源 - ai_master（编排注入）、user（手动）、self（session 自拆分）
    """
```

**HTTP**: `POST /api/internal/feature-lists`

### Tool 2: `update_feature_status`

```python
@mcp.tool()
async def update_feature_status(
    session_id: str,
    feature_id: str,     # UUID 或 name（模糊匹配）
    status: str,         # pending | in_progress | completed | blocked | skipped
    notes: str = None
) -> str:
    """
    更新功能清单中某个 feature 的状态。

    Child session 应在以下时机调用：
    - 开始实现某功能时: status="in_progress"
    - 完成某功能后: status="completed", notes="实现细节..."
    - 遇到阻塞时: status="blocked", notes="阻塞原因..."
    - 需求变更跳过: status="skipped", notes="原因..."
    """
```

**HTTP**: `PUT /api/internal/feature-lists/:sessionId/items/:featureId`

### Tool 3: `get_feature_list`

```python
@mcp.tool()
async def get_feature_list(
    session_id: str,
    status: str = None   # 可选过滤
) -> str:
    """
    获取 session 的功能清单及当前状态。

    Args:
        session_id: 目标 session ID
        status: 可选过滤，只返回特定状态的 feature
    """
```

**HTTP**: `GET /api/internal/feature-lists/:sessionId`

### Tool 4: `get_feature_stats`

```python
@mcp.tool()
async def get_feature_stats(
    session_id: str
) -> str:
    """
    获取功能清单的进度统计。

    返回：总数、已完成、进行中、阻塞、跳过、完成率。
    """
```

**HTTP**: `GET /api/internal/feature-lists/:sessionId/stats`

---

## Prompt 集成

### AI Master initial_message 模板扩展

在 `server/templates/ai-master-agent.md` 中增加 Feature List 使用指导：

```markdown
### Feature List 锚定

当任务包含多个功能点时，在创建 child session 之前：

1. **构建 feature list**：从 spec/需求中提取功能点
2. **调用 create_feature_list**：为 child session 注册功能清单
3. **在 initial_message 中引用**：告知 child session 使用 feature list

Child session 的 initial_message 应包含：

    ## Feature List

    本任务的功能清单已注册（session_id: {session_id}）。

    **你必须遵守以下规则：**
    1. 开始 feature 前：调用 update_feature_status(feature_id, "in_progress")
    2. 完成 feature 后：调用 update_feature_status(feature_id, "completed", notes="...")
    3. 遇到阻塞时：调用 update_feature_status(feature_id, "blocked", notes="原因...")
    4. 宣布任务完成前：调用 get_feature_stats 确认所有 feature 状态
    5. 禁止在有 pending/in_progress feature 时宣布完成
```

### Evaluator Prompt 扩展

在 `server/evaluator/prompts/evaluator-system.ts` 的 Phase 2 中增加：

```markdown
### Feature List 完成度验证

1. 调用 get_feature_list(generator_session_id) 获取功能清单
2. 对于每个 status=completed 的 feature：
   - 验证其 acceptance_criteria 是否真正满足
   - 检查代码中是否有对应实现
3. 对于每个 status=pending/blocked 的 feature：
   - 自动标记为 FAIL — Generator 不应在有未完成 feature 时宣布完成
4. 在 evaluation-report.json 中记录 feature_coverage
```

---

## 防过早完成 — 三层防护

| 层级                   | 机制                                       | 强度                              | 成本          |
| ---------------------- | ------------------------------------------ | --------------------------------- | ------------- |
| **L1: Prompt 约束**    | initial_message 中明确禁止规则             | 弱（依赖 agent 遵守）             | 零            |
| **L2: 自检提醒**       | Agent 调用 get_feature_stats，看到未完成项 | 中（需要 agent 主动调用）         | MCP tool 调用 |
| **L3: Evaluator 验证** | 独立 Evaluator 对照 feature list 逐条验证  | 强（独立验证，不依赖 agent 自觉） | 独立 session  |

三层递进：L1 覆盖大多数情况，L2 补充自检能力，L3 作为最终兜底。

---

## 实现范围

### 需要新增的文件

| 文件                                     | 说明        | 预估行数 |
| ---------------------------------------- | ----------- | -------- |
| `shared/types/feature-list.ts`           | 类型定义    | ~50      |
| `server/database/feature-list.ts`        | 数据库 CRUD | ~200     |
| `server/routes/internal/feature-list.ts` | REST API    | ~100     |
| `server/__tests__/feature-list.test.ts`  | 测试        | ~150     |

### 需要修改的文件

| 文件                                           | 改动                                  |
| ---------------------------------------------- | ------------------------------------- |
| `server/database/init.sql`                     | 增加 feature_lists + feature_items 表 |
| `server/database/db.ts`                        | 导出 featureListDb                    |
| `server/routes/internal/index.ts`              | 挂载 feature-list 路由                |
| `mcp-server/server.py`                         | 4 个新 tool                           |
| `server/claude-sdk/tool-executor.ts`           | feature list tools 加入 auto-allow    |
| `server/templates/ai-master-agent.md`          | Feature List 使用指南                 |
| `server/evaluator/prompts/evaluator-system.ts` | Phase 2 feature coverage              |
| `server/evaluator/generator-completion.ts`     | 支持 feature_list_snapshot            |
| `shared/types/evaluator.ts`                    | CompletionJson 增加 snapshot 字段     |

### 不做什么（YAGNI）

- 不做前端 UI — 通过 MCP tool 消费即可
- 不做 sprint 分组 — 平坦列表够用
- 不做实时推送 — 按需查询
- 不做 feature 依赖关系 — 与 orchestration_task 不重复
- 不做 feature 模板库 — 每次从 spec 中提取

### 预估总代码量：~700 行
