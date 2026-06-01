# PGE v2 Acceptance Meta-Issues

**feature_list_id:** fl-638c5f730313
**fl_name:** fl-acc-acceptance
**created_at:** 2026-06-01
**driver_session:** app-ecece784-e62f-4dea-b334-39292949ab43
**parent_planner_session:** app-0abdcaa1-f8ef-4372-bf66-af3f8e0926a2
**gen_worktree:** /Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test (feature/v2-acceptance-test)
**driver_worktree:** /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade (feature/pge-v2-upgrade)
**dev_server:** PID 30796, port 3001, commitSha 35ac2f4 (mildly stale, restart 禁止)

> 所有 PGE workflow 摩擦（卡点 / 不顺 / 错乱 / spec 与实际 schema 偏差）按发生时间追加在下面。零问题也明示。

## Meta-Issues

### MI-001 (2026-06-01) — fl_create features schema: `name` 是 required, plan/spec 用了 `id`

**Phase:** Phase 1 Task 1.1
**Severity:** P2（spec/plan drift；driver 1 次重试即修复）
**Detail:** plan 与 spec 写 `features: [{id, description}]`，实际 fl_create HTTP 400 报 `missing required "name" field`。help 文档显示真实 schema 是 `[{name, description?, acceptance_criteria?, brief?, scope_files?, assigned_session_id?}]`。
**Fix applied:** driver 把所有 features `id` rename 为 `name` 重试成功 → fl-638c5f730313。
**Follow-up:** spec/plan 模板应改用 `name` 字段；写过 plan 的人应该被告知此 drift。
