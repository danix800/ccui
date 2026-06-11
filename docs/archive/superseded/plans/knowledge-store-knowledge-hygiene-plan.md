---
kind: plan
status: done
owner: dingfei
created: 2026-05-27
updated: 2026-05-27
archived_from: docs/knowledge-store/knowledge-hygiene-plan.md
---

# 知识卫生增强 — 实施计划

> Spec: `docs/knowledge-store/knowledge-hygiene-spec.md`

## Context

补齐 CCUI 知识管理与业界 Auto Dream 的能力差距。分三个 Phase：

1. 知识卫生（去重合并、矛盾扫描、内容规范化）— 纯代码，零 LLM 成本
2. 二阶提取（`mem_consolidate`）— 需要 LLM
3. 可观测性增强 — 事件类型、Metrics Snapshot 扩展

---

## Phase 1: 知识卫生

### Step 1.1: 提取 `contentSimilarity` 为共享 util

**新建** `server/utils/content-similarity.ts`

- 从 `server/repositories/knowledge.ts:28-34` 移动 `contentSimilarity()` 函数
- 导出 `contentSimilarity(a: string, b: string): number`
- 同时导出常量 `MERGE_THRESHOLD = 0.6` 和 `CONFLICT_WINDOW = [0.3, 0.6)` 的上下界

**修改** `server/repositories/knowledge.ts`

- 删除内部 `contentSimilarity` 函数定义（L28-34）
- 改为 `import { contentSimilarity } from '@server/utils/content-similarity'`
- `SIMILARITY_THRESHOLD`（L22）保留不动（写入时警告阈值 0.3）

**验证**: `npm run check` 通过

### Step 1.2: 扩展 `KnowledgeEventType`

**修改** `server/database/knowledge.ts:141-149`

```typescript
export type KnowledgeEventType =
  | 'injection_fts'
  | 'injection_fallback'
  | 'injection_empty'
  | 'extraction_auto'
  | 'extraction_archaeology'
  | 'feedback_relevance'
  | 'feedback_quality'
  | 'potential_duplicate'
  // 新增：知识卫生事件
  | 'auto_merge'
  | 'auto_conflict'
  | 'normalization';
```

**验证**: `npm run check` 通过

### Step 1.3: 扩展 `CleanupStats` 并实现 `mergeDuplicateEntries`

**修改** `server/jobs/knowledge-cleanup.ts`

1. 扩展 `CleanupStats` 接口，新增 `merged`, `conflictsDetected`, `normalized` 字段
2. 新增 `mergeDuplicateEntries()` 函数：

```typescript
import { contentSimilarity } from '@server/utils/content-similarity';

function mergeDuplicateEntries(): number {
  // 1. 查询所有 active 且非 seed 的条目
  const entries = db
    .prepare(
      `
    SELECT id, content, scope, category, confidence, source_type
    FROM knowledge_entries
    WHERE status = 'active' AND source_type != 'seed'
    ORDER BY scope, category, confidence DESC
  `
    )
    .all();

  // 2. 按 scope+category 分组
  const groups = new Map<string, typeof entries>();
  for (const e of entries) {
    const key = `${e.scope}|${e.category}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(e);
  }

  // 3. 组内两两比较，相似度 >= 0.6 时合并
  let merged = 0;
  const processed = new Set<string>();

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      if (processed.has(group[i].id)) continue;
      for (let j = i + 1; j < group.length; j++) {
        if (processed.has(group[j].id)) continue;
        const sim = contentSimilarity(group[i].content, group[j].content);
        if (sim >= 0.6) {
          // group 已按 confidence DESC，group[i] 是 winner
          const winnerId = group[i].id;
          const loserId = group[j].id;
          // deprecated loser, 设置 supersedes
          knowledgeDb.updateStatus(loserId, 'deprecated');
          knowledgeDb.appendSupersedes(winnerId, loserId);
          knowledgeDb.recordEvent({
            eventType: 'auto_merge',
            metadata: { winnerId, loserId, similarity: +sim.toFixed(3) },
          });
          processed.add(loserId);
          merged++;
        }
      }
    }
  }
  return merged;
}
```

**注意**: `knowledgeDb.updateStatus` 和 `knowledgeDb.appendSupersedes` 是需要在 Step 1.5 中新增的 DB 方法。

3. 更新 `runKnowledgeCleanup()` 返回值包含新字段

**验证**: `npm run check` 通过

### Step 1.4: 实现 `scanForConflicts`

**修改** `server/jobs/knowledge-cleanup.ts`

```typescript
function scanForConflicts(): number {
  // 复用 mergeDuplicateEntries 的分组逻辑
  // 但匹配窗口为 [0.3, 0.6)
  // 将匹配对标记为 contested
  const entries = db.prepare(`
    SELECT id, content, scope, category
    FROM knowledge_entries
    WHERE status = 'active' AND source_type != 'seed'
    ORDER BY scope, category
  `).all();

  const groups = /* 同上分组 */;
  let detected = 0;

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const sim = contentSimilarity(group[i].content, group[j].content);
        if (sim >= 0.3 && sim < 0.6) {
          // 两个都标记为 contested
          knowledgeDb.updateStatus(group[i].id, 'contested');
          knowledgeDb.updateStatus(group[j].id, 'contested');
          knowledgeDb.recordEvent({
            eventType: 'auto_conflict',
            metadata: {
              entryA: group[i].id,
              entryB: group[j].id,
              similarity: +sim.toFixed(3),
            },
          });
          detected++;
        }
      }
    }
  }
  return detected;
}
```

**优化**: `mergeDuplicateEntries` 和 `scanForConflicts` 共享分组逻辑，提取为内部 `groupActiveEntries()` 函数。

**验证**: `npm run check` 通过

### Step 1.5: 新增 DB 辅助方法

**修改** `server/database/knowledge.ts` 的 `knowledgeDb` 对象

新增方法：

```typescript
// 更新条目状态（不触发 FTS 重建，仅改 status）
updateStatus: (id: string, status: KnowledgeStatus): number => {
  const result = db.prepare(
    `UPDATE knowledge_entries SET status = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(status, id);
  return result.changes;
},

// 追加 supersedes 关系
appendSupersedes: (winnerId: string, loserId: string): void => {
  const row = db.prepare(
    'SELECT supersedes FROM knowledge_entries WHERE id = ?'
  ).get(winnerId);
  const existing = row?.supersedes ? JSON.parse(row.supersedes) : [];
  if (!existing.includes(loserId)) {
    existing.push(loserId);
    db.prepare(
      `UPDATE knowledge_entries SET supersedes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(JSON.stringify(existing), winnerId);
  }
},

// 获取所有 active 非 seed 条目（用于卫生扫描）
getActiveNonSeedEntries: (): Array<{
  id: string; content: string; scope: string;
  category: string; confidence: number;
}> => {
  return db.prepare(`
    SELECT id, content, scope, category, confidence
    FROM knowledge_entries
    WHERE status = 'active' AND source_type != 'seed'
    ORDER BY scope, category, confidence DESC
  `).all();
},
```

**同步修改** `KnowledgeDb` interface（L1915-1936）添加新方法签名。

**验证**: `npm run check` 通过

### Step 1.6: 实现 `normalizeContent`

**新建** `server/utils/content-normalizer.ts`

```typescript
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface NormalizationResult {
  normalized: string;
  changed: boolean;
}

// 相对日期模式 → 偏移天数
const RELATIVE_DATE_PATTERNS: Array<{
  pattern: RegExp;
  offsetDays: (match: RegExpMatchArray) => number;
}> = [
  // 中文
  { pattern: /今天/g, offsetDays: () => 0 },
  { pattern: /昨天/g, offsetDays: () => -1 },
  { pattern: /前天/g, offsetDays: () => -2 },
  { pattern: /上周/g, offsetDays: () => -7 },
  { pattern: /本周|这周/g, offsetDays: () => 0 },
  { pattern: /上个月/g, offsetDays: () => -30 },
  // English
  { pattern: /\byesterday\b/gi, offsetDays: () => -1 },
  { pattern: /\btoday\b/gi, offsetDays: () => 0 },
  { pattern: /\blast week\b/gi, offsetDays: () => -7 },
  { pattern: /\bthis week\b/gi, offsetDays: () => 0 },
  { pattern: /\blast month\b/gi, offsetDays: () => -30 },
  { pattern: /\bthe other day\b/gi, offsetDays: () => -3 },
];

/**
 * 将内容中的相对日期转换为绝对日期。
 * 基准时间为 referenceDate（通常是 updatedAt）。
 */
export function normalizeRelativeDates(
  content: string,
  referenceDate: string | Date
): NormalizationResult {
  const ref = typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate;
  let result = content;
  let changed = false;

  for (const { pattern, offsetDays } of RELATIVE_DATE_PATTERNS) {
    // Reset lastIndex for global patterns
    pattern.lastIndex = 0;
    result = result.replace(pattern, (match, ...args) => {
      const offset = offsetDays(args as unknown as RegExpMatchArray);
      const date = new Date(ref);
      date.setDate(date.getDate() + offset);
      const formatted = date.toISOString().slice(0, 10); // YYYY-MM-DD
      changed = true;
      return formatted;
    });
  }

  return { normalized: result, changed };
}
```

**修改** `server/jobs/knowledge-cleanup.ts` 新增 `normalizeContent()` 函数：

```typescript
import { normalizeRelativeDates } from '@server/utils/content-normalizer';

function normalizeContent(): number {
  const entries = knowledgeDb.getActiveNonSeedEntries();
  let normalized = 0;

  for (const entry of entries) {
    const fullEntry = knowledgeDb.getById(entry.id);
    if (!fullEntry) continue;

    const { normalized: newContent, changed } = normalizeRelativeDates(
      fullEntry.content,
      fullEntry.updatedAt
    );

    if (changed) {
      knowledgeDb.update(entry.id, { content: newContent });
      knowledgeDb.recordEvent({
        eventType: 'normalization',
        entryId: entry.id,
        metadata: {
          before: fullEntry.content.slice(0, 200),
          after: newContent.slice(0, 200),
        },
      });
      normalized++;
    }
  }
  return normalized;
}
```

**验证**: `npm run check` 通过

### Step 1.7: 更新 `runKnowledgeCleanup` 主流程

**修改** `server/jobs/knowledge-cleanup.ts` 的 `runKnowledgeCleanup()`:

```typescript
export function runKnowledgeCleanup(): CleanupStats {
  // 现有阶段
  const decayed = knowledgeDb.decayStaleEntries(1, 0.01, 0.1);
  const deprecated = knowledgeDb.deprecateLowConfidence(0.3, 1);
  const resolved = knowledgeDb.resolveContestedEntries(0.3, 7);

  // 新增阶段
  const merged = mergeDuplicateEntries();
  const conflictsDetected = scanForConflicts();
  const normalized = normalizeContent();

  // 现有最终阶段
  const { deprecated: purgedDeprecated, deleted: purgedDeleted } = knowledgeDb.purgeOldEntries(
    90,
    30
  );

  const stats = {
    decayed,
    deprecated,
    resolved,
    merged,
    conflictsDetected,
    normalized,
    purgedDeprecated,
    purgedDeleted,
  };

  if (Object.values(stats).some((v) => v > 0)) {
    log.info('Knowledge cleanup completed', stats);
  }

  return stats;
}
```

**验证**: `npm run check` 通过

### Step 1.8: 回归测试

**新建** `server/__tests__/regressions/knowledge-cleanup-hygiene.test.ts`

测试用例：

1. **去重合并**: 插入两条 Jaccard >= 0.6 的条目 → `runKnowledgeCleanup()` → 低 confidence 的被 deprecated，winner 的 supersedes 包含 loser ID
2. **矛盾扫描**: 插入两条相似度 [0.3, 0.6) 的条目 → cleanup → 两条都变 contested
3. **内容规范化**: 插入含 "昨天决定用 Redis" 的条目 → cleanup → content 变为 "YYYY-MM-DD 决定用 Redis"
4. **Seed 保护**: seed 条目不被合并或标记
5. **幂等性**: 连续运行两次 cleanup → 第二次 merged/conflictsDetected/normalized 为 0

---

## Phase 2: 二阶提取

### Step 2.1: 扩展 `KnowledgeSourceType`

**修改** `server/database/knowledge.ts:19`

```typescript
export type KnowledgeSourceType = 'session' | 'human' | 'extraction' | 'seed' | 'consolidation';
```

同时扩展 `KnowledgeEventType` 新增 `'consolidation'`。

**验证**: `npm run check` 通过

### Step 2.2: 实现聚类逻辑

**新建** `server/utils/knowledge-clustering.ts`

```typescript
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface KnowledgeCluster {
  sharedTags: string[];
  entryIds: string[];
  entries: Array<{
    id: string;
    title: string;
    content: string;
    tags: string[];
    confidence: number;
  }>;
}

/**
 * 按 tags 聚类：共享 >= minSharedTags 个 tag 的条目归为一簇。
 * 使用 Union-Find 算法处理传递性关系。
 */
export function clusterByTags(
  entries: Array<{
    id: string;
    title: string;
    content: string;
    tags: string[];
    confidence: number;
  }>,
  minSharedTags: number = 2
): KnowledgeCluster[] {
  // 1. Build adjacency: entries sharing >= minSharedTags tags
  // 2. Union-Find to group connected entries
  // 3. Filter clusters with >= 3 entries
  // 4. Compute shared tags per cluster
  // 返回 KnowledgeCluster[]
}
```

**验证**: `npm run check` 通过

### Step 2.3: 实现 `consolidate` 后端逻辑

**新建** `server/services/knowledge-consolidation.ts`

```typescript
import { knowledgeDb } from '@server/database/knowledge';
import { knowledgeRepo } from '@server/repositories/knowledge';
import { clusterByTags } from '@server/utils/knowledge-clustering';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ConsolidateOptions {
  scope?: string;
  category?: string;
  minEntries?: number;
  dryRun?: boolean;
}

export interface ConsolidateResult {
  clustersFound: number;
  patternsCreated: number;
  patterns: Array<{
    title: string;
    content: string;
    sourceIds: string[];
    cluster: { sharedTags: string[]; entryCount: number };
  }>;
}

export async function consolidateKnowledge(
  options: ConsolidateOptions = {}
): Promise<ConsolidateResult> {
  const { scope = 'global', category, minEntries = 5, dryRun = false } = options;

  // 1. 查询 active 条目（排除 consolidation 类型，避免递归）
  // 使用 knowledgeDb.list 或直接 SQL

  // 2. 过滤：至少 minEntries 条
  // 如果不足，返回 { clustersFound: 0, patternsCreated: 0, patterns: [] }

  // 3. 聚类（clusterByTags）

  // 4. 对每个簇，构造 prompt 并调用 LLM
  //    使用 Anthropic SDK 或通过创建子 Agent 会话
  //    prompt 模板:
  //    """
  //    下面是 N 条相关知识条目（共享标签：{tags}）:
  //    1. [{id}] {title}: {content}
  //    ...
  //    如果这些条目中存在可提炼的高阶模式、规律或最佳实践，
  //    请用一段简洁的文字描述该模式。
  //    如果没有可提炼的模式，回复 "NO_PATTERN"。
  //    """

  // 5. 解析 LLM 返回，如果不是 NO_PATTERN:
  //    - 如果 dryRun: 只收集结果
  //    - 否则: knowledgeRepo.save(content, 'pattern', {
  //        sourceType: 'consolidation',
  //        scope, tags: cluster.sharedTags,
  //        confidence: 0.5,
  //        evidence: cluster.entryIds,
  //      })
  //    - 记录 knowledge_event: 'consolidation'

  // 6. 返回结果
}
```

**LLM 调用方式**: 使用 `@anthropic-ai/sdk` 直接调用 Claude API（非通过子 Agent 会话），使用 `claude-haiku-4-5` 以控制成本。每个簇一次 API 调用，最多处理 50 条源条目。

**验证**: `npm run check` 通过

### Step 2.4: 新增 API 路由

**修改** `server/routes/internal/knowledge.ts`

新增路由：

```typescript
// POST /api/internal/knowledge/consolidate
router.post('/knowledge/consolidate', localhostOnly, express.json(), async (req, res) => {
  const { scope, category, minEntries, dryRun } = req.body;
  try {
    const result = await consolidateKnowledge({
      scope,
      category,
      minEntries,
      dryRun,
    });
    res.json({ success: true, ...result });
  } catch (error) {
    log.error('Knowledge consolidation error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

**验证**: `npm run check` 通过

### Step 2.5: 新增 MCP 工具 `mem_consolidate`

**修改** `mcp-server/knowledge_tools.py` 的 `get_tools()` 函数

新增工具定义：

```python
"mem_consolidate": {
    "description": "Consolidate knowledge entries: cluster by shared tags and extract higher-order patterns using LLM. Creates new 'pattern' entries from groups of related facts/decisions.",
    "inputSchema": {
        "type": "object",
        "properties": {
            "scope": {
                "type": "string",
                "description": "Scope to consolidate. Default: 'global'",
                "default": "global",
            },
            "category": {
                "type": "string",
                "enum": ["pattern", "decision", "gotcha", "preference", "fact"],
                "description": "Optional: limit to a specific category",
            },
            "min_entries": {
                "type": "integer",
                "description": "Minimum entries required to attempt consolidation. Default: 5",
                "default": 5,
            },
            "dry_run": {
                "type": "boolean",
                "description": "If true, preview clusters and potential patterns without saving. Default: false",
                "default": False,
            },
        },
    },
    "handler": lambda args: _handle_consolidate(url, headers_fn, args),
},
```

Handler 调用 `POST /api/internal/knowledge/consolidate`。

**验证**: MCP 工具注册正确，`npm run check` 通过

### Step 2.6: 集成测试

**新建** `server/__tests__/knowledge-consolidation.test.ts`

测试用例：

1. **基本聚类**: 5 条共享 2+ tag 的条目 → consolidate → 至少产出 1 个 pattern
2. **dry_run**: 不创建条目
3. **递归防护**: consolidation 条目不被二次整合
4. **条目不足**: 少于 minEntries → 返回空
5. **NO_PATTERN**: LLM 判定无模式 → 不创建条目

---

## Phase 3: 可观测性增强

### Step 3.1: Metrics Snapshot 扩展

**修改** `server/database/knowledge.ts` 的 metrics snapshot 相关逻辑

在 `captureMetricsSnapshot`（或等效函数）中新增字段查询：

```sql
-- consolidation_count
SELECT COUNT(*) FROM knowledge_entries WHERE source_type = 'consolidation' AND status = 'active'

-- merge_count_24h
SELECT COUNT(*) FROM knowledge_events WHERE event_type = 'auto_merge'
  AND created_at > datetime('now', '-1 day')

-- conflict_count_24h
SELECT COUNT(*) FROM knowledge_events WHERE event_type = 'auto_conflict'
  AND created_at > datetime('now', '-1 day')
```

**验证**: 运行 cleanup 后检查 snapshot 包含新字段

### Step 3.2: `mem_metrics` 输出扩展

**修改** `server/repositories/knowledge.ts` 的 `metrics()` 方法

在返回值中新增 `hygiene` 分组：

```typescript
hygiene: {
  consolidationCount: number; // active consolidation 条目数
  mergesLast24h: number; // 过去 24h 合并数
  conflictsLast24h: number; // 过去 24h 矛盾数
  normalizationsLast24h: number; // 过去 24h 规范化数
}
```

**修改** `mcp-server/knowledge_tools.py` 的 `mem_metrics` handler，在返回中包含 `hygiene` 字段。

**验证**: `mem_metrics` 返回包含 hygiene 数据

### Step 3.3: Lifecycle Status 扩展

**修改** `server/services/knowledge-lifecycle.ts`

`CleanupStatus.lastRunStats` 类型从 `CleanupStats | null` 跟进新字段，无需额外改动（类型自动跟进 Step 1.3 的 CleanupStats 扩展）。

**验证**: GET `/api/internal/knowledge/lifecycle/status` 返回包含新字段

---

## 执行顺序

建议按 Step 编号顺序执行。每个 Step 后运行 `npm run check` 验证。

Phase 1 的 Step 1.1-1.7 可以一个 commit，Step 1.8（测试）一个 commit。
Phase 2 的 Step 2.1-2.5 一个 commit，Step 2.6（测试）一个 commit。
Phase 3 的 Step 3.1-3.3 一个 commit。

总计 5 个 commit。
