# PGE UX Sprint 3 改进设计

> 来源：Sprint 1 / Sprint 2 完成后剩余路线图 + Sprint 2 实战暴露的 5 条新反馈（N1-N5）。
> 范围：架构重构批 —— 含 effort L 的 Generator 级 sub-worktree 隔离（I2-2），加 5 条 Sprint 2 踩坑收口 + 2 条闭环 backlog。共 8 issue。
> 目标：消除"多 Generator 共享 worktree"的最后一类隐患，把 PGE 闭环托底机制做满；让下一轮跑 5+ Generator 真正可行。

---

## 背景

- 分支 `feature/pge-v2-upgrade` 已累计 62 commit（PGE v2 + W1-W4 + Sprint 1 + Sprint 2），全部 PGE approve，未合并不重启 dev server
- 子 Planner 报告 Sprint 2 后的反馈呼应一个核心问题：safe*commit 把多 Generator 同 worktree commit 互裹的痛点降到可控，但仍只是"缓解"而非"消除"——一旦 jest fixture 误用 GIT*\*（F-I4 几乎擦掉 README）、或 prettier 在 hook 里跑回到未 staged 文件，主 worktree 仍会被污染
- Sprint 2 同时暴露 5 条次级摩擦点（N1-N5），都是 XS-S 级别
- 路线图剩余 backlog 中 I6+I7 合并与 I8-2 都属"闭环托底"类，Sprint 3 一起做

---

## Sprint 3 范围（8 条 issue）

### F-I2-2 — Generator 级 sub-worktree 隔离 + cherry-pick 回流 【critical / L】

**症状**：

- safe*commit 仅在 commit 瞬间通过 stash 隔离 WIP，仍依赖所有 Generator 严格用它。一旦某 Generator 写到非 scope 文件，或 jest fixture 误用 GIT*\*（F-I4 实测几乎擦掉 README），主 worktree 直接被污染
- 多个 Generator 并行同 worktree 时，IDE 缓存、文件 watcher、未隔离的 ENV 都会互相干扰
- safe_commit 本质是缓解；要"真正消除"必须让每个 Generator 在物理隔离的工作目录中运行

**核心方案**：每次 `new_generator` 时 harness 后台创建一个 `<main>/.subs/g-<sid8>` 的 git worktree，Generator session 启动在 sub 中、所有读写 commit 都在 sub；`submit_completion` 时 harness 自动 cherry-pick 回主 worktree、删除 sub。Evaluator 始终在主 worktree 中（读最新代码）。

**生命周期**：

```
Planner: new_generator(fl, items)
  └─ harness: git worktree add .subs/g-<sid8> HEAD; git branch g-<sid8>
       └─ new_session(project_path=.subs/g-<sid8>, ...)
            └─ Generator 在 sub 中工作 + safe_commit
                 └─ Generator: report_gen + send_msg(Planner)
                      └─ harness: cd 主 && git cherry-pick <HEAD..g-<sid8>>
                           ├─ 成功: git worktree remove --force; git branch -D g-<sid8>; notify Planner
                           └─ 冲突: 保留 sub + g-<sid8>; notify Planner ⚠ + 路径 + 解决后调 POST /sub-worktree/finalize
Planner: new_evaluator(fl, generator_session_id=G)
  └─ Evaluator session 启动在主 worktree (此时已含 G 的 commit)
```

**关键设计决策**：

| 决策                 | 选择                                                                   | 理由                                                                  |
| -------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| sub-worktree 路径    | `<main>/.subs/g-<sid8>`                                                | 命名空间清晰；删主 worktree 时级联清理                                |
| sub branch 命名      | `g-<sid8>`（session_id 前 8 位）                                       | 短、可读、不与 feature 分支冲突                                       |
| 回流时机             | report_gen 提交时（不是 evaluator approve 时）                         | Evaluator 必须能在主 worktree 读到 Generator 改动                     |
| 回流方式             | `git cherry-pick <sub HEAD>..<g-<sid8>>` 逐 commit                     | 保持线性历史；冲突时只挂在该 commit 而非整批回退                      |
| 冲突处理             | 暂停 cherry-pick，sub 保留，通知 Planner                               | 自动化无法解的冲突必须人工；sub 用于 diff 看冲突                      |
| 失败恢复入口         | `POST /sub-worktree/finalize {generator_session_id}` 解决冲突后调      | 不强制重启 PGE 循环                                                   |
| Evaluator 是否进 sub | 否，始终在主 worktree                                                  | Evaluator 只读不写；cherry-pick 已把 Generator 改动带过来             |
| node_modules 处理    | sub 不 install；运行 npm/pytest 时 chdir 主 worktree（不用软链）       | 每 sub 装 1.5GB node_modules 不可接受；chdir 更简单无符号链接维护成本 |
| watchdog 接入        | 沿用现有 45min generator / 20min evaluator；sub 孤立后由 watchdog 通知 | 复用已有机制                                                          |

**边界情况**：

1. Generator 还没 commit 就崩 → sub 保留指向 HEAD 无 commit；watchdog 检测后通知 Planner 决定丢弃或继续
2. 多 Generator cherry-pick 同一文件 → `cherryPickToMain` 内部加锁（per 主 worktree）串行；后到的撞冲突按主流程处理
3. sub-worktree 残留 → harness 启动时扫 `.subs/`，对每个 sub 查 generator session 是否存在；不存在则归档到 `.subs-archive/` 而非删除（避免误删未审 commit）
4. 磁盘成本 → sub 不装 node_modules；命令在主 worktree 跑

**scope_files**：

- `server/harness/sub-worktree.ts`（新建：createSubWorktree / cherryPickToMain / removeSubWorktree）
- `server/harness/database/harness-db.ts`（harness_sessions 加 sub_worktree_path 与 sub_branch_name 列；init.sql 同步）
- `server/database/init.sql`（同 db.ts 加列）
- `server/harness/routes/harness.ts`（new_generator handler 调 createSubWorktree；submit_completion handler 调 cherryPickToMain；新增 POST /sub-worktree/finalize 路由）
- `mcp-server/harness_tools.py`（new_generator 接 isolation 参数；finalize 透传）
- `server/harness/roles/generator.md`（提示 "你在 sub-worktree 工作，路径已是 sub"）
- `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts`（新增 4 case：成功 / 冲突 / 主 worktree 干净 / sub 清理失败）

---

### F-N1 — Generator 实现完成自动检测 spec drift（generator.md Rule 8 强制化）【high / XS】

**症状**：Sprint 2 中 F-I4 和 F-I7 两次发生 spec 漂移，Generator 在 `discoveredIssues` 散文里提到却未填结构化 `payload.specDrift`。Evaluator 必须手动看散文才能识别。

**修复方案**：

1. `generator.md` 现有 Rule 8（"spec drift 自报"）升级为 commit-gate 级 checklist：

```
□ pre-report-gen check:
  - grep 我所改的每个 scope_file 名词 → spec 里有没有出现？
  - 若有 → spec 里的描述与我的实现是否一致？
  - 若不一致 → 必须在 payload.specDrift 里以结构化形式列出
  - 任何 drift 散文披露而未填 specDrift = report_gen schema 拒绝
```

2. `report_gen` schema 加 `specDriftDeclared: bool` 字段：
   - 若 `discoveredIssues` 字符串中含 "drift" 或 "spec" 字样、且 `specDrift=[]`、且 `specDriftDeclared=false` → 拒绝并返回明确错误信息

**scope_files**：

- `server/harness/roles/generator.md`
- `mcp-server/harness_tools.py`（report_gen schema 校验，与 F-N5 合并提交）
- `mcp-server/test_harness_tools.py`

---

### F-N2 — fl_create max_iterations 自动按 feature count 算 【medium / XS】

**症状**：6-feature FL 必须 Planner 主动设 max_iterations 否则第 4 个 Generator 被 watchdog 截。默认值 3 偏低。

**修复方案**：`fl_create` 若调用方未传 `max_iterations`，默认值改成 `max(3, feature_count + 2)`。

| feature_count | max_iterations 新默认 | 现行默认 |
| ------------- | --------------------- | -------- |
| 1             | 3                     | 3        |
| 5             | 7                     | 3        |
| 6             | 8                     | 3        |
| 8             | 10                    | 3        |

**scope_files**：

- `mcp-server/harness_tools.py`
- `mcp-server/test_harness_tools.py`

---

### F-N3 — scrubbedGitEnv() 公共 utils + jest helper + role 提示 【high / S】

**症状**：F-I4 jest fixture 未剥离 GIT\_\* 环境，几乎擦掉 README + fixture commits 泄漏到真实分支。后续 F-I7 / F-I8 各自重复实现 env scrubbing。

**修复方案**：

1. 新建 `server/__tests__/helpers/git-env.ts` 导出 `scrubbedGitEnv()`：返回过滤掉所有 `GIT_*`（除 `GIT_TERMINAL_PROMPT=0`）后的 env 对象
2. F-I4 / F-I7 / F-I8 现有 fixture 重构使用这个 helper
3. `generator.md` 加一句"jest test 涉及真实 git 操作必须用 `scrubbedGitEnv()`"
4. `.eslintrc` 加自定义 rule：任何 `child_process.spawn` 调 `git` 且未传 `env: scrubbedGitEnv()` → 错误（hard fail，npm run check 阻塞）。这条由 N3 commit 一并落地，**不是可选**

**scope_files**：

- `server/__tests__/helpers/git-env.ts`（新建）
- `server/__tests__/regressions/harness-dev-server-stale.test.ts`（重构）
- `server/__tests__/regressions/harness-fl-validate.test.ts`（重构）
- `server/__tests__/regressions/harness-dependency-notify.test.ts`（重构）
- `server/harness/roles/generator.md`
- `.eslintrc.cjs`（custom rule 必做）

---

### F-N4 — fl_validate 加 schema-drift 检测 vc-\* 模板 【medium / S，依赖 F-I6+I7】

**症状**：F-I8 init.sql 越 scope 是因为 `server/database/init.sql` 与 `server/harness/database/harness-db.ts` 中的 CREATE TABLE / ALTER TABLE 双轨。新加列必须双处同步。

**修复方案**：在 fl_validate 框架（F-I6+I7 提供）加内置 vc 模板 `vc-schema-drift`：

- 解析 `server/database/init.sql` 找所有 CREATE TABLE → 解析 `server/harness/database/harness-db.ts` 找所有 CREATE TABLE IF NOT EXISTS / ALTER TABLE → diff 字段
- 不一致即 fail，evidence 列出缺漏

Planner 可在 `fl_create.validation_criteria` 里加 `{id: 'vc-schema-drift', type: 'automated', cmd_template: 'schema-drift'}`，框架认识 `cmd_template` 字段并跑内置检查。

**scope_files**：

- `server/harness/routes/harness.ts`（fl_validate 路由扩展认 cmd_template）
- `mcp-server/harness_tools.py`（schema-drift 实现）
- `mcp-server/test_harness_tools.py`

---

### F-N5 — report_gen schema 拒绝 placeholder payload 【low / XS，与 F-N1 合并】

**症状**：G-I8 首次 submit_completion 传了 'test' placeholder 报告，事后才补完整。

**修复方案**：`report_gen` schema 加：

- `taskDescription` 长度必须 >= 50 且不允许出现 "test"/"placeholder"/"TODO" 字面（大小写不敏感）
- `changedFiles` 必须非空（除非显式 `noChangesIntended: true`）
- `testResults` 必须有至少一个 `{ name, status }` 条目

**scope_files**：

- `mcp-server/harness_tools.py`（与 F-N1 共改 schema 校验，合并提交）
- `mcp-server/test_harness_tools.py`

---

### F-I6+I7 合并 — fl_validate 加 spec-drift 检测器 【medium / M】

**症状**：spec drift（W2 spec §3c 字面 `overall|...` vs 实现 `session|day|week`）目前完全依赖 Generator 自报 + Evaluator 人审。需要自动托底。

**修复方案**：fl_validate 框架（F-I6+I7 合并落地）加内置 vc 模板 `vc-spec-drift`：

- 输入：FL 的所有 commit + FL 关联 spec 文件路径（`fl_create` 新字段 `spec_ref`）
- 算法：
  1. 解析 spec 文件抽取关键名词（函数名、字段名、常量名、配置项；正则 + tree-sitter）
  2. grep 这些关键名词在 commit diff 中的出现 → 若 spec 提到的名词在实现中出现但定义不同（例如 spec 说 enum X 是 a|b|c，实现是 d|e|f）→ flag drift
  3. 返回 `{ specRef, mismatchType, evidence }` 列表
- 输出与 Generator 自报的 `payload.specDrift` 取并集；自动检测到但 Generator 未声明的 = severity high
- 检测器是 best-effort（grep 启发式），漏报不算 bug，误报由 Evaluator 人审

**scope_files**：

- `server/harness/database/harness-db.ts`（fl_create 加 spec_ref 列）
- `server/database/init.sql`（同步加列）
- `server/harness/routes/harness.ts`（fl_validate 路由实现）
- `mcp-server/harness_tools.py`（fl_create schema + spec-drift 算法）
- `mcp-server/test_harness_tools.py`
- `server/__tests__/regressions/harness-spec-drift.test.ts`（新增）

---

### F-I8-2 — on_resolve_callback 依赖解除自动派单 【medium / M，依赖 F-I2-2】

**症状**：依赖解除 Sprint 2 已能主动通知 Planner，但 Planner 仍需手动调 new_generator。完全自动化下一步：依赖解除自动派单。

**修复方案**：

- `add_dep` 接 `on_resolve: 'notify' | 'auto_dispatch'` 字段（默认 'notify' 即 Sprint 2 行为）
- `auto_dispatch` 时，依赖解除自动调 `new_generator` 派 source feature，参数从 source feature 的 `dispatch_brief` 字段拿（Planner 在 fl_create / fl_add_feature 时预存）
- 依赖解除 + auto_dispatch：harness 后台启动 Generator + 给 Planner 一条 system-reminder 告知"已自动派 G-xxxx"（不阻塞 Planner，事后审计可见）
- 任何错误（创建 sub-worktree 失败、parent session 不在）则回退到 notify 模式
- 强烈依赖 F-I2-2 隔离稳定后做（否则自动派单可能在不稳定环境产生连锁污染）

**scope_files**：

- `server/harness/database/harness-db.ts`（feature_dependencies 加 on_resolve 列 + features 加 dispatch_brief 列）
- `server/database/init.sql`（同步加列）
- `server/harness/routes/harness.ts`（submit_evaluation handler 加自动派单分支）
- `mcp-server/harness_tools.py`（add_dep + fl_create schema）
- `mcp-server/test_harness_tools.py`
- `server/__tests__/regressions/harness-auto-dispatch.test.ts`（新增）

---

## 实战分批

| 批               | Features                                 | 类型      | 说明                                          |
| ---------------- | ---------------------------------------- | --------- | --------------------------------------------- |
| **Batch 1 并行** | F-N1+N5（合并）、F-N2、F-N3              | XS-S 独立 | 3 个 Generator 并行；safe_commit 已是常规手段 |
| **Batch 2 串行** | F-I6+I7（fl_validate 框架 + spec-drift） | M         | 必须先建框架                                  |
| **Batch 3 串行** | F-N4（schema-drift 接入 fl_validate）    | S         | 依赖 Batch 2                                  |
| **Batch 4 单跑** | F-I2-2                                   | L         | 架构改动，单跑 + Evaluator 重点审             |
| **Batch 5 单跑** | F-I8-2                                   | M         | 依赖 Batch 4 隔离稳定                         |

总 commit 估计 **15-18**。

---

## 路线图剩余（Sprint 4 / Backlog）

| ID       | 标题                                                                            | Effort |
| -------- | ------------------------------------------------------------------------------- | ------ |
| I3-3     | 真正移除 session_id 旧名（Sprint 2 仅 deprecation；本批延后是因为下游迁移尚浅） | S      |
| (新发现) | Sprint 3 实战可能暴露的更多 N 级反馈                                            | 待定   |
| (远期)   | PGE Multi-FL 并行调度（同时跑 2+ FL）                                           | L      |

---

## 验收（FL 级 vc-\*）

| ID                        | 描述                                                           | 类型                    |
| ------------------------- | -------------------------------------------------------------- | ----------------------- |
| vc-quality-check          | `npm run check` 全过                                           | automated cmd           |
| vc-python-tests           | `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过 | automated cmd           |
| vc-no-main-writes         | 主 worktree clean                                              | automated cmd           |
| vc-conventional-commits   | fix/feat/refactor/docs(harness) 前缀                           | behavioral              |
| vc-no-scope-creep         | git diff main..HEAD 不超 scope_files                           | automated diff          |
| vc-fl-validate-dogfood    | 用本批次落地的 fl_validate 跑本 FL 自身的 vc-\*，全过          | automated cmd (dogfood) |
| vc-sub-worktree-lifecycle | F-I2-2 跑完后 `.subs/` 与 `.subs-archive/` 都为空（无残留）    | automated cmd           |

## 实施纪律（本批次必须遵守）

- ✅ 只改 scope_files 列出的文件
- ✅ 修改 Python (mcp-server/) 后必须 `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过
- ✅ 修改 TS / JS 后必须 `npm run check`（typecheck + lint + format）全过
- ✅ 所有 Generator commit 必须用 safe_commit（Sprint 1 落地的 MCP 原语）
- ✅ F-I2-2 必须单跑批，禁止与其他 G 并行（避免 lock 死锁未充分测试）
- ✅ F-I2-2 落地后，剩余批次开始享受 sub-worktree 真正隔离
- ✅ 改 generator.md / planner.md 时同步检查 `server/templates/ai-master-*.md` 是否还有相关引用（生成式文件不改源）
- ✅ jest fixture 涉及真实 git 必须用 F-N3 落地的 `scrubbedGitEnv()`
- ❌ 不动 Sprint 1/2 已 approve 的 60+ commit
- ❌ 不改主 worktree
- ❌ 不动 dev-server.json schema 外的部分 / CLAUDE.md / AGENT.md / .claude/settings.json / server/templates/ai-master-\*.md
- ❌ 不重启 dev server（由用户手动决定时机）
- ❌ 不真正移除 session_id 旧名（是 Sprint 4 候选）
- ❌ 不合并 feature/pge-v2-upgrade 到 main（由用户手动决定时机）

---

## 成功标准

Sprint 3 结束时：

1. 每个新派的 Generator 启动在独立 sub-worktree；report_gen 时自动 cherry-pick 回主，sub 自动清理
2. cherry-pick 冲突场景下 sub 保留 + Planner 收到带路径的明确指引，POST /sub-worktree/finalize 可手动收尾
3. Generator 报告里若有未声明的 spec drift，schema 拒绝 + 自动检测器（vc-spec-drift）作为兜底捕获
4. fl_validate 加 schema-drift 与 spec-drift 两个内置模板，Planner 可在 fl_create 直接引用
5. fl_create 默认 max_iterations 按 feature count 自动算
6. report_gen schema 拒绝 placeholder payload
7. 公共 scrubbedGitEnv() utils 落地 + 现有 3 个 jest fixture 重构使用 + generator.md 提示
8. add_dep 支持 on_resolve='auto_dispatch'，依赖解除自动派 Generator + 通知 Planner

预期效果：Sprint 3 完成后，PGE 在并发安全、自动验收、闭环托底三个维度都达到生产级；下一轮跑 5+ 并行 Generator 真正可行。
