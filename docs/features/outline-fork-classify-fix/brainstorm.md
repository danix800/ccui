---
kind: brainstorm
status: decided
owner: 怀变
created: 2026-08-06
updated: 2026-08-06
supersedes: []
superseded_by: []
relates_to:
  - server/projects/outline-tree-builder.ts
  - server/projects/claude-sessions.ts
  - shared/models/api/messages.ts
---

# outline-fork-classify-fix — 修复 hook attachment / tool_result 被误判为 rewind fork

## Motivation

CCUI 会话 outline 视图出现视觉上多达 20+ 层的深嵌套 rewind fork(每层带 orange `fork` 徽章), 用户误以为存在多条并行分支。实测 JSONL(样本: `b0925ade-ad2d-4410-b29e-80d6905f0543.jsonl`) 214 个 fork 点中 0 个真 rewind, 184 个是 `attachment + user(tool_result)` 组合。

根因两处 (`server/projects/outline-tree-builder.ts:176-227` `classifyFork`):

1. **attachment 兜底成 rewind**: Claude CLI 把 SessionStart hook / hook_additional_context 落盘为 `type='attachment'`, 与真实消息共享 parentUuid 构成 sibling; classifyFork 无 attachment 分类, 兜底 `return 'rewind'` (line 227)。
2. **progress + tool_result 误判**: line 218-220 `hasUserChild = c.type==='user' && role==='user'`, tool_result 恰好匹配, 使正常工具调用 progress 分支被判 rewind。

`INTERNAL_FORK_TYPES` (line 398) 中的类型会被前端 `OutlineTreeNode.tsx:157-175` flatten, 不产生嵌套 depth; 而 `rewind` 会走 branch container 每次 depth+2 → 视觉上的深嵌套假分叉。

## 接力指南 (给未来的 planner / generator)

- brainstorm 止于 **范围/边界/类型枚举决定/兜底策略**, 不写实现细节 (细节归 spec / plan)
- 每题一 commit; 状态枚举 [讨论中]/[已决]/[推迟到 X]/[作废]; 决定 + 理由同时写
- 决定后回填 `Decision Log`, 引用 commit sha
- 相关 fixture 锚点: `b0925ade-ad2d-4410-b29e-80d6905f0543.jsonl`, fork 父 uuid `ffc78fe9-7ef2-42b9-9849-4c40186f5c57`
- 双入口: `outline-tree-builder.ts` (树视图) + `claude-sessions.ts:1498 classifyRawFork` (raw 视图) — 需分别评估

## Decision Matrix

| #   | Question                                                                                     | Status | Decision                                                          |
| --- | -------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| Q1  | attachment 归类: 新增 `hook_attachment` ForkType, 还是复用 `multi_turn`?                     | [已决] | 新增 `hook_attachment`                                            |
| Q2  | classifyFork 的默认兜底 (无法分类的 sibling) 应该是 `rewind` 还是新的保守类型如 `unknown`?   | [已决] | 新增 `unknown` 兜底 + INTERNAL_FORK; `rewind` 保留但降级          |
| Q3  | `claude-sessions.ts:1498 classifyRawFork` (raw JSONL 视图) 是否同修? 还是仅修树 builder?     | [已决] | 同修; 两分类器统一演进                                            |
| Q4  | progress 分支的 `hasUserChild` 判定, 排除 tool_result 的策略: 只看 content 结构 vs 组合条件? | [已决] | 抽 `isRealUserTextChild` module-private helper; 语义 "真用户输入" |

## Decision Log

### Q1 — 新增 `hook_attachment` ForkType (决定)

**方案对比**:

| 维度        | A) 新增 `hook_attachment`                                          | B) 复用 `multi_turn`                                     |
| ----------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| 语义精度    | 精确表达"CLI hook 通道落盘的 attachment 与真实消息形成的 sibling"  | multi_turn 原意是 token 预算续接; 加 attachment 稀释语义 |
| Schema 成本 | ForkTypeSchema enum + 前端 INTERNAL_FORK_TYPES + 徽章色 各改一处   | 零 schema 变更                                           |
| 未来扩展    | 后续 SessionStart/UserPromptSubmit/PreCompact 等 hook 类型都能落此 | 混入后, 想拆细类型时需要回溯迁移                         |
| Telemetry   | 可独立统计"会话中 hook 插入次数"                                   | 混在 multi_turn 里不可分辨                               |
| 前端行为    | 加入 INTERNAL_FORK_TYPES 即 flatten, 无嵌套                        | 已在 INTERNAL_FORK_TYPES, 天然 flatten                   |

**决定**: 采纳 A — 新增 `hook_attachment`。

**理由**:

1. attachment 是 CLI 明确独立的落盘现象 (`type='attachment'`, 挂 SessionStart/hook_additional_context), 语义与 token 预算续接完全不同; 复用会破坏 multi_turn 原意。
2. schema 变更影响面小: `ForkTypeSchema` 加 enum 值 + `INTERNAL_FORK_TYPES` 加成员 + 前端 `isParallel` 判定 + 徽章配色 (可暂复用 multi_turn 蓝色)。前后端同步部署无兼容负担。
3. 保留独立类型让未来 telemetry 能追踪 hook 触发频率(样本 184/214 已提示这是高频事件, 值得独立观察)。

**影响范围**:

- `shared/models/api/messages.ts` — ForkTypeSchema enum
- `server/projects/outline-tree-builder.ts` — classifyFork 判定 + INTERNAL_FORK_TYPES
- `server/projects/claude-sessions.ts` — classifyRawFork (Q3 待决)
- `src/features/chat/components/OutlineTree/OutlineTreeNode.tsx:157-160` — isParallel 判定新增分支
- 前端徽章配色 (待 spec 阶段挑一个)

**Commit**: c276d5b1

### Q2 — 新增 `unknown` 兜底; `rewind` 仅在有正向条件时使用 (决定)

**方案对比**:

| 维度        | A) 保留 `rewind` 兜底 (现状)       | B) 新增 `unknown` 兜底 + 保留 `rewind`       |
| ----------- | ---------------------------------- | -------------------------------------------- |
| 诚实度      | 未识别硬贴 rewind, 假分叉          | 未识别就是 unknown, 语义明确                 |
| 前端行为    | rewind 画嵌套 branch, 每层 depth+2 | unknown 加入 INTERNAL_FORK_TYPES → flatten   |
| 真 rewind   | 依赖兜底, 无正向识别               | 真 rewind 需要正向识别 (后续研究 sourceUuid) |
| Schema 成本 | 零                                 | ForkTypeSchema enum + INTERNAL_FORK_TYPES    |
| 未来鲁棒性  | 新 CLI 落盘类型持续吸入 rewind 桶  | 新类型落 unknown, 提示"该建新分类"           |

**决定**: 采纳 B — 新增 `unknown` 加入 INTERNAL_FORK_TYPES, `rewind` 保留 enum + 前端徽章逻辑, 但仅在正向条件命中时使用。本次 fix 不引入 rewind 正向识别 (超出范围), 所以 classifyFork 函数体内不再有 `return 'rewind'` 的兜底路径; 未来另立 spec 补真 rewind 检测。

**理由**:

1. 样本 0/214 真 rewind → 真 rewind 是稀有事件, 却被硬贴给所有未识别 sibling, 这是本 bug 的第二 root cause (第一是 attachment/tool_result 误分类)。
2. 本 fix 无法自证"什么算真 rewind"的正向条件 (需 UI 侧编辑消息的落盘特征调研), 诚实选择是标 unknown。
3. `rewind` enum 与前端徽章代码保留, 未来引入正向条件时无缝复用, 不用回滚 schema。
4. `unknown` 加入 INTERNAL_FORK_TYPES → 前端 flatten, 用户不见假嵌套; 底层数据 (每个 child 仍在 chain) 完整无损, 不漏消息。
5. 用户视角: 前端只在 UI 上少画一堆 orange 徽章; 会话结构本身没变。

**影响范围**:

- `shared/models/api/messages.ts` — ForkTypeSchema enum 加 `unknown`
- `server/projects/outline-tree-builder.ts` — classifyFork 兜底改成 `unknown`; INTERNAL_FORK_TYPES 加成员
- `server/projects/claude-sessions.ts` — classifyRawFork 同步 (Q3)
- 前端徽章配色: unknown 可用中性灰 (spec 阶段定)

**Commit**: be50eb4d

### Q3 — 同修 `classifyRawFork`, 两分类器统一演进 (决定)

**方案对比**:

| 维度         | A) 仅修 tree builder             | B) 同修 classifyRawFork              |
| ------------ | -------------------------------- | ------------------------------------ |
| 用户一致性   | tree 干净, raw 视图仍满屏假 fork | 两视图一致                           |
| 修改成本     | 1 个函数                         | 2 个函数 (逻辑差异极小)              |
| 测试成本     | 1 个 test 文件                   | 2 个 test 文件 (双入口 x 双 fixture) |
| 未来漂移风险 | 两分类器分岔演进                 | 逻辑统一, 一起演进                   |

**决定**: 采纳 B — 同修。

**理由**:

1. `RawEntryCard.tsx:154` 只在 `forkType === 'rewind'` 时画 orange fork 徽章; 不修 raw 侧 = raw 视图假 fork 依然存在, 与 tree 视图割裂。
2. `classifyRawFork` 结构与 tree 侧几乎同构 (progress→multi_turn, tool_result→parallel_tools, isMeta→auto_continue, 兜底 rewind), 改动集中在两处: (a) 加 attachment 判定, (b) 兜底 rewind→unknown。
3. tool_result 排除的必要性只在 tree 侧 progress 分支 (Q4 讨论) — raw 侧的 tool_result 已被 `parallel_tools` 提前吃掉, 不会走到 progress+tool_result 兜底路径, **raw 侧不需要 Q4 的修复**。这一差异需在 spec 阶段明确记录。
4. 两函数从头到尾对齐"新 fork type + 保守兜底"策略, 未来无论加 hook 类型还是加真 rewind 正向条件, 都可批量同步。

**影响范围**:

- `server/projects/claude-sessions.ts:1498-1522` — classifyRawFork 加 attachment 判定 + 改兜底
- `server/__tests__/regressions/` — 各自 fixture 分别覆盖两分类器
- raw 视图前端 (`RawEntryCard.tsx`) 徽章逻辑保持只 rewind 才画 — 无需变更

**Commit**: 0f5c54f7

### Q4 — 抽 `isRealUserTextChild` helper 表达"真用户输入"语义 (决定)

**问题**: progress 分支的 `hasUserChild` (line 219) 用 `c.type==='user' && c.message?.role==='user'` 判定, tool_result 恰好满足两条 (tool_result 的 `type='user'`, `message.role='user'`, content 是 array 含 tool_result 块) → 正常工具调用的 progress+tool_result 子被误判 rewind。

**方案对比**:

| 维度   | A) 内联加条件         | B) 抽 helper `isRealUserTextChild` | C) 判定"content 有非 tool_result 块" |
| ------ | --------------------- | ---------------------------------- | ------------------------------------ |
| 可读性 | 表达式长, 内联 5-6 行 | 语义明确, 一行调用                 | 内联但短                             |
| 可复用 | 单点                  | 多处可复用                         | 单点                                 |
| 抽象层 | 无                    | 一层 module-private                | 无                                   |

**决定**: 采纳 B — 抽 module-private helper `isRealUserTextChild(entry): boolean`, 不导出。

**判定语义** (spec 阶段落细):

- 基本条件: `entry.type === 'user'` && `entry.message?.role === 'user'`
- 内容条件 (至少满足一条视为真用户输入):
  - `content` 是 string
  - `content` 是 array **且至少有一个块不是 `tool_result` 类型**
- 反之 (content 是 array 且所有块都是 tool_result) → 判为工具结果通道, 非真用户输入

**理由**:

1. "真人类输入 vs 工具结果通道" 是 outline builder 内部的概念界, 抽出来后 progress 分支判定一行完成, 表达式更简短
2. 内联判断会在 `.some()` 里挤 5-6 行, 后续想改 (例: 未来增加 image 用户消息识别) 易漏改
3. YAGNI 边界: 仅 module-private, 不导出, 不做通用化; 只在需要时被 progress 分支 + 未来可能新增的判定处调用

**边界补充**:

- content 是 array 且**混合** tool_result + text: 视为真用户输入 (罕见, 但保守就是真人)
- content 缺失或非 array/string: 保守判为**非**真用户输入 (无法确认时不制造 rewind)

**Commit**: <pending>
