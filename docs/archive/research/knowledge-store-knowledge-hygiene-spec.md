---
kind: spec
status: accepted
owner: dingfei
created: 2026-05-27
updated: 2026-05-27
archived_from: docs/knowledge-store/knowledge-hygiene-spec.md
---

# 知识管理能力增强 — 对齐 Auto Dream

## 背景与动机

业界 Auto Dream（Anthropic Claude Code 2026.03、Dreaming Primitive 2026.05）的核心能力拆解后，本质是两个正交操作：

1. **知识卫生**（Lifecycle 清理的增强）：主动去重合并、主动矛盾扫描、内容规范化
2. **二阶提取**（Archaeology 的升级）：从已有知识条目中提炼高阶模式

CCUI 已有 Lifecycle Cleanup（被动衰减/废弃/清退）和 Archaeology（一阶提取：会话→知识），但缺少「主动整合」和「二阶提取」。

### 核心认知

Auto Dream 的四个操作中，前三项（去重、矛盾消解、规范化）是**知识卫生**——lifecycle 清理的增强。第四项（模式提升）本质是**二阶提取**：

```
一阶提取（Archaeology 现有）：会话消息 → 知识条目（raw → fact）
二阶提取（本方案新增）：  知识条目集 → 高阶模式（facts → pattern）
```

两者共享相同的认知操作：**扫描源材料 → 识别价值 → 结构化持久化**。区别只在输入源和抽象层级。

### CCUI 的结构化优势

Claude Code Auto Dream 操作非结构化 Markdown 文件，必须靠 LLM 理解语义。CCUI 的知识条目有 `category`、`tags`、`scope`、`confidence`、`evidence` 等结构化字段，大量操作可以用**纯 SQL** 完成，不需要 LLM。

---

## 方案概览

不引入新概念体系，在现有术语框架（Lifecycle + Archaeology）内完成：

- Lifecycle Cleanup 增强三个阶段（知识卫生，零 LLM 成本）
- Archaeology 扩展二阶提取能力（需要 LLM）
- 可观测性跟进

---

## Phase 1: 知识卫生（挂载到 Lifecycle Cleanup）

### 1.1 主动去重合并

**现状**：`mem_save` 写入时通过 `findSimilarEntries`（`server/repositories/knowledge.ts:115`）检测相似条目并返回警告，但不自动处理。已存在的重复条目无人清理。

**增强**：在 `runKnowledgeCleanup()`（`server/jobs/knowledge-cleanup.ts`）中新增 `mergeDuplicateEntries` 阶段。

**逻辑**：

```
扫描所有 active 条目 → 按 scope+category 分组 → 组内两两 Jaccard 相似度 →
相似度 >= 0.6 的合并（保留 confidence 更高的，supersede 低的）
```

**实现要点**：

- 复用 `contentSimilarity()` 函数（从 `server/repositories/knowledge.ts:28` 提取为共享 util）
- 合并策略：保留 confidence 高的条目，将低的标记为 `deprecated`，设置 `supersedes` 关系
- 不合并 `sourceType: 'seed'` 的条目
- 合并操作记录到 `knowledge_events`（`eventType: 'auto_merge'`）
- `CleanupStats` 新增 `merged: number` 字段

**阈值**：Jaccard >= 0.6（高于写入时的 0.3 警告阈值，避免误合并）

### 1.2 主动矛盾扫描

**现状**：`contested` 状态仅在 `mem_link(action='contest')` 时手动标记。`resolveContestedEntries` 只处理已标记的。没有主动发现矛盾的能力。

**增强**：在 Cleanup 中新增 `scanForConflicts` 阶段。

**逻辑**：

```
同 scope + 同 category 的 active 条目 → 内容相似度 [0.3, 0.6)（相似但不同）→
标记为 contested → 交给已有的 resolveContestedEntries 处理
```

**实现要点**：

- 相似度窗口 [0.3, 0.6)：低于 0.3 不相关，高于 0.6 是重复（由 1.1 处理）
- 仅标记 `status = 'contested'`，不做内容判断（内容判断需要 LLM，留给二阶提取）
- `CleanupStats` 新增 `conflictsDetected: number`

### 1.3 内容规范化

**现状**：知识条目中可能包含相对日期（"昨天"、"上周"、"yesterday"），随时间推移变得无意义。

**增强**：在 Cleanup 中新增 `normalizeContent` 阶段。

**逻辑**：

```
扫描 active 条目内容 → 正则匹配相对日期模式 →
结合 updatedAt 转换为绝对日期 → 更新 content
```

**实现要点**：

- 匹配模式：
  - 中文：`昨天|前天|上周|上个月|今天|本周|这周` + 可选日期词
  - 英文：`yesterday|last week|last month|today|this week|the other day`
- 基准时间：取 `updatedAt`（最近修改时间最可能是「相对」的基准）
- 转换格式：`YYYY-MM-DD`
- 只更新 `content` 字段，不改其他元数据
- `CleanupStats` 新增 `normalized: number`
- 幂等：已是绝对日期的不重复处理
- 新建 `server/utils/content-normalizer.ts` 封装规范化逻辑

### 1.4 执行顺序

在 `runKnowledgeCleanup()` 中的完整 pipeline：

```typescript
// 现有阶段
const decayed = knowledgeDb.decayStaleEntries(1, 0.01, 0.1);
const deprecated = knowledgeDb.deprecateLowConfidence(0.3, 1);
const resolved = knowledgeDb.resolveContestedEntries(0.3, 7);

// 新增阶段（在 resolve 之后，purge 之前）
const merged = mergeDuplicateEntries(); // 1.1 去重合并
const conflictsDetected = scanForConflicts(); // 1.2 矛盾扫描
const normalized = normalizeContent(); // 1.3 内容规范化

// 现有最终阶段
const { deprecated: purgedDeprecated, deleted: purgedDeleted } = knowledgeDb.purgeOldEntries(
  90,
  30
);
```

顺序理由：

1. 先衰减/废弃，减少后续扫描范围
2. 解决已有 contested，避免重复标记
3. 合并重复（可能产生新的 contested 候选）
4. 扫描新矛盾
5. 规范化存活条目的内容
6. 最后清除 deprecated/deleted

---

## Phase 2: 二阶提取（扩展 Archaeology）

### 2.1 新增 sourceType

```typescript
// server/database/knowledge.ts
export type KnowledgeSourceType = 'session' | 'human' | 'extraction' | 'seed' | 'consolidation'; // 新增：由二阶提取产生
```

`consolidation` 便于追踪来源和回滚。

### 2.2 实现方式

二阶提取需要 LLM 理解多条知识并归纳，不能用纯 SQL。

**触发方式**：新增 MCP 工具 `mem_consolidate`，由 AI Master 或手动触发。

**工具签名**：

```python
def mem_consolidate(
    scope: str = "global",          # 整合范围
    category: str | None = None,    # 可选限定类别
    min_entries: int = 5,           # 最少条目数才值得整合
    dry_run: bool = False           # 预览模式
) -> dict
```

**执行流程**：

```
1. 查询 scope+category 下的 active 条目（按 confidence 降序）
2. 按 tags 聚类（共享 >= 2 个 tag 的条目归为一簇）
3. 对每个 >= 3 条目的簇：
   a. 构造 prompt：列出簇内所有条目内容
   b. 要求 LLM 提炼高阶模式（如果存在的话）
   c. 如果 LLM 判定存在可提炼的模式 → 创建新条目
4. 新条目属性：
   - category: 'pattern'
   - sourceType: 'consolidation'
   - confidence: 0.5（低于 seed 的 0.7，需使用验证）
   - evidence: 源条目 ID 列表
```

**约束**：

- LLM 可能判定「没有可提炼的模式」→ 不强制产出
- 每次最多处理 50 条源条目，避免 token 爆炸
- `sourceType: 'consolidation'` 的条目不会被二次整合（避免递归）

### 2.3 API 路由

```
POST /api/internal/knowledge/consolidate
Body: { scope, category?, minEntries?, dryRun? }
Response: { success, clustersFound, patternsCreated, patterns: [...] }
```

文件：`server/routes/internal/knowledge.ts` 新增路由

### 2.4 MCP 工具

文件：`mcp-server/knowledge_tools.py` 新增 `mem_consolidate` 工具

---

## Phase 3: 可观测性增强

### 3.1 CleanupStats 扩展

```typescript
export interface CleanupStats {
  // 现有
  decayed: number;
  deprecated: number;
  resolved: number;
  purgedDeprecated: number;
  purgedDeleted: number;
  // 新增
  merged: number;
  conflictsDetected: number;
  normalized: number;
}
```

### 3.2 知识事件类型扩展

`knowledge_events.eventType` 新增值：

| eventType       | 说明         | metadata                            |
| --------------- | ------------ | ----------------------------------- |
| `auto_merge`    | 自动合并事件 | `{ winnerId, loserId, similarity }` |
| `auto_conflict` | 自动矛盾检测 | `{ entryA, entryB, similarity }`    |
| `normalization` | 内容规范化   | `{ entryId, before, after }`        |
| `consolidation` | 二阶提取     | `{ sourceIds, patternId }`          |

### 3.3 Metrics Snapshot 扩展

`knowledge_metrics_snapshots` 新增字段：

- `consolidation_count`：consolidation 类型条目数
- `merge_count_24h`：过去 24h 合并数
- `conflict_count_24h`：过去 24h 发现的矛盾数

---

## 改动文件清单

| 文件                                     | 改动                                                                                      | Phase |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- | ----- |
| `server/utils/content-normalizer.ts`     | **新建**，相对日期规范化逻辑                                                              | 1     |
| `server/utils/content-similarity.ts`     | **新建**，从 repository 提取共享相似度计算                                                | 1     |
| `server/jobs/knowledge-cleanup.ts`       | 新增 `mergeDuplicateEntries`、`scanForConflicts`、`normalizeContent`；扩展 `CleanupStats` | 1     |
| `server/repositories/knowledge.ts`       | 引用共享 `contentSimilarity`；新增 `consolidate` 方法                                     | 1+2   |
| `server/database/knowledge.ts`           | 新增 `KnowledgeSourceType: 'consolidation'`；新增合并/扫描相关 DB 查询方法                | 1+2   |
| `server/services/knowledge-lifecycle.ts` | `CleanupStatus.lastRunStats` 类型跟进                                                     | 1     |
| `server/routes/internal/knowledge.ts`    | 新增 `/consolidate` 路由                                                                  | 2     |
| `mcp-server/knowledge_tools.py`          | 新增 `mem_consolidate` 工具                                                               | 2     |

---

## 验证方案

### Phase 1 验证

1. **去重合并**：手动插入两条 Jaccard >= 0.6 的知识条目 → `mem_cleanup` → 确认低 confidence 条目被 deprecated 且 supersedes 关系正确
2. **矛盾扫描**：插入同 scope+category、相似度 [0.3, 0.6) 的条目 → cleanup → 确认 contested 标记
3. **规范化**：插入含"昨天决定用 Redis"的条目 → cleanup → 确认转换为"2026-05-27 决定用 Redis"
4. **回归测试**：`server/__tests__/regressions/knowledge-cleanup-hygiene.test.ts`

### Phase 2 验证

1. 准备 5+ 条同 scope+category+tags 的知识条目 → `mem_consolidate` → 检查产出的 pattern 条目
2. `dry_run` 模式验证：不实际创建条目
3. 确认 `sourceType='consolidation'` 的条目不会被二次整合

### Phase 3 验证

1. 运行 cleanup 后检查 metrics snapshot 包含新字段
2. `knowledge_events` 中有正确的事件记录

---

## 与业界 Auto Dream 的能力对照

| Auto Dream 能力 | CCUI 对应                                                     | 实现方式         |
| --------------- | ------------------------------------------------------------- | ---------------- |
| 去重合并        | Phase 1.1 `mergeDuplicateEntries`                             | 纯 SQL + Jaccard |
| 矛盾消解        | Phase 1.2 `scanForConflicts` + 现有 `resolveContestedEntries` | 纯 SQL           |
| 日期规范化      | Phase 1.3 `normalizeContent`                                  | 正则 + 日期计算  |
| 模式提升        | Phase 2 `mem_consolidate`                                     | LLM 调用         |
| 索引容量优化    | 不需要（CCUI 用 DB 不用文件）                                 | —                |
| 治理审查        | Phase 2 `dry_run` 模式                                        | API 参数         |
