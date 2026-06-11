---
kind: plan
status: done
owner: dingfei
created: 2026-04-24
updated: 2026-04-24
archived_from: docs/harness-engineering/pge-task-decomposition-plan.md
---

# PGE 任务拆解质量增强 — 实施计划 v2

## Context

在使用 AI Agent 处理复杂任务时，上下文窗口限制（200K-1M tokens）导致跨压缩段信息丢失。解决方案是将任务拆解到足够小，每个子任务在单次上下文窗口内即可完成。

当前 PGE 的标准用法：Planner 创建 1 个 FL（含 N 个 feature items）作为共享进度面板，N 个 Generator 各认领各的条目，Evaluator 最后统一审查。但缺乏保障拆解质量的机制：无 Brief 注入、无 Context Budget 估算、无分配/锁定机制、无依赖建模、无拆解验证。

**核心设计原则：FL 和 Item 双层机制** — Brief、scope_files、分配、锁、依赖在 FL 和 Item 两个粒度上同时支持。FL 级别做全局共享上下文，Item 级别做每个 Generator 的精确上下文。

本计划分 4 个独立可部署的阶段。

---

## Phase 1: Task Brief + Item 分配系统（最高 ROI）

**目标**：

1. 让 Generator 从结构化 Brief 开始工作（FL 级 + Item 级）
2. 支持 Planner 将 feature items 显式分配给 Generator
3. 提供 item 级锁定防止并发冲突

### 改动清单

#### 1.1 Schema 迁移

**`server/harness/database/harness-db.ts`** — runtime migration 区域：

```typescript
// Runtime migration: feature_lists 新列
for (const { column, type } of [
  { column: 'brief', type: 'TEXT DEFAULT NULL' },
  { column: 'budget_class', type: 'TEXT DEFAULT NULL' },
  { column: 'scope_files', type: 'TEXT DEFAULT NULL' }, // JSON array
]) {
  try {
    db.prepare(`ALTER TABLE feature_lists ADD COLUMN ${column} ${type}`).run();
  } catch {
    /* already exists */
  }
}

// Runtime migration: feature_items 新列
for (const { column, type } of [
  { column: 'brief', type: 'TEXT DEFAULT NULL' },
  { column: 'scope_files', type: 'TEXT DEFAULT NULL' }, // JSON array
  { column: 'assigned_session_id', type: 'TEXT DEFAULT NULL' }, // Generator session ID
  { column: 'locked_by', type: 'TEXT DEFAULT NULL' }, // Session holding lock
  { column: 'locked_at', type: 'DATETIME DEFAULT NULL' }, // Lock timestamp
]) {
  try {
    db.prepare(`ALTER TABLE feature_items ADD COLUMN ${column} ${type}`).run();
  } catch {
    /* already exists */
  }
}
```

**`server/database/init.sql`** — `feature_lists` 和 `feature_items` CREATE TABLE 中各加相应列。

#### 1.2 类型更新

**`shared/types/harness.ts`**：

`FeatureList` 增加：

```typescript
brief: string | null;
budgetClass: string | null;
scopeFiles: string[] | null;
```

`FeatureItem` 增加：

```typescript
brief: string | null;
scopeFiles: string[] | null;
assignedSessionId: string | null;
lockedBy: string | null;
lockedAt: string | null;
```

`FeatureListSummary` 增加 `brief`, `budgetClass`, `scopeFiles`。

#### 1.3 DB Row Interface + Converter

**`server/harness/database/harness-db.ts`**：

`FeatureListRow` 增加 `brief`, `budget_class`, `scope_files` 字段。
`FeatureItemRow` 增加 `brief`, `scope_files`, `assigned_session_id`, `locked_by`, `locked_at` 字段。

Converter 函数中：

- `scope_files`: DB 存 JSON string → TS 返回 `string[]`（`JSON.parse/stringify`）
- `assigned_session_id` → `assignedSessionId`（camelCase 转换）

#### 1.4 DB CRUD 更新

**`server/harness/database/harness-db.ts`**：

`CreateFeatureListInput.features` 数组元素增加可选字段：

```typescript
features: Array<{
  name: string;
  description?: string;
  acceptanceCriteria?: string;
  brief?: string; // NEW: item-level brief
  scopeFiles?: string[]; // NEW: item-level scope files
  assignedSessionId?: string; // NEW: pre-assign to generator
}>;
```

`CreateFeatureListInput` 本体增加：

```typescript
brief?: string | null;
budgetClass?: string | null;
scopeFiles?: string[] | null;
```

INSERT 语句更新，converter 映射新字段。

新增方法：

```typescript
// Item 级锁定
lockFeatureItem(itemId: string, sessionId: string): boolean
unlockFeatureItem(itemId: string, sessionId: string): boolean

// Item 级分配
assignFeatureItem(itemId: string, sessionId: string): boolean
```

锁定逻辑：

- `lockFeatureItem`: 仅在 `locked_by IS NULL` 或 `locked_by = sessionId` 时成功（CAS 语义）
- `update_feature(status='in_progress')` 时自动获取锁（如果未分配给其他 session）
- 锁超时：`locked_at` 超过 30 分钟的锁可被 watchdog 释放

#### 1.5 HTTP Route 更新

**`server/harness/routes/harness.ts`**：

- `POST /harness/feature-lists` handler 接收 `brief`, `scopeFiles`, feature items 中的 `brief`, `scopeFiles`, `assignedSessionId`
- `PUT /harness/feature-items/:id` handler 增加锁检查：如果 item 有 `locked_by` 且不是当前请求者，返回 409 Conflict
- 新增 `POST /harness/feature-items/:id/lock` — 获取锁
- 新增 `DELETE /harness/feature-items/:id/lock` — 释放锁

#### 1.6 MCP 工具 — `create_feature_list`

**`mcp-server/harness_tools.py`**：

```python
async def create_feature_list(
    session_id: str,
    name: str,
    features: list[dict],     # 每个 dict 可含 brief, scope_files, assigned_session_id
    description: Optional[str] = None,
    brief: Optional[str] = None,           # NEW: FL-level brief
    scope_files: Optional[list[str]] = None,  # NEW: FL-level scope files
    project_path: Optional[str] = None,
) -> str:
```

#### 1.7 MCP 工具 — `create_generator` 注入 Brief + 分配

**`mcp-server/harness_tools.py`** — `create_generator` 改动：

```python
async def create_generator(
    feature_list_id: str,
    task: str,
    assigned_items: Optional[list[str]] = None,  # NEW: 指定此 Generator 负责的 item IDs
    ...
) -> str:
```

逻辑：

1. 验证 FL 存在
2. 获取 FL brief + 指定 items 的 briefs
3. 如果有 `assigned_items`：
   a. 在 DB 中设置 `assigned_session_id`（需等 session 创建完成后回写）
   b. 构建 item-level brief 注入（每个 assigned item 的 brief 合并）
4. 注入 `<task-brief>` 标签（FL brief + item briefs 合并）
5. 注入 `<assigned-items>item-1, item-2</assigned-items>` 标签

```python
# Brief 注入逻辑
fl_brief = fl_data.get("brief", "")
item_briefs = []
if assigned_items:
    for item in fl_data.get("items", []):
        if item["id"] in assigned_items and item.get("brief"):
            item_briefs.append(f"### {item['name']}\n{item['brief']}")

combined_brief = fl_brief or ""
if item_briefs:
    combined_brief += "\n\n## Item-Specific Context\n" + "\n\n".join(item_briefs)

if combined_brief.strip():
    brief_text = f"\n<task-brief>\n{combined_brief}\n</task-brief>\n"
```

#### 1.8 Generator 角色模板

**`server/harness/roles/generator.md`** — 在"初始消息中包含的 ID"之后，新增两个指令段：

**任务简报段（Task Brief）**：

- 有 `<task-brief>` 时：先读 Brief → 按 Context Snapshot 导航 → 遵守 Anti-scope 和 Interface Contract
- 无 `<task-brief>` 时：按原有流程

**分配段（Assigned Items）**：

- 有 `<assigned-items>` 时：**仅处理列出的 items**，忽略 FL 中的其他 items
- 无 `<assigned-items>` 时：处理 FL 中所有 pending items（向后兼容）
- 更新 feature 状态前先获取锁（`update_feature` 时系统自动处理）

Brief 推荐格式：Goal / Acceptance Criteria / Context Snapshot / Interface Contract / Anti-scope / Budget Class。

#### 1.9 Role Injector（可选）

**`server/harness/role-injector.ts`** — 检测并记录 `<task-brief>` 和 `<assigned-items>` 标签存在。

### 涉及文件（7 个）

| 文件                                    | 改动类型                                              |
| --------------------------------------- | ----------------------------------------------------- |
| `server/database/init.sql`              | feature_lists 加 3 列，feature_items 加 5 列          |
| `server/harness/database/harness-db.ts` | migration + row interface + CRUD + lock/assign 方法   |
| `shared/types/harness.ts`               | FeatureList、FeatureItem、FeatureListSummary 类型扩展 |
| `server/harness/routes/harness.ts`      | handler 透传 + lock routes + conflict check           |
| `mcp-server/harness_tools.py`           | create_feature_list + create_generator 改动           |
| `server/harness/role-injector.ts`       | 可选日志                                              |
| `server/harness/roles/generator.md`     | Task Brief + Assigned Items 指令段                    |

### 验证

1. 创建带 FL-brief + item-brief 的 FL → 验证 DB 存储正确
2. `create_generator(assigned_items=['fl-xxx-1', 'fl-xxx-2'])` → 验证 initial_message 包含合并后的 brief + `<assigned-items>`
3. 两个 Generator 同时尝试 `update_feature` 同一 item → 第二个返回 409 Conflict
4. 不带 brief / assigned_items 创建 → 向后兼容

---

## Phase 2: Context Budget 估算

**目标**：给 Planner 工具来预估子任务是否能塞进目标模型的上下文窗口。支持 FL 级和 Item 级估算。

### 改动清单

#### 2.1 新 MCP 工具 — `estimate_scope`

**`mcp-server/harness_tools.py`** — 纯 Python 工具：

```python
async def estimate_scope(
    file_paths: Optional[list[str]] = None,
    feature_list_id: Optional[str] = None,   # 从 FL scopeFiles 获取
    feature_item_id: Optional[str] = None,   # 从 item scopeFiles 获取
    project_path: Optional[str] = None,
) -> str:
```

逻辑：

- `file_paths` 直接指定 → 估算这些文件
- `feature_list_id` → 从 FL 的 `scopeFiles` 获取
- `feature_item_id` → 从 item 的 `scopeFiles` 获取
- 遍历文件 → 加总字节 → ~3.5 chars/token → +30K 系统开销 → T-shirt size

T-shirt 规则：XS(<40K) / S(<80K) / M(<150K) / L(≥150K)

#### 2.2 新 MCP 工具 — `set_budget_class`

**`mcp-server/harness_tools.py`**：

```python
async def set_budget_class(
    budget_class: str,                       # XS | S | M | L
    feature_list_id: Optional[str] = None,   # 设置 FL 级别
    feature_item_id: Optional[str] = None,   # 设置 Item 级别
) -> str:
```

#### 2.3 新 HTTP Route

**`server/harness/routes/harness.ts`**：

- `PATCH /harness/feature-lists/:id/budget-class` — FL 级别
- `PATCH /harness/feature-items/:id/budget-class` — Item 级别（需要在 feature_items 表加 `budget_class` 列，Phase 1 migration 中一并加入）

#### 2.4 新 DB 方法

**`server/harness/database/harness-db.ts`**：

- `updateFeatureListBudgetClass(listId, budgetClass): boolean`
- `updateFeatureItemBudgetClass(itemId, budgetClass): boolean`

### 涉及文件（3 个）

| 文件                                    | 改动类型            |
| --------------------------------------- | ------------------- |
| `mcp-server/harness_tools.py`           | 2 个新工具          |
| `server/harness/routes/harness.ts`      | 2 个新 PATCH routes |
| `server/harness/database/harness-db.ts` | 2 个新 DB 方法      |

**注意**：Phase 1 migration 中需额外加入 `feature_items.budget_class TEXT DEFAULT NULL`。

### 验证

1. `estimate_scope(feature_item_id='fl-xxx-1')` → 基于 item 的 scope_files 返回估算
2. `set_budget_class('S', feature_item_id='fl-xxx-1')` → item 级别持久化
3. `estimate_scope(file_paths=["src/**/*.ts"])` → 直接 glob 估算

---

## Phase 3: 依赖系统（FL 级 + Item 级）

**目标**：支持 FL 间和 Item 间的执行顺序约束。

### 改动清单

#### 3.1 新表 `harness_dependencies`（统一表，type 区分粒度）

**`server/database/init.sql`** + **runtime migration**：

```sql
CREATE TABLE IF NOT EXISTS harness_dependencies (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL,         -- 'feature_list' | 'feature_item'
    source_id TEXT NOT NULL,           -- FL ID 或 Item ID
    depends_on_type TEXT NOT NULL,     -- 'feature_list' | 'feature_item'
    depends_on_id TEXT NOT NULL,       -- FL ID 或 Item ID
    status TEXT DEFAULT 'pending',     -- pending | resolved
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    deleted_at DATETIME DEFAULT NULL,
    UNIQUE(source_id, depends_on_id)
);
```

#### 3.2 新类型

**`shared/types/harness.ts`**：

```typescript
export type DependencyEntityType = 'feature_list' | 'feature_item';
export type DependencyStatus = 'pending' | 'resolved';

export interface HarnessDependency {
  id: string;
  sourceType: DependencyEntityType;
  sourceId: string;
  dependsOnType: DependencyEntityType;
  dependsOnId: string;
  status: DependencyStatus;
  createdAt: string;
}
```

`HarnessEventType` 扩展：`'dependency_added'` | `'dependency_resolved'`。

#### 3.3 新 DB 方法

**`server/harness/database/harness-db.ts`**：

- `addDependency(id, sourceType, sourceId, dependsOnType, dependsOnId)` — 插入 + 记录事件
- `getDependencies(sourceType, sourceId)` — 查询某实体的所有依赖
- `getDependents(dependsOnType, dependsOnId)` — 查询依赖某实体的所有实体
- `checkDependenciesResolved(sourceType, sourceId): { allResolved, pending[] }`
- `resolveDependency(sourceId, dependsOnId)` — 标记 resolved + 事件

#### 3.4 自动 resolve 机制

**`server/harness/routes/harness.ts`**：

- FL `approved` 事件后 → resolve 所有 `depends_on_id = thisFL` 的依赖
- Item `update_feature(status='completed')` 后 → resolve 所有 `depends_on_id = thisItem` 的依赖

#### 3.5 `create_generator` 前置检查

**`mcp-server/harness_tools.py`** — 检查 FL 级依赖 + assigned items 的 item 级依赖。软性检查。

#### 3.6 新 HTTP Routes

**`server/harness/routes/harness.ts`**：

- `POST /harness/dependencies` — 添加依赖（通用，body 含 sourceType/sourceId/dependsOnType/dependsOnId）
- `GET /harness/dependencies?sourceType=...&sourceId=...` — 查询依赖

#### 3.7 新 MCP 工具

**`mcp-server/harness_tools.py`**：

- `add_dependency(source_type, source_id, depends_on_type, depends_on_id)` — 声明依赖
- `get_dependencies(source_type, source_id)` — 查询依赖状态

### 涉及文件（5 个）

| 文件                                    | 改动类型                           |
| --------------------------------------- | ---------------------------------- |
| `server/database/init.sql`              | 新表                               |
| `server/harness/database/harness-db.ts` | migration + 5 个新方法             |
| `shared/types/harness.ts`               | 新类型 + 事件类型扩展              |
| `server/harness/routes/harness.ts`      | 2 个新 route + auto-resolve 逻辑   |
| `mcp-server/harness_tools.py`           | 2 个新工具 + create_generator 改动 |

### 验证

1. Item-A 依赖 Item-B → Generator 尝试 lock Item-A 时检查依赖
2. Item-B `completed` → Item-A 依赖自动 resolve
3. FL-A 依赖 FL-B → `create_generator(FL-A)` 被阻止直到 FL-B approved

---

## Phase 4: 拆解验证

**目标**：在 Generator 派发前，自动检查拆解质量。

### 改动清单

#### 4.1 新 MCP 工具 — `validate_decomposition`

**`mcp-server/harness_tools.py`**：

```python
async def validate_decomposition(
    feature_list_id: str,
    project_path: Optional[str] = None,
) -> str:
```

检查 **FL 内 items 间** 和 **FL 间**（如果传入多个 FL）：

1. **文件冲突**：并行 items（无依赖关系）的 `scopeFiles` 是否有交集
2. **接口契约完整性**：有依赖关系的 item/FL 对是否在 brief 中包含 Interface Contract
3. **Budget 适配**：budget_class 为 L 的 item/FL 报 error，M 报 warning
4. **分配覆盖**：是否有 item 未分配 Generator（如果使用显式分配模式）

### 涉及文件（1 个）

| 文件                          | 改动类型 |
| ----------------------------- | -------- |
| `mcp-server/harness_tools.py` | 新工具   |

### 验证

1. 两个并行 item 的 scopeFiles 有重叠 → 警告
2. 有依赖但 brief 无 Interface Contract → 警告
3. budget_class=L 的 item → 错误
4. 有 item 未分配 → 提示

---

## Phase 1 Migration 汇总（一次性加完所有列）

为避免多次 ALTER TABLE，Phase 1 的 migration 应一次性包含后续 Phase 需要的列：

**feature_lists 新增列：**

- `brief TEXT DEFAULT NULL`
- `budget_class TEXT DEFAULT NULL`
- `scope_files TEXT DEFAULT NULL` (JSON)

**feature_items 新增列：**

- `brief TEXT DEFAULT NULL`
- `scope_files TEXT DEFAULT NULL` (JSON)
- `assigned_session_id TEXT DEFAULT NULL`
- `locked_by TEXT DEFAULT NULL`
- `locked_at DATETIME DEFAULT NULL`
- `budget_class TEXT DEFAULT NULL`

---

## 跨阶段关注点

- **向后兼容**：所有新列 nullable with defaults，所有新工具为新增
- **双层机制**：FL 级做全局上下文，Item 级做精确上下文。两层可独立使用
- **锁定语义**：CAS（Compare-And-Swap），30 分钟超时可由 watchdog 释放
- **软删除**：新表遵循 `deleted_at` 模式
- **命名规范**：DB/Python snake_case，TypeScript camelCase

## 实施顺序

```
Phase 1 (Brief + 分配 + 锁)  →  Phase 2 (估算)  →  Phase 3 (依赖)  →  Phase 4 (验证)
       (7 files)                   (3 files)           (5 files)          (1 file)
```

Phase 1 收益最大且包含所有 schema migration，建议优先实施。
