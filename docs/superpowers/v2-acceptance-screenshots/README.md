# PGE V2 Acceptance — B 组浮窗 UI 截图

**采集时间**: 2026-06-01
**采集工具**: agent-browser (session: pge-v2-upgrade-b-screenshots)
**dev_server**: http://localhost:3001 (PID 30796, commitSha 35ac2f4)
**driver worktree HEAD**: e9a94937
**目标 FL**: `fl-638c5f730313` (fl-acc-acceptance, 21/22 ⏳)
**辅助 FL**: `fl-f4a77edc354d` (fl-acc-B-up), `fl-1569c3c0a5e6` (fl-acc-B-down)
**关键 IDs**: dep-88fa7593f13c (B-down → B-up), rpt-0bf6d349a8e3 (eval report)

---

## B1 — Projects 列表

**文件**: `B1-projects.png`
**位置**: 左侧 sidebar
**验证点**: 项目列表中可见 `v2-acceptance-test` 项目（feature/v2-acceptance-test 派生 worktree 已被 add_proj 注册），与 `pge-v2-upgrade` 主 driver 项目共存。

## B2 — FL 列表（Tasks 浮窗）

**文件**: `B2-fl-list.png`
**位置**: FloatingHarness panel maximized 后的左侧 tree
**验证点**:

- `Unknown / app-9092d441` 下挂着 `fl-acc-B-up` (0/1 ⏳) 与 `fl-acc-B-down` (0/1 ⏳) — Group B 探针 FL
- `Unknown / app-0abdcaa1 / PGE v2 偏差修复` 5/5 ✓ — 父 Planner FL
- `pge-v2-upgrade / app-ecece784 / fl-acc-acceptance` 21/22 ⏳ — 主验收 FL（接近完成）
- 历次 Sprint FL 全数 ✓（健康）

## B3 — Feature item 详情（acc-A10）

**文件**: `B3-item-detail.png`
**位置**: 上述 FL 详情面板，`Features` tab，点开 `acc-A10-brief-scope-estimate`
**验证点**:

- `Description`: dispatch_brief 长度校验 + scope_files + estimate_scope budget
- `Acceptance Criteria` 列出 3 条：
  - vc-1: estimate_scope returns budget for scope_files
  - vc-2: oversize dispatch_brief rejected/warned by schema
  - vc-3: oversize brief test commit present in worktree
- `Brief` 段落已补回（plan-driven 后补，文档证据）
- `assigned to: gen-acc-A10-…`

> ⚠️ 注：A10 item 状态显示为 ❌ failed — 因为这条 item 验证了 V2 P0 bug "max_iterations 是 FL 全局 cap"（MI-002），Generator 已 produce evidence 但 evaluator 判 require_fix。bug 本身是 V2 真实缺陷，不是测试失败。

## B4 — PGE Timeline

**文件**: `B4-timeline.png`
**位置**: 同 FL 详情，`Timeline` tab
**验证点**:

- 13+ 事件按时序排列
- 可见事件类型：`feature_list_created` / `generator_started` / `completion_submitted` / `max_iterations_reached`（即 MI-002 触发的 P0 信号）/ `evaluation_submitted` / `feature_completed`
- 关键事件：`max_iterations_reached` 字面捕获 — 这是 V2 P0 bug 在 UI 上的真实证据，driver 通过 SQL 把 cap 调到 100 才得以继续

## B5 — Reports panel

**文件**: `B5-reports.png`
**位置**: 同 FL 详情，`Reports` tab
**验证点**:

- 顶部 `PGE Cycle Summary` 卡片：Duration 22m 56s / Outcome ✅ approve / Iterations 0 ⏳ 1 / Features 21/22 / Issues 0 high 0 med 0 low
- 多个 Completion Report 卡片，含 selfEvaluation 段（ESLint / Typecheck / Tests 三项）、Outputs 列表、Known Issues
- 顶层 acc-E3 report 显示已知 5 条 known issues — 这些是 Generator 自检的 V2 实现层缺陷

## B6 — Dependencies tab

**文件**: `B6-deps.png`
**位置**: fl-acc-B-down 的 Dependencies tab
**验证点（实际显示 vs 预期）**:

- **预期**: 显示 `dep-88fa7593f13c` (fl-acc-B-down depends_on fl-acc-B-up, on_resolve=notify)
- **实际**: "No dependencies defined"
- **根因**: V2 bug — `harness-db.ts:1843` `getDependenciesByFeatureList()` 只查询 `source_type='feature_item'` 的 dep，对 `source_type='feature_list'` 类型的 dep 不返回。DB 中 dep 确实存在 (sqlite3 query 确认 `dep-88fa7593f13c|feature_list|fl-1569c3c0a5e6|feature_list|fl-f4a77edc354d|notify`)，是 backend filter 缺 feature_list 路径
- 记入 meta-issues MI-016（P1 — UI 缺关键可视化）

---

## 总结

| Screenshot | 验证结果   | 备注                                              |
| ---------- | ---------- | ------------------------------------------------- |
| B1         | ✅ pass    | 项目挂载正确                                      |
| B2         | ✅ pass    | 3 个目标 FL 全数可见                              |
| B3         | ✅ pass    | brief + 3 VCs 完整渲染                            |
| B4         | ✅ pass    | timeline 含 13+ 事件，可见 max_iterations_reached |
| B5         | ✅ pass    | Cycle Summary + 多 report 完整渲染                |
| B6         | ⚠️ partial | dep 在 DB 但 UI 看不到（V2 bug MI-011）           |

**B 组验收**: 5/6 通过；B6 反映出 V2 P1 缺陷（FL-level dep 可视化），不阻塞验收，进 follow-up backlog。
