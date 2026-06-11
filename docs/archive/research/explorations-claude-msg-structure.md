---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-19
updated: 2026-03-19
archived_from: docs/explorations/claude-msg-structure.md
---

# Claude Code 会话消息结构分析

> 基于对实际 JSONL 文件的逆向分析。持续更新中。

## 1. 存储结构

### 文件布局

```
~/.claude/projects/<encoded-project-path>/
├── <session-id>.jsonl                         # 主会话消息流
├── <session-id>/
│   ├── subagents/
│   │   ├── agent-<id>.jsonl                   # 子 agent 完整对话
│   │   └── agent-<id>.meta.json               # {"agentType": "Explore"}
│   └── tool-results/                          # 工具执行结果缓存
└── ...
```

### JSONL 格式

每行一个 JSON 对象，按时间顺序追加写入（append-only）。消息通过 `uuid` + `parentUuid` 形成链式树结构。

## 2. 消息类型 (type)

### 2.1 `user` — 用户消息

用户输入或系统注入的消息。

```jsonc
{
  "type": "user",
  "uuid": "...",
  "parentUuid": "...", // 指向上一条消息
  "sessionId": "...",
  "timestamp": "...",
  "message": {
    "role": "user",
    "content": "用户输入文本", // string 或 content block 数组
  },
}
```

**变体与标志**：

| 标志                              | 含义                                      |
| --------------------------------- | ----------------------------------------- |
| `isCompactSummary: true`          | AI 生成的对话压缩摘要                     |
| `isMeta: true`                    | 元数据消息（如 Skill 加载信息），不应渲染 |
| `isVisibleInTranscriptOnly: true` | 仅在完整 transcript 中可见                |

**content 为 tool_result 时**：用户消息也用于承载工具执行结果。

```jsonc
{
  "type": "user",
  "message": {
    "role": "user",
    "content": [
      {
        "type": "tool_result",
        "tool_use_id": "toolu_vrtx_...",
        "content": "工具输出...",
      },
    ],
  },
}
```

### 2.2 `assistant` — 助手消息

AI 的回复，可能包含文本和/或工具调用。

```jsonc
{
  "type": "assistant",
  "uuid": "...",
  "parentUuid": "...",
  "message": {
    "role": "assistant",
    "content": [
      { "type": "text", "text": "回复文本" },
      { "type": "tool_use", "id": "toolu_vrtx_...", "name": "Bash", "input": {...} }
    ]
  }
}
```

**重要特征**：同一轮对话中，text 块和 tool_use 块可能拆分成**多个连续的 assistant 条目**，通过 `parentUuid` 串联。

**串行工具调用**（每次一个工具）：

```
assistant [text: "让我查看..."]     ← 思考文本
  └→ assistant [tool: Read]         ← 工具调用
       └→ user [tool_result]        ← 工具结果
            └→ assistant [text]     ← 继续回复
```

**并行工具调用**（多个工具同时发出）：

当 assistant 在同一轮中发出多个工具调用时，tool_use 作为连续 assistant 条目链式排列，而 tool_result 分别指向各自对应的 tool_use 条目。这**天然形成树分叉**：

```
[5] assistant tool:Bash(id=A)          ← 第1个工具
├→ [8] user result(for=A)             ← 第1个工具的结果（child 1）
└→ [6] assistant tool:Bash(id=B)      ← 第2个工具（child 2）
   ├→ [9] user result(for=B)          ← 第2个工具的结果
   └→ [7] assistant tool:Read(id=C)   ← 第3个工具
      └→ [10] user result(for=C)      ← 第3个工具的结果
           └→ [11] assistant [text]   ← 收到所有结果后继续
```

每个 tool_use 节点有两个子节点：自身的 result 和下一个并行 tool_use。CLI 在收集完所有 result 后，从最后一个 result 继续对话。

### 2.3 `system` — 系统消息

系统级事件消息。通过 `subtype` 区分类型。

#### `compact_boundary` — 压缩分界

```jsonc
{
  "type": "system",
  "subtype": "compact_boundary",
  "content": "Conversation compacted",
  "uuid": "...",
  "parentUuid": null,                    // 断开与旧链的物理连接
  "logicalParentUuid": "...",            // 指向压缩前的最后一条消息（逻辑引用）
  "isMeta": false,
  "compactMetadata": {
    "trigger": "manual" | "auto",        // 手动 /compact 或自动触发
    "preTokens": 39017                   // 压缩前的 token 数
  }
}
```

### 2.4 `progress` — 进度事件

Hook 执行进度和子 agent 心跳。

```jsonc
{
  "type": "progress",
  "uuid": "...",
  "parentUuid": "...", // 或 null（根节点时）
  "parentToolUseID": "...", // 关联的 tool_use ID
  "data": {
    "type": "hook_progress",
    "hookEvent": "SessionStart",
    "hookName": "SessionStart:compact",
    "command": "...",
  },
}
```

**特殊场景**：当 progress 是会话第一条有 uuid 的消息且带 `parentToolUseID` 时，表明这是 **AI Master 发起的子会话**。

### 2.5 `queue-operation` — 队列操作

队列管理元数据。**无 uuid、无 parentUuid**，不参与消息链。

标记"轮次"（query invocation）的边界。通常成对出现：

```jsonc
{ "type": "queue-operation", "operation": "enqueue" }  // 请求入队
{ "type": "queue-operation", "operation": "dequeue" }  // 请求出队，开始处理
```

### 2.6 `last-prompt` — 最后提示标记

标记一个轮次的结束位置。**无 uuid**，不参与消息链。每个轮次结束时追加一条。

### 2.7 `result` — 查询结果

包含 token 使用统计的结果消息。用于计算成本。每个轮次结束时追加一条。

### 2.8 `file-history-snapshot` — 文件历史快照

Rewind 操作时 CLI 记录的文件状态快照。**无 uuid**，不参与消息链。

在用户执行 rewind 前后出现，可能用于 CLI 内部恢复/回滚文件变更。一次 rewind 操作可能产生 1-2 个快照条目。

```jsonc
{
  "type": "result",
  "subtype": "success",
  "modelUsage": {
    "inputTokens": ...,
    "outputTokens": ...,
    "cacheReadTokens": ...,
    "cacheCreationTokens": ...
  }
}
```

## 3. 链式结构与分叉

### 3.0 活跃链与叶子节点 (leafUuids)

CLI 内部**不存在"唯一活跃链"的概念**。JSONL 文件中的消息通过 `parentUuid` 形成一棵**多叉树**，树的每个分支末端都是一个独立可达的叶子节点。

**leafUuids 计算逻辑**（源码逆向）：

```javascript
// 1. 收集所有被引用为 parentUuid 的 uuid → "有子节点的"节点集合
let P = new Set(allMessages.map((m) => m.parentUuid).filter(Boolean));

// 2. 筛选出"没有任何子节点指向它"的消息 → 物理叶子节点
let W = allMessages.filter((m) => !P.has(m.uuid));

// 3. 从每个物理叶子往上回溯 parentUuid 链，
//    找到第一个 user 或 assistant 类型的消息 → 逻辑叶子
let leafUuids = new Set();
for (let leaf of W) {
  let node = leaf;
  while (node) {
    if (node.type === 'user' || node.type === 'assistant') {
      leafUuids.add(node.uuid); // 这就是一个逻辑叶子
      break;
    }
    node = messages.get(node.parentUuid); // 继续往上
  }
}
```

**为什么要"往上找 user/assistant"？** 因为物理叶子可能是 `progress`、`result` 等非内容节点，需要跳过它们找到最近的有内容的消息。

**resume 时如何选择叶子？**

CLI 从所有叶子中选**时间戳最新的那个**作为 resume 目标：

```javascript
let latestLeaf = allMessages
  .filter((m) => leafUuids.has(m.uuid))
  .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0]; // 取最新的
let activeChain = walkUpFromLeaf(latestLeaf); // 向上回溯构建完整对话
```

**关键结论**：

- 树中**所有分支的叶子都是有效的**，不是只有一条"活跃链"
- Resume 默认选最新叶子，但 `resumeSessionAt` 可以指定回到任意节点
- `last-prompt` 不参与活跃链的确定，它仅记录最后一次 query 的用户输入文本
- 会话列表中每个 session 的 `leafUuid` 字段存储的是最新叶子的 uuid

### 3.1 线性链（最常见）

```
user → assistant → assistant(tool) → user(result) → assistant → ...
```

所有消息通过 `parentUuid` 形成单链。

### 3.2 Rewind 分叉

用户回退到历史节点，新消息的 `parentUuid` 指向更早的消息，形成树分叉。旧分支的消息**完整保留**在 JSONL 中不会删除。

```
A → B → C → D (旧分支，保留但不活跃)
         └→ E → F (新分支，parentUuid 指向 C)
```

**特征**：

- 某个节点有 >1 个子节点（children）
- rewind 前通常会插入 `file-history-snapshot` 条目（无 uuid）
- 同一节点**可被多次 rewind**，形成 N 叉树（观察到 4 个子节点的情况）
- CLI 通过从最新叶节点向上回溯 parentUuid 链来确定"活跃链"
- Rewind 后 AI 只能看到活跃链上的消息，旧分支对 AI 不可见

**Rewind 改变 AI 认知**：

```
user "记住42" → assistant "好的"
  ├→ user "记住99" → assistant "记住了42和99"   (旧分支)
  └→ user "记住了哪些？" → assistant "只有42"   (rewind 后，99 不在活跃链上)
```

**统计**（基于 285 个会话的全量分析）：

- **97% 的会话**包含至少一个 rewind 分叉
- 总计发现 2,586 个 rewind 分叉实例
- 最常见的 gap（分叉点与新消息之间跳过的消息数）为 2-3 条，即用户通常回退一轮对话
- 中位 gap = 2，平均 gap = 4.7
- 极端情况下 gap 可达 100+（回退到很早的消息）

### 3.3 Compact 分叉

`compact_boundary` 断开旧链，用摘要开始新链。每次 compact 前总有一个 `last-prompt` 标记。

```
旧链: A → B → C → D → E
                         ↑ logicalParentUuid（逻辑引用）
last-prompt              ← 轮次结束标记（无 uuid）
compact_boundary         ← uuid=NEW, parentUuid=空, logicalParentUuid→E
  └→ user [isCompactSummary=true, isVisibleInTranscriptOnly=true]
       "This session is being continued..."
       └→ assistant      ← 从摘要处恢复正常对话
```

**手动 /compact 触发时**（自动触发时无这些额外消息）：

```
compact_boundary
  └→ user [isCompactSummary=true]
       └→ user <local-command-caveat>
            └→ user <command-name>/compact</command-name>
                 └→ user <local-command-stdout>Compacted</local-command-stdout>
                      └→ progress (hook)
```

**关键点**：

- `parentUuid` 为空（`""` 或 `null`），物理断开链
- `logicalParentUuid` 保留逻辑来源引用，指向旧链最后一条消息
- **注意**：`logicalParentUuid` 可能是**孤儿引用** — 指向已被更早 compact 压缩掉的条目（该条目仍存在于文件中但逻辑上已不可达）
- 旧消息保留在文件中但 CLI 不再加载
- 压缩摘要标记 `isCompactSummary: true` + `isVisibleInTranscriptOnly: true`
- 摘要内容包含：主要请求、技术概念、文件变更、用户消息列表、待办事项等
- 多次 compact 将文件分成多个"段"（segment），每段由 compact_boundary 分隔

### 3.4 压缩式 Rewind (resumeSessionAt)

SDK 的 `resumeSessionAt` — 回退到指定消息点并自动触发 compact。与普通 compact 的区别在于 `logicalParentUuid` 不指向最后一条消息，而是指向**回退目标**。

```
Turn 1:
  [2] progress (uuid=A, 会话根节点)
    └→ [3] user "问题1"
         └→ ... 大量对话 ...
              └→ [73] assistant "总结1"

Turn 2:
  [77] progress parent→[73]
    └→ [78] user "继续"
         └→ ... 更多对话 ...
              └→ [127] assistant "总结2"

[128] last-prompt
[129] compact_boundary  parentUuid=空  logicalParentUuid→A (即 [2]!)
  └→ [130] user [CS] "This session is being continued..."
       └→ [131] progress (hook)
```

**与普通 compact 的关键区别**：

| 特征                      | 普通 compact           | 压缩式 rewind                            |
| ------------------------- | ---------------------- | ---------------------------------------- |
| `logicalParentUuid`       | 指向最后一条消息       | 指向回退目标（可以是会话中任意早期节点） |
| 摘要范围                  | 压缩整个会话历史       | 只摘要回退目标之后的内容                 |
| `compactMetadata.trigger` | `"manual"` 或 `"auto"` | `"manual"`                               |

**实际案例**（93c63439）：

- 会话有 2 个轮次，132 条消息
- 压缩式 rewind 的 `logicalParentUuid` 指向 `[2]`（会话最初的 progress 根节点）
- 等于回退到了会话的最开始，然后 compact 摘要了全部 74 条带 uuid 的消息
- `compactMetadata`: `{trigger: 'manual', preTokens: 65182, messagesSummarized: 74}`
- 注意版本号变化：原始会话 v2.1.72 → compact 后 v2.1.32（不同的 CLI 版本执行的 rewind）

### 3.5 中断后继续

用户中断正在生成的回复后发送新消息。新消息的 parentUuid 可能指向中断前的最后完整节点。

### 3.6 多轮次续接 (Multi-turn)

同一会话中多次用户交互（多次 `query()` 调用）。每个新轮次的第一条消息（通常是 `progress`）的 `parentUuid` 指向上一轮次的最后一条 assistant 消息，形成续接。

```
Turn 1:
  [0-1]  queue-operation (enqueue, dequeue)
  [2]    progress (根节点，或指向上轮末尾)
  [3]    user "用户输入"
  [4-N]  assistant/user 交互链
  [N+1]  last-prompt

Turn 2:
  [N+2]  queue-operation (enqueue)
  [N+3]  queue-operation (dequeue)
  [N+4]  progress parent→上轮最后的 assistant
  [N+5]  user "新的用户输入"
  ...
  [M]    last-prompt
```

当新轮次从上一轮的某个中间节点（而非末尾）续接时，也会形成分叉。

### 3.7 Progress 链

新轮次开始时，`SessionStart` 等 hook 会产生一系列 `progress` 条目，形成一条进度链。这些进度条目通过 `parentUuid` 串联，最终连接到新的 user 消息。

在某些场景下（如后台任务完成通知），progress 链可能非常长（100+ 条），直到 `<task-notification>` 消息到达。

### 3.8 自动继续 (Auto-continue)

当 assistant 达到输出上限（output limit）时，CLI 自动注入续接提示。形成固定模式：

```
assistant [达到输出上限的回复]
  └→ last-prompt
       queue-operation (enqueue)
       queue-operation (dequeue)
       user [isMeta=true] "Continue from where you left off."
         └→ assistant "No response requested."
              └→ progress (SessionStart hook)
                   └→ user [真正的新用户输入或继续执行]
```

**特征**：

- `"Continue from where you left off."` 消息标记 `isMeta: true`
- assistant 回复 `"No response requested."` 表示无需额外用户输入
- 此模式会在 user 输入节点创建分叉（旧的 assistant 回复 + 新的 auto-continue 消息）
- 单个会话中可出现多次（观察到 7 次/会话）

### 3.9 后台任务延迟回连

后台工具（`run_in_background`）完成时产生的 `<task-notification>` 可能在主对话已远远推进后才到达。通知的 progress 链从原始 user 消息处分叉，形成长距离分叉：

```
user [发起后台任务的消息] (L100)
├→ assistant [继续主对话] (L101)
│    └→ ... 主对话继续推进 ...
└→ progress (L293)          ← gap=193，后台任务完成时的进度链
     └→ progress ...
          └→ user <task-notification>
               └→ assistant [处理后台任务结果]
```

**特征**：gap 值非常大（几十到几百），progress 从远处连回。

### 3.10 任务通知爆发 (Task Notification Burst)

当多个后台任务陆续完成时，会产生快速连续的 task-notification → assistant 对：

```
user <task-notification task-1>
  └→ assistant [处理/忽略]
       └→ user <task-notification task-2>
            └→ assistant [处理/忽略]
                 └→ ...（重复 N 次）
```

这些通知线性串联，每对通知-回复链接到前一对。

## 4. 系统注入的用户消息

除了真实用户输入外，CLI 还会向 JSONL 注入以下类型的 user 消息：

### 4.1 `<task-notification>` — 后台任务完成通知

当后台工具（如 `Bash` 的 `run_in_background`）完成时，系统注入通知：

```jsonc
{
  "type": "user",
  "message": {
    "role": "user",
    "content": "<task-notification> <task-id>bwte8jtab</task-id> <tool-use-id>toolu_vrtx_...</tool-use-id> ...",
  },
}
```

### 4.2 Compact 摘要

压缩后注入的 AI 生成摘要（见 3.3）。标记 `isCompactSummary: true`。

### 4.3 Skill 元数据

Skill 加载后注入的上下文信息。标记 `isMeta: true`：

```
"Base directory for this skill: /Users/..."
```

**Skill 调用完整模式**：

```
assistant [tool_use: Skill]       ← 发起 Skill 调用
  └→ user [tool_result]           ← Skill 执行结果
       └→ user [isMeta=true]      ← "Base directory for this skill: ..."
            └→ assistant [继续使用 skill 上下文]
```

注意：Skill tool_result 之后会紧跟一个 `isMeta: true` 的 user 消息注入 skill 上下文，导致**两个连续的 user 消息**。

### 4.4 `<local-command-caveat>`

本地命令执行前的警告标记，告诉 AI 不要回应后续的命令输出消息。

## 5. Subagent / Sidechain

子 agent 的完整对话**不存储在主 JSONL 中**，而是在独立文件中。

### 主 JSONL 中的痕迹

| 条目                               | 类型     | 说明                                       |
| ---------------------------------- | -------- | ------------------------------------------ |
| `assistant` with `tool_use: Agent` | 工具调用 | 发起子 agent，包含 prompt 和 subagent_type |
| `progress` with `parentToolUseID`  | 进度心跳 | 子 agent 执行过程中的实时进度              |
| `user` with `tool_result`          | 工具结果 | 子 agent 的最终返回结果（摘要）            |

### 子 Agent JSONL (`subagents/agent-<id>.jsonl`)

独立的完整对话，所有消息标记 `isSidechain: true`，共享主会话的 `sessionId`。

```jsonc
// entry 0
{ "type": "user", "isSidechain": true, "content": "父 agent 的任务 prompt" }
// entry 1
{ "type": "assistant", "isSidechain": true, "content": [...] }
// ...
```

## 6. 非消息链条目类型（无 uuid）

以下条目类型不参与消息链（无 uuid/parentUuid），仅作为元数据：

| 类型                    | 说明                            |
| ----------------------- | ------------------------------- |
| `queue-operation`       | 轮次边界标记（enqueue/dequeue） |
| `last-prompt`           | 轮次结束标记                    |
| `result`                | Token 使用统计                  |
| `file-history-snapshot` | Rewind 时的文件状态快照         |

## 7. 系统消息前缀（UI 需过滤）

以下前缀的用户消息是系统内部标记，不应在 UI 中渲染：

```
<command-name>
<command-message>
<command-args>
<local-command-stdout>
<local-command-caveat>
<system-reminder>
<task-notification>
Caveat:
This session is being continued from a previous
[Request interrupted
Base directory for this skill:
ARGUMENTS:
Continue from where you left off.
```

## 8. 已分析的会话

### af85bf61 (322 条, 7MB)

- **结构**：完全线性，0 个分叉
- **特征**：AI Master 子会话（根节点 progress 带 parentToolUseID），1 个 subagent
- **轮次**：1 轮
- **无 compact/rewind**

### e7cf6654 (1040 条, 14MB)

- **结构**：7 个分叉点，无 compact
- **特征**：AI Master 子会话，1 个 subagent，6 个轮次
- **分叉来源**：
  - 5 个来自**并行工具调用**（2-3 个工具同时发出）
  - 1 个来自**多轮次续接**（Turn 2 从 Turn 1 的中间节点续接）
  - 1 个来自长 progress 链后的 task-notification
- **轮次结构**：

  | 轮次   | 条目范围 | 用户输入                                   |
  | ------ | -------- | ------------------------------------------ |
  | Turn 1 | 3-336    | [AI Master] Execute remaining tasks        |
  | Turn 2 | 458-616  | 长 progress 链 (157条) + task-notification |
  | Turn 3 | 622-858  | [AI Master] React key 重复 bug 修复        |
  | Turn 4 | 862-900  | [AI Master] CommandMenu 鼠标交互 bug       |
  | Turn 5 | 904-930  | Frequently Used 空白 bug                   |
  | Turn 6 | 934-1038 | /model sonnet 命令 bug                     |

- **新发现的模式**：并行工具调用的树分叉、多轮次 progress 链、task-notification 系统注入

### 180fc2b9 (62 条, 多次用户 rewind)

- **结构**：4 个分叉点，纯 rewind 测试会话
- **特征**：用户反复 rewind 到不同历史节点测试 AI 认知
- **分叉详情**：
  - `[3] user "你好"` → 2 子节点：正常续接 + rewind 回最开头
  - `[8] progress` → 2 子节点：正常续接 + rewind 跳过一轮
  - `[12] assistant` → 3 子节点：正常续接 + 2 次 rewind 到同一点
  - `[33] user` → **4 子节点**：正常回复 + 3 次 rewind 都发 "test"
- **新发现**：
  - 同一节点可被多次 rewind，形成 N 叉树
  - rewind 前出现 `file-history-snapshot` 条目（新发现的类型）
  - 4 个子节点 = 用户从同一位置出发了 4 次

### a850afd7 (17 条, rewind 改变 AI 认知)

- **结构**：1 个分叉点
- **特征**：验证 rewind 对 AI 认知的影响
- **关键发现**：
  - 先让 AI 记住 42 和 99（两个分支）
  - rewind 回记住 42 的回复处，跳过 99
  - 问 "记住了哪些？" → AI 只回答 42（99 不在活跃链上）
  - **证明 rewind 后 AI 只能看到活跃链上的消息**

### d7f4abc2 (23 条, rewind 计数验证)

- **结构**：1 个分叉点
- **特征**：验证 rewind 对消息计数的影响
- **关键发现**：
  - 正常发了 3 条 → AI 回答 3
  - rewind 回第 1 条回复处 → AI 回答 2（只有 2 条在活跃链上）

### d16441b9 (46 条, rewind + compact)

- **结构**：2 个分叉点 + 1 个 compact
- **特征**：rewind 后执行 /compact
- **compact 序列**：`compact_boundary` → `user[CS VT]` → `user[M] <local-command-caveat>` → `user <command-name>` → `user <local-command-stdout>` → `progress`

### 93c63439 (132 条, 压缩式 rewind)

- **结构**：23 个分叉点（全部来自并行工具调用） + 1 个压缩式 rewind
- **特征**：2 个轮次，大量并行 Bash 工具调用（K8s 排障场景）
- **压缩式 rewind 关键发现**：
  - `compact_boundary` 的 `logicalParentUuid` 指向 `[2]`（会话最初的 progress 根节点）
  - 等于回退到会话最开始后执行 compact
  - 摘要了全部 74 条带 uuid 的消息（`messagesSummarized: 74`）
  - 与普通 compact 的唯一区别：`logicalParentUuid` 不指向最后一条消息
  - CLI 版本从 v2.1.72 变为 v2.1.32（不同 CLI 版本执行的操作）
  - `last-prompt` 记录的是 Turn 2 的提示词，而非 Turn 1
- **新发现**：压缩式 rewind 的完整结构确认

### b6c87e22 (1786 条, 4 次 compact)

- **结构**：5 个段（由 4 个 compact_boundary 分隔），10 个分叉点
- **特征**：直接用户会话，7 次自动续接（output limit），20 个轮次
- **Compact 结构**：
  - 4 个 `compact_boundary`，每个前面都有 `last-prompt`
  - 第 2 个 boundary 的 `logicalParentUuid` 为孤儿引用（指向被更早 compact 压缩掉的条目）
  - 其他 3 个 boundary 的 `logicalParentUuid` 正常指向文件中存在的条目
- **段大小**：350, 275, 202, 392, 563 条（越往后越大，compact 触发频率降低）
- **分叉来源**：
  - 6 个来自**并行工具调用**
  - 1 个来自**后台任务延迟回连**（gap=193）
  - 2 个来自**自动续接**（output limit）
  - 1 个来自并行 Bash 工具的竞态条件
- **新发现的模式**：
  - compact_boundary 的完整序列（last-prompt → boundary → compact summary → resume）
  - `logicalParentUuid` 孤儿引用
  - "Continue from where you left off" 自动续接模式
  - Skill 调用产生两个连续 user 消息
  - Task notification 爆发处理

### 全量统计（285 个会话）

- **97% 的会话**包含 rewind 分叉（276/285）
- 总计 **2,586** 个 rewind 分叉实例
- **分叉类型分布**：Rewind 2,586 / Progress 分叉 35 / Assistant 多子 19 / 其他 5
- **Gap 分布**（分叉点到新消息的距离）：
  - 0-1: 297 (11.5%) — 立即 rewind
  - 2-3: 422 (16.3%) — 最常见，回退一轮
  - 4-5: 90 / 6-10: 64 / 11-50: 45 / 51-200: 17

---

## 9. 分叉类型判定规则

在解析 JSONL 时，当发现一个节点有 >1 个子节点时，可通过以下规则判定分叉类型：

| 条件                                                                                     | 类型                            |
| ---------------------------------------------------------------------------------------- | ------------------------------- |
| 父节点是 assistant tool_use，一个子是 assistant（下一个工具），一个子是 user tool_result | **并行工具调用**                |
| 一个子是 `compact_boundary` 类型                                                         | **Compact 分叉**                |
| 一个子是 `compact_boundary` 且其 `logicalParentUuid` ≠ 文件最后一条消息                  | **压缩式 Rewind**               |
| 一个子是 `progress` 且 gap 很大                                                          | **后台任务延迟回连**            |
| 一个子是 `progress` 且是新轮次的 SessionStart                                            | **多轮次续接**                  |
| 一个子是 user `isMeta: true` "Continue from where you left off."                         | **自动续接**                    |
| 一个子是新的 user 消息（非 tool_result、非 meta）                                        | **Rewind 分叉**（用户主动回退） |

---

_持续更新中..._
