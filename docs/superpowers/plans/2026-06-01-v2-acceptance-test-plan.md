# PGE v2 验收测试 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **特别说明**：本 plan 的"实现"是 driver 自己跑 PGE workflow，dispatch ~19 个 Generator/Evaluator session 完成 fl-acc-acceptance FL。本 plan 的步骤是 driver（子 Planner）应该执行的 MCP 调用与决策逻辑。Generator/Evaluator 各自只看到自己单 item 的 brief（在 Phase 2 模板里）。

**Goal:** 用 PGE workflow 自身（dogfood）完成 V2 升级（feature/pge-v2-upgrade 上 103 个 commits）的端到端验收：~19 个测试 items 走完，meta-issue 落地，6 张 UI 截图，给出 V2 通过/失败判定。

**Architecture:** 三方 worktree 隔离：

1. **driver worktree** = `feature/pge-v2-upgrade`（本工作目录）— 子 Planner 跑在这里，所有 MCP 调用（fl_create / new_generator / new_evaluator / sessions / fl_validate / dev_server_info / pge_summary / pge_analytics）都对 dev server 发起；测试 FL 与 session 全部落本 worktree 的 `server/database/auth.db`；spec/plan/meta-issues 文档 commit 进 feature/pge-v2-upgrade
2. **gen worktree** = `feature/v2-acceptance-test`（独立派生）— 所有需要写代码 / 跑 lint / safe_commit 的 Generator 其 project_path 强制指向这里；测试结束此 worktree 整个扔掉，分支永不合并
3. **同一 dev server** — 端口 3001，PID 30796（dev-server.json），不重启；commit 35ac2f4。所有 MCP 工具默认走它

**Tech Stack:** PGE harness MCP tools (`mcp__claude-code-ui__ccui_action`), Express+WebSocket dev server, sqlite3 (better-sqlite3), agent-browser skill (主 Planner 用), pytest/jest（仅 D1/D2/E4 写脚本时用）

---

## File Structure

driver 在 driver worktree 产出/写入的文件：

| 路径                                                        | 责任                                                     | 产出方     |
| ----------------------------------------------------------- | -------------------------------------------------------- | ---------- |
| `docs/superpowers/v2-acceptance-meta-issues.md`             | 所有 PGE workflow 摩擦（卡点/不顺/错乱）记录             | 子 Planner |
| `docs/superpowers/v2-acceptance-report.md`                  | 最终汇总：完成率、bug 列表、meta-issue 列表、V2 判定建议 | 主 Planner |
| `docs/superpowers/v2-acceptance-screenshots/{B1..B6}-*.png` | B1-B6 浮窗面板截图                                       | 主 Planner |
| `docs/superpowers/v2-acceptance-screenshots/README.md`      | 6 张截图的元素描述                                       | 主 Planner |

Generator 在 gen worktree 产出/写入的文件（detail 见 Phase 2 各 item brief）：

| 路径                                           | 用途                                                          | 产出 item     |
| ---------------------------------------------- | ------------------------------------------------------------- | ------------- |
| `acceptance/acc-A2/hello.txt`                  | safe_commit smoke 写一个文件                                  | A2            |
| `acceptance/acc-A6/t.txt`                      | micro-Generator 写的占位                                      | A6            |
| `acceptance/scripts/test-watchdog-timeout.mjs` | D1 mock 超时验证脚本                                          | D1            |
| `acceptance/scripts/test-stale-handoff.mjs`    | A8 mock stale handoff 验证脚本                                | A8            |
| `acceptance/scripts/test-compress-warn.mjs`    | D2 compression warning 注入逻辑 unit test                     | D2            |
| `acceptance/scripts/test-ws-broadcast.mjs`     | C4 WebSocket 广播捕获脚本                                     | C4            |
| `acceptance/scripts/test-db-migration.mjs`     | E4 老 db 启动迁移验证脚本                                     | E4            |
| `acceptance/fixtures/old-auth.db`              | E4 老 schema db fixture（手工导出）                           | E4            |
| `acceptance/eslint-probe/test_lint.ts`         | E1 dogfood lint 触发文件（lint 后立刻删）                     | E1            |
| `acceptance/reports/{item}/{tool}.json`        | 每个 Generator 把 MCP 工具 raw response 落盘，附在 completion | 全部 19 items |

整个 `acceptance/` 目录在 gen worktree 测试结束后整体丢弃（git branch -D）。

---

## Phase 0 — Pre-flight setup（主 Planner 执行）

### Task 0.1: 确认 dev server 健康 + 抢占性 worktree 已存在

**Files:**

- Read: `.claude-code-ui/dev-server.json`

- [ ] **Step 1: 读 dev-server.json 确认 PID 与 commit**

Run: `cat .claude-code-ui/dev-server.json`

Expected: JSON 含 `pid > 0`、`port=3001`、`worktree="pge-v2-upgrade"`、`commitSha=headCommit`（同步）。如 `commitSha != headCommit`，立即报告并 abort（dev server stale，重启需用户授权，违反纪律）。

- [ ] **Step 2: 健康探测**

Run: `curl -s http://localhost:3001/api/ping`

Expected: 200 或可识别响应。如不通，报告用户后 abort（不重启 dev server — CLAUDE.md 纪律 NEVER stop the dev server）。

- [ ] **Step 3: 不写 commit（只是探测）**

### Task 0.2: 创建 gen worktree

**Files:**

- 新建: `.worktrees/v2-acceptance-test/`（npm 脚本生成）

- [ ] **Step 1: 跑 npm script 创建 worktree（含 npm install）**

Run: `npm run worktree:create v2-acceptance-test`

Expected: stdout 末尾出现 `worktree created at .worktrees/v2-acceptance-test`，`npm install` 也走完。如失败，报告用户后 abort（不绕过）。

- [ ] **Step 2: 验证 worktree 落地**

Run: `ls -la .worktrees/v2-acceptance-test/.git && cd .worktrees/v2-acceptance-test && git branch --show-current`

Expected: 输出 `feature/v2-acceptance-test`（or 同 npm script 创建的分支名）

- [ ] **Step 3: gen worktree 注册到 ccui projects**

Call MCP:

```
ccui_action(action="add_proj", params={"project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test"})
```

Expected: 返回包含 `project_id` 与 `project_path` 的 JSON。如已存在，工具应返回 idempotent 成功，仍可继续。

- [ ] **Step 4: 创建 acceptance 目录 skeleton（在 gen worktree 里）**

Run:

```bash
cd .worktrees/v2-acceptance-test
mkdir -p acceptance/{reports,scripts,fixtures,eslint-probe,acc-A2,acc-A6}
echo "# v2 acceptance gen-side scratch space" > acceptance/README.md
git add acceptance/
git commit -m "chore(acceptance): scaffold gen-side scratch space"
cd ../..
```

Expected: gen worktree 多出 acceptance/ 目录与首次 commit。

### Task 0.3: 派子 Planner driver session（主 Planner 执行）

**Files:**

- 无（建 session 不写文件）

- [ ] **Step 1: 派子 Planner**

Call MCP:

```
ccui_action(action="new_session", params={
  "project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade",
  "model": "claude-opus-4-7",
  "permission_mode": "bypass_all",
  "parent_app_session_id": "<本 session 的 app-id>",
  "parent_project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade",
  "message": "你是 v2 acceptance 子 Planner。读 docs/superpowers/plans/2026-06-01-v2-acceptance-test-plan.md 从 Phase 1 开始执行；完成后写 docs/superpowers/v2-acceptance-meta-issues.md 给主 Planner 报告。所有 MCP 工具调用都用 ccui_action。绝不重启 dev server。绝不让 Generator commit 进 feature/pge-v2-upgrade。"
})
```

Expected: 返回子 Planner 的 `app_session_id`，记下来。

- [ ] **Step 2: 主 Planner 在此 hand-off**

主 Planner 主线不再前进 Phase 1+；改为定期 send_msg 子 Planner 拿进度（每 30min 一次足够），并准备在 Phase 4 接手 UI 截图。

---

## Phase 1 — fl-acc-acceptance FL 创建（子 Planner 执行）

### Task 1.1: fl_create 一次性创建 fl-acc-acceptance（含 19 items）

**Files:**

- 无（落 db）

- [ ] **Step 1: fl_create 调用**

Call MCP（一行 features 列表，driver 自己拼）：

```
ccui_action(action="fl_create", params={
  "name": "fl-acc-acceptance",
  "description": "PGE v2 端到端验收（feature/pge-v2-upgrade 103 commits dogfood）",
  "brief": "详见 docs/superpowers/specs/2026-06-01-v2-acceptance-test-design.md 和 docs/superpowers/plans/2026-06-01-v2-acceptance-test-plan.md",
  "spec_ref": "docs/superpowers/specs/2026-06-01-v2-acceptance-test-design.md",
  "project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade",
  "max_iterations": 3,
  "auto_dispatch_notify": false,
  "validation_criteria": [
    {"id": "vc-fl-completion", "description": "≥ 15/19 items completed"},
    {"id": "vc-no-p0-blocker", "description": "no P0 blocker requiring main Planner intervention"},
    {"id": "vc-meta-issues-doc", "description": "docs/superpowers/v2-acceptance-meta-issues.md exists with content"},
    {"id": "vc-ui-screenshots", "description": "6 screenshots in docs/superpowers/v2-acceptance-screenshots/"},
    {"id": "vc-no-pollution", "description": "no Generator code commits on feature/pge-v2-upgrade"},
    {"id": "vc-acc-worktree-clean", "description": "feature/v2-acceptance-test cleanly removable"}
  ],
  "features": [
    {"id": "acc-A1-fl-lifecycle", "description": "fl_create/get/stats/delete smoke"},
    {"id": "acc-A2-safe-commit", "description": "safe_commit smoke in gen worktree"},
    {"id": "acc-A3-fl-validate-builtin", "description": "vc-schema-drift / vc-spec-drift detectors"},
    {"id": "acc-A4-add-dep-field-write", "description": "add_dep on_resolve='auto_dispatch' field persistence"},
    {"id": "acc-A5-pge-summary-analytics", "description": "pge_summary + pge_analytics aggregation"},
    {"id": "acc-A6-dispatch-tools", "description": "new_generator/new_evaluator/new_validator + role injector"},
    {"id": "acc-A7-add-dep-auto-trigger", "description": "add_dep auto-dispatch real trigger end-to-end"},
    {"id": "acc-A8-watchdog-stale-handoff", "description": "stale handoff path (mocked)"},
    {"id": "acc-A9-list-reports-multi-key", "description": "list_reports + get_report multi-key fallback"},
    {"id": "acc-A10-brief-scope-estimate", "description": "dispatch_brief validation + scope_files + estimate_scope"},
    {"id": "acc-B-prep", "description": "data seeding for UI"},
    {"id": "acc-B-ui-screenshots", "description": "main Planner: 6 B1-B6 screenshots via agent-browser"},
    {"id": "acc-C1-new-session-create", "description": "session-orchestrator.createSession in-process"},
    {"id": "acc-C2-send-msg-active", "description": "session-orchestrator.sendMessage via pushableInput"},
    {"id": "acc-C3-harness-in-process", "description": "harness no loopback HTTP"},
    {"id": "acc-C4-ws-broadcast", "description": "session-created / claude-response WS frames"},
    {"id": "acc-D1-watchdog-mock", "description": "watchdog timeout path (mock 100ms)"},
    {"id": "acc-D2-context-compress-warn", "description": "compression warning injection (unit)"},
    {"id": "acc-E1-eslint-loopback-dogfood", "description": "ESLint guard blocks loopback fetch in server/harness/"},
    {"id": "acc-E2-dev-server-stale-detect", "description": "dev_server_info detects HEAD vs running commit drift"},
    {"id": "acc-E3-role-templates-check", "description": "initial_message contains pre-submit / calibration / discipline sections"},
    {"id": "acc-E4-db-migration-replay", "description": "old auth.db gets new columns/tables on init.sql replay"}
  ]
})
```

注：features 列表里实际有 22 个 entry — Group A 10 + B 2 + C 4 + D 2 + E 4 = 22。spec 写"~19"是因为 B-ui-screenshots 和 B-prep 是同 group，acc-B 算 1 个能力但占 2 个 items；driver 按 22 个独立 item 记账。vc-fl-completion 阈值改成 `≥ 18/22`（同样 ≥ 80%）。

- [ ] **Step 2: 验证 FL 落地**

Call MCP:

```
ccui_action(action="fl_get", params={"feature_list_id": "<上一步返回的 id>"})
```

Expected: 返回 22 个 features，每个 status="pending"，6 个 validation_criteria 写入。

- [ ] **Step 3: 记 feature_list_id 到 meta-issues 文档头部**

Write `docs/superpowers/v2-acceptance-meta-issues.md`:

```markdown
# PGE v2 Acceptance Meta-Issues

**feature_list_id:** <id>
**fl_name:** fl-acc-acceptance
**created_at:** 2026-06-01
**driver_session:** <子 Planner app-session-id>

> 所有 PGE workflow 摩擦（卡点/不顺/错乱）记录在下面。零问题也明示。

## Meta-Issues

（尚无）
```

Commit:

```bash
git add docs/superpowers/v2-acceptance-meta-issues.md
git commit -m "docs(acceptance): seed meta-issues log with FL id"
```

---

## Phase 2 — Per-item dispatch templates

> **核心约定**：本 phase 列出 22 个 item 各自的 Generator brief（`task` 字段）和 Evaluator brief（`task` 字段或仅 generator_session_id）。driver 不需要按顺序串行 dispatch — Phase 3 列出 batch 编排。本 phase 是"模板库"。

> **Generator brief 通用前缀**（每个 item 的 task 字符串都加这段）：
>
> ```
> 你是 v2 acceptance Generator。本任务只跑一个测试 item。
> 强制：
> - project_path = /Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test（gen worktree）
> - 任何代码写入与 safe_commit 都落 gen worktree
> - 任何 MCP 工具调用的 raw response（JSON）必须落 acceptance/reports/<item-id>/<tool-call-N>.json
> - 完成后用 report_gen 提交，payload.proof 列出所有写入文件 + MCP 响应文件相对路径
> - 不重启 dev server，不动 feature/pge-v2-upgrade 主线代码
> - 你只看到一个 item 的 brief；不要扩展范围
>
> 本 item：<item-id>
> 验证目标：<spec 中的"验证目标"列原文>
> 你要做的事：<下面 item-specific 段>
> 验收：<spec 中的"验收"列原文>
> ```

下面 22 个 item 只列 item-specific 段；driver dispatch 时拼上前缀。

### Task 2.1: acc-A1-fl-lifecycle（Generator brief 模板）

**Item-specific section:**

```
1. ccui_action fl_create 建一个临时 FL，name="fl-acc-A1-probe"，features=[{"id":"probe-1","description":"probe"}]，validation_criteria=[{"id":"vc-probe","description":"probe"}]，brief="A1 probe FL"
   → 把 response 落 acceptance/reports/acc-A1/01-fl_create.json
2. ccui_action fl_get(feature_list_id=<刚返回 id>)
   → 落 acceptance/reports/acc-A1/02-fl_get.json
3. ccui_action fl_stats(feature_list_id=<id>)
   → 落 acceptance/reports/acc-A1/03-fl_stats.json
4. ccui_action fl_update(feature_id="probe-1", status="completed", notes="A1 probe done")
   → 落 acceptance/reports/acc-A1/04-fl_update.json
5. ccui_action fl_delete(feature_list_id=<id>)
   → 落 acceptance/reports/acc-A1/05-fl_delete.json
6. ccui_action fl_get(feature_list_id=<id>) 再调一次确认 soft-delete
   → 落 acceptance/reports/acc-A1/06-fl_get-after-delete.json，文档里说明返回是 not_found 还是 deleted=true

git add acceptance/reports/acc-A1/ → safe_commit message "test(acceptance): A1 fl_create/get/stats/update/delete smoke"
```

**Evaluator brief（A1 用通用模板）：**

```
你是 v2 acceptance Evaluator。复核 acc-A1 Generator 的工作：
- 读 acceptance/reports/acc-A1/ 下 6 个 JSON
- 验证：fl_create 返回 feature_list_id；fl_get 返回 1 个 feature；fl_stats 返回正确 counts；fl_update 成功；fl_delete 成功；fl_get-after-delete 反映 soft-delete
- 验证 git log 含一条 "A1 fl_create" commit 落 feature/v2-acceptance-test
- approve（report_eval recommendation="approve"）或 require_fix（列出 missing/wrong key）
- 任何 PGE workflow 摩擦写到 docs/superpowers/v2-acceptance-meta-issues.md 末尾追加段
```

### Task 2.2: acc-A2-safe-commit

**Item-specific:**

```
1. 在 gen worktree 写文件 acceptance/acc-A2/hello.txt 内容 "hello from acc-A2"
2. ccui_action safe_commit(caller_session_id=<你的 session>, files=["acceptance/acc-A2/hello.txt"], message="test(acceptance): A2 hello", project_path="<gen worktree>")
   → 落 acceptance/reports/acc-A2/01-safe_commit.json
3. 跑 `git log -1 --stat acceptance/acc-A2/hello.txt`，stdout 写到 acceptance/reports/acc-A2/02-git_log.txt
4. completion proof 列：hello.txt 路径、01-safe_commit.json、02-git_log.txt
```

**Evaluator:** 验证 hello.txt 在 gen worktree 落地、safe_commit 返回 commit_sha、02-git_log.txt 含同 sha。

### Task 2.3: acc-A3-fl-validate-builtin

**Item-specific:**

```
1. ccui_action fl_create name="fl-acc-A3-probe"，scope_files=["docs/superpowers/specs/2026-06-01-v2-acceptance-test-design.md"]，validation_criteria=[
     {"id":"vc-schema-drift","description":"detect schema drift"},
     {"id":"vc-spec-drift","description":"detect spec drift"}
   ]
   → 落 acceptance/reports/acc-A3/01-fl_create.json
2. ccui_action fl_validate(feature_list_id=<id>)
   → 落 acceptance/reports/acc-A3/02-fl_validate.json
3. fl_delete 清理
   → 落 acceptance/reports/acc-A3/03-fl_delete.json
4. completion 报告里把 02-fl_validate.json 的 per-criterion result 字段贴一遍（schema_drift pass/fail/skipped、spec_drift pass/fail/skipped、reason 各）
```

**Evaluator:** 验证 02 里两个 detector 都执行了（有 result 字段，不是 timeout/exception），不要求两个都 pass，只要求都跑了。

### Task 2.4: acc-A4-add-dep-field-write

**Item-specific:**

```
1. ccui_action fl_create name="fl-acc-A4-up"，features=[{"id":"up-1","description":"upstream"}] → 记 id 为 UP
   → acceptance/reports/acc-A4/01-fl_create-up.json
2. ccui_action fl_create name="fl-acc-A4-down"，features=[{"id":"down-1","description":"downstream"}] → 记 id 为 DOWN
   → acceptance/reports/acc-A4/02-fl_create-down.json
3. ccui_action add_dep(source_type="feature_list", source_id=DOWN, depends_on_type="feature_list", depends_on_id=UP, on_resolve="auto_dispatch")
   → acceptance/reports/acc-A4/03-add_dep.json
4. ccui_action get_deps(source_type="feature_list", source_id=DOWN)
   → acceptance/reports/acc-A4/04-get_deps.json
5. 验证 04 中含 on_resolve="auto_dispatch" 字段
6. fl_delete 两个 FL
   → 05-delete-up.json / 06-delete-down.json
```

**Evaluator:** 验证 04 raw response 中显式含 `on_resolve: "auto_dispatch"` 字段（不只是 depends_on_id）。

### Task 2.5: acc-A5-pge-summary-analytics（依赖 A1 完成）

**Item-specific:**

```
前置：A1 必须先 completed（driver 在 batch 2 才派 A5）

1. driver 告诉你 A1 用过的 FL 已删了；先自己跑一遍 A1 同款 lifecycle，留 1 个完成的 FL（不要删）：
   - fl_create name="fl-acc-A5-fixture"，features=[{"id":"f-1","description":"f"}]，validation_criteria=[{"id":"vc-1","description":"v"}]
   - fl_update f-1 status="completed"
2. ccui_action pge_summary(feature_list_id=<A5-fixture id>)
   → acceptance/reports/acc-A5/01-pge_summary.json
3. ccui_action pge_analytics(filter="fl-acc-*")（如工具不支持 filter，传 project_path=driver worktree path 限定）
   → acceptance/reports/acc-A5/02-pge_analytics.json
4. 跑完留 fl-acc-A5-fixture 不删（其他 A6+ 也可能复用）
5. completion 报告引用 01/02 的 key 字段：duration、iteration_count、outcome（summary）；total_fls、completion_rate（analytics）
```

**Evaluator:** 01 含 duration/iteration_count/outcome；02 含 fl 计数与 completion_rate；两个调用都不是 error。

### Task 2.6: acc-A6-dispatch-tools

**Item-specific:**

```
1. ccui_action fl_create name="fl-acc-A6-micro"，features=[{"id":"micro-1","description":"micro task"}]
2. ccui_action new_generator(feature_list_id=<id>, assigned_items=["micro-1"], task="在 gen worktree 写 acceptance/acc-A6/t.txt 内容 'micro' 然后用 safe_commit 提交，完成后用 report_gen 报告，proof 列文件路径", project_path="/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test", model="claude-opus-4-7", permission_mode="bypass_all")
   → acceptance/reports/acc-A6/01-new_generator.json （记 returned app_session_id = MICRO_GEN）
3. 轮询 ccui_action session_msgs(app_session_id=MICRO_GEN, limit=1, direction="desc")，直到看到 report_gen 类消息或 session ended（最多等 5 分钟；超时则记 meta-issue 但不算 A6 失败 — A6 验证 dispatch 工具能调通即可）
4. ccui_action session_msgs(app_session_id=MICRO_GEN, limit=1, direction="asc")
   → acceptance/reports/acc-A6/02-micro-initial-message.json （这就是 role injector 注入后的 initial message）
5. ccui_action new_evaluator(feature_list_id=<id>, generator_session_id=MICRO_GEN, project_path="/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test")
   → acceptance/reports/acc-A6/03-new_evaluator.json （记 EVAL_SESSION）
6. session_msgs(app_session_id=EVAL_SESSION, limit=1, direction="asc")
   → acceptance/reports/acc-A6/04-eval-initial-message.json
7. ccui_action new_validator(feature_list_id=<id>, project_path="/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test", task="只做占位，不真跑")
   → acceptance/reports/acc-A6/05-new_validator.json （记 VAL_SESSION）。如该工具 schema 必填 generator/evaluator 别的字段，传 null 或最小集
8. session_msgs(app_session_id=VAL_SESSION, limit=1, direction="asc")
   → acceptance/reports/acc-A6/06-val-initial-message.json
9. ccui_action abort(app_session_id=MICRO_GEN)（如还活着）；abort EVAL_SESSION；abort VAL_SESSION（清理）
10. completion 报告里贴 02/04/06 三个 initial_message 的前 200 字符
```

**Evaluator:** 验证 3 个 dispatch 返回都有 `app_session_id`；3 个 initial_message 都非空。注意：A6 不验内容，只验"调通+消息体存在"；内容由 E3 验。

### Task 2.7: acc-A7-add-dep-auto-trigger（依赖 A6）

**Item-specific:**

```
1. fl_create name="fl-acc-A7-up"，features=[{"id":"up-1","description":"up"}]
2. fl_create name="fl-acc-A7-down"，features=[{"id":"down-1","description":"down"}]，brief="一旦 upstream 触发就 echo done 到 acceptance/acc-A7/down.txt 然后 safe_commit"
3. add_dep(DOWN depends_on UP, on_resolve="auto_dispatch")
4. 记录当前 active_sessions 快照 → acceptance/reports/acc-A7/01-sessions-before.json
5. fl_update(feature_id="up-1", status="completed", caller_session_id=<你的 session>)
   → acceptance/reports/acc-A7/02-fl_update-up.json
6. 等待 0/5/10/20/30 秒各取一次 active_sessions:
   ccui_action active_sessions() → acceptance/reports/acc-A7/03-sessions-T{0,5,10,20,30}.json
7. 查 sessions(project_path=gen worktree) 看是否多出一个 generator session 关联 DOWN
   → acceptance/reports/acc-A7/04-sessions-down.json
8. 若 30s 内未起 Generator：item 状态记 fail；写 meta-issue（不算 P0 — auto-dispatch 可能为可选功能；driver 据此判 require_fix）
9. 若起了 Generator：abort 之，写 done
10. fl_delete 两个 FL
```

**Evaluator:** 03/04 中必须出现一个 generator role + project_path 指向 gen worktree 的新 session（time > 02 的 fl_update 时间）。否则 require_fix。

### Task 2.8: acc-A8-watchdog-stale-handoff

**Item-specific:**

```
1. 在 gen worktree 写 acceptance/scripts/test-stale-handoff.mjs（ESM），内容：
   - 用 dynamic import 从 driver worktree 引 server/harness/watchdog.ts（因为 watchdog 类在 driver 上跑 — 但 Generator 在 gen worktree 上下文，需先 cd 到 driver 跑或用 absolute import）
   - 注：driver 与 gen 是两个 git worktree 但是同一个仓库；node 可直接用 absolute path 引 driver 下的 .ts（前提 ts-node/tsx 装了）
   - 实际写法：脚本顶部 import { HarnessWatchdog } from '/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade/server/harness/watchdog.ts'
   - 构造 watchdog 实例，配置 { staleHandoffMs: 100, intervalMs: 50, generatorTimeoutMs: 60_000_000 (大数避免误中), evaluatorTimeoutMs: 60_000_000 }
   - 用 mock sendMessage（spy 记录调用）
   - mock 一个"已 complete 但无 evaluator"的 generator session 注入 watchdog（看 watchdog 怎么读 session — 可能需 mock db query；阅读 watchdog.ts 决定 mock 点）
   - 调 watchdog.check()
   - 断言 spy 至少被调用 1 次且 message 含 "stale" 或 "handoff"
   - console.log JSON.stringify({passed: true|false, calls: spy.calls})
2. 跑 `npx tsx acceptance/scripts/test-stale-handoff.mjs > acceptance/reports/acc-A8/01-run.log 2>&1`
3. completion 报告贴 01-run.log 内容
4. 脚本 commit 在 gen worktree，永不影响 driver 主线

如读 watchdog.ts 发现 stale handoff 路径不是上面假设的形态（比如不叫 staleHandoffMs，或者 check() 内部直接查 db）：
- 不强行编 mock；改为读源码，写脚本"调用序"模拟：手工把"应触发 stale handoff 的状态"按真实代码路径调一遍
- 实在卡住：item fail + 写 meta-issue 描述代码与 spec 偏差，等主 Planner 看
```

**Evaluator:** 01-run.log 必须出现 `passed: true` 或等价证据；若 fail，evaluator 看 meta-issue 决定 require_fix 还是 escalate。

### Task 2.9: acc-A9-list-reports-multi-key（依赖 A1）

**Item-specific:**

```
前置：用 A5 留下的 fl-acc-A5-fixture 或先自己新建一个并完成 1 个 Generator 把 report 写进去（最简：fl_create + new_generator 跑个 trivial task + 等 report_gen 完成）

1. ccui_action list_reports(feature_list_id=<fixture id>)
   → acceptance/reports/acc-A9/01-list_reports.json
2. 从 01 取第一条 report，记 target_session_id 和 type
3. ccui_action get_report(target_session_id=<>) → 02-get_report-by-session.json
4. ccui_action get_report(type=<上面那条的 type>) → 03-get_report-by-type.json
5. 验证 2/3 两次都返回内容（不是 not_found）
6. 把三个 raw response 完整贴 completion
```

**Evaluator:** 02/03 各自必须返回 report 内容（同一份 report 或同 fl 下任意 report）。

### Task 2.10: acc-A10-brief-scope-estimate

**Item-specific:**

```
1. fl_create name="fl-acc-A10-probe"，features=[{"id":"p-1","description":"p"}]，scope_files=["server/harness/watchdog.ts"]
   → acceptance/reports/acc-A10/01-fl_create.json
2. ccui_action estimate_scope(feature_list_id=<id>)
   → acceptance/reports/acc-A10/02-estimate_scope.json
3. 验证 02 含 budget 或 tokens 字段
4. 故意构造超长 dispatch_brief（> 2000 字符；如 "x".repeat(3000)）
5. ccui_action new_generator(feature_list_id=<id>, assigned_items=["p-1"], task="trivial", dispatch_brief="x".repeat(3000), project_path="<gen worktree>")
   → acceptance/reports/acc-A10/03-new_generator-overlong.json
6. 验证 03 返回 error / warning / 截断；记录在 completion 里
7. 如果 03 居然成功且无任何 warn：item fail（dispatch_brief 校验失效是 P1 bug），写 meta-issue 标注
8. abort（如起了 session）
9. fl_delete
```

**Evaluator:** 02 含 token/budget；03 必须 reject 或带 warn（推荐 reject — 不带校验就是 V2 缺陷）。

### Task 2.11: acc-B-prep

**Item-specific:**

```
（这个 item 是占位 + 总结性的，没新代码）
1. 等 acc-A* + acc-C* + acc-D* + acc-E* 全部完成（driver 在 batch 5 才派这个）
2. 跑 ccui_action fl_stats(feature_list_id=<fl-acc-acceptance id>)
   → acceptance/reports/acc-B-prep/01-fl_stats.json
3. 跑 sessions(project_path=driver worktree) 与 sessions(project_path=gen worktree)
   → 02-sessions-driver.json / 03-sessions-gen.json
4. 跑 list_reports(feature_list_id=<fl-acc-acceptance id>)
   → 04-list_reports.json
5. 验证 UI 有"足够数据"可看：≥ 5 个 FL、≥ 5 个 session、≥ 5 个 report；report 计数写进 completion
6. 不需要 commit 代码
```

**Evaluator:** 01-04 显示数据齐；如计数 < 5 提示 require_fix（让 driver 多塞点 fixture）。

### Task 2.12: acc-B-ui-screenshots（**主 Planner 接手**，driver 不派 Generator）

**Item-specific:** 见 Phase 4。driver 在 fl_update 时直接标 status="completed" 并附主 Planner 提交的截图相对路径。

### Task 2.13: acc-C1-new-session-create

**Item-specific:**

```
1. ccui_action new_session(project_path="<gen worktree>", message="say 'hi' then stop", model="claude-opus-4-7", permission_mode="bypass_all")
   → acceptance/reports/acc-C1/01-new_session.json （记 C1_SESSION）
2. 立即 ccui_action abort(app_session_id=C1_SESSION)
   → 02-abort.json
3. ccui_action active_sessions() → 03-active_sessions.json
4. ccui_action sessions(project_path="<gen worktree>") → 04-sessions.json
5. 验证 04 含 C1_SESSION 记录（已 ended/aborted），且 03 中已不再 active
6. 不需要 commit 代码
```

**Evaluator:** 01 返回 app_session_id；04 含该 session。

### Task 2.14: acc-C2-send-msg-active

**Item-specific:**

```
注意：active session = 还没 abort 的。所以这个 item 重新建一个 session 而不是复用 C1（C1 已 abort）。

1. ccui_action new_session(project_path="<gen worktree>", message="please wait, I'll send more", model="claude-opus-4-7", permission_mode="bypass_all")
   → acceptance/reports/acc-C2/01-new_session.json （记 C2_SESSION）
2. ccui_action send_msg(project_path="<gen worktree>", app_session_id=C2_SESSION, message="acc-C2 ping")
   → 02-send_msg.json
3. 等 10 秒
4. ccui_action session_msgs(project_path="<gen worktree>", app_session_id=C2_SESSION, limit=5, direction="desc")
   → 03-session_msgs.json
5. 验证 03 含 "acc-C2 ping" 这条入向消息（与可能的 assistant 回复）
6. ccui_action abort(app_session_id=C2_SESSION)
```

**Evaluator:** 03 必须含 "acc-C2 ping" 的消息记录。

### Task 2.15: acc-C3-harness-in-process

**Item-specific:**

```
1. fl_create name="fl-acc-C3-probe"，features=[{"id":"p-1","description":"p"}]
2. ccui_action new_generator(feature_list_id=<id>, task="在 gen worktree 写 acceptance/acc-C3/p.txt 内容 'p'，safe_commit 提交后立刻 report_gen", project_path="<gen worktree>", model="claude-opus-4-7", permission_mode="bypass_all")
   → acceptance/reports/acc-C3/01-new_generator.json （记 C3_GEN）
3. 等待 C3_GEN ended（最多 10 分钟）
4. 取 C3_GEN 的 stdout/server 日志：driver 直接读 `.claude-code-ui/server.log` 的对应时间段 → 落 acceptance/reports/acc-C3/02-server.log-excerpt.txt
5. 验证 02 中无 "端口找不到" / "ECONNREFUSED" / "loopback" 等字样
6. 在 driver worktree 跑 grep：
   `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep -r 'http://localhost' server/harness/ --include='*.ts' --include='*.tsx' | grep -v test_lint` （test_lint 是 E1 的探针文件，排除）
   → 落 acceptance/reports/acc-C3/03-grep.txt
7. 03 必须空（零命中）
8. fl_delete
```

**Evaluator:** 02 无致命错；03 空命中。

### Task 2.16: acc-C4-ws-broadcast

**Item-specific:**

```
1. 写 acceptance/scripts/test-ws-broadcast.mjs：
   - import WebSocket from 'ws'
   - 从 driver 取 token：你（Generator）有 caller_session_id 但没 JWT；用 dev server 的 test 用户登录：
       fetch('http://localhost:3001/api/auth/login', {method:'POST', body: JSON.stringify({username:'test', password:'test1234'}), headers:{'content-type':'application/json'}})
       → 解析 response.token
   - 用 token 连 `ws://localhost:3001/api/chat?token=${token}`
   - on 'open' 后 await 5 秒收集所有 frame
   - 同时调 fetch /api/sessions 触发一些活动，或 driver 在脚本启动前已派一个 acc-C1 风格的 session
   - 期望捕获 ≥ 1 个 type='session-created' 或 'claude-response' 的 frame
   - 退出码 0 / 非 0
2. 跑 `node acceptance/scripts/test-ws-broadcast.mjs > acceptance/reports/acc-C4/01-frames.json 2>&1`
3. completion 贴 01 内容前 200 行
```

**Evaluator:** 01 必含至少 1 个 session-created 或 claude-response frame；否则 require_fix。

### Task 2.17: acc-D1-watchdog-mock

**Item-specific:**

```
1. 写 acceptance/scripts/test-watchdog-timeout.mjs：
   - import { HarnessWatchdog } from '/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade/server/harness/watchdog.ts'
   - 配置 { generatorTimeoutMs: 100, evaluatorTimeoutMs: 60_000_000, intervalMs: 50 }
   - mock sendMessage（spy）与 db query（return 一个"已运行 5s 的 generator session"）
   - 起 watchdog，等 200ms，调 check() 或观察 spy
   - 断言 spy.calls 含一条 timeout 通知（message 含 "timed_out" / "timeout"）
   - console.log JSON 结果
2. 跑 `npx tsx acceptance/scripts/test-watchdog-timeout.mjs > acceptance/reports/acc-D1/01-run.log 2>&1`
3. 同 A8：若代码形态与假设差太多，读源码改写

实操提示：watchdog 通常通过 broadcaster + sessionStore 协作；mock 时把这两个依赖注入而不是改源码
```

**Evaluator:** 01-run.log 显示 timeout 通知被调用 ≥ 1 次。

### Task 2.18: acc-D2-context-compress-warn

**Item-specific:**

```
1. 用 Read 工具读 driver worktree 的 server/harness/role-injector.ts
2. 在文件里定位 compression warning 注入点（grep 'compress', 'compression', 'warning' 等关键字）
3. 写 acceptance/scripts/test-compress-warn.mjs：
   - 引 role-injector 的对应函数（命名按实际代码）
   - 构造一个"已发生过 compaction"的 session-state 对象
   - 调注入函数得到 enhanced initial_message
   - 断言返回串含 "compress" / "compaction" / "warning" 字样
   - 输出 JSON
4. 跑 `npx tsx acceptance/scripts/test-compress-warn.mjs > acceptance/reports/acc-D2/01-run.log 2>&1`
5. completion 贴：源码引用行号 + 01-run.log 全文
```

**Evaluator:** 01 含 passed: true 或同义；compress warning 字段被正确注入。

### Task 2.19: acc-E1-eslint-loopback-dogfood

**Item-specific:**

````
1. 在 gen worktree 写 acceptance/eslint-probe/test_lint.ts：
   ```ts
   const base = 'http://localhost:3001';
   void fetch('http://localhost:3000/api/x');
   void fetch(`${base}/api/x`);
````

2. **关键**：这文件路径要让 ESLint guard 视为 server/harness/ 范围吗？读 driver 的 eslint config 确认规则的 file glob — 若规则只对 server/harness/**/\*.ts 生效，则需要把文件临时放到 driver 的 server/harness/ 下跑 lint，然后立刻删除回滚（不要 commit 进 driver）。**推荐做法\*\*：在 driver worktree 临时 cp 文件到 server/harness/\_test_lint.ts，跑完 lint 立刻 rm 不 commit
3. 跑 `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npm run lint -- server/harness/_test_lint.ts > /tmp/acc-E1-lint.log 2>&1; echo "exit=$?"`
4. cp 输出到 gen worktree acceptance/reports/acc-E1/01-lint.log
5. 验证：01 含至少 2 行 error/warning，每行对应一个 fetch（字符串字面量 + 模板字面量）
6. **必须**：rm /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade/server/harness/\_test_lint.ts（彻底清理；不能让这文件留到 driver）
7. 在 gen worktree commit 探针文件本身（仅 acceptance/eslint-probe/test_lint.ts 落 gen，与 lint 输出一起）

```

**Evaluator:** 01 含 2 行规则触发；driver worktree 干净（git status 在 server/harness/ 下无 _test_lint.ts）。

### Task 2.20: acc-E2-dev-server-stale-detect

**Item-specific:**
```

1. ccui_action dev_server_info()
   → acceptance/reports/acc-E2/01-dev_server_info-before.json
2. 在 driver worktree 改一个无影响文件（推荐：docs/superpowers/v2-acceptance-meta-issues.md 末尾追加一行 "<!-- E2 probe -->" 然后 commit）
   - 但这要 commit 进 feature/pge-v2-upgrade — 不算 Generator code commit（文档），符合 vc-no-pollution（只挡代码不挡文档）
   - 操作：driver 直接执行；不让 Generator 跑这步（Generator 在 gen worktree）
   - **实际**：这步 driver 自己跑，不交给 Generator；item 拆解：Generator 部分仅跑 dev_server_info；driver 负责 commit
3. ccui_action dev_server_info() 第二次（commit 之后）
   → acceptance/reports/acc-E2/02-dev_server_info-after.json
4. 验证 01 中 commitSha == worktree HEAD，02 中 commitSha != headCommit（或同字段名表示 stale）
5. completion 贴 01 / 02 / 02 与 01 的 diff

```

**Evaluator:** 02 必须显示出 stale 信号（commitSha 与 headCommit 不一致，或 stale: true 之类字段）。

**driver 注意**：因为这 item 跨 driver/Generator 协作，简化方案：driver 自己跑全步骤（不派 Generator）；完成后 fl_update + 写一份 completion 风格的 report。

### Task 2.21: acc-E3-role-templates-check（依赖 A6）

**Item-specific:**
```

1. 取 A6 跑出的 02-micro-initial-message.json 和 04-eval-initial-message.json 副本（从 fl-acc-A6-micro 的 acceptance/reports/acc-A6/ 复制到 acc-E3/）
2. 在 02 中 grep 验证：
   - "pre-submit" 或 "preview" gate 字段
   - "calibration" 字段或段落
   - "discipline" 或 "mandatory" 字段
3. 在 04 中同样 grep
4. 把命中行写到 acceptance/reports/acc-E3/01-checks.json：
   {generator: {pre_submit: true/false, calibration: true/false, discipline: true/false},
   evaluator: {pre_submit: true/false, calibration: true/false, discipline: true/false}}
5. 验证 6 个 bool 全 true，否则 fail（V2 role template 缺段）

```

**Evaluator:** 01 中 6 个 bool 全 true；任一 false 算 P1 bug。

### Task 2.22: acc-E4-db-migration-replay

**Item-specific:**
```

1. 需要老 schema db fixture。两个来源选一：
   a. driver 帮忙：把 driver worktree 的当前 server/database/auth.db 拷一份当 fixture，**手工删几列**模拟"老 schema"（强工程，不推荐）
   b. 简化版：copy 当前 auth.db → 当作 fixture，then 跑 init.sql replay → 断言 init.sql 是 idempotent（无 error，无破坏数据）
   推荐 b（不真"造老 db"，只验证 init.sql replay 不挂）
2. 在 gen worktree 写 acceptance/scripts/test-db-migration.mjs：
   - import Database from 'better-sqlite3'
   - cp /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade/server/database/auth.db → acceptance/fixtures/old-auth.db.copy
   - 打开 copy
   - 读 init.sql 文件内容 → db.exec(initSql)
   - 跑 PRAGMA table_info(harness_items) → 验证含 assigned_items 列
   - 跑 SELECT name FROM sqlite_master WHERE type='table' AND name='harness_metrics' → 验证存在
   - 跑几条 INSERT 触发关键索引使用，无异常
   - 输出 JSON: {init_idempotent: true/false, has_assigned_items: true/false, has_harness_metrics: true/false}
3. 跑 `node acceptance/scripts/test-db-migration.mjs > acceptance/reports/acc-E4/01-run.json 2>&1`
4. completion 贴 01 全文 + before/after PRAGMA 输出

```

**Evaluator:** 01 中三个 bool 全 true；init.sql replay 无 SQL exception。

---

## Phase 3 — Batch execution flow（子 Planner driver 视角）

> driver 不要一次把 22 个 item 全派出去 — 会被 PGE harness 自动 dispatch / 工作线程数撞限。按下面 batch 顺序，每 batch 走完 wait → evaluate → 进下一个。

### Task 3.1: Batch 1 dispatch

**Items:** A1, A2, A3, A4, D1, D2, E1, E2

注：E2 由 driver 自跑（见 2.20），不派 Generator；这里 E2 也算 batch 1。

- [ ] **Step 1: 并行 dispatch 7 个 Generator（A1, A2, A3, A4, D1, D2, E1）**

For each item in `[A1, A2, A3, A4, D1, D2, E1]`:
```

ccui_action(action="new_generator", params={
"feature_list_id": "<fl-acc-acceptance id>",
"assigned_items": ["<item id>"],
"task": "<Phase 2 模板的前缀 + item-specific 段>",
"project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test",
"model": "claude-opus-4-7",
"permission_mode": "bypass_all",
"isolation": true
})

```

记下每个 Generator 的 app_session_id 与 sub-worktree 路径（返回字段）。

- [ ] **Step 2: 同时 driver 自己跑 E2**

driver 在 driver worktree 跑 2.20 全部 6 步；完成后 fl_update("acc-E2-dev-server-stale-detect", status="completed", notes="<结论>")。

- [ ] **Step 3: 等 7 个 Generator 全部 ended**

每 60 秒轮询一次 `ccui_action active_sessions()`，列出 batch 1 派的 7 个；全部不再 active 时进 step 4。每超 30 分钟没收到任何 report：记一条 meta-issue + 调一次 fl_stats 看挂在哪。

- [ ] **Step 4: driver 自验每个 Generator 的 proof**

For each item: 读 gen worktree 的 `acceptance/reports/<item>/` 下所有 JSON；npm-quality-style 自检（文件存在、JSON 合法、关键字段在）；不合格直接派 evaluator 让其 require_fix。

- [ ] **Step 5: 并行 dispatch 7 个 Evaluator**

For each item in `[A1, A2, A3, A4, D1, D2, E1]`:
```

ccui_action(action="new_evaluator", params={
"feature_list_id": "<id>",
"generator_session_id": "<对应 Generator 的 app_session_id>",
"task": "<Phase 2 对应 Evaluator brief>",
"project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test",
"model": "claude-opus-4-7",
"permission_mode": "bypass_all"
})

```

- [ ] **Step 6: 等 evaluator 全部 ended**

同样 60s 轮询；收集每个 evaluator 的 report_eval recommendation。

- [ ] **Step 7: approve 的 item 标 completed，require_fix 的进 auto-heal 一次**

For each `require_fix`：派一次 new_generator(..., previous_evaluation_session_id=<eval 的 session_id>)；等再次完成；再派 evaluator。最多 1 次 auto-heal（max_iterations=3 含此次）。两次 require_fix 后仍 fail 的 item 标 status="failed"，但不阻塞 batch 推进；进 follow-up 列表。

- [ ] **Step 8: batch 1 完成总结**

调 fl_stats，记到 meta-issues：`Batch 1 done: completed=N, failed=M, time=T min`

### Task 3.2: Batch 2 dispatch

**Items:** A5, A6, A9

依赖：A1 完成（A5/A9 复用 A1 风格的 FL）；A2 完成（A6 micro Generator 跑 safe_commit）。

- [ ] **Step 1: 检查 batch 1 中 A1/A2 是否 completed**

调 `ccui_action fl_get(feature_list_id=<id>)`，A1/A2 status 必须 != failed。否则 abort batch 2 报告主 Planner。

- [ ] **Step 2: 并行 dispatch 3 个 Generator（A5, A6, A9）**

按 Task 3.1 step 1 的形式，task brief 用 Phase 2 模板。

- [ ] **Step 3-6: 同 Task 3.1 step 3-6（等待 / 自验 / Evaluator / 收集 verdict）**

- [ ] **Step 7-8: auto-heal + 总结（同 Task 3.1 step 7-8）**

### Task 3.3: Batch 3 dispatch

**Items:** A7, A10, A8

依赖：A6 已 completed（A7 利用 A6 验过的 dispatch 链路）；A8/A10 与 A6 独立但放 batch 3 是为了限流。

- [ ] **Step 1-8: 同 Task 3.1 / 3.2 节奏**

### Task 3.4: Batch 4 dispatch（Group C）

**Items:** C1, C2, C3, C4

依赖：A6 已 completed（验证过 in-process 派单不挂）。

- [ ] **Step 1-8: 同上**

注意 C1/C2 涉及 active session 管理；C1 一定要在 abort 之后再派 C2（C1 是测 abort 路径，C2 是测 active session 路径，避免互相干扰）。**推荐**：C1 单独串行先跑完，再 batch (C2, C3, C4) 并行。

### Task 3.5: Batch 5（B-prep 与 B-ui-screenshots）

- [ ] **Step 1: 派 B-prep Generator**

按 Phase 2 Task 2.11 模板。等完成 + evaluator approve。

- [ ] **Step 2: 子 Planner 通知主 Planner B-prep done**

子 Planner 用 `ccui_action send_msg(app_session_id=<主 Planner session>, message="B-prep done, fl-acc-acceptance has N FL / M session / K report. Proceed with B-ui-screenshots via agent-browser.")` 通知主 Planner（注：子 Planner 的 parent_app_session_id 就是主 Planner 的 session id，直接复用）。

- [ ] **Step 3: 子 Planner 等主 Planner 回复（截图完成 / 失败）**

主 Planner 完成后会 send_msg 回："B1-B6 screenshots done at docs/superpowers/v2-acceptance-screenshots/, marking acc-B-ui-screenshots completed"。

- [ ] **Step 4: 子 Planner fl_update acc-B-ui-screenshots**

```

ccui_action(action="fl_update", params={
"feature_id": "acc-B-ui-screenshots",
"status": "completed",
"notes": "main Planner via agent-browser, 6 screenshots at docs/superpowers/v2-acceptance-screenshots/"
})

````

---

## Phase 4 — UI screenshots（**主 Planner 执行**，不是子 Planner）

> 主 Planner 收到子 Planner "B-prep done" 通知后开始。

### Task 4.1: 启动 agent-browser session

**Files:** 无（agent-browser skill 自管 session）

- [ ] **Step 1: 调 Skill agent-browser**

按 skill 说明：每条命令带 `--session pge-v2-upgrade-acceptance-b`。

- [ ] **Step 2: 登录 dev server**

navigate `http://localhost:5174`（client port），用户 test / 密码 test1234 登录。

### Task 4.2: 截 6 张面板/tab 截图

**Files:**
- Create: `docs/superpowers/v2-acceptance-screenshots/{B1..B6}-<name>.png`

- [ ] **Step 1: 找到 v2 浮窗入口**

从 spec 已知 B1-B6 是"前端浮窗"。打开任一已完成 FL 详情页（fl-acc-A1-fixture 或 fl-acc-acceptance 本身）。spec 没列具体 6 个 tab 名 — 主 Planner 按现场 UI 推断（PGE harness 面板通常有：Items / Sessions / Reports / Dispatch DAG / Metrics / Validation 类似 6 个 tab/sub-panel）。

- [ ] **Step 2: 依次截 6 张**

每张命名 `B<N>-<面板英文名>.png`，保存到 `docs/superpowers/v2-acceptance-screenshots/`。

- [ ] **Step 3: 写 README.md 描述每张观察到的元素**

```markdown
# v2 acceptance B1-B6 screenshots

- B1-<name>.png: <主 Planner 描述 — 看到哪些元素、数据填没填、有无报错>
- B2-...
- ...
- B6-...
````

- [ ] **Step 4: 关闭 agent-browser session**

按 skill 要求 close。

- [ ] **Step 5: commit 截图与 README**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade
git add docs/superpowers/v2-acceptance-screenshots/
git commit -m "docs(acceptance): B1-B6 浮窗截图 + 元素描述"
```

- [ ] **Step 6: 通知子 Planner**

```
ccui_action(action="send_msg", params={
  "app_session_id": "<子 Planner session id>",
  "project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade",
  "message": "B1-B6 screenshots done at docs/superpowers/v2-acceptance-screenshots/. Mark acc-B-ui-screenshots completed and proceed to Phase 5."
})
```

---

## Phase 5 — Wrap-up（子 Planner + 主 Planner 协作）

### Task 5.1: 子 Planner 写 v2-acceptance-report.md 草稿

**Files:**

- Create: `docs/superpowers/v2-acceptance-report.md`

- [ ] **Step 1: 调 fl_stats / pge_summary 取最终数据**

```
ccui_action(action="fl_stats", params={"feature_list_id": "<id>"})
ccui_action(action="pge_summary", params={"feature_list_id": "<id>"})
```

- [ ] **Step 2: 起草 report**

```markdown
# PGE v2 验收报告

## 完成率

- Total items: 22
- Completed: <N>
- Failed: <M>
- 完成率: <N/22 = X%>，阈值 80% (≥ 18) <pass/fail>

## 各 group 战况

- Group A (10 items): <completed/failed/per-item table>
- Group B (2 items): ...
- Group C (4 items): ...
- Group D (2 items): ...
- Group E (4 items): ...

## 发现的 V2 实现 bug（follow-up backlog）

1. <item-id>: <bug 描述> <影响等级 P0-P3>
2. ...

## PGE workflow meta-issues

（引 docs/superpowers/v2-acceptance-meta-issues.md 末尾的统计 + 总数）

## vc-\* 自评

- vc-fl-completion: <pass/fail>
- vc-no-p0-blocker: <pass/fail>
- vc-meta-issues-doc: <pass/fail，文件路径>
- vc-ui-screenshots: <6/6 yes/no>
- vc-no-pollution: <见 step 3 git log filter>
- vc-acc-worktree-clean: <见 step 4>

## V2 通过建议

- 推荐：通过 / 修后再验 / 失败
- 理由：...

## 待 follow-up

- bugs: <数量>
- meta-issues: <数量>
- 需用户决策项: <列表>
```

- [ ] **Step 3: vc-no-pollution 检查**

Run:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade
git log --since="<spec commit 时间>" --name-only --pretty=format:%H | grep -v -E '^(docs/|$|[0-9a-f]+$)' || echo "POLLUTION-CLEAN"
```

Expected: 输出 `POLLUTION-CLEAN`（除文档外无变更）。如有其他文件变更，列入 report bug 段。

- [ ] **Step 4: vc-acc-worktree-clean 检查**

Run:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/v2-acceptance-test
git status --porcelain
git log --oneline main..HEAD | head -50
```

记录到 report；如有未跟踪文件或 commit 异常状态，列入 bug。

- [ ] **Step 5: commit report**

```bash
git add docs/superpowers/v2-acceptance-report.md docs/superpowers/v2-acceptance-meta-issues.md
git commit -m "docs(acceptance): v2 验收报告草稿 + meta-issues 终稿"
```

### Task 5.2: 子 Planner 报告主 Planner

- [ ] **Step 1: send_msg 主 Planner**

```
ccui_action(action="send_msg", params={
  "app_session_id": "<主 Planner session id>",
  "project_path": "/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade",
  "message": "v2 acceptance 完成。完成率 <X%>，meta-issues N 条，bugs M 条。报告: docs/superpowers/v2-acceptance-report.md。请主 Planner 实证后呈给用户。"
})
```

### Task 5.3: 主 Planner 实证子 Planner 报告（沿用 mem [7ed5ff29]）

- [ ] **Step 1: 主 Planner git 读 fl_stats + 抽样 3 个 item 的 reports/**

```
ccui_action(action="fl_stats", params={"feature_list_id": "<id>"})
```

随机挑 3 个 item，进 gen worktree 读 `acceptance/reports/<item>/` 验证 raw response 文件齐。

- [ ] **Step 2: 主 Planner 读 report + meta-issues + 截图**

`Read docs/superpowers/v2-acceptance-report.md`
`Read docs/superpowers/v2-acceptance-meta-issues.md`
`ls docs/superpowers/v2-acceptance-screenshots/`

- [ ] **Step 3: 主 Planner 给用户呈报**

主 Planner 在本 session 输出汇总：

- 完成率 / 5 个 group 状态
- bug 列表 + 严重程度
- meta-issue 列表 + 推荐修法
- V2 通过/失败判定建议
- 待用户决策项：是否合并 feature/pge-v2-upgrade、是否清 gen worktree、是否处理 P1+ bug

- [ ] **Step 4: 等用户判定**

用户给"通过 / 修后再验 / 失败"明确指令后才进 cleanup（不擅自合并 / 清理）。

### Task 5.4: 清理（用户明确授权后）

- [ ] **Step 1: 用户授权后清 gen worktree**

```bash
cd /Users/dingfei/Sources/claudecodeui
npm run worktree:remove v2-acceptance-test
git branch -D feature/v2-acceptance-test
```

- [ ] **Step 2: 用户授权后清 fl-acc-\* 测试 FL**

```
ccui_action(action="fl_delete", params={"feature_list_id": "<id>"})
```

- [ ] **Step 3: 用户授权后 abort 子 Planner**

```
ccui_action(action="abort", params={"app_session_id": "<子 Planner id>"})
```

- [ ] **Step 4: cleanup commit**

```bash
git add . && git commit -m "chore(acceptance): cleanup post-acceptance"
```

---

## 失败处理决策树

```
Generator 失败 / Evaluator require_fix
  ├── 单次 auto-heal 修好 → 继续
  ├── 两次后仍 fail
  │     ├── 是 Generator 任务可改的 bug → 标 failed，进 follow-up backlog，不阻塞 batch
  │     └── 是 V2 实现 bug → 标 failed + 写到 meta-issues + report bug 段
  └── PGE workflow 卡死（dispatch 返回 error / Generator 无响应 > 30min）
        ├── 是一次性卡点（mock 路径错） → 调整重试，记 meta-issue
        └── 反复卡死 → 子 Planner send_msg 主 Planner escalate；主 Planner 判 V2 失败信号

Batch 整体超时（> 90min 没动静） → 主 Planner 介入；不重启 dev server

最终完成率 < 80% → V2 验收失败（不通过）
完成率 ≥ 80% + 有 P0 阻塞 → 验收失败
完成率 ≥ 80% + 无 P0 + meta-issues 多但 P1-P2 → 通过但带 follow-up
```

---

## Self-review checklist（写完后 driver 自查）

- [ ] 每个 item 的 Generator brief 都包含：item-id、验证目标、要做的事、proof 路径
- [ ] 每个 item 的 Evaluator brief 都明确"什么算 pass"
- [ ] 所有 MCP 工具调用路径写明（action + params 关键字段）
- [ ] 5 个 batch 的依赖关系明确
- [ ] auto-heal 上限 1 次（max_iterations=3 含初次 + 1 heal + 1 final），不无限 loop
- [ ] vc-\* 6 条都有验证步骤
- [ ] P0 escalate 路径明确（send_msg 主 Planner）
- [ ] 不污染主线 / 不重启 dev server / 不动 test-sessions 三条纪律每个 task 都没违反
