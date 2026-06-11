---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-22
updated: 2026-04-30
archived_from: docs/session-scoped-knowledge-design.md
---

# Session-Scoped Knowledge — Design Document

> 解决长会话中 compaction 导致的上下文遗忘问题，并扩展为通用的跨会话知识共享机制。

## 背景与问题

Claude Code 会话在上下文窗口满时会触发 SDK compaction（段落压缩）。虽然 compaction 携带摘要，但经常遗失：

- 已确认的事实（环境配置、状态值、标识符）
- 做出的决策及理由
- 发现的陷阱/gotcha
- 当前任务目标和进度

Agent 不得不在新段落中重新调查这些信息，浪费时间和 token。

## 方案概览

```
+--------------------------------------------------+
|         Session-Scoped Knowledge System           |
+--------------------------------------------------+
|                                                    |
|  Phase 1: session scope (已实现)                   |
|  ├── KnowledgeScope 加 session:${string}           |
|  ├── 自动提取 <session_knowledge> 块               |
|  ├── session_knowledge_refs dedup + soft-delete    |
|  ├── compact 后自动恢复注入                        |
|  ├── 双路径 strip（WebSocket + JSONL replay）      |
|  └── 会话删除时级联清理                             |
|                                                    |
|  Phase 2: session links (已实现)                    |
|  ├── session_links 表                              |
|  ├── 自动建立 link（parent-child, send_message）   |
|  ├── 手动建立 link（MCP 工具）                     |
|  └── 注入系统消费 links 扩展 scopes                |
|                                                    |
+--------------------------------------------------+
```

---

## Phase 1: Session-Scoped Knowledge（已实现）

### 核心思路

在知识系统中新增 `session:<app-session-id>` scope。Agent 在每轮回复末尾输出 `<session_knowledge>` 块，系统自动提取并保存到此 scope。Compaction 后知识注入系统自动将其注入回来。

### 架构

```
Agent 回复末尾 → <session_knowledge> 块
                    ↓
SessionKnowledgeExtractor（message-loop.ts）
  ├── 解析 Format B: category|title|tags|content
  ├── 保存到 knowledge_entries (scope=session:xxx)
  ├── 记录 extraction ref (session_knowledge_refs)
  └── Strip 块后返回给前端
                    ↓
下一轮消息 → buildKnowledgeBlock
  ├── scopes 含 session:xxx
  ├── dedup: getActiveSessionRefEntryIds (cleared_at IS NULL)
  └── 注入 system-reminder
                    ↓
/compact 发生 → compact_boundary entry
                    ↓
下一轮 → clearSessionRefsBefore (soft-delete)
  └── 被 cleared 的 entry 可重新注入
```

### 核心组件

#### 1. SessionKnowledgeExtractor (`server/claude-sdk/session-knowledge-extractor.ts`)

- **提取**：尾部正则 `TAIL_SESSION_KNOWLEDGE_RE` 只匹配回复末尾的 `<session_knowledge>` 块
- **解析**：Format B — `category|title|tags|content`（content 最后，可含管道符）
- **Strip**：`stripSessionKnowledgeBlocks()` 处理实际块和空块两种情况
- **保存**：通过 `knowledgeRepo.save()` 存入 `knowledge_entries`，scope = `session:${appSessionId}`

#### 2. 双路径处理

| 路径               | 文件              | 行为                                      |
| ------------------ | ----------------- | ----------------------------------------- |
| **WebSocket 直播** | `message-loop.ts` | 提取 + 保存 + strip + 记录 extraction ref |
| **JSONL 重放**     | `api-routes.ts`   | 仅 strip（数据已在直播路径保存）          |

两条路径共享相同的 strip 正则，确保前端无论实时还是刷新都不会看到原始块。

#### 3. Dedup 与 Soft-Delete (`session_knowledge_refs`)

```sql
CREATE TABLE session_knowledge_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  ref_type TEXT NOT NULL,         -- 'injection' | 'extraction'
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  cleared_at DATETIME,            -- soft-delete for compaction
  client_message_id TEXT,
  UNIQUE(session_id, entry_id, ref_type)
);
```

- **Dedup**：`getActiveSessionRefEntryIds()` 查询 `WHERE cleared_at IS NULL`，只有活跃 refs 阻止重复注入
- **UI 历史**：`getSessionRefs()` 返回所有 refs（含 cleared），UI 可展示历史注入指标
- **Purge 保护**：purge 查询中 `NOT IN (...WHERE cleared_at IS NULL)`，只有活跃 refs 保护 entry 不被清理

#### 4. Compact 恢复 (`core.ts`)

每轮消息开始时：

1. `getCompactBoundaryTime()` 从 JSONL 反向扫描找最新 `compact_boundary` 时间戳
2. `clearSessionRefsBefore(appSessionId, compactTime)` 软清除所有 pre-compact refs
3. `buildKnowledgeBlock()` 查询时，被 cleared 的 entries 不在 exclude set 中 → 可重新注入

注意：SQL 中使用 `datetime(created_at) < datetime(?)` 确保 `CURRENT_TIMESTAMP` 格式与 ISO 8601 格式可正确比较。

#### 5. 提示词注入 (`core.ts`)

通过 system-reminder 注入格式说明，每轮都注入，compact 后仍可见：

```xml
<session-knowledge-prompt>
Append a `<session_knowledge>` block at the END of every response.
Format: `category|title|tags|content` (content is last, may contain `|`).
Categories: fact / decision / gotcha / pattern / preference.
Tags: comma-separated or empty. One entry per line. No newlines in content.
Empty block if nothing new: `<session_knowledge>\n</session_knowledge>`
</session-knowledge-prompt>
```

#### 6. 会话删除级联清理 (`projects.ts`)

会话删除时：`DELETE FROM knowledge_entries WHERE scope = 'session:' || ?`

### 改动文件清单

| 文件                                                   | 改动                                                                                    |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `server/claude-sdk/session-knowledge-extractor.ts`     | **新文件**。提取器核心：正则、解析、strip、保存                                         |
| `server/claude-sdk/core.ts`                            | system-reminder 提示词注入；compact 检测 + 软清除；knowledge 注入嵌入                   |
| `server/claude-sdk/message-loop.ts`                    | WebSocket 路径：提取 → 保存 → strip → 记录 extraction refs                              |
| `server/index/api-routes.ts`                           | JSONL replay 路径：strip                                                                |
| `server/database/connection.ts`                        | `session_knowledge_refs` 表 DDL（含 `cleared_at`）；scope CHECK 约束移除；partial index |
| `server/database/knowledge.ts`                         | `KnowledgeScope` 类型；refs CRUD；soft-delete；dedup 查询                               |
| `server/repositories/knowledge.ts`                     | Repository 层透传                                                                       |
| `server/utils/knowledge-injection.ts`                  | auto-dedup 使用 `getActiveSessionRefEntryIds`                                           |
| `server/services/session-entry-cache.ts`               | `getCompactBoundaryTime`；`getLatestLeafUuid` 跳过 attachment                           |
| `server/routes/internal/projects.ts`                   | 会话删除级联清理 session-scoped entries                                                 |
| `server/routes/internal/knowledge.ts`                  | scope 精确匹配 API                                                                      |
| `server/utils/knowledge-formatter.ts`                  | session scope 展示格式化                                                                |
| `mcp-server/server.py`                                 | scope 校验支持 `session:` 前缀                                                          |
| `server/__tests__/knowledge.test.ts`                   | session scope CRUD、级联清理测试                                                        |
| `server/__tests__/session-knowledge-extractor.test.ts` | **新文件**。23 个单元测试                                                               |

### 已修复的 Bug

| Bug                               | 根因                                | 修复                              |
| --------------------------------- | ----------------------------------- | --------------------------------- |
| 前端刷新后显示原始块              | replay 路径不经过 strip             | api-routes.ts 中 strip            |
| 空块泄漏到前端                    | 尾部正则要求内容换行                | 增加 `EMPTY_SESSION_KNOWLEDGE_RE` |
| WebSocket 路径空块未 strip        | 只在 `savedCount > 0` 时 strip      | 始终 apply strippedText           |
| 中间讨论中的块被误提取            | 全局正则 matchAll                   | 改为尾部锚定 `$`                  |
| compact 后 resume 失败            | `getLatestLeafUuid` 选中 attachment | SKIP_TYPES 加 `attachment`        |
| compact 后 entry 未重注入         | 只清 injection refs                 | 改为清除所有 pre-compact refs     |
| 硬删除 refs 导致 UI 历史丢失      | DELETE 语句                         | 改为 soft-delete (`cleared_at`)   |
| datetime 格式不兼容导致误清除     | `CURRENT_TIMESTAMP` vs ISO 8601     | SQL 用 `datetime()` 统一比较      |
| Migration `SELECT *` 列顺序不匹配 | ALTER TABLE 加列在末尾              | 改为显式列名                      |
| 解析器最小字段检查不一致          | `< 3` vs Format B 4 字段            | 改为 `< 4`                        |

---

## Phase 2: Session Links — 跨会话知识共享（已实现）

### 动机

Session-scoped knowledge 默认仅本会话可见。但常见协作场景需要跨会话访问：

1. 用户："继续执行会话 app-xxx 的任务"——新会话需要原会话的上下文
2. 用户："读一下 app-xxx 的内容，评估结果"——评估者需要被评估者的上下文
3. Parent-child 会话链（Planner → Generator → Evaluator）
4. `send_message` 交互的会话对

### 设计：三层递进

#### 第 1 层：Agent 手动查询（零改动）

在提示词中加指引：当用户提到其他会话 ID 时，主动调用：

```
query_knowledge({ scope: 'session:<that-id>' })
```

优点：零代码改动，立即可用
缺点：依赖 agent 意识到要做这件事

#### 第 2 层：自动建立 link

##### 数据模型

```sql
CREATE TABLE IF NOT EXISTS session_links (
  id TEXT PRIMARY KEY,
  source_session_id TEXT NOT NULL,   -- 被引用方（知识来源）
  target_session_id TEXT NOT NULL,   -- 引用方（知识消费者）
  link_type TEXT NOT NULL DEFAULT 'manual',
  -- link_type: 'parent_child' | 'send_message' | 'manual'
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(source_session_id, target_session_id)
);
CREATE INDEX idx_session_links_target ON session_links(target_session_id);
CREATE INDEX idx_session_links_source ON session_links(source_session_id);
```

##### 自动触发点

**create_session 带 parent_session_id**：

```typescript
// 双向 link
insertSessionLink(parentSessionId, newSessionId, 'parent_child');
insertSessionLink(newSessionId, parentSessionId, 'parent_child');
```

**send_message**：

```typescript
// 双向 link（INSERT OR IGNORE）
insertSessionLink(senderSessionId, targetSessionId, 'send_message');
insertSessionLink(targetSessionId, senderSessionId, 'send_message');
```

##### 注入系统消费

```typescript
// knowledge-injection.ts — buildKnowledgeBlock
const scopes: string[] = ['global', `project:${projectId}`];
if (branch) scopes.push(`branch:${branch}`);
if (sessionId) {
  scopes.push(`session:${sessionId}`);
  // 查询所有 linked source sessions
  const linkedSources = getLinkedSourceSessions(sessionId);
  for (const sourceId of linkedSources) {
    scopes.push(`session:${sourceId}`);
  }
}
```

#### 第 3 层：MCP 工具显式关联

新增 `link_sessions` MCP 工具：

```typescript
{
  source_session_id: string,  // 被引用方
  target_session_id: string,  // 引用方
  bidirectional?: boolean,    // 默认 true
}
```

覆盖非 parent-child 的任意会话间关联。

### 改动文件清单

| #   | 文件                                  | 改动                            |
| --- | ------------------------------------- | ------------------------------- |
| 1   | `server/database/connection.ts`       | 新增 `session_links` 表 DDL     |
| 2   | `server/database/knowledge.ts`        | 新增 link CRUD 函数             |
| 3   | `server/repositories/knowledge.ts`    | Repository 层透传               |
| 4   | `server/utils/knowledge-injection.ts` | 查询 linked sources 加入 scopes |
| 5   | `mcp-server/server.py`                | 新增 `link_sessions` MCP 工具   |
| 6   | `server/routes/internal/knowledge.ts` | `send_message` 时自动建 link    |
| 7   | `server/claude-sdk/core.ts`           | `create_session` 时自动建 link  |
| 8   | `server/routes/internal/projects.ts`  | 会话删除时清理 links            |

### Session Link 的扩展价值

`session_links` 是通用的会话间引用机制，知识注入只是第一个消费者：

| 消费者           | 用途                                      |
| ---------------- | ----------------------------------------- |
| **知识注入**     | 跨会话注入 session knowledge              |
| **UI 侧边栏**    | "关联会话"列表，点击跳转                  |
| **会话继承**     | 新会话继承原会话的全部上下文              |
| **Lineage 追踪** | 可视化 parent → child → grandchild 调用链 |
| **上下文聚合**   | 聚合多个相关会话的知识构建全局视图        |

### 清理策略

- 会话删除时：`DELETE FROM session_links WHERE source_session_id = ? OR target_session_id = ?`
- Session-scoped knowledge 条目随 source 会话删除而删除（Phase 1 已实现）
- Links 不独立过期，跟随会话生命周期

---

## 待验证项

| 问题                                  | 状态        | 验证方法                                        |
| ------------------------------------- | ----------- | ----------------------------------------------- |
| Agent 是否可靠遵循提示词保存知识？    | ✅ 已验证   | .claude-code-ui/server.log 中 `savedCount` 记录 |
| 保存的知识质量和粒度是否合适？        | ⚠️ 部分验证 | 查看知识库条目                                  |
| Compaction 后注入是否成功恢复上下文？ | ✅ 已验证   | compact 后 refs cleared + entry 重注入          |
| 跨会话注入时 scope 膨胀是否影响性能？ | ❌ 待验证   | Phase 2 实现后监控注入查询耗时                  |
| Link 数量增长是否需要设上限？         | ❌ 待验证   | Phase 2 实现后观察实际使用模式                  |
