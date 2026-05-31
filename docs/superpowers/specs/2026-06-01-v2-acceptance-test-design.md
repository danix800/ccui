# PGE v2 验收测试设计

> 来源：feature/pge-v2-upgrade 累计 103 commits 横跨 Sprint 1-5，已无人能独自掌握全貌。需要用 PGE workflow 自身（dogfood）跑一遍端到端测试，同时验证两件事：
>
> 1. **V2 升级实现质量**：A1-A9（MCP workflow）、B1-B6（前端浮窗）、C1-C4（session 基础设施重写，Sprint 5 重点）是否真的可用
> 2. **PGE workflow 本身**：流程卡点、不顺、错乱等 meta-issue 在密集使用下是否暴露
>
> 失败判定：测试任务能否走通即门槛。小问题改了即可；大问题（workflow 干脱、状态错乱、必须人工干预才能推进）让 V2 升级被判失败。

---

## 背景

`feature/pge-v2-upgrade` 累计 103 commits：

| 阶段       | 大致 commits | 主要新功能                                     |
| ---------- | ------------ | ---------------------------------------------- |
| Sprint 1-2 | ~60+         | PGE harness 基础、metrics、watchdog、analytics |
| Sprint 3   | ~10          | safe_commit、sub-worktree 隔离、N3/N4          |
| Sprint 4   | ~10          | dispatch envelope、auto-dispatch、F-S1/U1/U2   |
| Sprint 5   | 18           | Session Orchestrator 抽取、ESLint guard        |
| Hygiene    | 1            | .gitignore 补 .subs/                           |

Sprint 5 把 session 创建/喂消息从 Express handler 抽成 `server/services/session-orchestrator.ts` 服务，所有 `new_session` / `send_msg` / harness 自动派单都走新链路。本次测试**重点回归 Sprint 5 抽取无回归**，同时全量验证 V2 新功能。

---

## 目标 & 非目标

**目标**：

1. 用 PGE workflow（fl_create + new_generator + new_evaluator + ...）自身跑 ~19 个测试 items（5 groups），覆盖 A1-A9 / B1-B6 / C1-C4 + 工程卫生 / DB 迁移 全部已落地能力
2. Generator 做"合成小任务"（不超过单次 context，避免压缩）
3. Evaluator 真正复核每个 item
4. 子 Planner 旁观记录所有 meta-issue（流程卡点/不顺/错乱）到 `docs/superpowers/v2-acceptance-meta-issues.md`
5. 不可直接观测的能力（watchdog 超时、stale handoff、context compress）用 mock + 代码调用序验证
6. 主 Planner（我）启动 agent-browser skill 验证 B1-B6 浮窗 UI
7. 测试任务全部走通 → V2 验收通过；走不通 → V2 验收失败

**非目标**：

- 不修 V2 自身实现的 bug（发现的真实 bug 进 follow-up backlog，本测试不修）
- 不再做 Sprint 5 之外的功能扩展
- 不合并 feature/pge-v2-upgrade 到 main（合并由用户单独决定）
- 不验证物理时钟相关能力（watchdog 真等 45min 等）
- 不动 test-sessions 全局项目（避免污染）

---

## 测试架构

```
┌──────────────────────────────────────────────────────────┐
│ feature/pge-v2-upgrade（本 worktree）                      │
│   ├─ 子 Planner driver 跑在这里                            │
│   ├─ 本 worktree 的 server/database/auth.db 跑测试 FL      │
│   ├─ 测试 FL 命名前缀 fl-acc-*                              │
│   ├─ Meta-issue 文档 docs/superpowers/v2-acceptance-...md  │
│   └─ 主 Planner agent-browser 验证 UI                       │
│                                                            │
└──────┬───────────────────────────────────────────────────┘
       │ Generator 物理 commit 落点（派生）
       ▼
┌──────────────────────────────────────────────────────────┐
│ feature/v2-acceptance-test（独立 worktree，永不合并）        │
│   ├─ Generator 真实写代码、safe_commit 都进这里             │
│   ├─ 测试结束整个 worktree+分支扔掉                          │
│   └─ 不污染 feature/pge-v2-upgrade 主线                     │
└──────────────────────────────────────────────────────────┘
```

**清晰分工**：

- 文档产出（spec/plan/meta-issues）落 feature/pge-v2-upgrade — 是测试任务的产出，不是测试代码
- Generator 干活的代码 commit 永远落 feature/v2-acceptance-test — 永不合并
- 测试 FL/session 在本 worktree db — 测完保留待 review

---

## 测试 FL 设计（fl-acc-\*）

总规模 ~19 items。按 V2 功能分组，每个 item 一个明确可验证的"合成小任务"。

### Group A — PGE MCP Workflow（10 items）

| Item                          | 验证目标                                                             | Generator 实际工作                                                                                                                                                                                         | 验收                                                                                  |
| ----------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| acc-A1-fl-lifecycle           | FL 创建/查询/统计/删除                                               | 调 fl_create 建 1 个含 vc-\* 的测试 FL → fl_get 验字段齐 → fl_stats 验计数 → fl_delete 软删                                                                                                                | 输出粘贴 5 个 MCP 工具调用 raw response                                               |
| acc-A2-safe-commit            | safe_commit 原语                                                     | 在派生 worktree 写 1 个 hello.txt → safe_commit 一次 → git log 验证 commit 上身                                                                                                                            | 上传 git log 输出 + safe_commit 返回值                                                |
| acc-A3-fl-validate-builtin    | vc-schema-drift / vc-spec-drift 内置检测器                           | 建带 vc-schema-drift 的 FL → fl_validate 跑 → 输出 result                                                                                                                                                  | 上传 fl_validate raw output 显示 detector 执行状况                                    |
| acc-A4-add-dep-field-write    | add_dep + on_resolve='auto_dispatch' **字段写入**                    | 建 2 个 FL → add_dep 设依赖 on_resolve='auto_dispatch' → get_deps 验字段写入 db                                                                                                                            | 上传 get_deps 输出                                                                    |
| acc-A5-pge-summary-analytics  | pge_summary + pge_analytics 聚合                                     | 对 acc-A1 完成的 FL 跑 pge_summary → 跨 fl-acc-\* 跑 pge_analytics                                                                                                                                         | 上传两个工具的 raw output                                                             |
| acc-A6-dispatch-tools         | new_generator / new_evaluator / new_validator + role injector        | 在派生 worktree 派 1 个 micro-Generator（任务："写 1 行 echo 到 t.txt 然后 safe_commit"）→ wait 完成 → 派 Evaluator 复核 → session_msgs 抓 initial_message 验 role injector 已注入 PGE 规则段              | 上传 3 个 dispatch 工具返回 + initial_message 截取（含 role 段标志字符串）            |
| acc-A7-add-dep-auto-trigger   | add_dep auto-dispatch **真触发**（不只写字段，要看 downstream 启动） | 建 upstream FL（含 1 item 标 complete）+ downstream FL（含 brief） → add_dep on_resolve='auto_dispatch' → fl_update upstream item → status='complete' → 等 ≤30s → 查 downstream 是否生成 Generator session | 上传 sessions() / active_sessions() 输出显示 downstream Generator 已起来              |
| acc-A8-watchdog-stale-handoff | watchdog stale handoff 路径（Generator 5min 完成无 Evaluator）       | 测试脚本（不 commit 主线）：mock HarnessWatchdog 配 staleHandoffMs=100ms → 造 Generator 已 complete 但无对应 Evaluator 派出场景 → run check() → 验证 stale_handoff 通知触发                                | 上传脚本 + run 输出（含 sendMessage mock 调用记录）                                   |
| acc-A9-list-reports-multi-key | list_reports + get_report 多 key 回退（target_session_id / type）    | 在 acc-A1 完成的 FL 上：跑 list_reports(fl) → 再跑 get_report(target_session_id=...) → 再跑 get_report(type='completion') → 验证三种 key 都能取到                                                          | 上传 3 个工具 raw output                                                              |
| acc-A10-brief-scope-estimate  | dispatch_brief 长度校验 + scope_files + estimate_scope budget        | 建 FL with scope_files=['server/harness/watchdog.ts'] → estimate_scope(fl=...) 验 budget 落地 → 派 Generator 时 dispatch_brief 故意写超长（>2k 字符）验 schema 校验（应 reject 或 warn）                   | 上传 estimate_scope 输出 + 超长 brief 的 new_generator 返回（error/warning 详细记录） |

### Group B — Harness 前端浮窗（B1-B6，2 items）

| Item                 | 验证目标                                              | Generator 实际工作                                                    | 验收                                |
| -------------------- | ----------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------- |
| acc-B-prep           | 准备数据                                              | 在 acc-A\* 期间产生足够多 FL/session/report，确保 UI 有内容可显示     | 报告 FL/session/report 计数         |
| acc-B-ui-screenshots | UI 验证（agent-browser 走主 Planner，不派 Generator） | 主 Planner 自接 — 用 agent-browser 截 B1-B6 6 个面板/tab，存 docs/ 下 | 6 张截图 + 文字描述每张观察到的元素 |

### Group C — Session 基础设施（4 items，Sprint 5 回归重点）

| Item                      | 验证目标                                           | Generator 实际工作                                                                                                                                                | 验收                                                                         |
| ------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| acc-C1-new-session-create | session-orchestrator.createSession in-process 路径 | 用 ccui new_session 建一个 claude 子会话发 1 条消息后立即 abort → 验证 session 进 db + 返回 appSessionId                                                          | 上传 new_session + active_sessions 输出                                      |
| acc-C2-send-msg-active    | session-orchestrator.sendMessage 走 pushableInput  | 用 send_msg 给 acc-C1 那个 session 发消息（active 状态）→ 验证 session_msgs 看到                                                                                  | 上传 send_msg + session_msgs 输出                                            |
| acc-C3-harness-in-process | harness 不再走 loopback HTTP                       | 用 fl_create + new_generator + safe_commit 完整跑通一次，确认 generator 启动不报"端口找不到"                                                                      | 上传 generator 启动日志 + grep 'http://localhost' server/harness/ 零命中证明 |
| acc-C4-ws-broadcast       | session-created / claude-response WebSocket 广播   | 测试脚本：开 WS 客户端连 ws://localhost:PORT/api/chat?token=... → 触发 new_session（acc-C1 复用）→ 捕获 ≥1 个 session-created event + ≥1 个 claude-response event | 上传 WS frame log + 验证脚本                                                 |

### Group D — 不可直接观测能力（2 items）

| Item                         | 验证目标                                                      | Generator 实际工作                                                                                                                                                  | 验收                     |
| ---------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| acc-D1-watchdog-mock         | watchdog 超时通知路径（不真等 45min）                         | 写测试脚本（不 commit 主线）：直接 import HarnessWatchdog，set generatorTimeoutMs=100ms，造一个超时 session，run check() → 验证 timed_out 状态 + sendMessage 被调用 | 上传脚本 + run 输出      |
| acc-D2-context-compress-warn | Generator context 压缩时 Evaluator 收到 warning（代码调用序） | 读 server/harness/role-injector.ts → 找到 compression warning 注入点 → 写 unit test 验注入逻辑                                                                      | 上传代码引用 + test 输出 |

---

### Group E — 工程卫生 & DB 迁移（4 items）

| Item                           | 验证目标                                                                                          | Generator 实际工作                                                                                                                                                                                      | 验收                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| acc-E1-eslint-loopback-dogfood | Sprint 5 ESLint guard 真挡 server/harness/ loopback HTTP                                          | 在派生 worktree 的 server/harness/\_test_lint.ts 故意写 `fetch('http://localhost:3000/api/x')` 和模板字面量 ``fetch(`${base}/api/x`)``→ 跑 `npm run lint -- server/harness/` → 验证两行都被报错         | 上传 lint 输出 + 测试文件（commit 后立刻 delete + commit） |
| acc-E2-dev-server-stale-detect | dev_server_info 能识别 worktree HEAD 与运行中 server commit 不同步                                | 调 dev_server_info MCP → 输出当前 server commit vs worktree HEAD → 在 worktree 改 1 个无影响文件 commit → 再调 dev_server_info → 验证返回 stale=true（或等价字段）                                      | 上传两次 dev_server_info 输出 + 中间 git log               |
| acc-E3-role-templates-check    | role injector 注入的 initial_message 含 pre-submit gate / calibration / discipline 三段           | 通过 acc-A6 派出的 Generator + Evaluator session_msgs(direction='asc', limit=1) 抓 initial_message → grep 验证含 "pre-submit"、"calibration"、"mandatory discipline" 等关键标志字符串                   | 上传 2 个 initial_message 截取 + grep 命中行               |
| acc-E4-db-migration-replay     | 老 db 启动自动加 Sprint 1-5 新列/新表/新索引（assigned_items 列 + harness_metrics 表 + 关键索引） | 测试脚本：copy 一个旧 schema 的 db 副本（手工 fixture，缺新列）→ 用本 worktree server/database/init.sql 跑一遍 → 验证 PRAGMA table_info 含 assigned_items + sqlite_master 含 harness_metrics + 关键索引 | 上传脚本 + before/after schema diff（PRAGMA 输出）         |

---

## Meta-issue 记录

子 Planner 全程旁观，所有 PGE workflow 摩擦写到 `docs/superpowers/v2-acceptance-meta-issues.md`，结构：

```markdown
## Meta-Issue #N: <短标题>

- **遇到时间**：YYYY-MM-DD HH:MM
- **触发场景**：派 acc-A1 Generator 时
- **症状**：……
- **影响**：阻塞/绕过/小烦
- **建议修法**：…… 或 backlog
```

Generator 也可在 completion report selfEvaluation 加 `ux_issues` 段（可选）；最终汇总由子 Planner 做。

---

## 失败判定

按用户原话："小问题改了即可，大问题废弃"。可操作化：

| 问题类型                                                                                        | 处置                                             |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Generator 自身能改的 bug（代码错、文档缺）                                                      | 计 follow-up，不阻塞验收                         |
| PGE workflow 一次性卡点（如 mock 注入路径错）                                                   | 子 Planner 调整后继续，计 meta-issue             |
| PGE workflow 反复阻塞（如 sub-worktree 创建反复失败、状态机错乱、必须重启 dev server 才能继续） | 报告主 Planner（我），我判断是否记为 V2 失败信号 |
| 测试任务无法走通（17-19 items 完不成 > 半数）                                                   | **V2 验收失败**                                  |

---

## 并发策略

- 无依赖 items 之间最大 16 并发；实际预估 4-6（受 Generator 任务粒度限制）
- 同一 group 内可并行；跨 group 按依赖串行
- Group A 内拓扑：A1 → A5/A9（A5/A9 依赖 A1 完成的 FL）；A6 → A7（A7 派 Generator 复用 A6 验过的链路）；其余 A 之间互不依赖
- Group C 依赖 A 已能跑通 PGE 基础链路（C3 复用 A2/A6 的派单流程）
- Group B 中 acc-B-prep 等 Group A/C 完成；acc-B-ui-screenshots 由主 Planner 独立做
- Group D、Group E 与 A/C 可全并行（纯 mock + 静态/lint/db）

dispatch 批次建议：

- Batch 1（并行最多 10）：A1, A2, A3, A4, D1, D2, E1, E2, E3, E4
- Batch 2（并行 3，依赖 Batch 1）：A5, A6, A9
- Batch 3（并行 3，依赖 Batch 2）：A7, A10, A8
- Batch 4（并行 4，C 组，依赖 A6 验证 in-process 路径无碍）：C1, C2, C3, C4
- Batch 5（串行）：B-prep → B-ui-screenshots（主 Planner）

---

## 执行流程（子 Planner driver 视角）

```
1. 子 Planner 收到 spec + plan
2. fl_create 建 fl-acc-acceptance 含 ~19 items
3. 主 Planner 在 feature/pge-v2-upgrade 派生 feature/v2-acceptance-test worktree
4. 子 Planner 按 group dispatch Generators（多 batch 串/并行）
5. 每 Generator 提交完，子 Planner 自验（npm run check / 看输出）→ 派 Evaluator
6. Evaluator approve / require_fix
7. 全 group 完成 → 子 Planner 写 v2-acceptance-meta-issues.md → 报告主 Planner
8. 主 Planner agent-browser 跑 acc-B-ui-screenshots
9. 主 Planner 汇总：测试任务完成度 + meta-issue 列表 + 真实 bug 列表 → 提交给你做 V2 验收判定
10. 你判定 V2 通过 / 失败 / 需修
```

---

## 风险 & 缓解

| 风险                                                       | 缓解                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 测试任务 item 太粗 → Generator context 压缩 → 任务拆解失败 | 每个 item 明确"调几个 MCP 工具 + 看几个输出"，预期 1-2 句话 Generator 就能搞定 |
| Generator 真 commit 进了 feature/pge-v2-upgrade 主线       | 强制派 Generator 时 project_path 指向派生 worktree；safe_commit 在那里运行     |
| 测试 FL/session 污染本 worktree db                         | fl-acc-\* 命名前缀 + 测后由用户决定是否清                                      |
| Meta-issue 文档遗漏关键摩擦                                | Generator 可选 selfEvaluation.ux_issues 多一个观察源                           |
| 派生 worktree 创建失败                                     | npm run worktree:create v2-acceptance-test；失败立即报告并 abort，不继续       |
| 主 Planner agent-browser 拍不出真实 UI（dev server 状态）  | 测试前确认 dev server 在跑、登录可访问                                         |
| Sprint 5 抽取真有回归（如 sendMessage 卡死）               | 必中 acc-C 任一 item，子 Planner 立即上报作为 V2 失败信号                      |

---

## 验收（vc-\*）

| ID                    | 描述                                                                                | 类型            |
| --------------------- | ----------------------------------------------------------------------------------- | --------------- |
| vc-fl-completion      | fl-acc-acceptance 完成率 ≥ 80%（≥ 15/19 或 ≥ 14/17）                                | automated count |
| vc-no-p0-blocker      | 无 P0 阻塞（子 Planner 自己卡死/必须主 Planner 手动救）                             | behavioral      |
| vc-meta-issues-doc    | v2-acceptance-meta-issues.md 至少有内容（哪怕"零问题"也明示）                       | file exists     |
| vc-ui-screenshots     | 6 张 B1-B6 截图 + 描述齐                                                            | file count      |
| vc-no-pollution       | feature/pge-v2-upgrade 主线无 Generator code commit；只允许文档/spec/plan 类 commit | git log filter  |
| vc-acc-worktree-clean | feature/v2-acceptance-test worktree 测后可清理（无未跟踪/不能合并的诡异状态）       | git status      |

---

## 实施纪律

- ✅ 子 Planner 跑在 feature/pge-v2-upgrade
- ✅ Generator 物理 commit 落 feature/v2-acceptance-test 派生 worktree
- ✅ 测试 FL 命名前缀 fl-acc-\*
- ✅ 所有 MCP 工具调用 raw response 必须出现在 Generator completion report（不允许"我跑了，过了"这种描述）
- ✅ 测试 db 用本 worktree 的 server/database/auth.db
- ✅ 主 Planner 必须 git 实证子 Planner 报告（沿用 mem [7ed5ff29]）
- ❌ 不动 V2 实现代码（发现的 bug 进 follow-up）
- ❌ 不合并 feature/pge-v2-upgrade 到 main
- ❌ 不动 test-sessions 全局项目
- ❌ 不让 Generator commit 进 feature/pge-v2-upgrade
- ❌ 不重启 dev server
- ❌ 不真等 45min 验 watchdog（用 mock）

---

## 成功标准

V2 验收通过当且仅当：

1. fl-acc-acceptance ~19 items 完成率 ≥ 80%
2. 无 P0 阻塞（子 Planner 自己能跑完）
3. Meta-issue 文档已产出
4. 6 张 UI 截图已产出
5. feature/pge-v2-upgrade 主线未被测试 commit 污染
6. 派生 worktree 可清理

任一未达标 → 报告主 Planner，主 Planner 与你一起判定是否算 V2 失败。
