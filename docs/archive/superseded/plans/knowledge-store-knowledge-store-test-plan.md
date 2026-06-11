---
kind: plan
status: done
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/knowledge-store/knowledge-store-test-plan.md
---

# Knowledge Store — 测试与评估计划

> 覆盖 Phase 1 (CRUD + Search)、Phase 2 (Injection + Auto-extraction)、Phase 3 (Lifecycle)、Phase 4 (Progressive Injection: Layer A/B/C)
> Branch: `feature/decentralized-memory` (CCUI repo)

## 概览

```
测试层次:
┌─────────────────────────────────────────────────────┐
│  Layer 4: E2E 场景测试                               │
│  真实 session 创建 → 知识注入 → 使用 → 提取 → 衰减     │
├─────────────────────────────────────────────────────┤
│  Layer 3: MCP 工具集成测试                            │
│  Python MCP tool → HTTP → TypeScript route → DB      │
├─────────────────────────────────────────────────────┤
│  Layer 2: REST API 集成测试                           │
│  HTTP request → route handler → repository → DB      │
├─────────────────────────────────────────────────────┤
│  Layer 1: 单元测试                                    │
│  knowledgeDb / KnowledgeRepository / formatter /      │
│  injection / llm-select / cleanup                     │
└─────────────────────────────────────────────────────┘
```

---

## Layer 1: 单元测试

### 1.1 Database 层 (`server/database/knowledge.ts`)

使用内存 SQLite 或临时文件 DB，直接调用 `knowledgeDb` 方法。

| 编号 | 测试用例                                     | 验证点                                                   |
| ---- | -------------------------------------------- | -------------------------------------------------------- |
| D-01 | `create()` 创建基本条目                      | 返回 KnowledgeEntry，字段完整，id 为 UUID                |
| D-02 | `create()` scope 校验                        | `scope='invalid'` 应抛错（CHECK constraint）             |
| D-03 | `create()` category 校验                     | `category='unknown'` 应抛错                              |
| D-04 | `getById()` 存在的条目                       | 返回正确条目，tags/evidence 解析为数组                   |
| D-05 | `getById()` 不存在的 ID                      | 返回 null                                                |
| D-06 | `update()` 部分更新                          | 只更新指定字段，updated_at 刷新                          |
| D-07 | `delete()`                                   | 删除后 getById 返回 null                                 |
| D-08 | `incrementUseCount()`                        | use_count +1，last_used_at 更新                          |
| D-09 | `search()` 基本 FTS                          | 搜索关键词匹配内容                                       |
| D-10 | `search()` scope 过滤                        | 只返回匹配 scope 的条目                                  |
| D-11 | `search()` category 过滤                     | 只返回匹配 category 的条目                               |
| D-12 | `search()` confidence 过滤                   | `minConfidence=0.8` 过滤低置信度条目                     |
| D-13 | `search()` 排除 deprecated                   | `includeDeprecated=false` 不返回 deprecated 条目         |
| D-14 | `search()` 包含 deprecated                   | `includeDeprecated=true` 返回 deprecated 条目            |
| D-15 | `search()` 空查询                            | 空字符串查询返回空数组（不崩溃）                         |
| D-16 | `search()` 特殊字符                          | FTS5 特殊语法不导致崩溃                                  |
| D-17 | `list()` 分页                                | `limit=2, offset=0` → 2 条；`offset=2` → 下一批          |
| D-18 | `list()` 排序                                | `sortBy='confidence'` vs `'use_count'` vs `'updated_at'` |
| D-19 | `findSimilar()`                              | 对相似内容返回匹配，对无关内容返回空                     |
| D-20 | `updateStatus()`                             | active → deprecated / contested 正确转换                 |
| D-21 | `countBySourceId()`                          | 正确统计指定 source_id 的条目数                          |
| D-22 | `stats()`                                    | 返回 total / byScope / byCategory / byStatus 聚合        |
| D-23 | `reinforceConfidence()` 正常增长             | confidence 0.7 + 0.05 = 0.75                             |
| D-24 | `reinforceConfidence()` 上限 cap             | confidence 0.93 + 0.05 应 cap 到 0.95                    |
| D-25 | `reinforceConfidence()` 对 deprecated 无效   | status='deprecated' 时 changes=0                         |
| D-26 | `decayStaleEntries()`                        | 超过 30 天未用的条目 confidence 降低                     |
| D-27 | `decayStaleEntries()` 下限 floor             | confidence 不低于 0.1                                    |
| D-28 | `decayStaleEntries()` 近期使用不受影响       | 最近使用的条目 confidence 不变                           |
| D-29 | `deprecateLowConfidence()`                   | confidence < 0.3 且 30 天未用 → deprecated               |
| D-30 | `deprecateLowConfidence()` 跳过高 confidence | confidence=0.5 的条目不受影响                            |
| D-31 | `purgeOldDeprecated()`                       | deprecated 超 90 天的条目被删除                          |
| D-32 | `purgeOldDeprecated()` 保留新 deprecated     | deprecated 30 天的条目不删                               |

### 1.2 Repository 层 (`server/repositories/knowledge.ts`)

| 编号 | 测试用例                             | 验证点                                                   |
| ---- | ------------------------------------ | -------------------------------------------------------- |
| R-01 | `save()` 全新条目                    | created=true，entry 字段完整                             |
| R-02 | `save()` 写入去重                    | 相似度 > 60% 时 created=false，复用已有条目              |
| R-03 | `save()` 不同内容不去重              | 相似度 < 60% 时 created=true                             |
| R-04 | `save()` 冲突检测 — 发现冲突         | 同 scope+category 下 30-60% 相似度条目标记 contested     |
| R-05 | `save()` 冲突检测 — 无冲突           | 完全不同内容时 conflicts 为空数组                        |
| R-06 | `save()` 冲突检测 — 不影响不同 scope | 不同 scope 的相似条目不算冲突                            |
| R-07 | `findById()` 自动增加 use_count      | 调用一次 use_count +1                                    |
| R-08 | `reinforce()` 相对增长               | 无 absoluteConfidence 时 +0.05                           |
| R-09 | `reinforce()` 绝对设置               | absoluteConfidence=0.95 直接设定                         |
| R-10 | `reinforce()` 不存在的 ID            | success=false                                            |
| R-11 | `link()` supersede                   | target 标记 deprecated，新条目 supersedes 包含 target ID |
| R-12 | `link()` deprecate                   | 条目标记 deprecated                                      |
| R-13 | `link()` contest                     | 条目标记 contested                                       |
| R-14 | `hasEntriesForSession()`             | 有条目返回 true，无条目返回 false                        |
| R-15 | `stats()`                            | 返回正确的聚合统计                                       |

### 1.3 Formatter (`server/utils/knowledge-formatter.ts`)

| 编号 | 测试用例                               | 验证点                                                             |
| ---- | -------------------------------------- | ------------------------------------------------------------------ |
| F-01 | 空数组输入，无 totalAvailable          | 返回空字符串                                                       |
| F-02 | 单条 global 条目                       | 输出包含 `<shared-knowledge>` 标签和 `## Global knowledge`         |
| F-03 | 混合 scope 分组                        | project 条目在 global 之前                                         |
| F-04 | 4000 字符限制                          | 超长内容被截断，包含 `...` 标记                                    |
| F-05 | Claude agent 标签                      | `priority="supplementary"`                                         |
| F-06 | Codex/Opencode agent 标签              | `priority="primary"`                                               |
| F-07 | Evidence 格式                          | 包含 `(evidence: file:line)`                                       |
| F-08 | 日期和 confidence 格式                 | 包含 `[YYYY-MM-DD, confidence:X.X]`                                |
| F-09 | Layer C: 行为指令存在                  | 输出包含 `KNOWLEDGE STORE USAGE:` 节                               |
| F-10 | Layer C: totalAvailable 提示（claude） | injected=5, total=20 → 包含 "5 entries shown / 20 total available" |
| F-11 | Layer C: totalAvailable 不超出时无提示 | injected=15, total=15 → 不出现 available hint                      |
| F-12 | Layer C: claude 行为指令措辞           | 包含 "complement your local MEMORY.md"                             |
| F-13 | Layer C: codex 行为指令措辞            | 包含 "ALWAYS call `query_knowledge`"                               |
| F-14 | Layer C: 空知识库但有 totalAvailable=0 | 返回空字符串（两者均为 0/空）                                      |

### 1.4 Injection (`server/utils/knowledge-injection.ts`)

#### 1.4.1 `extractKeywords()`

| 编号  | 测试用例             | 验证点                                               |
| ----- | -------------------- | ---------------------------------------------------- |
| KW-01 | 英文任务描述         | 提取技术术语，排除停用词（"the", "fix", "use" 等）   |
| KW-02 | 重复词优先           | "websocket websocket reconnect" → "websocket" 排第一 |
| KW-03 | 空字符串             | 返回空数组                                           |
| KW-04 | 仅停用词             | "please fix the code" → 返回空数组                   |
| KW-05 | 超长输入（1000+ 词） | 最多返回 maxKeywords=8 个，不崩溃                    |
| KW-06 | 标点与特殊字符       | "fix bug in ws.ts:42 — reconnect!" → 正确分词        |
| KW-07 | 最短词过滤           | 单字母词（"a", "i"）不出现在结果中                   |
| KW-08 | maxKeywords 参数     | `extractKeywords(text, 3)` 最多返回 3 个             |

#### 1.4.2 `buildKnowledgeBlock()` — Layer A (FTS 路径)

| 编号 | 测试用例                       | 验证点                                                      |
| ---- | ------------------------------ | ----------------------------------------------------------- |
| I-01 | 知识库为空                     | 返回空字符串                                                |
| I-02 | 有条目，无 taskContext         | 返回非空格式化 XML 块（fallback 列表模式）                  |
| I-03 | 有条目，taskContext 关键词命中 | 返回与关键词相关的条目（非热度排序）                        |
| I-04 | taskContext 无关键词命中       | FTS 无结果 → fallback 到列表模式（非空）                    |
| I-05 | taskContext 所有词为停用词     | extractKeywords 返回空 → 走列表模式                         |
| I-06 | 多 scope 查询                  | 同时查询 global + project + branch                          |
| I-07 | ID 去重                        | 同一条目跨 scope 返回时不重复出现                           |
| I-08 | 最多 15 条                     | 超过 15 条时截断                                            |
| I-09 | FTS 查询构造                   | 多关键词用 OR 连接（"websocket OR reconnect OR heartbeat"） |
| I-10 | FTS scope 限制                 | global 上限 5 条，project/branch 上限 10 条                 |
| I-11 | minConfidence 过滤             | confidence < 0.5 的条目不出现（FTS 路径和列表路径均适用）   |
| I-12 | 函数为 async                   | `buildKnowledgeBlock()` 返回 Promise，可 await              |

#### 1.4.3 `buildKnowledgeBlock()` — Layer B (LLM 路径)

| 编号 | 测试用例               | 验证点                                                 |
| ---- | ---------------------- | ------------------------------------------------------ |
| I-13 | LLM disabled（默认）   | `useLLMSelection=false` 不调用 Haiku，结果与 FTS 相同  |
| I-14 | LLM enabled，候选 ≤ 10 | 候选数量不超限时跳过 LLM 调用，直接返回全部            |
| I-15 | LLM enabled，候选 > 10 | 调用 llmSelectRelevant，结果按 LLM 排序                |
| I-16 | LLM 失败时 fallback    | llmSelectRelevant 抛出异常 → 使用 FTS 排序结果，不抛错 |

#### 1.4.4 `buildKnowledgeBlock()` — Layer C (行为指令)

| 编号 | 测试用例                      | 验证点                                                   |
| ---- | ----------------------------- | -------------------------------------------------------- |
| I-17 | 有条目时包含行为指令          | 输出中包含 `KNOWLEDGE STORE USAGE:`                      |
| I-18 | totalAvailable 传入 formatter | getTotalActiveCount() 结果传给 formatKnowledgeForContext |

#### 1.4.5 `buildKnowledgeInjectionForMessage()`

| 编号 | 测试用例                 | 验证点                                                      |
| ---- | ------------------------ | ----------------------------------------------------------- |
| I-19 | 有知识时前置注入         | 返回 `<shared-knowledge>...</shared-knowledge>\n${message}` |
| I-20 | 无知识时原样返回         | 返回原始 message，不修改                                    |
| I-21 | 内部异常时 best-effort   | 注入逻辑抛错 → 返回原始 message，不抛出                     |
| I-22 | message 作为 taskContext | 传入 message 字符串触发 FTS 关键词提取                      |

### 1.5 Cleanup Job (`server/jobs/knowledge-cleanup.ts`)

| 编号 | 测试用例           | 验证点                                           |
| ---- | ------------------ | ------------------------------------------------ |
| C-01 | 空数据库           | 返回 `{ decayed: 0, deprecated: 0, deleted: 0 }` |
| C-02 | 全部活跃且近期使用 | 三项都为 0                                       |
| C-03 | 混合场景           | 有衰减、有降级、有清除，各计数正确               |
| C-04 | 幂等性             | 连续调用两次，第二次变更为 0                     |

### 1.6 LLM Select (`server/utils/knowledge-llm-select.ts`)

| 编号 | 测试用例                      | 验证点                                            |
| ---- | ----------------------------- | ------------------------------------------------- |
| L-01 | 候选数 ≤ maxSelect            | 直接返回所有 ID，不调用 API                       |
| L-02 | 无 ANTHROPIC_API_KEY          | 返回 candidates.slice(0, maxSelect) 的 ID，不抛错 |
| L-03 | API 返回有效 JSON 数组        | 按 LLM 返回的索引顺序返回条目 ID                  |
| L-04 | API 返回 markdown 包裹的 JSON | ` ```[0,1,2]``` ` 能正确解析                      |
| L-05 | API 返回越界索引              | 过滤掉越界值，其余正常返回                        |
| L-06 | API 返回空数组或无效 JSON     | fallback 到 candidates.slice(0, maxSelect)        |
| L-07 | API 返回 HTTP 错误            | fallback，不抛出                                  |
| L-08 | API 超时（>5s）               | AbortError → fallback，不阻塞                     |
| L-09 | maxSelect 参数                | `maxSelect=5` 最多返回 5 个 ID                    |

---

## Layer 2: REST API 集成测试

使用 supertest 或 fetch 对运行中的服务器发请求。

### 2.1 CRUD 端点

| 编号 | 方法   | 路径                                        | 测试用例      | 验证点                      |
| ---- | ------ | ------------------------------------------- | ------------- | --------------------------- |
| A-01 | POST   | `/api/internal/knowledge`                   | 创建条目      | 201, 返回 entry + conflicts |
| A-02 | POST   | `/api/internal/knowledge`                   | 缺少 content  | 400                         |
| A-03 | POST   | `/api/internal/knowledge`                   | 无效 scope    | 400                         |
| A-04 | POST   | `/api/internal/knowledge`                   | 无效 category | 400                         |
| A-05 | GET    | `/api/internal/knowledge?q=keyword`         | 查询 (FTS)    | 200, 返回匹配条目           |
| A-06 | GET    | `/api/internal/knowledge?limit=5&offset=0`  | 列表 (分页)   | 200, 返回指定数量           |
| A-07 | GET    | `/api/internal/knowledge?sortBy=confidence` | 列表 (排序)   | 200, 按 confidence 降序     |
| A-08 | GET    | `/api/internal/knowledge/:id`               | 获取单条      | 200, use_count 递增         |
| A-09 | GET    | `/api/internal/knowledge/:id`               | 获取不存在    | 404                         |
| A-10 | PUT    | `/api/internal/knowledge/:id`               | 更新          | 200                         |
| A-11 | DELETE | `/api/internal/knowledge/:id`               | 删除          | 200, 再 GET 返回 404        |

### 2.2 Lifecycle 端点

| 编号 | 方法 | 路径                 | 测试用例   | 验证点                               |
| ---- | ---- | -------------------- | ---------- | ------------------------------------ |
| A-12 | POST | `/:id/link`          | supersede  | target 变 deprecated                 |
| A-13 | POST | `/:id/link`          | deprecate  | 条目变 deprecated                    |
| A-14 | POST | `/:id/link`          | contest    | 条目变 contested                     |
| A-15 | POST | `/:id/reinforce`     | 默认 +0.05 | confidence 增加                      |
| A-16 | POST | `/:id/reinforce`     | 绝对值     | confidence 设为指定值                |
| A-17 | POST | `/:id/reinforce`     | 不存在 ID  | 404                                  |
| A-18 | GET  | `/knowledge/stats`   | 聚合统计   | 返回正确聚合                         |
| A-19 | POST | `/knowledge/cleanup` | 清理触发   | 返回 decayed/deprecated/deleted 计数 |

### 2.3 安全性

| 编号 | 测试用例       | 验证点                                        |
| ---- | -------------- | --------------------------------------------- |
| A-20 | localhost-only | 非 localhost 请求应被拒绝                     |
| A-21 | SQL 注入尝试   | content 含 SQL 关键字不影响行为               |
| A-22 | XSS payload    | content 含 `<script>` 标签，存储/返回时不执行 |

---

## Layer 3: MCP 工具集成测试

通过 CCUI session 执行 MCP 工具调用，验证 Python → HTTP → TypeScript 全链路。

| 编号 | MCP Tool              | 测试用例     | 验证点                                |
| ---- | --------------------- | ------------ | ------------------------------------- |
| M-01 | `save_knowledge`      | 保存基本条目 | 返回成功消息，包含 entry ID           |
| M-02 | `save_knowledge`      | 去重触发     | 保存相似内容，返回 "updated existing" |
| M-03 | `save_knowledge`      | 冲突检测     | 保存矛盾内容，返回包含冲突警告        |
| M-04 | `query_knowledge`     | FTS 搜索     | 返回匹配条目的格式化列表              |
| M-05 | `query_knowledge`     | 空结果       | 返回 "No entries found" 类消息        |
| M-06 | `query_knowledge`     | scope 过滤   | 只返回指定 scope 的条目               |
| M-07 | `list_knowledge`      | 默认列表     | 返回分页条目列表                      |
| M-08 | `list_knowledge`      | 自定义排序   | `sort_by='confidence'` 按置信度排序   |
| M-09 | `link_knowledge`      | supersede    | 返回成功消息                          |
| M-10 | `link_knowledge`      | deprecate    | 返回成功消息                          |
| M-11 | `reinforce_knowledge` | 默认 bump    | 返回新 confidence 值                  |
| M-12 | `reinforce_knowledge` | 绝对值       | 返回设定的 confidence                 |
| M-13 | `reinforce_knowledge` | 不存在 ID    | 返回 not found 消息                   |
| M-14 | `cleanup_knowledge`   | 正常执行     | 返回 decayed/deprecated/deleted 计数  |

---

## Layer 4: E2E 场景测试

### S-01: 知识的完整生命周期

```
1. 创建条目 (confidence=0.7, scope=global, category=pattern)
2. 查询并验证能搜到
3. 另一个"session"引用它 → reinforce → confidence 升至 0.75
4. 再次 reinforce → 0.80
5. 模拟 30 天未使用（SQL 直接改 last_used_at）→ 执行 cleanup → confidence 衰减
6. 继续衰减到 < 0.3 → cleanup → deprecated
7. 模拟 90 天后（SQL 改 updated_at）→ cleanup → purge → 条目彻底删除
```

验证: 每一步后检查 confidence、status、use_count。

### S-02: 写入去重与冲突检测

```
1. 保存: "Always use TypeScript strict mode in this project"
2. 保存相似内容: "Use TypeScript strict mode for all files"
   → 应触发去重（更新而非新建）
3. 保存矛盾内容: "Disable TypeScript strict mode for flexibility"
   → 应触发冲突检测，双方标记 contested
4. 使用 link_knowledge(action='supersede') 解决冲突
5. 验证: 被 supersede 的条目变为 deprecated
```

### S-03: Session 启动知识注入 (Claude provider)

```
1. 填充 10 条条目，涵盖不同主题:
   - 3 条关于 "WebSocket reconnect heartbeat"
   - 3 条关于 "database migration schema"
   - 4 条关于其他不相关主题
2. 通过 CCUI create_session API 创建新 Claude session
   - 初始消息: "fix the WebSocket reconnect logic bug"
3. 检查 system prompt 中的 <shared-knowledge> 块:
   a. 存在 <shared-knowledge> 标签
   b. priority="supplementary"
   c. WebSocket 相关条目被注入（而非数据库条目）— Layer A 生效
   d. 包含 "KNOWLEDGE STORE USAGE:" 行为指令 — Layer C 生效
   e. 若知识库总数 > 注入数，包含 "N entries shown / M total available"
4. 重复步骤 2-3，初始消息改为 "run database migration"
   - 验证注入的是 database 相关条目（Layer A 按任务切换）
```

验证方式: 在 `core.ts` 注入点添加临时调试日志，或通过 session 消息流观察。

### S-04: Session Summary 自动提取

```
1. 创建一个 session
2. 确认该 session 没有手动调用过 save_knowledge
3. 设置 session summary: "Implemented Redis caching layer for API responses"
4. 查询知识库，搜索 "Redis caching"
5. 验证: 自动提取的条目存在
   - confidence=0.6
   - sourceType='extraction'
   - tags 包含 'auto-extracted', 'session-summary'
```

### S-05: 已手动保存知识时跳过自动提取

```
1. 创建一个 session
2. 用该 session 的 ID 作为 source_id，手动调用 save_knowledge
3. 设置 session summary
4. 验证: 不应产生新的 auto-extracted 条目
   （hasEntriesForSession 返回 true → 跳过提取）
```

### S-06: Cleanup 幂等性与安全性

```
1. 创建 10 条混合条目：不同 confidence、last_used_at、status
2. 执行 cleanup → 记录返回的 stats
3. 立即再次执行 cleanup → stats 应全为 0（幂等）
4. 验证: 高 confidence + 近期使用的条目完全不受影响
```

### S-07: 并发写入（多 session 同时保存）

```
1. 并行发送 5 个 save_knowledge 请求（不同内容）
2. 验证: 全部成功，无数据损坏
3. 并行发送 5 个 save_knowledge 请求（相似内容）
4. 验证: 去重正常工作，最终条目数 < 5
```

### S-08: Stats 一致性

```
1. 创建 N 条不同 scope/category/status 的条目
2. 调用 stats 端点
3. 验证: total = N, byScope/byCategory/byStatus 各子项之和 = total
```

### S-09: FTS 注入 vs 列表注入对比 (Layer A)

```
1. 填充 20 条条目，10 条关于 "authentication JWT token"，10 条关于 "caching Redis TTL"
2. 场景 A — 有 taskContext:
   创建 session，初始消息 "implement JWT refresh token rotation"
   → 验证注入的条目主要来自 authentication 主题（≥ 6 of 10）
   → 验证 caching 相关条目几乎不出现（≤ 2 of 10）
3. 场景 B — 无 taskContext（空消息或仅停用词）:
   → 验证 fallback 到列表模式（按 useCount 排序，两个主题混合出现）
4. 场景 C — taskContext 关键词无命中:
   → 消息 "implement something new"（无 auth/cache 关键词）
   → FTS 无结果 → fallback 到列表模式
```

### S-10: 行为指令引导 agent 主动查询 (Layer C)

```
目标: 验证 Claude agent 在注入块中的行为指令有效引导其调用 query_knowledge

1. 填充 30 条条目（各种主题）
2. 创建 session，初始消息 "refactor the authentication module"
3. 注入块内容（预期）:
   - 包含 "10 entries shown / 30 total available" 提示
   - 包含 "Use `query_knowledge` if you need knowledge about a topic not covered here"
4. 在 session 中提问关于注入块未覆盖的主题
   (e.g., "are there any caching patterns we've established?")
5. 验证: agent 主动调用了 query_knowledge MCP tool
   → session 工具调用日志中出现 query_knowledge

注: 这是人工观察测试，需要真实 session 交互。
```

---

## 执行方式

### 方式 A: Jest 自动化测试（Layer 1-2）

新建 `server/__tests__/knowledge.test.ts`:

```typescript
describe('Knowledge Store', () => {
  describe('Database Layer', () => {
    /* D-01 ~ D-32 */
  });
  describe('Repository Layer', () => {
    /* R-01 ~ R-15 */
  });
  describe('Formatter', () => {
    /* F-01 ~ F-08 */
  });
  describe('Injection', () => {
    /* I-01 ~ I-06 */
  });
  describe('Cleanup Job', () => {
    /* C-01 ~ C-04 */
  });
});

describe('Knowledge API', () => {
  describe('CRUD', () => {
    /* A-01 ~ A-11 */
  });
  describe('Lifecycle', () => {
    /* A-12 ~ A-19 */
  });
  describe('Security', () => {
    /* A-20 ~ A-22 */
  });
});
```

测试 setup:

- beforeEach: 清空 knowledge_entries + knowledge_fts 表
- 时间模拟: 直接 SQL 修改 `last_used_at` / `updated_at` 字段

### 方式 B: curl Smoke Test 脚本（Layer 2-3）

Shell 脚本对运行中的服务器执行端到端测试:

```bash
#!/bin/bash
# scripts/knowledge-smoke-test.sh
BASE="http://localhost:4200/api/internal/knowledge"
PASS=0; FAIL=0

test_create() { ... }
test_query() { ... }
test_reinforce() { ... }
test_cleanup() { ... }
# 每个函数输出 PASS/FAIL，最终汇总
```

### 方式 C: CCUI Session 驱动（Layer 3-4）

创建 CCUI session，让 session 自身调用 MCP tools 并报告结果。适合 S-03、S-04、S-05 等需要真实 session 上下文的场景。

---

## 优先级

| 优先级 | 测试类别                   | 编号                 | 理由                            |
| ------ | -------------------------- | -------------------- | ------------------------------- |
| **P0** | DB 基本 CRUD               | D-01~D-08            | 数据层基础                      |
| **P0** | 写入去重                   | R-02~R-03            | 防数据膨胀核心                  |
| **P0** | 冲突检测                   | R-04~R-06            | Phase 3 核心                    |
| **P0** | Cleanup 正确性             | D-26~D-32, C-01~C-04 | 避免误删                        |
| **P0** | extractKeywords 基础       | KW-01~KW-04          | Layer A 输入质量基础            |
| **P0** | FTS 注入路径               | I-03~I-05, I-09~I-10 | Layer A 核心逻辑                |
| **P0** | LLM fallback 安全性        | I-16, L-07, L-08     | 注入不能阻塞 session 创建       |
| **P1** | FTS 搜索                   | D-09~D-16            | 查询核心                        |
| **P1** | API 端点                   | A-01~A-19            | HTTP 层完整性                   |
| **P1** | E2E 完整生命周期           | S-01                 | 全链路验证                      |
| **P1** | Session 注入（Phase 4 版） | S-03                 | FTS + Layer C 验证              |
| **P1** | FTS vs 列表注入对比        | S-09                 | Layer A 效果验证                |
| **P1** | Formatter 行为指令         | F-09~F-14            | Layer C 输出正确性              |
| **P1** | LLM select 基础            | L-01~L-03, L-09      | Layer B 核心路径                |
| **P2** | Formatter 基础             | F-01~F-08            | 输出格式                        |
| **P2** | MCP 工具                   | M-01~M-14            | 上层接口                        |
| **P2** | 自动提取                   | S-04~S-05            | 已有逻辑验证                    |
| **P2** | extractKeywords 边界       | KW-05~KW-08          | 健壮性                          |
| **P2** | LLM select 边界            | L-04~L-06            | 异常输入处理                    |
| **P2** | async/await 正确性         | I-12, I-21           | 调用链不阻塞                    |
| **P3** | 行为指令引导 agent         | S-10                 | 人工观察，效果依赖 agent 理解力 |
| **P3** | 并发写入                   | S-07                 | SQLite WAL 低风险               |
| **P3** | 安全性                     | A-20~A-22            | localhost-only 已保护           |

## 合并标准

- **P0 全部通过** → 可合并到主分支
- **P1 90%+ 通过** → 可合并，剩余标记 known issue
- **P2/P3 失败** → 记录但不阻塞合并

## 测试数据管理

- 每个 test suite 使用独立 DB（或 beforeEach 清空表）
- 时间相关测试通过 SQL 直接修改时间戳，不等待
- 测试完成后清理所有测试数据
