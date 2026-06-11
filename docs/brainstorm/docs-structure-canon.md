---
kind: brainstorm
status: decided
owner: dingfei
created: 2026-06-11
updated: 2026-06-11
supersedes: []
superseded_by: []
relates_to:
  - docs/brainstorm/p3-1-doc-as-entity.md
  - docs/roadmap/README.md
---

# docs/ canonical structure — Brainstorm

> **Status**: 7/7 已决 (本 brainstorm 即"规范"产出物本身)
> **Worktree**: `feature/conductor-trunk`
> **Date**: 2026-06-11
> **Related**:
>
> - `docs/brainstorm/p3-1-doc-as-entity.md` — doc-as-entity 模式来源, 本规范的 frontmatter 化是 P3-1 的具体落地 (⚠ 当前仅在 `feature/conductor-trunk`, P1 落地 main 后回归)
> - `docs/roadmap/README.md` — 落地后引用此文为 docs/ 的官方规范 (⚠ 同上, 在 `feature/conductor-trunk`)
> - P1-4 — frontmatter → DB entity 的 ingest 走 P1-4 (不在本规范范围)
>
> **关于 dangling 引用**: 本文件提交于 main, 但其 `relates_to`/Related 中部分目标 (p3-1, roadmap/README) 当前只在 `feature/conductor-trunk` 上, main 上看不到这些文件。这是有意为之 — 规范本身先稳, 引用闭环待 conductor-trunk 合入。main 上的子会话使用本规范时不依赖这些引用。

## 缘起

`docs/` 在 conductor-trunk 之前长期是工地: 根目录 20 个全大写历史调研报告、`docs/plans/` 89 个新旧混放的 design+plan、`docs/ddd/` 16 个 daily refactor audit、`docs/superpowers/` 120+ 个 skill 默认产出区。**conductor-trunk 自身又新加了** `docs/roadmap/` (pillar/adr/drift-case 战略层) + `docs/brainstorm/` (doc-as-entity 决策矩阵) + 4 个 `docs/specs/` — 跟 `docs/superpowers/{specs,plans}/` 撞名。

继续散下去, 子会话写 doc 时无章可循; 子会话生成的文档无法 ingest 进 P1-4 (没 frontmatter 等于没 entity). 必须先定**承载哪些类型、放哪、叫什么、什么字段、什么状态、何时归档** — 然后 conductor-trunk 用规范整自己, main 上独立 worktree 用同一规范扫旧区。两边不重叠 (已验证: conductor-trunk 触及 32 文件全部在 brainstorm/roadmap/specs, 跟 main 的乱区零交集), 二期完成后 rebase 理论无冲突。

**最终交付物**:

1. 本文件 (规范本身, doc-as-entity 自身 dogfood)
2. 一期: conductor-trunk 自己 32 文件补 frontmatter + 主题目录小调整
3. 二期: main 上派 3 个独立子会话, 按 §5 规则扫旧区

## 接力指南 (给任何接手会话读)

1. 本文件是 docs/ 规范的 canonical source. **任何 agent 接力**: 先 `git log --oneline -- docs/brainstorm/docs-structure-canon.md` 看演进, 再读决策矩阵看哪些题已变。
2. **不可单方修改 §3 frontmatter 字段集 / §5 归并规则** — 这两段一旦改, 全 docs/ 要 reflow。改前要先 brainstorm 起新议程 (frontmatter 加 `supersedes: docs-structure-canon`).
3. **规范的反例**: 看到 docs/ 下哪个文件违反本规范, 不是改它, 是先看本文件是否有遗漏 — 若有遗漏先 brainstorm 补题再改文件。
4. **二期任务执行者**: 不要在 conductor-trunk 内执行 §5 归并 (会跟 main 的二期 worktree 撞冲突, 抵消"分期"前提)。`main` 上跑独立 worktree, 按 §5 规则做。
5. **dogfood 信条**: 本文件 frontmatter 用的就是 §3 字段集, 是规范第一例。改字段集时优先更新本文件示例。

## 决策矩阵 (7 主问)

| #      | 题                                            | 主题   | 重要度 | 状态   | 决定                                                       |
| ------ | --------------------------------------------- | ------ | ------ | ------ | ---------------------------------------------------------- |
| **Q1** | 规范覆盖面 (只管新增 / 全覆盖 / 全但分两期)   | 范围   | ★★★    | [已决] | **全覆盖但分两期**: 现在出规范 + conductor-trunk 整自己; 旧区另起 worktree 独立推 |
| **Q2** | docs/specs vs docs/superpowers/specs 撞名     | 边界   | ★★★    | [已决] | **docs/{specs,plans}/ 为正**; superpowers/{specs,plans}/ 冻结为历史档案 |
| **Q3** | 顶层骨架 (按 kind / 按生命周期 / 按 pillar)   | 结构   | ★★★    | [已决] | **A. 按 kind 扁平** — 7 顶层 (roadmap/specs/plans/brainstorm/conventions/archive/superpowers) |
| **Q4** | frontmatter 字段丰度                          | 元数据 | ★★★    | [已决] | **全集**: kind/status/owner/created/updated/supersedes/superseded_by/relates_to |
| **Q5** | status 枚举 (per kind)                        | 元数据 | ★★     | [已决] | per-kind 见 §3 表                                          |
| **Q6** | brainstorm 决议落地后的生命周期               | 生命   | ★★     | [已决] | **原地保留** + frontmatter 加 `superseded_by`; 久无价值再人工移 archive |
| **Q7** | 主题目录 (architecture/quality/...) 归并规则  | 迁移   | ★★     | [已决] | 二期 worktree 按 §5 映射规则扫描归并                       |

★★★ = 改了影响全树, 改前必须新 brainstorm 起议
★★ = 单独条目调整可在本文件直接 update

## 攻坚顺序 (本 brainstorm 已走完)

Q1 (范围) → Q2 (撞名) → Q3 (骨架) → Q4 (frontmatter) → 一次性合答 Q5/Q6/Q7 (枚举/生命周期/归并)。

---

## §1 目录骨架 (Q3 落地)

```
docs/
  roadmap/
    README.md            # 索引
    pillars/             # P1..P5 战略支柱
    adr/                 # 架构决策
    drift-cases/         # 漂移案例
    cross-cutting.md     # 跨支柱主题
    schema.md            # roadmap meta-schema (slug/status/...)
  specs/                 # 长期契约 (跟代码同寿, supersedable)
  plans/                 # 一次性执行计划 (实施完归档)
  brainstorm/            # 决策矩阵 (doc-as-entity, 本文件即一例)
  conventions/           # 运维/质量/dev-workflow/约定 (合并 docs/quality + testing + superpowers-dev-workflow.md + ...)
  archive/               # 退役区
    superseded/          # 被新 spec/ADR/plan 取代的旧版本
      plans/             # 已实施完成的旧 plan 沉底
    research/            # E 类历史调研报告 (ARCHITECTURE_MAP / CHAT_ARCHITECTURE / ...)
    snapshots/           # G 类时点快照 (ddd/REFACTOR-AUDIT-* / v2-acceptance-report)
  superpowers/           # 冻结历史 (skill 默认产出区, 不再写入; 120+ 文件留存供查)
```

**7 个顶层。所有 conductor-trunk 已有的** `roadmap/` `specs/` `brainstorm/` **不动**, 主要新增 `conventions/` `archive/{superseded,research,snapshots}/`, 主要废止"散在根的全大写文件"+"分散主题目录"+"docs/plans/ 跟 superpowers/plans/ 同名歧义"。

**关键边界**:

- 顶层目录 = `kind` 一对一 (roadmap 内是聚合, 含 pillar/adr/drift-case 三个 kind, 但都属"战略层")
- **主题** (P1-workflow / P2-conductor / ...) 不进路径, 走 frontmatter `relates_to` 字段
- **superpowers/** 是 skill 默认产物历史归档, 不再写入。新会话遵循 user override: 走 `docs/{specs,plans}/` (无 `superpowers/` 前缀, 无日期前缀 for specs)

## §2 命名约定 (per 目录)

| 目录                         | 规则                                       | 例                                                                 |
| ---------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| `roadmap/adr/`               | `NNNN-kebab.md` (4 位序号, 全局递增)       | `0007-db-migration-toolchain.md`                                   |
| `roadmap/drift-cases/`       | `case-NNN-kebab.md` (3 位序号)             | `case-002-context-scope-ambiguity.md`                              |
| `roadmap/pillars/`           | `NN-kebab.md` (2 位序号 = pillar 编号)     | `01-workflow-entities.md`                                          |
| `specs/`                     | `kebab.md` (无日期, 主题即命名, 跟代码同寿)| `structured-entity-model.md`                                       |
| `plans/`                     | `YYYY-MM-DD-kebab.md` (日期=起草日)        | `2026-06-11-docs-refactor.md`                                      |
| `brainstorm/`                | `pX-Y-topic.md` (锚定 pillar) 或 `topic.md` (跨支柱) | `p1-1-schema.md` / `docs-structure-canon.md`             |
| `conventions/`               | `kebab.md`                                 | `dev-workflow.md`, `logging.md`                                    |
| `archive/superseded/plans/`  | 保留原名 (含原日期前缀)                    | `2026-04-08-presentation-mode-plan.md`                             |
| `archive/research/`          | 保留原名                                   | `CHAT_ARCHITECTURE.md` (大小写也保留, 是历史标识)                  |
| `archive/snapshots/`         | 保留原名                                   | `REFACTOR-AUDIT-2026-03-04.md`                                     |

**通用规则**:

- 所有新文件: kebab-case 小写, `.md` 后缀, ASCII 文件名
- 序号 (ADR/drift-case/pillar) 跨 worktree **不强求 UNIQUE** — 冲突时人手裁判 (cross-worktree race ok, 见 ADR-0006)
- 路径不进主题; 主题走 frontmatter

## §3 frontmatter 字段集 + status 枚举 (Q4 + Q5 落地)

**全集字段** (4 类正式区: roadmap/specs/plans/brainstorm; conventions/archive 可选简化):

```yaml
---
kind: brainstorm        # 必填: spec | plan | brainstorm | adr | pillar | drift-case | convention
status: decided         # 必填: 因 kind 而异 (见下表)
owner: dingfei          # 必填: 负责人 (即使单人项目, 留位)
created: 2026-06-11     # 必填: ISO 日期, 创建日
updated: 2026-06-11     # 必填: ISO 日期, 最近 substantive update 日 (非排版改)
supersedes: []          # 选填: 本 doc 取代的旧 doc slug 列表 (路径 relative to docs/)
superseded_by: []       # 选填: 取代本 doc 的新 doc slug 列表
relates_to:             # 选填: 关联 doc slug 列表 (跨主题/跨 kind 引用)
  - docs/roadmap/adr/0006-entity-addressing.md
---
```

**per-kind status 枚举**:

| kind          | status 枚举                                                | 注                                              |
| ------------- | ---------------------------------------------------------- | ----------------------------------------------- |
| `pillar`      | `active` / `paused` / `dropped`                            | 战略支柱级                                      |
| `adr`         | `proposed` / `accepted` / `superseded` / `deprecated`      | MADR 经典                                       |
| `drift-case`  | `open` / `fixed` / `wont-fix`                              | 漂移案例                                        |
| `spec`        | `draft` / `accepted` / `superseded` / `deprecated`         | 长期契约                                        |
| `plan`        | `draft` / `in-progress` / `done` / `abandoned`             | 执行计划                                        |
| `brainstorm`  | `discussing` / `decided` / `paused` / `dropped`            | 决策矩阵                                        |
| `convention`  | `accepted` / `deprecated`                                  | 简单                                            |

**字段约束**:

- 枚举值小写 kebab-case (跟 ADR-0008 应用层约束一致, DB 不加 CHECK, 应用层 ccui_action 校验)
- 日期 ISO8601 (UTC 当日), 不带时分秒
- slug 列表元素 = `docs/` 相对路径 (跟 `relates_to` 一致), 不用 ULID — 因为本规范不依赖 DB ingest 就要先工作。P1-4 ingest 后 ULID 走 DB 列, frontmatter 仍维持 slug 形式以便人工编辑。

## §4 brainstorm 生命周期 (Q6 落地)

| 状态变迁 | 触发 | 文件去向 |
|---|---|---|
| `discussing` → `decided` | 决议落到 ADR/spec/plan | **原地保留**, frontmatter 加 `superseded_by: [...]` 指向产出物 |
| `discussing` → `paused` | 长期搁置但未作废 | 原地保留, status=paused |
| `discussing` → `dropped` | 决议作废, 不做 | 原地保留, status=dropped |
| `decided`/`dropped` → archive | 久无价值, 人手判断 | 移到 `archive/superseded/`, 由人执行 (不自动) |

**关键原则**: brainstorm 是**思考痕迹**, 决议落定不等于本文消失。反向追溯 (ADR/spec 为什么这么决) 严重依赖原 brainstorm。

## §5 主题目录归并规则 (Q7 落地, 二期执行)

| 旧位置                                                                            | 内容类型             | 新位置                                  | 二期子任务编号 |
| --------------------------------------------------------------------------------- | -------------------- | --------------------------------------- | -------------- |
| `docs/` 根 20 个 ALL_CAPS                                                         | E 历史调研           | `archive/research/`                     | (i)            |
| `docs/architecture/`, `docs/explorations/`, `docs/issues/`, `docs/reports/`       | E 调研               | `archive/research/`                     | (i)            |
| `docs/plans/` 89 个旧 plan                                                        | C 多为已实施         | `archive/superseded/plans/` (默认) 或 `plans/` (若仍 in-progress) | (ii)           |
| `docs/deps-upgrade/`                                                              | C 一次性 plan        | `archive/superseded/plans/`             | (ii)           |
| `docs/ddd/REFACTOR-AUDIT-*`, `REFACTOR-REVIEW-*`, `NEXT-*`, `next*`               | G 时点快照           | `archive/snapshots/`                    | (iii)          |
| `docs/ddd/PLAN.md`                                                                | C 已完成 plan        | `archive/superseded/plans/ddd-plan.md`  | (iii)          |
| `docs/ddd/WS-CONTRACT.md`, `type-migration-summary.md`                            | E 调研/spec 残片     | 逐文件判别 → `specs/` 或 `archive/research/` | (iii)      |
| `docs/ddd/README.md`                                                              | 索引                 | 删 (随其它 ddd 文件迁走后无意义)        | (iii)          |
| `docs/quality/`, `docs/testing/`                                                  | F 约定               | `conventions/`                          | (iii)          |
| `docs/superpowers-dev-workflow.md`                                                | F 约定               | `conventions/dev-workflow.md`           | (iii)          |
| `docs/knowledge-store/`, `docs/harness-engineering/`, `docs/code-intelligence/`, `docs/session-outline/` | 混合 (spec/调研都有) | 逐文件判别 → `specs/` 或 `archive/research/` | (i+iii) 跨子任务 |

**二期工作流**:

1. 子任务认领一组目录
2. 扫描每个文件 → 判别类型 → 决定目标位置
3. `git mv` 旧文件 → 新位置 (保留 history)
4. 给新位置文件**补 frontmatter** (kind/status/owner/created=git first commit date/updated=今日)
5. 更新交叉引用 (用 `grep -r '<old-path>' .` 找)
6. commit per directory (一目录一 commit, 便于回滚)

**禁止**: 删任何文件 (只移到 archive/, 不 rm) — 历史信息无价。

## §6 分期 & 分工

| 期             | 谁                                                | 做什么                                                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **一期**       | conductor-trunk 自身 (本会话后)                   | (a) 本规范 doc 落到 `docs/brainstorm/docs-structure-canon.md` (✓ 本提交) (b) conductor-trunk 已加的 32 文件补齐 frontmatter (kind/status/owner/created/updated/relates_to) (c) 新建 `docs/conventions/dev-workflow.md` (合并 `docs/superpowers-dev-workflow.md` 内容) (d) 更新 `docs/roadmap/README.md` 顶部引用本规范 |
| **二期**       | main 上独立 worktree (3 个并行子会话)             | 按 §5 规则归并旧区。三任务并行: (i) docs 根+architecture+explorations+issues+reports+knowledge-store+harness-engineering+code-intelligence+session-outline → archive/research 或 specs (ii) docs/plans + deps-upgrade → archive/superseded/plans (iii) docs/quality+testing+ddd → conventions+archive/snapshots |
| **跨期 rebase** | conductor-trunk 待 main 二期完工后 rebase         | 理论零冲突 (区域不重叠已验证: conductor-trunk 32 文件全部在 brainstorm/roadmap/specs, main 二期改的是其它区)                                                                                                                                                            |

## 派生工件 (本 brainstorm 后续应产出)

- 一期任务 (本 worktree, plan kind):
  - `docs/plans/2026-06-11-conductor-trunk-frontmatter-backfill.md` — 32 文件补 frontmatter
  - `docs/plans/2026-06-11-conventions-dev-workflow.md` — 新建 conventions/ 并迁 dev-workflow.md
- 二期任务 (main 上独立 worktree(s), plan kind):
  - `docs/plans/2026-06-12-main-docs-research-archive.md` — 子任务 (i)
  - `docs/plans/2026-06-12-main-docs-plans-archive.md` — 子任务 (ii)
  - `docs/plans/2026-06-12-main-docs-conventions-merge.md` — 子任务 (iii)
- 索引更新: `docs/roadmap/README.md` 顶部加"docs/ 规范"一节, 引用本文

## 已知未决 / 待考虑

| 题 | 描述 | 何时处理 |
|---|---|---|
| frontmatter 校验 | 谁强制 frontmatter 完整? pre-commit hook? ccui_action ingest? | 落 P1-2 ccui_action validation 时一并解决, 不阻塞本规范 |
| superpowers/ 内是否有"还活的"内容 | 比如 `2026-06-05-hub-agent-design.md` 仍在引用? | 二期子任务 (iv, 可选): 扫 superpowers/, 把仍引用的提纯到 specs/, 其余冻结 |
| 序号跨 worktree 冲突 | ADR-0007 案例: 同时起 0007? | 已被 ADR-0006 覆盖 (seq 非 UNIQUE, 人手裁判) |
| 国际化 | docs 是否要 i18n (中英双语)? | 规范不强制, 默认中文; 若全球开源再起 brainstorm |
