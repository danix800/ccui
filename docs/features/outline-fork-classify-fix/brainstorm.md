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

| #   | Question                                                                                     | Status   | Decision  |
| --- | -------------------------------------------------------------------------------------------- | -------- | --------- |
| Q1  | attachment 归类: 新增 `hook_attachment` ForkType, 还是复用 `multi_turn`?                     | [讨论中] | <pending> |
| Q2  | classifyFork 的默认兜底 (无法分类的 sibling) 应该是 `rewind` 还是新的保守类型如 `unknown`?   | [讨论中] | <pending> |
| Q3  | `claude-sessions.ts:1498 classifyRawFork` (raw JSONL 视图) 是否同修? 还是仅修树 builder?     | [讨论中] | <pending> |
| Q4  | progress 分支的 `hasUserChild` 判定, 排除 tool_result 的策略: 只看 content 结构 vs 组合条件? | [讨论中] | <pending> |

## Decision Log

<!-- 每题决完后在此追加: Q# — 决定 + 理由 + commit sha -->
