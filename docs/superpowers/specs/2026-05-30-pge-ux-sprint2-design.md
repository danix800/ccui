# PGE UX Sprint 2 改进设计

> 来源：基于 Sprint 1 (`2026-05-30-pge-ux-sprint1-design.md`) 完成后剩余路线图。
> 范围：Sprint 1 收口后剩下的 P1/P2/P3 全部 6 项一次拿下。
> 目标：把 PGE 闭环自动化到位（Evaluator 验证可信、依赖自动通知、收尾自动验收），并消除最后一处命名歧义。

---

## 背景

Sprint 1 把 Planner 每循环切注意力次数从 5-9 降到 1-2。剩余 6 项摩擦点：

- **I4** dev server 与 PGE 提交脱节 → Evaluator live HTTP 验证假绿/假红
- **I7** 缺 `fl_validate(fl_id)` 闭环 vc-\* 验收 → 每 FL 收尾 Planner 手动重写
- **I8** 依赖解除不主动通知 → Planner 轮询切换批次
- **I3-2** session_id 一词多义只做了 docstring（Sprint 1），运行时参数名仍含糊
- **I6** 计划文档与 PGE 实现飘移缺自动比对（W2 spec §3c 字面 vs 实现 session/day/week 是典型）
- **I10** "workflow" 关键词 nudge 与 PGE 原语重叠 → Planner 上下文里被误导

---

## Sprint 2 范围（6 条 issue）

### I4 — Dev server 与 PGE 提交脱节致 Evaluator 验证假绿/假红 【high / S】

**症状**：

- PGE v2 / Sprint 1 期间，dev server 启动后跑 commit `4fb7fbb`，分支 HEAD 早已推进 30+ commit
- Evaluator live curl 校验 F5 看不到 404 → 误以为 source 错误，被迫退回信任 jest
- E2/E3 都触发，且 Planner 不能自主重启（需 active_sessions 无其他会话）

**修复方案**：

1. **`.claude-code-ui/dev-server.json` 加字段**：
   - `headCommit`：worktree HEAD 的短 SHA（dev-manager.js 启动时写入）
   - `headCommitAt`：HEAD commit 时间戳
2. **`active_sessions` 增强**：返回结构里加 `serverCommit` 与 `branchHead`，若两者不一致显示 `commitsBehind: N`
3. **`report_eval` 自动比对**：
   - Evaluator 提交时，对比 dev server commit 与 FL HEAD commit
   - 不一致时在 phase2 issues 里加一条 `severity=info, category=audit, message="dev server is N commits behind; live HTTP verifications may not reflect committed source"`
   - 不阻塞 approve，仅作为审计提示

**验收**：

- `active_sessions` 返回包含 `serverCommit` 与 `commitsBehind`（手动验证：worktree 提交一次新 commit 后字段更新）
- 故意在 dev server stale 状态下提交一次 `report_eval`，response 里能看到 info issue 注明 N commits behind
- jest regression 模拟"server commit ≠ FL HEAD"路径，断言 info issue 注入

**scope_files**：

- `scripts/dev-manager.js`（写 headCommit）
- `server/harness/routes/harness.ts`（active_sessions 增强 + report_eval 自动比对）
- `mcp-server/harness_tools.py`（active_sessions 输出展示 + report_eval 信息透传）
- `server/__tests__/regressions/harness-dev-server-stale.test.ts`（新增）

---

### I7 — 新增 `fl_validate(fl_id)` 闭环 vc-\* 验收原语 【high / M】

**症状**：

- 每 FL 收尾，Planner 手动跑 `npm run check` / `cd mcp-server && pytest` / `git status` / `git diff` 验证 5 个 vc-\*
- 逻辑模板化，每个 Planner 重写
- 子 Planner 反馈：「这是 PGE 闭环最后一公里」

**修复方案**：

1. **新增 MCP 原语 `fl_validate(feature_list_id)`**：
   - 读取该 FL 的 `validation_criteria`
   - 对每个 criterion 按 type 分发：
     - `automated` + 含命令字段（如 `cmd: "npm run check"`）→ 在 worktree 执行 + 抓 exit code
     - `automated` + 含 git 比对（如 `diff_filter: "vc-no-scope-creep"` 自动展开为 `git diff <merge_base>..HEAD --name-only` vs scope_files 并集）
     - `behavioral` → 直接标 `skip` 让 Planner 人审
   - 返回结构化：`{ criterion_id, type, status: pass|fail|skip, evidence, duration_ms }`
   - 命令必须在 sandbox 模式跑（read-only 文件系统挂载 + 5 分钟 timeout），防 Evaluator 引导误用
2. **`fl_create` schema 扩展**：`validation_criteria[].cmd` 可选字段、`validation_criteria[].diff_filter` 可选字段
3. **`report_eval` 集成**：Evaluator submit 时可选自动调一次 `fl_validate`，结果作为 phase1 附录

**验收**：

- `fl_validate(fl_id)` 对 PGE Sprint 1 这种 FL 能跑通 vc-quality-check（npm run check）、vc-python-tests（pytest）、vc-no-scope-creep（git diff），返回 per-criterion 结果
- `fl_create` 接受新字段 `cmd`/`diff_filter`，schema 验证通过
- pytest 含 3 case：纯 automated cmd / 纯 diff_filter / 混合
- jest regression：模拟一个 FL，跑 `fl_validate` 应返回 5 条 vc-\* 验证结果

**scope_files**：

- `server/harness/database/harness-db.ts`（validation_criteria 字段扩展）
- `server/harness/routes/harness.ts`（POST /fl/{id}/validate 路由）
- `mcp-server/harness_tools.py`（fl_validate MCP 工具 + fl_create schema）
- `mcp-server/test_harness_tools.py`（3 case）
- `server/__tests__/regressions/harness-fl-validate.test.ts`（新增）

---

### I8 — 依赖解除主动通知 Planner 【high / S】

**症状**：

- F-I2 依赖 F-I9 / F3 依赖 F1+F2，依赖解除后 Planner 不知道
- Planner 靠"我刚 approve 了 F-X, 该派 F-Y 了"自己记忆
- 子 Planner 反馈：每批 dispatch 间轮询 2-3 次

**修复方案**：

1. **`report_eval` recommendation=approve 时**：
   - DB 层：把 `feature_dependencies` 中 source 还未启动且全部依赖已 approve 的 feature 列出来
   - 通过 `send_msg` 主动推送给 FL 的 `owner_session_id`（Planner），消息体：「Dependency satisfied → feature_item_id: <X>, ready to dispatch」
2. **避免风暴**：同 Planner 多个 dependency 一次解锁时合并为单条消息，列表显示
3. **可关闭**：在 `fl_create` 接 `auto_dispatch_notify: bool = True` 字段，便于退化测试

**验收**：

- 手动场景：创建 FL with dep A→B，approve A 的 evaluator report 后，Planner session 收到 system-reminder 含 "ready to dispatch B"
- 同时解锁多个 feature 时合并为一条消息
- `auto_dispatch_notify=False` 时不推送

**scope_files**：

- `server/harness/database/harness-db.ts`（查询"可派单 feature"逻辑）
- `server/harness/routes/harness.ts`（submit_evaluation handler 内增加推送步骤）
- `mcp-server/harness_tools.py`（fl_create schema）
- `mcp-server/test_harness_tools.py`（2 case：单依赖 / 多依赖合并）
- `server/__tests__/regressions/harness-dependency-notify.test.ts`（新增）

---

### I3-2 — 硬重命名 session_id 参数 【high / M】

**症状**：Sprint 1 给每个 `session_id` 入参加了 docstring 标注，但参数名仍叫 `session_id`，调用者每次仍需查 docstring。

**重命名方案（硬切，旧名 deprecation）**：

| 原                                                  | 新                                           | 涉及函数               |
| --------------------------------------------------- | -------------------------------------------- | ---------------------- |
| `fl_create(session_id)`                             | `owner_session_id`                           | create_feature_list    |
| `add_criteria(session_id)`                          | `caller_session_id`                          | add_criteria           |
| `update_feature(session_id)`                        | `caller_session_id`                          | update_feature         |
| `get_feature_list(session_id)`                      | `owner_session_id`                           | get_feature_list       |
| `get_feature_stats(session_id)`                     | `owner_session_id`                           | get_feature_stats      |
| `submit_completion(session_id)`                     | `generator_session_id`                       | submit_completion      |
| `submit_evaluation(session_id, related_session_id)` | `evaluator_session_id, generator_session_id` | submit_evaluation      |
| `get_report(session_id)`                            | `target_session_id`                          | get_report             |
| `safe_commit(session_id)`                           | `caller_session_id`                          | safe_commit            |
| `delete_harness_session(session_id)`                | `target_session_id`                          | delete_harness_session |
| `submit_validation(session_id)`                     | `validator_session_id`                       | submit_validation      |

**实施方式**：

1. 每个工具函数签名同时接受新名 + 旧名（旧名标 `Optional[str] = None`）
2. 旧名传入时 emit 1 行 `logger.warning("Deprecated: session_id → <new_name>, will be removed in Sprint 3")`，函数内自动映射
3. 工具 docstring 顶部加 `**Deprecated 字段**：session_id → <new_name>`
4. SESSION_ID_GLOSSARY（Sprint 1 加的）增加 deprecation 章节
5. Sprint 3 才会真正移除旧名（不在本批次）

**验收**：

- 11 个工具签名全含新名 + 旧名
- 旧名调用走通但产生 deprecation warning（pytest 用 `caplog` 捕获）
- 新名调用零 warning
- 文档 + glossary 同步
- 不破坏现有调用方（list_reports / pge_summary / pge_analytics 内部调用）

**scope_files**：

- `mcp-server/harness_tools.py`（11 工具签名 + 内部互调修正）
- `mcp-server/test_harness_tools.py`（新增 deprecation warning 测试 + 现有测试用例迁移到新名一半作为示范）

---

### I6 — Spec drift 自动比对 【medium / S】

**症状**：

- W2 spec §3c 写 `overall|project|month|item_count_bucket`，实现是 `session|day|week`
- F3 完成前无人察觉，合并前体检才抓到
- 子 Planner 反馈：完成实现时往往已经飘移

**修复方案**：

1. **`report_gen.payload.specDrift` 字段**（可选）：Generator 自报「我改了 X 但 spec 没改」
   - 字段类型：`[{ specRef: "path/to/spec.md#section", impl: "what I actually did", suggestion: "spec 应改为 X" }]`
2. **`generator.md` Mandatory Discipline 加 Rule 8**：「实现完成时如发现 spec 与代码不一致，必须在 `specDrift` 字段如实声明」
3. **Evaluator role template 加比对清单**：在 phase2 增加「Spec drift check：拉取 Generator 报告里的 specDrift；用 spec 文件搜原始定义；对比，若有未声明的 drift，issues 里加 medium 项」

**验收**：

- `report_gen` accept `specDrift` 字段，schema 校验通过
- generator.md 含 Rule 8 + 示例
- evaluator.md phase2 含 spec drift 检查清单
- pytest 含 1 case 验证 schema 接受新字段

**scope_files**：

- `mcp-server/harness_tools.py`（report_gen schema 扩展）
- `mcp-server/test_harness_tools.py`（1 case）
- `server/harness/roles/generator.md`（Rule 8）
- `server/harness/roles/evaluator.md`（spec drift 检查清单）

---

### I10 — PGE Planner role 静默 workflow nudge 【low / XS】

**症状**：

- 用户提"workflow"关键词时系统推 system-reminder "use Workflow tool"
- 但 PGE Planner 上下文里 PGE 原语本身就是 workflow，起 Workflow 工具会并行另一个调度
- 本会话被推三次

**修复方案**：

1. 在 PGE 角色（planner / generator / evaluator / validator）的注入逻辑里，检测当前 session role，注入一行抑制提示：
   - 文本：「You are operating in PGE role <X>. send_msg + PGE primitives are your callback channel — do NOT invoke the Workflow tool in response to user "workflow" mentions. Use PGE primitives instead.」
2. 优先位置：`server/harness/role-injector.ts`（角色注入器末尾追加一段）

**验收**：

- role-injector 输出末尾含该抑制段
- 子 Planner 收到的 initial_message（用 Sprint 1 派单方式启动一次测试 session）能看到抑制提示
- 不影响 PGE 原语行为

**scope_files**：

- `server/harness/role-injector.ts`

---

## 路线图剩余（Sprint 3 / Backlog）

| ID         | 标题                                                         | Effort |
| ---------- | ------------------------------------------------------------ | ------ |
| I3-3       | 真正移除 session_id 旧名（Sprint 2 仅 deprecation）          | S      |
| I2-2       | 真正彻底的并行 Generator 隔离：sub-worktree per Generator    | L      |
| I8-2       | on_resolve_callback：依赖解除时不仅通知 Planner 还能自动派单 | M      |
| I6+I7 合并 | specDrift 自动检测纳入 fl_validate 框架                      | M      |

---

## 实施纪律（本批次必须遵守）

- ✅ 只改 scope_files 列出的文件
- ✅ 修改 Python (mcp-server/) 后必须 `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过
- ✅ 修改 TS / JS 后必须 `npm run check` 全过
- ✅ I3-2 与 I7 都改 `mcp-server/harness_tools.py` 大幅改动，依赖排序串行
- ✅ I4 与 I8 都改 `server/harness/routes/harness.ts`，依赖排序串行
- ✅ 改 generator.md / evaluator.md / planner.md / role-injector.ts 时同步检查 `server/templates/ai-master-*.md` 是否还有相关引用（生成式文件不改源）
- ✅ 多 Generator 共享同一 worktree 时，强制用 Sprint 1 落地的 `safe_commit` MCP 原语，禁止 `git add` / `git commit` 裸调
- ❌ 不动 PGE v2 主线 + Sprint 1（前 55 commit 都已 approve）
- ❌ 不改主 worktree
- ❌ 不动 dev-server.json schema 外的部分 / CLAUDE.md / AGENT.md / .claude/settings.json
- ❌ 不真正移除 session_id 旧名（那是 Sprint 3）

---

## 拆分与依赖建议

| Feature | Issue               | scope_files 关键交集               | 建议                             |
| ------- | ------------------- | ---------------------------------- | -------------------------------- |
| F-I10   | I10 静默 nudge      | role-injector.ts                   | 独立 / 最先派                    |
| F-I6    | I6 spec drift       | harness_tools.py + roles           | 与 I3-2 排在不同批次             |
| F-I8    | I8 依赖通知         | routes/harness.ts                  | 与 I4 串行                       |
| F-I4    | I4 dev server stale | dev-manager.js + routes/harness.ts | 与 I8 串行                       |
| F-I7    | I7 fl_validate      | 大改 harness_tools.py + db         | I7 与 I3-2 共改 harness_tools.py |
| F-I3-2  | I3-2 重命名         | 大改 harness_tools.py              | 最后做（避免与 I7 三方冲突）     |

**推荐 3 批**：

- **批 1 并行**：G-I10（role-injector 一行）+ G-I6（generator/evaluator.md + 单 schema 扩展）
- **批 2 并行**：G-I4（dev-manager.js + routes 一节）+ G-I8（routes 另一节）—— scope 在 routes/harness.ts 略有交集但 I4 改 active_sessions/I8 改 submit_evaluation，可错开
- **批 3 串行**：G-I7 → G-I3-2 （都重改 harness_tools.py，I7 加新工具，I3-2 改所有签名；I7 先以稳定签名落地，I3-2 后扫一遍）

---

## 成功标准

Sprint 2 结束时：

1. dev server commit 与 FL HEAD 不一致时，Evaluator 报告自动注入 info issue
2. `fl_validate(fl_id)` 可用，能跑 automated vc-\* 并返回 per-criterion 结果
3. approve 后依赖解除有主动 system-reminder 推送
4. 11 个 MCP 工具的 session_id 参数全有专属新名，旧名 deprecation warning
5. `report_gen.payload.specDrift` 可用，generator.md + evaluator.md 含约束
6. PGE 角色 initial_message 末尾含 workflow nudge 抑制段

预期效果：Sprint 2 完成后，Planner 在 PGE 闭环里基本不需要手工跑命令、不需要轮询依赖、不需要担心 dev server 假绿。
