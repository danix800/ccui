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
|  ├── 注入系统加 session:${appSessionId}            |
|  ├── 会话删除时级联清理                             |
|  └── 提示词引导 agent 主动保存                      |
|                                                    |
|  Phase 2: session links (设计完成，待实现)          |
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

在知识系统中新增 `session:<app-session-id>` scope。Agent 在每轮任务结束时主动保存关键上下文到此 scope，compaction 后知识注入系统自动将其注入回来。

### 数据流

```
Agent 完成任务 → save_knowledge(scope='session:xxx') → 知识库
                                                         ↓
SDK compaction 发生                                      存储
                                                         ↓
下一轮消息 → buildKnowledgeBlock → scopes 含 session:xxx → 查询 → 注入 system-reminder
```

### 代码改动（commit d5ecf11b）

| 文件                                          | 改动                                                       |
| --------------------------------------------- | ---------------------------------------------------------- |
| `server/database/knowledge.ts:12`             | `KnowledgeScope` 类型加 `\| \`session:${string}\``         |
| `server/utils/knowledge-injection.ts:318-320` | `if (sessionId) scopes.push(\`session:${sessionId}\`)`     |
| `server/routes/internal/projects.ts:269-278`  | 会话删除时 `DELETE FROM knowledge_entries WHERE scope = ?` |

### 提示词设计（docs/session-knowledge-prompt.md）

引导 agent 在每轮任务结束时保存关键上下文：

- **细粒度**：事实、决策、gotcha、模式（每条一个条目）
- **粗粒度**：任务目标/进度、排除方案（汇总为一条）
- **限制**：每轮 3-5 条，避免膨胀；不重复保存已有条目

### 注入优先级

统一排序——session 条目与 global/project/branch 条目按 confidence 和相关性竞争，无特殊优先级。

### 生命周期

Session-scoped 条目跟随会话生命周期，会话删除时级联清理。

---

## Phase 2: Session Links — 跨会话知识共享（待实现）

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

| #   | 文件                                         | 改动                              |
| --- | -------------------------------------------- | --------------------------------- |
| 1   | `server/database/init.sql`                   | 新增 `session_links` 表           |
| 2   | `server/database/` 或 `server/repositories/` | 新增 link CRUD 函数               |
| 3   | `server/utils/knowledge-injection.ts`        | 查询 linked sources 加入 scopes   |
| 4   | `mcp-server/`                                | 新增 `link_sessions` MCP 工具     |
| 5   | `server/routes/internal/sessions.ts`         | `send_message` 时自动建 link      |
| 6   | MCP `create_session` handler                 | `parent_session_id` 时自动建 link |
| 7   | `server/routes/internal/projects.ts`         | 会话删除时清理 links              |
| 8   | `docs/session-knowledge-prompt.md`           | 补充第 1 层手动查询指引           |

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

| 问题                                  | 验证方法                      |
| ------------------------------------- | ----------------------------- |
| Agent 是否可靠遵循提示词保存知识？    | 真实会话观察                  |
| 保存的知识质量和粒度是否合适？        | 查看知识库条目                |
| Compaction 后注入是否成功恢复上下文？ | 长对话测试（触发 compaction） |
| 跨会话注入时 scope 膨胀是否影响性能？ | 监控注入查询耗时              |
| Link 数量增长是否需要设上限？         | 观察实际使用模式              |
