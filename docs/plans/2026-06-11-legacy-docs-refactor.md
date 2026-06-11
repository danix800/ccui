---
kind: plan
status: in-progress
owner: dingfei
created: 2026-06-11
updated: 2026-06-11
supersedes: []
superseded_by: []
relates_to:
  - docs/brainstorm/docs-structure-canon.md
---

# Legacy `docs/` 大重构 — Plan (B 线, main 基底)

## 0. 审批与 override (2026-06-11, exec 启动)

用户批准 + 5 项 override (覆盖 §4/§5/§8 默认):

| U-#  | 默认               | Override 决定                                         |
| ---- | ------------------ | ----------------------------------------------------- |
| U-1  | rm 3 个 README     | ❌ 不删, 全归 `archive/research/` (§4 清单清空; §5.3/§5.11/§5.13 行更新; §8 commit #4/#8 调整) |
| U-4  | research          | `archive/superseded/plans/phase4-typescript-migration.md`, kind=plan, status=done (§5.1 → §5.2; commit #2 移除, commit #3 增) |
| U-7  | TBD               | `server/templates/dingtalk-card-template.json`; 跨 docs/ 边界 → 独立 commit #10; grep 代码引用更新; 无 frontmatter (JSON) |
| U-8  | status=done       | 已查: `7e802359` (mcp-config) + `a93c0868` (project-cwd) 均有 fix commit, status=done 保留 |
| U-14 | quality-plan.md   | `conventions/quality.md` (去 plan 字眼) |

其余 13 项 (U-2/3/5/6/9/10/11/12/13/15/16/17/18) 全走 §6 default。

## 1. 现状清单

> **Worktree**: `feature/docs-legacy-refactor` (base=`main`)
> **SoT**: `docs/brainstorm/docs-structure-canon.md`
> **Scope of this plan**: 仅 < 2026-06-11 的旧 docs/ 文件 (不含本 plan 自身, 不含 `docs/{brainstorm,roadmap,specs,superpowers}/`)
> **Two-phase**:
>
> - **本阶段 (产 plan)**: 写出每文件去向 + 默认 frontmatter 规则 + 执行 sequencing。**产完即停**, 等用户审。
> - **下阶段 (exec, 用户批后)**: 按本 plan 分组 `git mv` + 补 frontmatter + commit。

| 目录 / 区域                  | 文件数 | 类型主线         |
| ---------------------------- | ------ | ---------------- |
| `docs/` 根 (md)              | 20     | E 历史调研 + 1 跨期约定 |
| `docs/` 根 (其它)            | 1      | json 模板        |
| `docs/plans/`                | 89     | C 一次性 plan (多数已实施) |
| `docs/ddd/`                  | 16     | G 时点快照 + 1 plan + 残片 |
| `docs/explorations/`         | 11     | E 历史调研       |
| `docs/knowledge-store/`      | 10     | 混合 (spec/plan/research) |
| `docs/harness-engineering/`  | 6      | 混合 (research/plan, 与 docs/plans/ 部分重复) |
| `docs/quality/`              | 3      | F 约定           |
| `docs/reports/`              | 2      | E 调研           |
| `docs/deps-upgrade/`         | 2      | C 一次性 plan    |
| `docs/code-intelligence/`    | 2      | 混合 (research + README) |
| `docs/architecture/`         | 1      | E 调研           |
| `docs/issues/`               | 1      | E 调研           |
| `docs/testing/`              | 1      | F 约定           |
| `docs/session-outline/`      | 1      | E 调研/spec 残片 |
| **合计**                     | **166**| —                |

> 用户曾估"~250", 多出来的部分在 `docs/superpowers/` (canon 冻结, 不在本 plan 范围)。

## 2. 新建目录

```
docs/conventions/
docs/archive/
docs/archive/superseded/
docs/archive/superseded/plans/
docs/archive/research/
docs/archive/snapshots/
```

实现: `git` 不跟踪空目录, 每个新目录通过首次 `git mv` 落第一个文件时自动创建; 无需手动 `mkdir + .gitkeep`。

## 3. frontmatter 默认值规则

### 3.1 字段计算

- `owner`: `dingfei` (全部)
- `created`: `git log --follow --format=%aI <file> | tail -1` 截取日期部分 (e.g. `2026-03-12`)
- `updated`: `git log -1 --follow --format=%aI <file>` 截取日期部分
- 旧 plan 的 `created` 用文件名日期 (如 `2026-03-12-...`) 若与 git 一致, 否则以 git 为准
- `supersedes / superseded_by / relates_to`: 默认 `[]`; 不补考古关系 (留待后人手补)

### 3.2 status 默认 (per kind, per location)

| 位置                           | 默认 kind | 默认 status   | 备注                       |
| ------------------------------ | --------- | ------------- | -------------------------- |
| `archive/superseded/plans/`    | `plan`    | `done`        | 旧 plan 已实施完毕         |
| `archive/research/`            | `spec`*   | `accepted`    | E 类调研, "存为参考"。canon §3 未给"research"独立 kind, 借 `spec` + 简化 frontmatter |
| `archive/snapshots/`           | `plan`*   | `done`        | G 类时点快照, 借 `plan` + 简化 frontmatter (`archived_from` 标原位) |
| `conventions/`                 | `convention` | `accepted`  | F 类                       |
| `specs/` (本期新挪入)          | `spec`    | `accepted`    | 仍在使用的契约             |

> `*` 处对 archive 的 kind 借用是临时选择: canon §3 未枚举 `research / snapshot` 独立 kind; canon 同节注 "conventions/archive 可选简化", 故 archive 内可不强制 kind 表达精确语义。**建议**: 本期不改 canon, 走"借用 + 简化字段"; 若后续 P1-4 ingest 需要精确分类, 再起独立 brainstorm 扩 kind 枚举。

### 3.3 archive 简化字段集

```yaml
---
kind: plan            # 或 spec, 仅借语义
status: done          # 或 accepted
owner: dingfei
created: <git-first-date>
updated: <git-last-date>
archived_from: docs/<old-path>
---
```

正式区 (`conventions/`, `specs/`) 仍走 canon §3 全集。

## 4. 删除清单 (不归档, 直接 `git rm`)

**Override (U-1)**: 空。审批阶段用户否决了删 README, 改为归 `archive/research/`:

- `docs/ddd/README.md` → `archive/research/ddd-README.md`
- `docs/knowledge-store/README.md` → `archive/research/knowledge-store-README.md`
- `docs/code-intelligence/README.md` → `archive/research/code-intelligence-README.md`

严守 canon §5 '禁止删'。

## 5. 大表 — 每文件去向 (166 行)

> 列含义:
>
> - **当前路径**: 相对 `docs/`
> - **新路径**: 相对 `docs/` (空白 = 删除)
> - **kind / status**: 落地后 frontmatter 值
> - **rename?**: Y = 文件名变更, N = 仅移目录
> - **备注 / U-#**: 不确定项编号见 §6

### 5.1 `docs/` 根 (21 个)

| 当前路径                              | 新路径                                                | kind       | status   | rename? | 备注                              |
| ------------------------------------- | ----------------------------------------------------- | ---------- | -------- | ------- | --------------------------------- |
| `ARCHITECTURE_MAP.md`                 | `archive/research/ARCHITECTURE_MAP.md`                | spec       | accepted | N       |                                   |
| `BACKEND_ARCHITECTURE_MAP.md`         | `archive/research/BACKEND_ARCHITECTURE_MAP.md`        | spec       | accepted | N       |                                   |
| `BUGFIX-INVESTIGATION.md`             | `archive/research/BUGFIX-INVESTIGATION.md`            | spec       | accepted | N       |                                   |
| `CHAT_ARCHITECTURE.md`                | `archive/research/CHAT_ARCHITECTURE.md`               | spec       | accepted | N       |                                   |
| `CODEBASE_EXPLORATION_REPORT.md`      | `archive/research/CODEBASE_EXPLORATION_REPORT.md`     | spec       | accepted | N       |                                   |
| `DATA_FLOW_ARCHITECTURE.md`           | `archive/research/DATA_FLOW_ARCHITECTURE.md`          | spec       | accepted | N       |                                   |
| `WEBSOCKET_CHAT_ARCHITECTURE.md`      | `archive/research/WEBSOCKET_CHAT_ARCHITECTURE.md`     | spec       | accepted | N       |                                   |
| `context-metrics-adaptation.md`       | `archive/research/context-metrics-adaptation.md`      | spec       | accepted | N       |                                   |
| `context-optimization-L3-audit.md`    | `archive/research/context-optimization-L3-audit.md`   | spec       | accepted | N       |                                   |
| `context-optimization-roadmap.md`     | `archive/research/context-optimization-roadmap.md`    | spec       | accepted | N       | U-2: 名"roadmap"易混 docs/roadmap/, 但内容是单题调研 |
| `context-optimization-spec.md`        | `archive/research/context-optimization-spec.md`       | spec       | accepted | N       | U-3: 名"spec"暗示长期契约, 但事实已停推 → 暂定 research |
| `frontend-heap-analysis-20260413.md`  | `archive/research/frontend-heap-analysis-20260413.md` | spec       | accepted | N       |                                   |
| `phase4-typescript-migration.md`      | `archive/research/phase4-typescript-migration.md`     | spec       | accepted | N       | U-4: 看似 plan, 但 phase4 早已完成, 当 research 存档 |
| `refactoring-analysis.md`             | `archive/research/refactoring-analysis.md`            | spec       | accepted | N       |                                   |
| `review-persistent-query.md`          | `archive/research/review-persistent-query.md`         | spec       | accepted | N       |                                   |
| `session-scoped-knowledge-design.md`  | `archive/research/session-scoped-knowledge-design.md` | spec       | accepted | N       | U-5: "design" 后续落到 plans/ 系列, 此为最早 design 残片 |
| `task-nested-subagent-messages.md`    | `archive/research/task-nested-subagent-messages.md`   | spec       | accepted | N       |                                   |
| `virtualize-messages.md`              | `archive/research/virtualize-messages.md`             | spec       | accepted | N       |                                   |
| `visual-regression-testing.md`        | `archive/research/visual-regression-testing.md`       | spec       | accepted | N       | U-6: 或移 conventions/ (若仍在用)。当前默认 research |
| `superpowers-dev-workflow.md`         | `conventions/dev-workflow.md`                         | convention | accepted | Y       | canon §5 明确; 需更新引用 (见 §7) |
| `dingtalk-card-template.json`         | (TBD, 见 U-7)                                          | —          | —        | —       | U-7: 非 md, 像代码资产; 候选 `server/templates/` 或 `archive/research/templates/` |

### 5.2 `docs/plans/` (89 个)

> **统一规则**: 全部 `git mv` 到 `archive/superseded/plans/`, 保留原文件名 (`YYYY-MM-DD-kebab.md`), 补 frontmatter `kind=plan, status=done`。
>
> **例外标 U-#**: 2 个 6 月文件 (1 周内) 可能还在 in-progress, 见下表。

| 当前路径                                                | 新路径 (统一前缀 `archive/superseded/plans/`)                  | kind | status     | rename? | 备注 |
| ------------------------------------------------------- | -------------------------------------------------------------- | ---- | ---------- | ------- | ---- |
| `plans/2026-03-12-session-context-menu-design.md`       | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-13-session-outline.md`                   | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-15-memory-debug-ui-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-16-session-archive-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-16-session-archive-plan.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-17-session-token-cost.md`                | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-18-slash-commands-design.md`             | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-18-slash-commands-plan.md`               | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-19-canvas-editor-design.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-19-canvas-editor-plan.md`                | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-19-outline-tree-design.md`               | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-19-outline-tree-plan.md`                 | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-19-raw-message-viewer-design.md`         | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-20-branch-selector-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-23-raw-jsonl-viewer-design.md`           | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-23-raw-jsonl-viewer-plan.md`             | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-24-commit-ref-labels-design.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-24-file-line-mention-design.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-24-file-line-mention-plan.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-24-markdown-preview-design.md`           | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-25-dashscope-asr-design.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-25-dashscope-asr-plan.md`                | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-25-streaming-asr-design.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-25-streaming-asr-plan.md`                | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-31-editor-connection-mode-design.md`     | 同名                                                           | plan | done       | N       |      |
| `plans/2026-03-31-editor-connection-mode-plan.md`       | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-01-opencode-outline-design.md`           | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-01-prompt-suggestion-design.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-01-prompt-suggestion-plan.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-02-media-mcp-tools-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-02-media-mcp-tools-plan.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-dingtalk-stream-interactive-design.md`| 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-dingtalk-stream-plan.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-ip-monitor-design.md`                 | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-ip-monitor-plan.md`                   | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-notification-templates-design.md`     | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-notification-templates-plan.md`       | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-session-entry-cache-design.md`        | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-03-session-entry-cache-plan.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-07-logging-system-design.md`             | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-08-cks-multi-project-validation-design.md`| 同名                                                          | plan | done       | N       |      |
| `plans/2026-04-08-cks-multi-project-validation-plan.md` | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-08-cks-validation-results.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-08-presentation-mode-design.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-08-presentation-mode-plan.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-chinese-fts-tokenizer-design.md`      | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-chinese-fts-tokenizer-plan.md`        | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-knowledge-human-feedback-design.md`   | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-knowledge-human-feedback-plan.md`     | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-knowledge-injection-quality-plan.md`  | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-knowledge-memory-panel-design.md`     | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-knowledge-memory-panel-plan.md`       | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-session-turn-review-design.md`        | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-09-session-turn-review-plan.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-archaeology-agent-design.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-archaeology-agent-plan.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-efficiency-monitor-tab-design.md`     | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-efficiency-monitor-tab-plan.md`       | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-extraction-quality-metrics-design.md` | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-extraction-quality-metrics-plan.md`   | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-knowledge-observability-design.md`    | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-10-knowledge-observability-plan.md`      | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-fts-injection-precision-design.md`    | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-fts-injection-precision-plan.md`      | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-fts-injection-tests-design.md`        | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-fts-injection-tests-plan.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-knowledge-clear-all-design.md`        | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-knowledge-clear-all-plan.md`          | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-per-entry-observability-design.md`    | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-11-per-entry-observability-plan.md`      | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-12-knowledge-title-display-design.md`    | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-12-knowledge-title-display.md`           | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-13-knowledge-quality-improvements.md`    | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-13-knowledge-reseed-design.md`           | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-13-knowledge-reseed-plan.md`             | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-metrics-trend-observability-design.md`| 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-metrics-trend-observability-plan.md`  | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-p1-feature-list-anchoring.md`         | 同名                                                           | plan | done       | N       | 与 harness-engineering/p1-* 同主题, 后者为 design |
| `plans/2026-04-14-p2-agent-observability.md`            | 同名                                                           | plan | done       | N       | 同上                              |
| `plans/2026-04-14-p3-harness-audit.md`                  | 同名                                                           | plan | done       | N       | 同上                              |
| `plans/2026-04-14-tts-integration-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-tts-integration-plan.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-unified-harness-design.md`            | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-14-unified-harness-plan.md`              | 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-15-knowledge-catalog-injection-design.md`| 同名                                                           | plan | done       | N       |      |
| `plans/2026-04-15-knowledge-catalog-injection-plan.md`  | 同名                                                           | plan | done       | N       |      |
| `plans/2026-06-04-mcp-config-staleness-fix.md`          | 同名                                                           | plan | done       | N       | U-8: 1 周内, 可能仍 in-progress, 默认 done |
| `plans/2026-06-04-project-cwd-encoding-match.md`        | 同名                                                           | plan | done       | N       | U-8: 同上                         |
| `plans/notification-system-design.md`                   | `archive/superseded/plans/notification-system-design.md`       | plan | done       | N       | U-9: 无日期前缀 (违反 canon §2 plans 命名), 不补日期, 直接归档 |

### 5.3 `docs/ddd/` (16 个)

| 当前路径                              | 新路径                                                        | kind | status   | rename? | 备注                              |
| ------------------------------------- | ------------------------------------------------------------- | ---- | -------- | ------- | --------------------------------- |
| `ddd/NEXT-2026-02-28.md`              | `archive/snapshots/NEXT-2026-02-28.md`                        | plan | done     | N       | (借 kind=plan)                    |
| `ddd/next-archive-2026-03-05.md`      | `archive/snapshots/next-archive-2026-03-05.md`                | plan | done     | N       |                                   |
| `ddd/next.md`                         | `archive/snapshots/ddd-next.md`                               | plan | done     | Y       | 加 `ddd-` 前缀避歧义 (next.md 太通用) |
| `ddd/PLAN.md`                         | `archive/superseded/plans/ddd-plan.md`                        | plan | done     | Y       | canon §5 明确                     |
| `ddd/README.md`                       | (删除)                                                        | —    | —        | —       | 见 §4, U-1                        |
| `ddd/REFACTOR-AUDIT-2026-02-27.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-02-27.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-02-28.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-02-28.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-01.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-01.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-02.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-02.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-03.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-03.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-04.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-04.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-05.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-05.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-AUDIT-2026-03-06.md`    | `archive/snapshots/REFACTOR-AUDIT-2026-03-06.md`              | plan | done     | N       |                                   |
| `ddd/REFACTOR-REVIEW-2026-02-27.md`   | `archive/snapshots/REFACTOR-REVIEW-2026-02-27.md`             | plan | done     | N       |                                   |
| `ddd/type-migration-summary.md`       | `archive/research/ddd-type-migration-summary.md`              | spec | accepted | Y       | U-10: 加 `ddd-` 前缀; canon §5 让"逐文件判别 → specs/ 或 research"; 选 research |
| `ddd/WS-CONTRACT.md`                  | `archive/research/ddd-WS-CONTRACT.md`                         | spec | accepted | Y       | U-11: 同上; 内容是 WS 协议早期版本, 已被 server/ws-handlers 实际代码取代, 选 research |

### 5.4 `docs/architecture/` (1 个)

| 当前路径                          | 新路径                                                | kind | status   | rename? | 备注 |
| --------------------------------- | ----------------------------------------------------- | ---- | -------- | ------- | ---- |
| `architecture/session-orchestrator.md` | `archive/research/session-orchestrator.md`       | spec | accepted | N       |      |

### 5.5 `docs/explorations/` (11 个)

| 当前路径                                            | 新路径 (统一前缀 `archive/research/`)                       | kind | status   | rename? | 备注 |
| --------------------------------------------------- | ----------------------------------------------------------- | ---- | -------- | ------- | ---- |
| `explorations/ARCHITECTURE_DIAGRAM.txt`             | `archive/research/ARCHITECTURE_DIAGRAM.txt`                 | spec | accepted | N       | U-12: 非 md (.txt 流程图), 保留扩展名 |
| `explorations/claude-msg-structure.md`              | 同基名                                                      | spec | accepted | N       |      |
| `explorations/CLINE_OPENCODE_PROVIDER_INTEGRATION.md`| 同基名                                                     | spec | accepted | N       |      |
| `explorations/CODE_SNIPPETS_REFERENCE.md`           | 同基名                                                      | spec | accepted | N       |      |
| `explorations/codex-msg-structure.md`               | 同基名                                                      | spec | accepted | N       |      |
| `explorations/EXPLORATION_SUMMARY.md`               | 同基名                                                      | spec | accepted | N       |      |
| `explorations/opencode-msg-structure.md`            | 同基名                                                      | spec | accepted | N       |      |
| `explorations/opencode-slash-commands.md`           | 同基名                                                      | spec | accepted | N       |      |
| `explorations/SESSION_FLOW_OVERVIEW.md`             | 同基名                                                      | spec | accepted | N       |      |
| `explorations/SIDEBAR_ANALYSIS.md`                  | 同基名                                                      | spec | accepted | N       |      |
| `explorations/TECHNICAL_INDEX.md`                   | 同基名                                                      | spec | accepted | N       |      |

### 5.6 `docs/issues/` (1 个)

| 当前路径                  | 新路径                              | kind | status   | rename? | 备注 |
| ------------------------- | ----------------------------------- | ---- | -------- | ------- | ---- |
| `issues/POTENTIAL_ISSUES.md` | `archive/research/POTENTIAL_ISSUES.md` | spec | accepted | N       |      |

### 5.7 `docs/reports/` (2 个)

| 当前路径                                              | 新路径                                                              | kind | status   | rename? | 备注 |
| ----------------------------------------------------- | ------------------------------------------------------------------- | ---- | -------- | ------- | ---- |
| `reports/2026-03-15-frontend-memory-profiling-report.md` | `archive/research/2026-03-15-frontend-memory-profiling-report.md`| spec | accepted | N       |      |
| `reports/2026-03-15-memory-profiling-report.md`       | `archive/research/2026-03-15-memory-profiling-report.md`            | spec | accepted | N       |      |

### 5.8 `docs/deps-upgrade/` (2 个)

| 当前路径                              | 新路径                                                          | kind | status | rename? | 备注 |
| ------------------------------------- | --------------------------------------------------------------- | ---- | ------ | ------- | ---- |
| `deps-upgrade/analysis-2026-03-11.md` | `archive/superseded/plans/deps-upgrade-analysis-2026-03-11.md`  | plan | done   | Y       | 加 `deps-upgrade-` 前缀避歧义 |
| `deps-upgrade/guide.md`               | `archive/superseded/plans/deps-upgrade-guide.md`                | plan | done   | Y       | U-13: 名"guide"暗示 convention, 但内容是一次性升级指南, 维持 canon §5 默认 → plans |

### 5.9 `docs/quality/` (3 个)

| 当前路径                  | 新路径                                | kind       | status   | rename? | 备注 |
| ------------------------- | ------------------------------------- | ---------- | -------- | ------- | ---- |
| `quality/parallel-tasks.md` | `conventions/quality-parallel-tasks.md` | convention | accepted | Y       |  |
| `quality/plan.md`         | `conventions/quality-plan.md`         | convention | accepted | Y       | U-14: 名"plan"易混 plan kind; 内容实为 quality 规约持续更新, 选 convention |
| `quality/strategy.md`     | `conventions/quality-strategy.md`     | convention | accepted | Y       |  |

### 5.10 `docs/testing/` (1 个)

| 当前路径                | 新路径                          | kind       | status   | rename? | 备注 |
| ----------------------- | ------------------------------- | ---------- | -------- | ------- | ---- |
| `testing/analysis.md`   | `conventions/testing.md`        | convention | accepted | Y       | U-15: 名"analysis"暗示 research; canon §5 明确 testing/ → conventions, 选 convention |

### 5.11 `docs/knowledge-store/` (10 个)

| 当前路径                                              | 新路径                                                            | kind | status   | rename? | 备注 |
| ----------------------------------------------------- | ----------------------------------------------------------------- | ---- | -------- | ------- | ---- |
| `knowledge-store/catalog-injection-design.md`         | `archive/research/knowledge-store-catalog-injection-design.md`    | spec | accepted | Y       | 加 `knowledge-store-` 前缀 |
| `knowledge-store/ccui-knowledge-store.md`             | `archive/research/ccui-knowledge-store.md`                        | spec | accepted | N       | U-16: 系统级 spec, 内容仍精确, 候选 specs/knowledge-store.md。默认 research, 待用户 promote |
| `knowledge-store/improve/archaeology-api-improvements.md` | `archive/research/knowledge-store-archaeology-api-improvements.md` | spec | accepted | Y       |  |
| `knowledge-store/improve/archaeology-api-round2.md`   | `archive/research/knowledge-store-archaeology-api-round2.md`      | spec | accepted | Y       |  |
| `knowledge-store/improve/soft-delete-lifecycle.md`    | `archive/research/knowledge-store-soft-delete-lifecycle.md`       | spec | accepted | Y       |  |
| `knowledge-store/knowledge-hygiene-plan.md`           | `archive/superseded/plans/knowledge-hygiene-plan.md`              | plan | done     | N       |  |
| `knowledge-store/knowledge-hygiene-spec.md`           | `archive/research/knowledge-hygiene-spec.md`                      | spec | accepted | N       | U-17: 名"spec", 候选 specs/。默认 research |
| `knowledge-store/knowledge-injection-design.md`       | `archive/research/knowledge-store-knowledge-injection-design.md`  | spec | accepted | Y       |  |
| `knowledge-store/knowledge-store-test-plan.md`        | `archive/superseded/plans/knowledge-store-test-plan.md`           | plan | done     | N       |  |
| `knowledge-store/README.md`                           | (删除)                                                            | —    | —        | —       | 见 §4, U-1 |

### 5.12 `docs/harness-engineering/` (6 个)

| 当前路径                                          | 新路径                                                          | kind | status   | rename? | 备注 |
| ------------------------------------------------- | --------------------------------------------------------------- | ---- | -------- | ------- | ---- |
| `harness-engineering/evaluator-guide.md`          | `archive/research/harness-evaluator-guide.md`                   | spec | accepted | Y       | U-18: 名"guide"候选 conventions, 但内容含决策推演, 默认 research |
| `harness-engineering/p0-evaluator-agent.md`       | `archive/research/harness-p0-evaluator-agent.md`                | spec | accepted | Y       |  |
| `harness-engineering/p1-feature-list-anchoring.md`| `archive/research/harness-p1-feature-list-anchoring-design.md`  | spec | accepted | Y       | 与 plans/2026-04-14-p1-... 是 design+plan 配对; 这里是 design |
| `harness-engineering/p2-agent-observability.md`   | `archive/research/harness-p2-agent-observability-design.md`     | spec | accepted | Y       | 同上 |
| `harness-engineering/p3-harness-audit.md`         | `archive/research/harness-p3-harness-audit-design.md`           | spec | accepted | Y       | 同上 |
| `harness-engineering/pge-task-decomposition-plan.md` | `archive/superseded/plans/pge-task-decomposition-plan.md`    | plan | done     | N       |  |

### 5.13 `docs/code-intelligence/` (2 个)

| 当前路径                          | 新路径                                              | kind | status   | rename? | 备注 |
| --------------------------------- | --------------------------------------------------- | ---- | -------- | ------- | ---- |
| `code-intelligence/design.md`     | `archive/research/code-intelligence-design.md`      | spec | accepted | Y       |  |
| `code-intelligence/README.md`     | (删除)                                              | —    | —        | —       | 见 §4, U-1 |

### 5.14 `docs/session-outline/` (1 个)

| 当前路径                                  | 新路径                                                  | kind | status   | rename? | 备注 |
| ----------------------------------------- | ------------------------------------------------------- | ---- | -------- | ------- | ---- |
| `session-outline/session-outline-feature.md` | `archive/research/session-outline-feature.md`        | spec | accepted | N       | 主题 plan 已在 `plans/2026-03-13-session-outline.md` |

## 6. 不确定项 (U-#) 汇总 — 等用户审

| 编号 | 主题                              | 默认决定 | 备选 / 问询 |
| ---- | --------------------------------- | -------- | ----------- |
| U-1  | 3 个 README.md 是否真删           | 删       | 或移 `archive/research/` 全保留 |
| U-2  | `context-optimization-roadmap.md` | research | 名易混 `docs/roadmap/`, 是否就近不动? |
| U-3  | `context-optimization-spec.md`    | research | 名"spec", 是否提到 `specs/` (若仍在用)? |
| U-4  | `phase4-typescript-migration.md`  | research | 是否归 `archive/superseded/plans/`? (确认 phase4 已完成) |
| U-5  | `session-scoped-knowledge-design.md` | research | 是否归 `archive/superseded/plans/` (作 design 类比 plan)? |
| U-6  | `visual-regression-testing.md`    | research | 是否移 `conventions/` (若仍在用 nl-tests 引用)? |
| U-7  | `dingtalk-card-template.json`     | TBD      | 候选: `server/templates/`, `archive/research/templates/`, 留 docs/ 不动 |
| U-8  | 2 个 `2026-06-04-*.md` plan       | done     | 是否其中之一 in-progress, 应留 `plans/`? |
| U-9  | `plans/notification-system-design.md` (无日期) | 直接归 archive, 不补日期 | 或补日期前缀? |
| U-10 | `ddd/type-migration-summary.md`   | research | 候选 `specs/type-migration.md`? |
| U-11 | `ddd/WS-CONTRACT.md`              | research | 候选 `specs/ws-contract.md`? (实际代码已是 SoT) |
| U-12 | `ARCHITECTURE_DIAGRAM.txt`        | 保留 .txt | 或转 .md? |
| U-13 | `deps-upgrade/guide.md`           | archive plan | 或移 `conventions/deps-upgrade.md` (若复用)? |
| U-14 | `quality/plan.md` 命名            | `conventions/quality-plan.md` | 或改名 `conventions/quality.md` 避"plan"字眼? |
| U-15 | `testing/analysis.md`             | `conventions/testing.md` | 或留 archive/research (若内容偏调研)? |
| U-16 | `knowledge-store/ccui-knowledge-store.md` | research | 候选 promote 到 `specs/knowledge-store.md` |
| U-17 | `knowledge-store/knowledge-hygiene-spec.md` | research | 候选 promote 到 `specs/knowledge-hygiene.md` |
| U-18 | `harness-engineering/evaluator-guide.md` | research | 候选 `conventions/evaluator-guide.md` |

**默认策略**: 不确定时走"先 archive 保历史, 后续 promote 反而省事 (canon §5 禁止 rm; 从 archive 提升到 specs/ 是简单 mv)"。

## 7. 引用更新 (cross-ref)

执行阶段, 每移一文件必须 `grep -r '<old-path>' .` 找引用并更新:

- `docs/superpowers-dev-workflow.md` → `docs/conventions/dev-workflow.md`: 需特别扫:
  - `AGENT.md` / `CLAUDE.md` (项目根)
  - `docs/specs/`, `docs/brainstorm/`, `docs/roadmap/` (conductor-trunk 已加文件)
  - `server/templates/ai-master-*.md`
- 其余 `docs/<old-path>` 引用 → 用 grep 兜底

## 8. 执行 sequencing (commit 分组, 9 组)

每组一个 commit, 便于 review + 回滚。**所有 commit 走 `feature/docs-legacy-refactor`**, 不动 main。

| # | commit 主题                                  | 涉及文件 | 说明 |
| - | -------------------------------------------- | -------- | ---- |
| 1 | `docs(plan): legacy refactor plan + canon mkdir` | 本 plan 自身 (+ canon, 已在 04446267); 无 mkdir (空目录不跟踪) | **本阶段产出**, hash 见汇报 |
| 2 | `docs(archive): root research files`         | 19 个 docs 根 (排除 superpowers-dev-workflow.md 走 #9, dingtalk-card-template.json 待 U-7 决定) | + 补 frontmatter |
| 3 | `docs(archive): plans → superseded`          | 89 个 plans/* | + 补 frontmatter; 单 commit 可能 >5MB diff, 接受 (mv 不增体积) |
| 4 | `docs(archive): ddd → snapshots + plan + research split` | 16 个 ddd/* (含 PLAN.md rename + README 删) | + 补 frontmatter |
| 5 | `docs(archive): deps-upgrade → plans`        | 2 个 deps-upgrade/* | + rename + frontmatter |
| 6 | `docs(conventions): merge quality + testing` | 3 + 1 = 4 个 | + 补 frontmatter |
| 7 | `docs(archive): architecture + explorations + issues + reports` | 1 + 11 + 1 + 2 = 15 个 | + 补 frontmatter |
| 8 | `docs(archive): knowledge-store + harness-engineering + code-intelligence + session-outline` | 10 + 6 + 2 + 1 = 19 个 (含 2 个 README 删) | + 补 frontmatter; 不 promote 任何到 specs/ (按默认; promote 走单独 commit, 见 U-16/17/18) |
| 9 | `docs(conventions): dev-workflow + ref updates` | 1 个 mv + N 个引用更新 | 关键: 跨文件 grep + sed |

合计: 9 commits, 触及 ~166 文件 (具体数视 U-# 解决而定)。

## 9. 边界 (再申明)

- **不动**: `docs/{brainstorm, roadmap, specs, superpowers}/` (前 3 是 conductor-trunk A 线管, 后 1 canon 冻结)
- **不动**: 本 plan 自身 (2026-06-11-*)
- **不动**: 任何 `docs/` 之外的文件 (源码、配置、AGENT.md), 除非 §7 引用更新
- 用 `git mv` 而非 `mv + rm` (保 history; 一行 git mv 在 git log --follow 下保留完整链)

## 10. dogfood 自检

本 plan 自身:

- ✓ 放 `docs/plans/`, 名 `2026-06-11-legacy-docs-refactor.md` 合规 §2
- ✓ frontmatter 全集字段 + status=draft (canon §3 枚举)
- ✓ relates_to 指向 canon (唯一规范源)
- ✓ kind=plan, 将随执行进入 status=in-progress → done
- ✓ 本 plan 文件**不被自己清理** (因 created=2026-06-11, 不属"legacy")
