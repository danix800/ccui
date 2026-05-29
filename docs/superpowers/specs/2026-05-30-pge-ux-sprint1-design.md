# PGE UX Sprint 1 改进设计

> 来源：基于 `2026-05-28-pge-v2-upgrade-design.md` 修复完成后，主 Planner 与子 Planner 各自独立的 PGE 工作流体验复盘，合并去重后产出本 spec。
> 优先级：本文档仅包含 Sprint 1（P0 + 两条 XS role-template 烘培），共 5 条 issue。Sprint 2 / Backlog 不在本批次。
> 目标：把 Planner 每个 PGE 循环切换注意力的次数从 5-9 次降到 1-2 次。

---

## 背景

PGE v2 升级（22 commit 累积在 `feature/pge-v2-upgrade`）端到端跑了：

- 2 个 FL（`fl-e1251feeb582` 5 features + `fl-b6c2411de73a` 4 features）
- 4 个 Generator + 4 个 Evaluator + 1 个子 Planner
- 全部 approve，零返工

但每个 PGE 循环中，Planner 反复踩到几类摩擦点。两位 Planner 独立反馈在 **I1（get_report 检索失败）/ I2（Husky 并发安全）/ I5（scope 切分按位置漏改）** 三处完全共识，验证为真问题。

本 Sprint 聚焦消解这些高频痛点；其余 Sprint 2 / Backlog 项见末尾"路线图节选"。

---

## Sprint 1 范围（5 条 issue）

### I1 — `get_report` 在 evaluator / generator session_id 下返回空 【critical / M】

**症状**：

- 主 Planner：E1 评审完成、消息显式说 `rpt-2adf0f28ba17` 已创建，但 `get_report(session_id=evaluator_app_id)` 返回 `No reports found`
- 子 Planner：E-A 回调里用占位符 `session_id='EVALUATOR_SELF'`，换成 evaluator app id 也空；最后只能信任回调里的人话摘要、跳过结构化报告审计
- E3 复现 `Planner session info not found in feature list`，FL 创建时 `session_id` 就是 Planner 自己

**根因猜测**：`session_id` 在 `harness_reports` / `feature_lists` / `harness_sessions` / `app_sessions` 之间映射层级不一致。FL 存的可能是 `app_sessions.id`，而 reports 表索引的可能是 `harness_sessions.id`，或反之。

**修复方案（择优）**：

1. **DB 层**：`harness_reports` 写入时同时索引 `(app_session_id, harness_session_id, report_id)` 三键。`get_report(session_id)` 内部按三种维度依次查表。
2. **新增 MCP 原语**：`list_reports(feature_list_id=...)` 兜底——给 FL ID 即可列出该 FL 下所有 report，无需先知道 session_id。
3. **回调模板**：harness 在派单时自动填充已解析的 `harness_session_id`，禁止占位符。

**验收**：

- 用任一已存在 report 的 `app_session_id` 或 `harness_session_id` 调 `get_report` 都能取到
- `list_reports(feature_list_id='fl-xxx')` 返回该 FL 下所有 report ID / 类型 / 时间戳
- 现有 `get_report(session_id)` 行为兼容（已有调用者不破坏）

**scope_files**：

- `server/harness/database/harness-db.ts`（写入索引 + 三种查询路径）
- `server/harness/routes/harness.ts`（list_reports 路由）
- `mcp-server/harness_tools.py`（list_reports MCP 工具 + get_report 多键 fallback）
- `mcp-server/test_harness_tools.py`（新增 3 案例：按 app_id / harness_id / report_id 查询）
- `server/__tests__/regressions/harness-report-lookup-multi-key.test.ts`（新增）

---

### I2 — Husky lint-staged 不隔离 staged files，并行 Generator commit 互相裹挟 【critical / M】

**症状**：

- G-A 首次 commit 被 lint-staged 钩子裹入了 G-B 并行修改的 docs 文件
- 必须 `git reset --mixed HEAD~1` + stash 才恢复
- 两位 Planner 都触发：每次并发 dispatch 都中招

**根本约束**：lint-staged 默认对 `git diff --cached` 的范围运行，但 prettier 会改未 staged 文件；多 Generator 在同一 worktree 时，A 的 prettier 把 B 的 WIP 一起改了。

**修复方案**：

1. **新增 MCP 原语 `safe_commit(session_id, files, message)`**：
   - 自动 `git stash --keep-index --include-untracked` 隔离别人的 WIP
   - 用显式路径 `git add <files>`（绝不 `git add -A`）
   - 运行 `git commit -m <message>`（pre-commit hook 此时只看到本 session 的改动）
   - `git stash pop`（恢复别人的 WIP）
   - 失败时回滚到调用前状态

2. **Generator role template (`server/harness/roles/generator.md`) 加纪律段**：
   - 「多 Generator 并行同 worktree 时，commit 前必须用 `safe_commit` 原语，禁止直接 `git add` / `git commit`」
   - 「禁止 `git add -A`、`git add .`，必须显式路径」
   - 如果 `safe_commit` 不可用，必须先 `git stash -u` 隔离

**验收**：

- `safe_commit` 在两个 worktree（一个干净 / 一个有未 staged WIP）下都能正确 commit + 恢复
- 模拟两个 Generator 在 fixture worktree 内交替 commit，互不污染（regression test）
- generator.md 含纪律段且引用 `safe_commit`

**scope_files**：

- `mcp-server/harness_tools.py`（safe_commit 实现）
- `mcp-server/test_harness_tools.py`（fixture 测试）
- `server/harness/roles/generator.md`（纪律段）

---

### I3 — `session_id` 一词多义（docstring 阶段）【critical / S】

**症状**：MCP 工具签名里 `session_id` 在不同工具下指不同实体：

- `fl_create(session_id)` → Planner 自己
- `report_gen(session_id)` → Generator 自己
- `report_eval(session_id)` → Evaluator 自己
- `get_report(session_id)` → 目标角色（要查谁的）
- `new_generator(parent_app_session_id)` → 调用方（Planner）

每次调用都需二次确认。这也是 I1 占位符失效的根因。

**本 Sprint 范围（XS）**：仅做文档与 schema 标注，不改参数名。

1. 每个 MCP 工具的 docstring 顶端用一行加粗明确写：「`session_id` 此处指 X 角色的 app session ID」
2. JSON schema 的 `description` 字段同步该说明
3. 在 `mcp-server/harness_tools.py` 顶部加一个常量说明区，列出所有 session_id 类参数的含义对照表

**Sprint 2 才做**：参数重命名为 `owner_session_id` / `generator_session_id` / `target_session_id`，旧名 deprecation warning（不在本批次）。

**验收**：

- 每个含 `session_id` 参数的 MCP 工具，docstring 都明示指代角色
- ccui_action `help` 命令返回的工具签名包含该说明
- 在 `mcp-server/harness_tools.py` 顶部能找到对照表常量（用于 contributor 快速参考）

**scope_files**：

- `mcp-server/harness_tools.py`（每个工具 docstring + 顶部对照表）

---

### I5 — Planner role template 加「scope_files 按概念聚合」纪律段【high / XS】

**症状**：

- W2 改 spec §3c group_by 那行 + W3 改代码 byBucket
- 结果 spec L230 示例 JSON 里 `completion.byBucket` 漏改，G-C 抓出后由主 Planner 补 commit `758b71e7`
- 根因：Planner 按"行号位置"声明 scope_files 而非按"语义概念"

**修复方案**：
在 `server/harness/roles/planner.md`（若不存在则查实际 planner template 路径）加一段：

> **scope_files 必须按概念聚合，不能按位置切分。**
>
> 任何一处概念（一个字段名、一个 API、一个常量、一个流程）的所有出现位置——代码、类型、测试、示例、文档——必须一次性圈进同一个 feature 的 scope_files。
>
> 反例（W2/W3）：W2 只圈了 spec §3c group_by 那一行，W3 只圈代码；结果 spec L230 示例 JSON 里漏改了 byBucket 位置，事后补 commit 758b71e7。
>
> 检查清单：
>
> - 是否 grep 过该概念在整个仓库的所有出现？
> - 测试 fixture / spec 示例 / 文档说明是否包含？
> - 宁可两个 feature 的 scope_files 局部重叠（用依赖串行执行），也不要留缝。

**验收**：

- planner role template 含该段
- 段落含具体 W2/W3 反例
- 含可执行的检查清单（grep / fixture / spec / doc 四项）

**scope_files**：

- `server/harness/roles/planner.md`（若不存在则查实际生成 planner brief 的路径，可能是 `mcp-server/harness_tools.py` 内的 PLANNER_TEMPLATE 常量）

---

### I9 — Generator brief boilerplate 烘入 role template 【high / XS】

**症状**：每次派 Generator，brief 里都要重复 1-2 KB 的纪律性文本：

- 「只改 scope_files」
- 「逐项 fl_update(in_progress → completed)」
- 「禁止批量更新」
- 「逐项 commit，禁止 git add -A」
- 「fl_stats 确认无 pending 后 report_gen」
- 「report_gen payload 含 changedFiles / testResults / notes / knownIssues」
- 「send_msg 回调 Planner」

这些是 Generator 角色固有的纪律，不是任务特化内容，应烘进 role template。

**修复方案**：

1. 阅读现 `server/harness/roles/generator.md`，把现有 Planner brief 里反复出现的纪律段提取并烘入
2. 新增一节「Mandatory Discipline」涵盖上述 7 条
3. Planner brief 只需描述「what to change」（任务范围、约束、上下文）

**验收**：

- generator.md 含 Mandatory Discipline 节
- 现有 9 个 Generator 已用过的 brief（FL fl-e1251feeb582 + fl-b6c2411de73a 的 10 个派单）若按新模板重写，纯任务部分应能压缩到 < 500 字
- 这条与 I2 的纪律段不冲突（I2 是 commit 子项，I9 是全流程清单），合并提交

**scope_files**：

- `server/harness/roles/generator.md`

---

## 路线图节选（Sprint 2 / Backlog，本批次不做）

| ID          | 标题                                            | Priority | Effort |
| ----------- | ----------------------------------------------- | -------- | ------ |
| I4          | Dev server 与 PGE 提交脱节致 Evaluator 验证失真 | P1       | S      |
| I7          | 缺 `fl_validate(fl_id)` 闭环 vc-\* 验收原语     | P1       | M      |
| I8          | 依赖解除不主动通知 Planner                      | P1       | S      |
| I3 第二阶段 | 参数重命名 owner/generator/target_session_id    | P1       | M      |
| I6          | 计划文档与 PGE 实现飘移缺自动比对               | P2       | S      |
| I10         | "workflow" 关键词 nudge 与 PGE 原语重叠         | P3       | XS     |

---

## 实施纪律（本批次必须遵守）

- ✅ 只改 scope_files 列出的文件
- ✅ 修改 Python (mcp-server/) 后必须 `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过
- ✅ 修改 TS / JS 后必须 `npm run check`（typecheck + lint + format）全过
- ✅ I1 与 I2 都涉及 `mcp-server/harness_tools.py`，需要依赖排序串行（I3 也改同文件，但只改 docstring，最后合入风险最小）
- ✅ 改 generator.md / planner.md 时同步检查 `server/templates/ai-master-*.md` 是否还有相关引用（生成式文件不改源）
- ✅ 多 Generator 共享同一 worktree 时，commit 前先 `git stash -u` 隔离别人 WIP（I2 修复前的临时兜底）
- ❌ 不动 PGE v2 主线修复（F1-F5、W1-W4 + docs sync 共 22 个 commit 都已 approve）
- ❌ 不改主 worktree
- ❌ 不动 dev-server.json / CLAUDE.md / AGENT.md / .claude/settings.json

---

## 成功标准

Sprint 1 结束时：

1. 一次 `get_report` 调用能用 evaluator app session ID 直接取到对应 report，无 "No reports found"
2. `safe_commit` 原语可用，且 generator.md 强制要求并行 dispatch 用它
3. `help` 命令查看任一 MCP 工具的 `session_id` 参数都能立即看到角色归属说明
4. planner role template 含 W2/W3 反例与 grep 检查清单
5. generator.md 含 Mandatory Discipline 节，新派单 brief 任务部分 < 500 字

预期效果：下一次跑 PGE，Planner 每循环切注意力次数 5-9 → 1-2。
