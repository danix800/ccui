---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/knowledge-store/knowledge-injection-design.md
---

# Knowledge Injection — 渐进式改进方案

> Branch: `feature/decentralized-memory` (CCUI repo)
> 状态: 设计文档（待实现）

## 1. 问题分析

### 当前注入机制

```mermaid
graph LR
    A[Session 创建] --> B["buildKnowledgeBlock()"]
    B --> C["查询 3 个 scope<br/>global + project + branch"]
    C --> D["useCount DESC 排序<br/>取 top 15"]
    D --> E["格式化为 XML 块"]
    E --> F["注入 system prompt"]
```

**缺陷**:

- **静态排序**: 按 useCount/updatedAt 排序，完全不考虑当前任务内容
- **一次性注入**: session 创建后不再更新，无法响应任务变化
- **无上下文感知**: 编辑 WebSocket 代码时可能注入的是数据库相关知识

### Claude Code 的 MEMORY.md 机制（对比）

```
两级渐进式披露:
1. MEMORY.md (200 行索引) → 每次对话都加载
2. 每轮 turn: Sonnet 根据当前上下文选择 5 个 topic 文件
```

### CCUI 的约束

- **不能**修改 Claude Code 源码或 hook 进 per-turn 循环
- **可以**控制: session 创建时的初始注入 + MCP 工具调用
- **可以**拿到: 用户发送的 initial message (任务描述)

---

## 2. 三层改进方案

```
┌─────────────────────────────────────────────────────────────┐
│  Layer C: Prompt 驱动 MCP 召回                              │
│  在注入块中嵌入行为指令，引导 agent 按需查询                    │
├─────────────────────────────────────────────────────────────┤
│  Layer B: LLM 辅助精选（可选）                               │
│  Haiku 从 FTS 粗选结果中精选与任务最相关的条目                  │
├─────────────────────────────────────────────────────────────┤
│  Layer A: FTS 语义匹配                                      │
│  从 initial message 提取关键词，FTS5 查询替代纯排序              │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Layer A: FTS 语义匹配（零成本）

### 3.1 设计思路

修改 `buildKnowledgeBlock()` 接收 `taskContext` 参数（初始消息文本），从中提取关键词，用 FTS5 进行语义匹配，替代纯 useCount/updatedAt 排序。

### 3.2 关键词提取策略

```typescript
/**
 * 从任务描述中提取搜索关键词。
 * 策略: 去停用词 → 取频次最高的名词/技术术语 → 组合为 FTS5 OR 查询
 */
function extractKeywords(text: string, maxKeywords: number = 8): string[] {
  // 1. 分词 + 去标点
  const words = text.toLowerCase().split(/\W+/).filter(Boolean);

  // 2. 去停用词 (英文 + 中文常用)
  const stopwords = new Set([
    // 英文
    'the',
    'a',
    'an',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'being',
    'have',
    'has',
    'had',
    'do',
    'does',
    'did',
    'will',
    'would',
    'could',
    'should',
    'may',
    'might',
    'shall',
    'can',
    'need',
    'dare',
    'ought',
    'to',
    'of',
    'in',
    'for',
    'on',
    'with',
    'at',
    'by',
    'from',
    'as',
    'into',
    'through',
    'during',
    'before',
    'after',
    'above',
    'below',
    'between',
    'under',
    'again',
    'further',
    'then',
    'once',
    'here',
    'there',
    'when',
    'where',
    'why',
    'how',
    'all',
    'both',
    'each',
    'few',
    'more',
    'most',
    'other',
    'some',
    'such',
    'no',
    'nor',
    'not',
    'only',
    'own',
    'same',
    'so',
    'than',
    'too',
    'very',
    'just',
    'but',
    'and',
    'or',
    'if',
    'because',
    'until',
    'while',
    'this',
    'that',
    'these',
    'those',
    'it',
    'its',
    'i',
    'me',
    'my',
    'we',
    'our',
    'you',
    'your',
    'he',
    'him',
    'his',
    'she',
    'her',
    'they',
    'them',
    'their',
    'what',
    'which',
    'who',
    'whom',
    'about',
    'up',
    'out',
    'down',
    // 编程通用
    'code',
    'file',
    'function',
    'class',
    'method',
    'variable',
    'value',
    'type',
    'return',
    'import',
    'export',
    'const',
    'let',
    'var',
    'please',
    'help',
    'want',
    'make',
    'add',
    'fix',
    'update',
    'change',
    'implement',
    'create',
    'build',
    'use',
    'using',
    'new',
    'get',
    'set',
  ]);

  const meaningful = words.filter((w) => !stopwords.has(w) && w.length >= 2);

  // 3. 频次统计，优先保留技术术语
  const freq = new Map<string, number>();
  for (const w of meaningful) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  // 4. 按频次排序，取 top N
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);
}
```

### 3.3 改造 `buildKnowledgeBlock()`

```typescript
export function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude',
  taskContext?: string // 新增: 初始消息/任务描述
): string {
  const projectId = resolveProjectId(projectPath);
  const branch = getCurrentBranch(projectPath);

  const scopes: string[] = ['global', `project:${projectId}`];
  if (branch) scopes.push(`branch:${branch}`);

  const allEntries: KnowledgeEntry[] = [];

  if (taskContext) {
    // === Layer A: FTS 语义匹配 ===
    const keywords = extractKeywords(taskContext);

    if (keywords.length > 0) {
      const ftsQuery = keywords.join(' OR ');

      for (const scope of scopes) {
        const entries = knowledgeRepo.query({
          query: ftsQuery,
          scope,
          minConfidence: 0.5,
          limit: scope === 'global' ? 5 : 10,
          includeDeprecated: false,
        });
        allEntries.push(...entries);
      }
    }
  }

  // Fallback: 如果 FTS 没有结果或没有 taskContext，用原有的列表模式
  if (allEntries.length === 0) {
    for (const scope of scopes) {
      const entries = knowledgeRepo.query({
        scope,
        minConfidence: 0.5,
        limit: scope === 'global' ? 5 : 10,
        includeDeprecated: false,
      });
      allEntries.push(...entries);
    }
  }

  // 去重、排序、截断（同之前）
  const seen = new Set<string>();
  const uniqueEntries = allEntries.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });

  // 排序: FTS rank 优先（已由 DB 排好），然后 useCount, updatedAt
  uniqueEntries.sort((a, b) => {
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  const limited = uniqueEntries.slice(0, 15);
  if (limited.length === 0) return '';

  // 统计总条目数（用于 Layer C 的提示）
  const totalCount = getTotalActiveCount(scopes);

  return formatKnowledgeForContext(limited, agentType, undefined, totalCount);
}
```

### 3.4 修改调用点

**`server/claude-sdk/core.ts`** (line 281):

```typescript
// 之前:
const knowledgeBlock = buildKnowledgeBlock(options.cwd, 'claude');

// 之后:
const knowledgeBlock = buildKnowledgeBlock(options.cwd, 'claude', prompt);
// prompt = 用户的初始消息
```

**`server/routes/internal/sessions.ts`** (非 Claude provider):

```typescript
// 之前:
const injected = buildKnowledgeInjectionForMessage(message, projectPath, provider);

// 之后:
const injected = buildKnowledgeInjectionForMessage(message, projectPath, provider);
// buildKnowledgeInjectionForMessage 内部传递 message 作为 taskContext
```

### 3.5 影响评估

| 维度   | 影响                                    |
| ------ | --------------------------------------- |
| 延迟   | +0ms（纯 SQLite FTS5 本地查询，<1ms）   |
| 成本   | 0（无 API 调用）                        |
| 精度   | 中等 — FTS5 关键词匹配，非语义理解      |
| 改动量 | ~50 行（injection.ts + core.ts 调用点） |

---

## 4. Layer B: LLM 辅助精选（高精度）

### 4.1 设计思路

在 Layer A 的 FTS 粗选基础上，用一次轻量 LLM 调用（Haiku）从 top 30 候选中精选 top 10 最相关条目。

### 4.2 流程

```mermaid
graph LR
    A["FTS 粗选<br/>top 30 候选"] --> B["构建 prompt<br/>任务 + 候选列表"]
    B --> C["Haiku API 调用<br/>~200ms, ~$0.001"]
    C --> D["解析返回的 ID 列表"]
    D --> E["按 LLM 排序<br/>注入 top 10"]
```

### 4.3 LLM 精选函数

```typescript
/**
 * 用 Haiku 从候选条目中选出与任务最相关的 N 条。
 * 输入: 任务描述 + 候选条目列表
 * 输出: 排序后的条目 ID 数组
 */
async function llmSelectRelevant(
  taskContext: string,
  candidates: KnowledgeEntry[],
  maxSelect: number = 10
): Promise<string[]> {
  if (candidates.length <= maxSelect) {
    return candidates.map((c) => c.id);
  }

  const candidateList = candidates
    .map(
      (c, i) =>
        `[${i}] (${c.category}, confidence:${c.confidence.toFixed(1)}) ${c.content.slice(0, 120)}`
    )
    .join('\n');

  const prompt = `You are selecting relevant knowledge entries for a coding task.

TASK: ${taskContext.slice(0, 500)}

CANDIDATE ENTRIES:
${candidateList}

Select the ${maxSelect} most relevant entries for this task.
Return ONLY a JSON array of indices, e.g. [0, 3, 5, 7, 2, 1, 8, 4, 9, 6]
Ordered by relevance (most relevant first).`;

  try {
    const response = await callHaiku(prompt); // 使用 CCUI 内部的 Haiku 调用
    const indices = JSON.parse(response) as number[];
    return indices
      .filter((i) => i >= 0 && i < candidates.length)
      .slice(0, maxSelect)
      .map((i) => candidates[i].id);
  } catch {
    // Fallback: 返回前 N 个（FTS 排序）
    return candidates.slice(0, maxSelect).map((c) => c.id);
  }
}
```

### 4.4 集成到注入流程

```typescript
export async function buildKnowledgeBlock(
  projectPath: string,
  agentType: AgentType = 'claude',
  taskContext?: string,
  options?: { useLLMSelection?: boolean } // 新增
): Promise<string> {
  // 注意: 变为 async
  // ... Layer A: FTS 查询，获取 top 30 候选 ...

  let selected = uniqueEntries;

  if (options?.useLLMSelection && taskContext && uniqueEntries.length > 10) {
    // === Layer B: LLM 精选 ===
    const selectedIds = await llmSelectRelevant(taskContext, uniqueEntries, 10);
    const idOrder = new Map(selectedIds.map((id, i) => [id, i]));
    selected = uniqueEntries
      .filter((e) => idOrder.has(e.id))
      .sort((a, b) => (idOrder.get(a.id) ?? 99) - (idOrder.get(b.id) ?? 99));
  }

  const limited = selected.slice(0, 15);
  // ... 后续格式化 ...
}
```

### 4.5 `callHaiku` 实现

CCUI 已有多个 provider 的 SDK 集成。实现 `callHaiku` 有两个选项:

**Option 1: 直接调用 Anthropic API（推荐）**

```typescript
import Anthropic from '@anthropic-ai/sdk';

const haiku = new Anthropic(); // 使用环境变量中的 API key

async function callHaiku(prompt: string): Promise<string> {
  const response = await haiku.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 200,
    messages: [{ role: 'user', content: prompt }],
  });
  return (response.content[0] as { text: string }).text;
}
```

**Option 2: 通过 CCUI 已有的 SDK 入口**

- 如果 CCUI 内部已有 helper 调用不同 model，复用它
- 避免引入新的 API key 依赖

### 4.6 影响评估

| 维度   | 影响                                            |
| ------ | ----------------------------------------------- |
| 延迟   | +200-400ms（一次 Haiku 调用）                   |
| 成本   | ~$0.001/次（~500 input + ~100 output tokens）   |
| 精度   | 高 — LLM 理解任务语义和条目内容的关联           |
| 改动量 | ~80 行（新增 llm-select 模块 + injection 改造） |

### 4.7 开关控制

```typescript
// 环境变量或 CCUI 设置控制
const KNOWLEDGE_LLM_SELECTION =
  process.env.KNOWLEDGE_LLM_SELECTION === 'true' || config.get('knowledge.llmSelection', false);
```

- 默认关闭，用户可在 CCUI 设置页面开启
- 需要 Anthropic API key 才能使用

---

## 5. Layer C: Prompt 驱动 MCP 召回

### 5.1 设计思路

在 `<shared-knowledge>` 注入块中嵌入行为指令，告知 agent:

1. 当前注入的条目数 vs 知识库总量
2. 何时应该主动调用 `query_knowledge` 查询更多
3. 何时应该调用 `save_knowledge` 保存新发现

### 5.2 Formatter 改造

修改 `formatKnowledgeForContext()` 的输出模板:

```typescript
export function formatKnowledgeForContext(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  maxChars: number = MAX_KNOWLEDGE_CHARS,
  totalAvailable?: number // 新增: 知识库总条目数
): string {
  if (entries.length === 0 && !totalAvailable) return '';

  const priority = agentType === 'claude' ? 'supplementary' : 'primary';
  const injectedCount = entries.length;
  const availableHint =
    totalAvailable && totalAvailable > injectedCount
      ? `\n\n📊 ${injectedCount} entries shown / ${totalAvailable} total available in knowledge store.`
      : '';

  // 行为指令（嵌入到注入块中）
  const behaviorHint = `
KNOWLEDGE STORE USAGE:
- These ${injectedCount} entries were selected based on your current task context.${availableHint}
- If you need knowledge about a specific topic not covered above, call \`query_knowledge\` with relevant keywords.
- When you discover important patterns, decisions, or gotchas during this session, call \`save_knowledge\` to persist them.
- When you verify or rely on knowledge from this block, call \`reinforce_knowledge\` to increase its confidence.`;

  // ... 原有的分组格式化逻辑 ...

  return (
    `\n<shared-knowledge source="ccui-knowledge-store" priority="${priority}">\n` +
    `${note}\n` +
    `${behaviorHint}\n\n` +
    `${body}\n` +
    `</shared-knowledge>\n`
  );
}
```

### 5.3 `totalAvailable` 的获取

在 `buildKnowledgeBlock()` 中，额外查询知识库总条目数:

```typescript
function getTotalActiveCount(scopes: string[]): number {
  const stats = knowledgeRepo.stats();
  // 简单返回非 deprecated 的总数
  return stats.total - (stats.byStatus['deprecated'] ?? 0);
}
```

### 5.4 不同 Agent 的行为指令差异

| Agent                     | 行为指令策略                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------- |
| **Claude**                | `priority="supplementary"` — 提示 MEMORY.md 优先，知识库作为补充；鼓励 query 但不强制 |
| **Codex/OpenCode/Cursor** | `priority="primary"` — 知识库是主要记忆来源；强烈建议在任务开始时 query 相关主题      |

```typescript
const behaviorByAgent: Record<AgentType, string> = {
  claude: `
KNOWLEDGE STORE USAGE:
- These ${injectedCount} entries complement your local MEMORY.md.${availableHint}
- Use \`query_knowledge\` if you need knowledge about a topic not covered here or in MEMORY.md.
- Use \`save_knowledge\` to persist insights that other sessions or projects should know.`,

  codex: `
KNOWLEDGE STORE USAGE:
- These ${injectedCount} entries are your persistent memory across sessions.${availableHint}
- ALWAYS call \`query_knowledge\` at the start of a task to check for relevant prior knowledge.
- ALWAYS call \`save_knowledge\` when you discover important patterns, decisions, or gotchas.`,

  opencode: `... similar to codex ...`,
  cursor: `... similar to codex ...`,
};
```

### 5.5 影响评估

| 维度   | 影响                                                      |
| ------ | --------------------------------------------------------- |
| 延迟   | 0（只是修改格式化模板文本）                               |
| 成本   | 间接增加（agent 会更频繁调用 MCP 工具，每次 ~100ms HTTP） |
| 精度   | 依赖 agent 的理解力；对强 agent (Claude) 效果好           |
| 改动量 | ~30 行（formatter.ts 模板修改）                           |

---

## 6. 整体架构

### 6.1 数据流

```mermaid
graph TB
    subgraph "Session 创建"
        U["用户发送任务"] --> KW["extractKeywords()"]
        KW --> FTS["FTS5 查询<br/>(Layer A)"]
        FTS --> C30["候选 30 条"]
        C30 --> LLM{"LLM Selection<br/>enabled?"}
        LLM -->|Yes| HAI["Haiku 精选<br/>(Layer B)"]
        LLM -->|No| TOP["取 top 15"]
        HAI --> TOP10["精选 top 10"]
        TOP --> FMT["formatKnowledgeForContext()"]
        TOP10 --> FMT
        FMT --> INJ["注入 system prompt<br/>含行为指令 (Layer C)"]
    end

    subgraph "Session 运行中"
        INJ --> AG["Agent 工作"]
        AG -->|"需要更多知识"| QK["query_knowledge MCP"]
        AG -->|"发现新知识"| SK["save_knowledge MCP"]
        AG -->|"验证已有知识"| RK["reinforce_knowledge MCP"]
    end
```

### 6.2 配置项

| 配置项                              | 默认值  | 说明              |
| ----------------------------------- | ------- | ----------------- |
| `knowledge.injection.enabled`       | `true`  | 总开关            |
| `knowledge.injection.maxEntries`    | `15`    | 注入条目上限      |
| `knowledge.injection.ftsEnabled`    | `true`  | Layer A: FTS 匹配 |
| `knowledge.injection.llmSelection`  | `false` | Layer B: LLM 精选 |
| `knowledge.injection.behaviorHints` | `true`  | Layer C: 行为指令 |
| `knowledge.injection.maxChars`      | `4000`  | 注入块字符上限    |
| `knowledge.injection.minConfidence` | `0.5`   | 最低置信度阈值    |

---

## 7. 实现计划

### Phase 4a: Layer A + C（推荐先行）

| 步骤 | 文件                                  | 改动                                                                      |
| ---- | ------------------------------------- | ------------------------------------------------------------------------- |
| 1    | `server/utils/knowledge-injection.ts` | 添加 `extractKeywords()`，修改 `buildKnowledgeBlock()` 接收 `taskContext` |
| 2    | `server/utils/knowledge-injection.ts` | 添加 `getTotalActiveCount()`                                              |
| 3    | `server/utils/knowledge-formatter.ts` | 添加行为指令模板，`totalAvailable` 参数                                   |
| 4    | `server/claude-sdk/core.ts`           | 传递 `prompt` 作为 `taskContext`                                          |
| 5    | `server/routes/internal/sessions.ts`  | `buildKnowledgeInjectionForMessage` 内部已传递 `message`（无需改动）      |

**预计工作量**: ~100 行代码改动
**验证**: 创建 session，观察注入的条目是否与任务相关

### Phase 4b: Layer B（可选，按需开启）

| 步骤 | 文件                                   | 改动                                              |
| ---- | -------------------------------------- | ------------------------------------------------- |
| 1    | `server/utils/knowledge-llm-select.ts` | 新建，实现 `llmSelectRelevant()` 和 `callHaiku()` |
| 2    | `server/utils/knowledge-injection.ts`  | 改为 async，条件调用 LLM 精选                     |
| 3    | `server/claude-sdk/core.ts`            | await 注入块构建                                  |
| 4    | 配置/环境变量                          | 添加 `KNOWLEDGE_LLM_SELECTION` 开关               |

**预计工作量**: ~120 行新代码
**验证**: 对比有无 LLM 精选时的注入质量

---

## 8. 效果对比预期

### 场景: 用户请求 "修复 WebSocket 重连逻辑的 bug"

| 层级                      | 注入结果                                                                    |
| ------------------------- | --------------------------------------------------------------------------- |
| **当前** (useCount 排序)  | 可能注入: 数据库迁移经验、API 设计偏好、Git 工作流等 — 与 WebSocket 无关    |
| **Layer A** (FTS 匹配)    | 注入: WebSocket 相关 gotcha、重连模式、心跳配置等 — 关键词匹配              |
| **Layer A+B** (FTS + LLM) | 注入: WebSocket 重连相关条目优先，排除虽含 WebSocket 关键词但实际无关的条目 |
| **Layer A+B+C** (全部)    | 同上 + agent 知道还有 N 条知识可查 + 知道何时该保存新发现                   |

### 场景: 用户请求 "创建新的 REST API 端点"

| 层级            | 注入结果                                             |
| --------------- | ---------------------------------------------------- |
| **当前**        | 按热度排序的杂项知识                                 |
| **Layer A**     | REST API 设计决策、路由模式、认证偏好                |
| **Layer A+B**   | 精确筛选: 该项目的路由约定、错误处理模式、中间件选择 |
| **Layer A+B+C** | 同上 + 提示 agent 查询项目的 API 文档约定            |

---

## 9. 风险与缓解

| 风险                           | 影响               | 缓解                                        |
| ------------------------------ | ------------------ | ------------------------------------------- |
| FTS 关键词提取质量低           | Layer A 匹配不精确 | Fallback 到 useCount 排序；Layer B 补救     |
| Haiku API 超时/失败            | Layer B 不可用     | Fallback 到 Layer A 结果                    |
| 行为指令被 agent 忽略          | Layer C 无效       | 调整 prompt 措辞；对 primary agent 加强指令 |
| `buildKnowledgeBlock` 变 async | 调用链改造         | 仅影响 core.ts 和 sessions.ts 两处调用点    |
| 知识库为空时的行为指令         | 显示 "0/0" 奇怪    | 空库时不显示行为指令                        |

---

## 10. 测试要点

新增到 `docs/knowledge-store-test-plan.md` Layer 1.4 和 Layer 4:

### 单元测试 (extractKeywords)

| 编号  | 测试用例     | 验证点                           |
| ----- | ------------ | -------------------------------- |
| KW-01 | 英文任务描述 | 提取技术术语，排除停用词         |
| KW-02 | 中文任务描述 | 中文分词不崩溃（降级为字符匹配） |
| KW-03 | 空字符串     | 返回空数组                       |
| KW-04 | 超长输入     | 最多返回 maxKeywords 个          |

### 集成测试 (FTS 注入)

| 编号  | 测试用例                   | 验证点                          |
| ----- | -------------------------- | ------------------------------- |
| FI-01 | 有 taskContext 时 FTS 匹配 | 注入条目与任务相关              |
| FI-02 | 无 taskContext 时 fallback | 行为与当前一致（useCount 排序） |
| FI-03 | FTS 无结果时 fallback      | 使用列表模式                    |

### E2E (行为指令效果)

| 编号  | 测试用例                       | 验证点                                |
| ----- | ------------------------------ | ------------------------------------- |
| BH-01 | 行为指令包含条目统计           | "N entries shown / M total available" |
| BH-02 | 空知识库                       | 不显示行为指令                        |
| BH-03 | Agent 是否调用 query_knowledge | 观察 session 日志（手动验证）         |
