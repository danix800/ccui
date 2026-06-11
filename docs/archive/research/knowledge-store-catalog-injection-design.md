---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/knowledge-store/catalog-injection-design.md
---

# Knowledge Injection v2: 两级目录注入（Catalog Injection）

> Branch: `feature/catalog-injection`
> 状态: 设计文档（已评审）
> 前置: [knowledge-injection-design.md](./knowledge-injection-design.md)（Layer A/B/C 方案，已实现）

---

## 1. 动机：为什么需要从"全文注入"改为"目录注入"

### 1.1 v1 的硬伤

Layer A（FTS 关键词匹配）+ top-N 全文注入 已在 `feature/decentralized-memory` 分支实现并调优。
经过大量 E2E 测试（中英文、不同知识库规模），得出以下结论：

| 问题                | 根因                                             | 尝试过的方案          | 结果                 |
| ------------------- | ------------------------------------------------ | --------------------- | -------------------- |
| BM25 分数阈值不可靠 | 分数取决于语料库大小 (N=3 vs N=40 差 6 个数量级) | cjkScale 缩放         | hack，不稳定         |
| 不相关条目被注入    | BM25 是词频匹配，不理解语义                      | 增加 hit-count filter | 有改善但无法根治     |
| context 空间浪费    | 3 条全文 ≈ 4000 chars，其中可能 2 条不相关       | 减少 MAX_INJECT 到 3  | 覆盖面太窄           |
| 模型没有选择权      | 注入什么就看什么，BM25 决定一切                  | Layer B (LLM 精选)    | 有效但增加延迟和成本 |

**核心矛盾：BM25 没有语义理解能力，但它决定了模型能看到什么。**

### 1.2 启发：渐进式披露 (Progressive Disclosure)

Claude Code 自身的上下文管理采用渐进式披露：

```mermaid
graph LR
    subgraph "L0 — 始终在场"
        A["MEMORY.md (≤200行索引)"]
        B["CLAUDE.md → @AGENT.md"]
    end
    subgraph "L2 — 按需加载"
        C["topic files (patterns.md等)"]
        D["AGENT.md 完整内容"]
    end
    A -->|"模型主动 Read"| C
    B -->|"@import"| D
```

共同模式：**L0 是轻量索引（始终在 context），L2 是详细内容（按需加载）。**

MEMORY.md 不是把所有记忆塞进 200 行，而是做目录——模型看到标题后判断是否需要读取详情。

### 1.3 v2 的核心思路

**把"选什么知识"的判断权从 BM25 转移给模型。**

- BM25 负责**粗筛**（缩小候选范围）
- 模型负责**精选**（看到目录后自己决定读哪条）

这正好弥补了 BM25 没有语义理解的硬伤：模型天然具备语义理解能力。

---

## 2. 方案设计

### 2.1 整体架构

```mermaid
graph TB
    subgraph "Session 创建时（自动）"
        U["用户输入 (initial message)"] --> KW["extractKeywords()"]
        KW --> FTS["FTS5 OR 查询<br/>(title + content + tags + category)"]
        FTS --> HIT["keyword hit-count filter"]
        HIT --> BM25["BM25 score DESC 排序"]
        BM25 --> CAT["取 top-N 生成目录<br/>(title + 分类 + ID)"]
        CAT --> INJ["注入 system prompt<br/><shared-knowledge-catalog>"]
    end

    subgraph "Session 运行中（模型主动）"
        INJ --> AG["模型审阅目录"]
        AG -->|"选中感兴趣的条目"| QK["get_knowledge(entry_ids=[...])<br/>获取全文"]
        AG -->|"需要目录外的知识"| QK2["query_knowledge(query='...')<br/>关键词搜索"]
        AG -->|"发现新知识"| SK["save_knowledge(...)"]
    end

    style CAT fill:#e1f5fe
    style QK fill:#fff3e0
```

### 2.2 与 v1 的对比

| 维度             | v1 全文注入                | v2 目录注入                               |
| ---------------- | -------------------------- | ----------------------------------------- |
| 注入内容         | 3 条完整全文               | 10 条单行标题                             |
| Context 占用     | ~4000 chars (~1000 tokens) | ~2000 chars (~500 tokens)                 |
| 覆盖面           | 3 条                       | 10 条（3x 提升）                          |
| 语义判断         | BM25 决定一切              | **模型自主决定**读哪条                    |
| 详情获取         | 已在 context 中            | 模型调用 `get_knowledge(entry_ids=[...])` |
| 额外延迟         | 0                          | 模型可能多 1 次工具调用                   |
| 不相关条目的代价 | 浪费大量 context           | 仅浪费 1 行目录                           |

### 2.3 知识条目增加 `title` 字段

**动机：** 机械截断 `content[:80]` 做目录预览不可靠。`title` 由 agent 在 `save_knowledge` 时给出语义摘要，天然适合做目录标题。

**Schema 变更：** `knowledge_entries` 表新增 `title TEXT DEFAULT ''` 列。

**存量数据：** 目录显示时 fallback 到 `content[:80]`。分支尚未合入 main，新部署不会有缺 title 的条目。

### 2.4 目录格式设计

每条知识在目录中占 1 行，格式：

```
- [<8字符ID>] [<category>] <title> (tags: tag1, tag2)
```

示例：

```
<shared-knowledge-catalog source="ccui-knowledge-store" matched="10" total="45">

KNOWLEDGE CATALOG — Review titles below, use query_knowledge(entry_ids=[...]) to read full content.

## Project knowledge (6 entries)
- [3530c40b] [decision] Self-development workflow 应放在 AGENT.md 而非 AI Master 模板 (tags: agent-md, workflow)
- [a1b2c3d4] [pattern] Session 与 JSONL 文件的 1:1 映射关系 (tags: session, jsonl)
- [e5f6g7h8] [gotcha] BM25 分数随语料库规模剧烈变化 (tags: fts, bm25)
- [i9j0k1l2] [fact] 知识注入诊断方法 (tags: knowledge, injection)
- [m3n4o5p6] [preference] 知识提取质量标准 (tags: 知识提取, 质量标准)
- [q7r8s9t0] [pattern] Archaeology 提取工作流 (tags: archaeology)

## Global knowledge (4 entries)
- [u1v2w3x4] [gotcha] projects-watcher 可能不触发 worktree 目录监听 (tags: worktree, watcher)
- [y5z6a7b8] [decision] Worktree 合并使用 rebase + ff-only 保持线性历史 (tags: git, merge)
- [c9d0e1f2] [pattern] Claude Code status line 需要特定 settings.json 配置 (tags: status-line)
- [g3h4i5j6] [fact] FTS5 simple 扩展 v0.7.1 通过 jieba 支持中文分词 (tags: fts5, chinese)

Use get_knowledge(entry_ids=["3530c40b", "a1b2c3d4"]) to read full content of specific entries.
Use query_knowledge(query="your topic") to search for knowledge not in this catalog.
Use save_knowledge(title="...", ...) when you discover insights worth persisting across sessions.

</shared-knowledge-catalog>
```

**设计决策：**

| 决策                | 选择                                     | 理由                                   |
| ------------------- | ---------------------------------------- | -------------------------------------- |
| 目录标题来源        | `entry.title`（fallback `content[:80]`） | agent 保存时给出语义摘要，比截断更准确 |
| ID 显示长度         | 8 字符前缀                               | 足够唯一，不浪费空间                   |
| 是否显示 confidence | 不显示                                   | 模型不需要这个信息来判断相关性         |
| 是否显示 evidence   | 不显示                                   | 占空间，模型可在全文中看到             |
| 是否显示 tags       | 显示                                     | 帮助模型快速判断条目主题               |
| 分组方式            | 按 scope                                 | 与 v1 一致，project > branch > global  |

### 2.5 目录大小控制

| 参数           | 名称                     | 默认值 | 环境变量                    |
| -------------- | ------------------------ | ------ | --------------------------- |
| 目录条目数上限 | `KNOWLEDGE_CATALOG_SIZE` | `10`   | `KNOWLEDGE_CATALOG_SIZE=15` |

**选 10 的理由：**

- 10 条目录 ≈ 2000 chars ≈ 500 tokens（比 v1 的 3 条全文 4000 chars 还省）
- 即使知识库有 500 条，10 条目录也足够覆盖 FTS 匹配的精华
- 如果增长到 15-20，仍然在可接受的 context 预算内

**扩展性：** 当知识库超过 200 条时，可能需要考虑分类摘要（"15 条 pattern, 8 条 gotcha, ..."），但当前阶段不需要。

---

## 3. 文件改动详情

### 3.1 Schema 变更：`server/database/connection.ts`

**`knowledge_entries` 表新增 `title` 列：**

```sql
ALTER TABLE knowledge_entries ADD COLUMN title TEXT DEFAULT '';
```

**FTS 索引新增 `title` 列（保留 content + tags + category 不变）：**

```sql
CREATE VIRTUAL TABLE knowledge_fts USING fts5(
    title, content, tags, category,   -- title 新增
    content='knowledge_entries',
    content_rowid='rowid',
    tokenize='simple'
);
```

对应的 INSERT/DELETE/UPDATE trigger 同步加入 `title` 字段。

**设计决策：FTS 索引保留 content 列。**

| 方案                                  | FTS 索引列                       | 优点             | 缺点                                  |
| ------------------------------------- | -------------------------------- | ---------------- | ------------------------------------- |
| A. title + tags only                  | `title, tags`                    | 匹配精准，噪声少 | 依赖标题质量，存量无 title 的条目漏选 |
| **B. title + tags + content（选定）** | `title, content, tags, category` | 不会漏选         | 可能匹配不相关内容                    |

选方案 B 的理由：目录注入的本意就是解决 FTS 匹配不准的问题——多给一点候选没关系，选择权交给模型。

### 3.2 `server/database/knowledge.ts`

- `saveKnowledge()` 接受 `title` 参数，写入 DB
- 查询返回 `title` 字段

### 3.3 `server/utils/knowledge-formatter.ts`

**新增函数：`formatKnowledgeCatalog()`**

```typescript
/**
 * 将知识条目格式化为轻量目录（每条 1 行标题）。
 * 目录注入到 system prompt，模型通过 query_knowledge(entry_ids=[...]) 按需读取全文。
 *
 * 这是渐进式披露模式的实现：
 * - L0（始终在 context）: 目录标题
 * - L2（按需加载）: query_knowledge 获取全文
 */
export function formatKnowledgeCatalog(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  totalAvailable?: number
): string;
```

**格式化单条目录：`formatCatalogEntry()`**

```typescript
function formatCatalogEntry(entry: KnowledgeEntry): string {
  const idPrefix = entry.id.slice(0, 8);
  const title = entry.title || entry.content.slice(0, 80).replace(/\n/g, ' ');
  const tags = entry.tags.length > 0 ? ` (tags: ${entry.tags.join(', ')})` : '';
  return `- [${idPrefix}] [${entry.category}] ${title}${tags}`;
}
```

**行为指令：`buildCatalogBehaviorHints()`**

| 指令要点       | v1 全文模式                                 | v2 目录模式                                                 |
| -------------- | ------------------------------------------- | ----------------------------------------------------------- |
| 告知模型有什么 | "These N entries complement your MEMORY.md" | "Below is a catalog of N potentially relevant entries"      |
| 引导模型做什么 | "Use query_knowledge when you need more"    | "Use query_knowledge(entry_ids=[...]) to read full content" |
| 查询方式       | 关键词搜索                                  | **ID 精确查找** + 关键词搜索                                |

**保留 `formatKnowledgeForContext()`：** v1 的全文格式化函数不删除，供 fallback 路径和 LLM selection 路径使用。

### 3.4 `server/utils/knowledge-injection.ts`

**常量重命名：**

```typescript
// v1:
const KNOWLEDGE_MAX_INJECT = parseInt(process.env.KNOWLEDGE_MAX_INJECT ?? '3', 10);

// v2:
const KNOWLEDGE_CATALOG_SIZE = parseInt(process.env.KNOWLEDGE_CATALOG_SIZE ?? '10', 10);
```

**`buildKnowledgeBlock()` 改动：**

1. `selected.slice(0, KNOWLEDGE_CATALOG_SIZE)` 替代 `selected.slice(0, KNOWLEDGE_MAX_INJECT)`
2. 调用 `formatKnowledgeCatalog()` 替代 `formatKnowledgeForContext()`
3. FTS 匹配、hit-count filter、BM25 排序等流程**完全不变**

**不变的部分：**

- `extractKeywords()` — 关键词提取
- FTS5 查询构建 — `keywords.join(' OR ')`
- IDF 过滤 — 去除高频词
- Hit-count filter — 多关键词命中过滤
- BM25 排序 — score DESC → useCount DESC → updatedAt DESC
- Layer B (LLM selection) — 可选的 Haiku 精选
- Fallback 路径 — gotcha/preference only when FTS=0
- 事件记录 — `knowledge_events` 表

### 3.5 `mcp-server/server.py`

**`save_knowledge` 工具新增 `title` 参数（必填）：**

```python
async def save_knowledge(
    title: str,           # 新增：知识条目的语义摘要标题（必填）
    content: str,
    category: str,
    ...
) -> str
```

**新增 `get_knowledge` 工具 — 按 ID 获取全文：**

```python
async def get_knowledge(
    entry_ids: list[str],   # 必填，支持 8 字符前缀
) -> str:
    """
    Get full content of specific knowledge entries by ID.

    Use this after reviewing the knowledge catalog injected in your context.
    Pass the 8-character ID prefixes shown in the catalog.

    Args:
        entry_ids: List of entry IDs or ID prefixes (e.g. ["3530c40b", "a1b2c3d4"])
    """
```

**ID 前缀匹配：** 目录中只显示 8 字符前缀，`get_knowledge` 支持前缀匹配：

```python
for eid in entry_ids:
    if len(eid) < 36:  # 短于 UUID 全长，视为前缀
        conditions.append(f"id LIKE '{eid}%'")
    else:
        conditions.append(f"id = '{eid}'")
```

**`query_knowledge` 保持不变** — 只做 FTS 搜索 + 结构化过滤，不增加 `entry_ids` 参数。

**为什么新建 `get_knowledge` 而不是复用 `query_knowledge`：**

- 语义清晰：`query` = 搜索，`get` = 按 ID 精确获取
- 避免参数冲突：复用方案中 `entry_ids` 非空时忽略 `query`，属于 API smell
- docstring 简洁：各工具职责单一，模型更容易理解何时用哪个

### 3.6 `server/data/seed-knowledge.json`

每条 seed 条目补上 `title` 字段。

---

## 4. 边界情况处理

| 场景                    | 处理方式                                                  |
| ----------------------- | --------------------------------------------------------- |
| 知识库为空              | 不注入目录，不显示行为指令（与 v1 一致）                  |
| FTS 0 结果              | Fallback 到 gotcha/preference（与 v1 一致），但用目录格式 |
| 目录中所有条目都不相关  | 模型不调用 query_knowledge，0 额外开销                    |
| 模型不理解目录格式      | 行为指令中包含示例调用语法                                |
| `entry_ids` 中有无效 ID | 忽略无效 ID，返回有效结果                                 |
| 条目无 title（存量）    | Fallback 到 `content[:80]`（`\n` → 空格）                 |
| ID 前缀匹配到多条       | 全部返回，模型自己判断                                    |

---

## 5. 可观测性

### 现有事件（不变）

| 事件                 | 记录内容                                                                       |
| -------------------- | ------------------------------------------------------------------------------ |
| `injection_fts`      | keywords, ftsQuery, candidatesCount, filteredCount, injectedCount, injectedIds |
| `injection_fallback` | fallbackHits                                                                   |
| `injection_empty`    | keywords, candidatesCount=0                                                    |

### 新增日志

```typescript
log.info('Knowledge injection: catalog format', {
  catalogSize: limited.length,
  totalAvailable: totalCount,
  entries: limited.map((e) => ({
    id: e.id.slice(0, 8),
    category: e.category,
    title: e.title || e.content.slice(0, 40),
    score: e.score?.toFixed(2),
  })),
});
```

### 效果评估指标

模型是否实际使用了目录，可以通过以下方式观察：

1. **session_knowledge_refs 表** — `ref_type='query'` 的记录增加说明模型在主动查询
2. **MCP 调用日志** — `query_knowledge` 被调用时带 `entry_ids` 参数
3. **知识条目的 use_count** — 被模型主动读取的条目 use_count 会增加

---

## 6. 风险与缓解

| 风险                                  | 概率 | 影响                           | 缓解                                                                 |
| ------------------------------------- | ---- | ------------------------------ | -------------------------------------------------------------------- |
| 模型不主动调用 query_knowledge 读详情 | 中   | 知识注入效果退化（只看到标题） | 行为指令中明确告知方法和示例；上线后观察调用频率，偏低则调整指令措辞 |
| 额外工具调用增加延迟                  | 低   | 模型多花 1-2 秒                | query_knowledge 是本地 SQLite 查询 <1ms                              |
| entry_ids 前缀碰撞（8 字符）          | 极低 | 返回多条                       | 全部返回，模型自己判断                                               |

---

## 7. 未来演进

### 7.1 分类摘要（知识库 >200 条时）

当知识库增长到 200+ 条时，即使 top-10 目录也可能不够覆盖。可以考虑：

```
## Knowledge Overview
- 15 patterns (架构, WebSocket, Git...)
- 8 gotchas (BM25, worktree, session...)
- 5 decisions (inject方式, merge策略...)
- 12 facts (端口, API, 配置...)

## Most Relevant (10 entries)
- [abc12345] [pattern] ...
```

### 7.2 Session 中动态更新目录

当前目录只在 session 创建时注入一次。未来可以在 session 运行中，根据模型的实际工作内容动态更新目录（需要 per-turn hook 支持）。

### 7.3 知识嵌入向量（长期）

如果引入 embedding model，可以用语义向量替代 BM25 做粗筛，彻底解决"词频匹配无语义"的问题。但这需要额外的基础设施（embedding 计算、向量存储）。

---

## 8. 实现检查清单

- [ ] `server/database/connection.ts` — `knowledge_entries` 表新增 `title` 列
- [ ] `server/database/connection.ts` — `knowledge_fts` 索引新增 `title` 列 + trigger 同步
- [ ] `server/database/knowledge.ts` — `saveKnowledge()` 接受并写入 `title`
- [ ] `server/utils/knowledge-formatter.ts` — 新增 `formatKnowledgeCatalog()` 函数
- [ ] `server/utils/knowledge-formatter.ts` — 新增 `buildCatalogBehaviorHints()` 函数
- [ ] `server/utils/knowledge-formatter.ts` — 新增 `formatCatalogEntry()` 辅助函数
- [ ] `server/utils/knowledge-injection.ts` — `KNOWLEDGE_MAX_INJECT` → `KNOWLEDGE_CATALOG_SIZE`（默认 10）
- [ ] `server/utils/knowledge-injection.ts` — `buildKnowledgeBlock()` 调用 `formatKnowledgeCatalog()`
- [ ] `mcp-server/server.py` — `save_knowledge` 增加 `title` 参数（必填）
- [ ] `mcp-server/server.py` — 新增 `get_knowledge` 工具（按 ID 前缀匹配获取全文）
- [ ] `server/data/seed-knowledge.json` — 每条补上 `title` 字段
- [ ] `npm run check` 通过
- [ ] 手动验证：创建 session，观察注入格式为目录格式
- [ ] 手动验证：在 session 中调用 `query_knowledge(entry_ids=[...])` 能获取全文

---

## 9. 测试要点

### 单元测试

| 编号   | 测试用例                                | 验证点                                  |
| ------ | --------------------------------------- | --------------------------------------- |
| CAT-01 | `formatCatalogEntry()` 有 title         | 使用 title 而非 content 截断            |
| CAT-02 | `formatCatalogEntry()` 无 title（存量） | Fallback 到 `content[:80]`，`\n` → 空格 |
| CAT-03 | `formatCatalogEntry()` 无 tags          | 不显示 `(tags: )`                       |
| CAT-04 | `formatKnowledgeCatalog()` 分组         | project > branch > global 顺序          |
| CAT-05 | `formatKnowledgeCatalog()` 空数组       | 返回空字符串                            |

### 集成测试

| 编号  | 测试用例                                 | 验证点                                 |
| ----- | ---------------------------------------- | -------------------------------------- |
| CI-01 | `buildKnowledgeBlock()` 输出格式         | 包含 `<shared-knowledge-catalog>` 标签 |
| CI-02 | 目录条目数 ≤ `KNOWLEDGE_CATALOG_SIZE`    | 默认最多 10 条                         |
| CI-03 | `get_knowledge(entry_ids=[...])`         | 按 ID 返回完整条目                     |
| CI-04 | `get_knowledge(entry_ids=["abc1"])` 前缀 | 前缀匹配返回正确条目                   |
| CI-05 | `save_knowledge(title="...", ...)`       | title 字段正确写入并可查询             |

### E2E 验证

| 编号   | 测试用例                         | 验证点                       |
| ------ | -------------------------------- | ---------------------------- |
| E2E-01 | 创建 session，检查 system prompt | 包含目录格式（标题），非全文 |
| E2E-02 | Session 中模型调用 get_knowledge | 带 entry_ids 参数获取全文    |
| E2E-03 | Context 占用对比                 | v2 目录 < v1 全文            |
