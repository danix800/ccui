---
kind: spec
status: active
owner: 怀变
created: 2026-08-06
updated: 2026-08-06
supersedes: []
superseded_by: []
relates_to:
  - docs/features/outline-fork-classify-fix/brainstorm.md
  - server/projects/outline-tree-builder.ts
  - server/projects/claude-sessions.ts
  - shared/models/api/messages.ts
---

# outline-fork-classify-fix — 修复 hook attachment / tool_result 被误判为 rewind fork

## Context

**问题**: CCUI 会话 outline 视图产生 20+ 层深嵌套 rewind fork (每层带 orange `fork` 徽章), 用户误以为存在多条并行分支。实测 JSONL (`b0925ade-ad2d-4410-b29e-80d6905f0543.jsonl`) 214 个 fork 点里 0 个真 rewind, 184 个是 `attachment + user(tool_result)` 组合。

**根因** (`server/projects/outline-tree-builder.ts:176-227` `classifyFork`, `server/projects/claude-sessions.ts:1498-1522` `classifyRawFork`):

1. **`attachment` 兜底成 `rewind`** — Claude CLI 把 `SessionStart` / `hook_additional_context` 落盘为 `type='attachment'`, parentUuid 挂真实消息 → 与同 parent 的真实消息形成 sibling; classifyFork 无 attachment 分类, 兜底 `return 'rewind'`.
2. **progress 分支 `hasUserChild` 判定误吃 tool_result** — tool_result 结构 (`type='user'`, `message.role='user'`, `content` array 含 `{type: 'tool_result', ...}`) 满足现有条件, 使正常工具调用的 progress+tool_result 子被误判 `rewind`.
3. **`rewind` 作为兜底** — `INTERNAL_FORK_TYPES` (前端 `branchOptions.ts:18`, 后端统计 `outline-tree-builder.ts:398`, `OutlineTreeNode.tsx:157-160`) 会 flatten, 但 `rewind` 走 branch container 每层 depth+2, 于是视觉上假分叉逐层嵌套。

**Brainstorm 决定** (4/4 已决):

- Q1: 新增 `hook_attachment` ForkType
- Q2: 新增 `unknown` 兜底; `rewind` 保留 enum + 前端徽章逻辑, 但仅在正向条件命中时使用
- Q3: 同修 `classifyRawFork` (两分类器统一演进)
- Q4: 抽 module-private `isRealUserTextChild` helper 表达"真用户输入"语义

## Specification

### 1. Schema — 新增 ForkType enum 成员

`shared/models/api/messages.ts:192` `ForkTypeSchema`:

**Before**:

```ts
export const ForkTypeSchema = z.enum([
  'rewind',
  'auto_continue',
  'parallel_tools',
  'multi_turn',
  'background_task',
  'compact',
]);
```

**After** (追加两成员, 位置可放末尾):

```ts
export const ForkTypeSchema = z.enum([
  'rewind',
  'auto_continue',
  'parallel_tools',
  'multi_turn',
  'background_task',
  'compact',
  'hook_attachment',
  'unknown',
]);
```

**Invariant**: 前后端所有 `INTERNAL_FORK_TYPES` 常量副本必须同步扩展, 否则前端会画嵌套 branch。见 §3。

### 2. classifyFork (outline-tree-builder.ts) — 完整判定顺序

判定顺序 (**从上到下第一个命中即返回**):

| #   | 条件                                                                                                 | 返回值            | 说明                                     |
| --- | ---------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------- |
| 1   | 任一 child 是 `system` + `subtype='compact_boundary'`                                                | `compact`         | 现状保持                                 |
| 2   | **任一 child 是 `attachment`** (`c.type === 'attachment'`)                                           | `hook_attachment` | **新增, 高优先级**                       |
| 3   | parent 是 assistant + tool_use, 且 children 中同时存在 assistant child + user child (含 tool_result) | `parallel_tools`  | 现状保持                                 |
| 4   | 任一 child 是 `user` 且 `content === 'Continue from where you left off.'`                            | `auto_continue`   | 现状保持                                 |
| 5   | 至少一个 child 是 `progress` **且** 存在 progress child 的 `globalIndex - parent.globalIndex > 50`   | `background_task` | 现状保持                                 |
| 6   | 至少一个 child 是 `progress` **且** 存在 child 满足 `isRealUserTextChild(child)`                     | `rewind`          | **修改**: 从 `hasUserChild` 换成 helper  |
| 7   | 至少一个 child 是 `progress` (以上都不满足)                                                          | `multi_turn`      | 现状保持                                 |
| 8   | 以上都不满足                                                                                         | `unknown`         | **修改**: 兜底从 `rewind` 改为 `unknown` |

`isRealUserTextChild(entry)` 定义:

```
返回 true 当且仅当:
  entry.type === 'user'
  AND entry.message?.role === 'user'
  AND (
    typeof entry.message.content === 'string'
    OR (Array.isArray(entry.message.content) 且至少一个 block.type !== 'tool_result')
  )
```

**边界规则**:

- content 为 array 且**全部**块都是 `tool_result` → 返回 false (纯工具结果通道, 非真用户输入)
- content 为 array 且**混合** tool_result + text/其他 → 返回 true (保守判为真用户输入)
- content 缺失 (`undefined` / `null`) 或类型异常 → 返回 false (无法确认时不制造 rewind)
- entry 无 `message` 字段 → 返回 false

**为什么 hook_attachment 优先级最高**: attachment 与 compact_boundary 一样属于 CLI 侧的结构性 sibling; 一旦发现就应该立即分类, 不需要再看其他 sibling 类型。多 attachment 混合真实消息的场景, 优先判为 hook_attachment 意味着"父节点下方有 hook 通道插入"这一事实优先呈现, 真实的用户/工具通道通过 flatten 依旧可见。

### 3. INTERNAL_FORK_TYPES — 三处同步扩展

三个硬编码副本, 必须同步加 `hook_attachment` + `unknown`:

**a. `server/projects/outline-tree-builder.ts:398`** (树 stats 统计):

**Before**:

```ts
const INTERNAL_FORK_TYPES = new Set(['parallel_tools', 'multi_turn', 'background_task']);
```

**After**:

```ts
const INTERNAL_FORK_TYPES = new Set([
  'parallel_tools',
  'multi_turn',
  'background_task',
  'hook_attachment',
  'unknown',
]);
```

**b. `src/features/chat/utils/branchOptions.ts:18`** (前端 branch flatten):

同上, 追加两成员。

**c. `src/features/chat/components/OutlineTree/OutlineTreeNode.tsx:157-160`** (isParallel 判定, 用于 chain flatten):

**Before**:

```ts
const isParallel =
  current.forkType === 'parallel_tools' ||
  current.forkType === 'multi_turn' ||
  current.forkType === 'background_task';
```

**After**:

```ts
const isParallel =
  current.forkType === 'parallel_tools' ||
  current.forkType === 'multi_turn' ||
  current.forkType === 'background_task' ||
  current.forkType === 'hook_attachment' ||
  current.forkType === 'unknown';
```

**Invariant**: 三处保持一致。未来任一处漂移 = 前端假分叉复发。建议在实现阶段考虑是否把该常量下沉为 shared 模块导出的常量, 但**本 fix 范围内不做该重构**, 只在三处显式同步 (YAGNI + 焦点纪律)。

### 4. classifyRawFork (claude-sessions.ts) — 同步修改

判定顺序:

| #   | 条件                                                   | 返回值            | 说明                                     |
| --- | ------------------------------------------------------ | ----------------- | ---------------------------------------- |
| 1   | **任一 child 是 `attachment`**                         | `hook_attachment` | **新增, 最高优先级**                     |
| 2   | 任一 child 是 `progress`                               | `multi_turn`      | 现状保持                                 |
| 3   | 任一 child.raw.message.content 数组含 `tool_result` 块 | `parallel_tools`  | 现状保持                                 |
| 4   | 任一 child.raw.isMeta === true                         | `auto_continue`   | 现状保持                                 |
| 5   | 以上都不满足                                           | `unknown`         | **修改**: 兜底从 `rewind` 改为 `unknown` |

**注意与 tree 侧的差异 (刻意为之)**:

- raw 侧无 `isRealUserTextChild` 引入 — 原因: raw 侧 progress 判定直接返回 `multi_turn`, 不像 tree 侧还要在 progress 下细分 rewind vs multi_turn; tool_result 已被 §3 更前的 `parallel_tools` 判定吃掉, 不会走到需要区分工具结果与真用户输入的路径。
- 保持两函数的判定顺序显式对齐, 便于未来同步加"真 rewind 正向条件"。

### 5. 前端徽章配色 (不阻断本 fix)

`hook_attachment` / `unknown` 是否需要专用徽章配色: **不阻断**。当前逻辑:

- `RawEntryCard.tsx:154` 只在 `forkType === 'rewind'` 时画 orange fork 徽章 → 加入 hook_attachment/unknown 后, raw 视图**不画**徽章 (因为它们不是 rewind, 也满足 INTERNAL_FORK_TYPES)。
- Tree 视图通过 INTERNAL_FORK_TYPES flatten → 不画嵌套 branch。

结论: 本 fix 不改前端徽章 UI。未来若要为 hook_attachment 显式画一个"hook" 徽章, 另立小 spec。

### 6. 边界与不变量

**保留不变**:

- `rewind` enum 值保留, 前端徽章/branchOptions 中 `rewind` 相关代码保留 — 未来引入真 rewind 正向条件时无缝复用。
- 底层 tree 结构 (每个 child 仍作为 branch/chain 节点存在) 保持不变。前端 flatten 只是不画嵌套 branch 容器, 数据无损。
- 现有 forkType 的判定行为 (compact / parallel_tools / auto_continue / background_task / multi_turn 各自条件) 一字不改。

**新引入的行为**:

- 任一 attachment child → `hook_attachment` (两个分类器都命中)
- 无法分类的 sibling → `unknown` (两个分类器都命中)
- tree 侧 progress+tool_result-only-child → `multi_turn` (原为 rewind)
- tree 侧 progress+真人 user 输入 → `rewind` (行为不变但改用 helper 判定)

**接受的用户可见变化**:

- 目标 session 的 outline 视图 fork 徽章数量大幅减少 (0/214 真 rewind 场景下应为 0)
- raw 视图同上
- 完整 tree 深度显著降低 (无嵌套 branch container)

### 7. 回归测试要求

**Fixture 数据锚点**: `~/.claude/projects/-Users-dingfei-Sources-Alibaba-inc/b0925ade-ad2d-4410-b29e-80d6905f0543.jsonl`, fork 父 uuid `ffc78fe9-7ef2-42b9-9849-4c40186f5c57` (children: attachment + user[tool_result])。

**测试路径** (强制 regressions 目录):

1. `server/__tests__/regressions/outline-tree-builder-attachment-misclassified-as-rewind.test.ts`
   - 覆盖 `classifyFork`: attachment + user(tool_result) 组合 → forkType === 'hook_attachment' (不是 'rewind')
   - 覆盖 `classifyRawFork`: 同 fixture → 相同断言 (使用 same-file 内联的两个 test case)
2. `server/__tests__/regressions/outline-tree-builder-tool-result-misclassified-as-rewind.test.ts`
   - 覆盖 `classifyFork` 中 progress + user(仅 tool_result content) 组合 → forkType === 'multi_turn' (不是 'rewind')
   - 覆盖 `classifyFork` 中 progress + 真人 user (content 是 string 或含 text 块) 组合 → forkType === 'rewind' (保留真 rewind 路径)

**每个测试文件都必须以红色状态先跑通** (确认它能失败), 再修 impl 让它绿。这是修复类工作的强纪律 (AGENT.md §5 "重现 → 定位 → 修复", 全局纪律 §4 目标驱动)。

**为什么不测 `unknown` 兜底**: `unknown` 是"其他一切"的兜底桶, 没有自然的正向 fixture (需要构造一个不满足任何已知条件的假 sibling), 且未来若新增分类, 该测试反而变累赘。改为在 classifyFork 单元测试里加一个"两个 assistant child 无 progress 无 tool_use" 的边缘 case 作为 unknown 断言即可 (可放同一个 regression 文件的第三个 test case, 也可省略 — 由 Generator 决定; 建议放 test case 2 里作为额外的一个 it())。

### 8. 验证清单

Generator 完成时必须证据齐全:

- `npm run check` 全绿 (typecheck + lint + format)
- 两个新增 regression 测试单独 `npm test -- <path>` 通过
- brainstorm.md status 保持 `decided`, spec.md status 应升级到 `accepted`
- plan.md 存在且 fl_update 已把所有 items 移出 `pending`

## Open Questions

- 是否把 `INTERNAL_FORK_TYPES` 常量下沉为 shared 模块单一源? — **推迟**, 见 §3 备注; 未来若第 4 处 INTERNAL_FORK_TYPES 出现再触发重构。
- 真 rewind 的正向识别条件 (sourceUuid? 用户 UI 编辑消息的落盘特征?) — **推迟**, 需 UI 侧调研, 另立 spec。
- `hook_attachment` 是否要有专用徽章 UI — **推迟**, 见 §5。
