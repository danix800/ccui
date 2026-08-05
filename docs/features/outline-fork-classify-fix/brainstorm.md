---
kind: brainstorm
status: discussing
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

| #   | Question                                                                                     | Status   | Decision               |
| --- | -------------------------------------------------------------------------------------------- | -------- | ---------------------- |
| Q1  | attachment 归类: 新增 `hook_attachment` ForkType, 还是复用 `multi_turn`?                     | [已决]   | 新增 `hook_attachment` |
| Q2  | classifyFork 的默认兜底 (无法分类的 sibling) 应该是 `rewind` 还是新的保守类型如 `unknown`?   | [讨论中] | <pending>              |
| Q3  | `claude-sessions.ts:1498 classifyRawFork` (raw JSONL 视图) 是否同修? 还是仅修树 builder?     | [讨论中] | <pending>              |
| Q4  | progress 分支的 `hasUserChild` 判定, 排除 tool_result 的策略: 只看 content 结构 vs 组合条件? | [讨论中] | <pending>              |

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

**Commit**: <pending — will be filled after this commit>
