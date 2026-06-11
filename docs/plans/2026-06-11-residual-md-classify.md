---
kind: plan
status: draft
owner: dingfei
created: 2026-06-11
updated: 2026-06-11
supersedes: []
superseded_by: []
relates_to:
  - docs/brainstorm/docs-structure-canon.md
  - docs/plans/2026-06-11-legacy-docs-refactor.md
---

# B 线扫尾 — 项目根/其它残余 .md 分类 — Plan

> **Worktree**: `feature/docs-legacy-refactor` (base=`main`)
> **SoT**: `docs/brainstorm/docs-structure-canon.md`
> **Scope**: 仅项目仓库内非 `docs/`、非 `node_modules/`、非 `.worktrees/`、非 `.git/` 的所有 `.md` 文件 (62 个)
> **Two-phase**:
>
> - **本阶段 (产 plan, 即本文件)**: 全量清单 + 分类决策 + 不确定项。**产完即停**, 等用户审。
> - **下阶段 (exec, 用户批后)**: 按本 plan 分组 `git mv` + 补 frontmatter + commit。
>
> **关键差异 vs 上轮 B 线 plan**: 本轮的"目标域"是项目根/非 docs/ 区。多数文件是**代码消费品** (test 输入 / 模板 / prompt) 或**入口** (README/CLAUDE) → 应 `STAY`。真正"无主漂流文件"只是少数 (~6 个), 这部分才走 `MOVE`/`ARCHIVE`。

---

## 1. 全量清单 (62 个)

> 来源: `find . -name "*.md" -not -path "./node_modules/*" -not -path "./.git/*" -not -path "./docs/*" -not -path "./.worktrees/*" | sort` (2026-06-11)

按目录分组:

### 1.1 项目根 (7 个)

| #  | 文件 |
| -- | ---- |
| 1  | `AGENT.md` |
| 2  | `CLAUDE.md` |
| 3  | `README.md` |
| 4  | `README.zh-CN.md` |
| 5  | `REFACTORING-GUIDE.md` |
| 6  | `SLASH_COMMANDS_ANALYSIS.md` |
| 7  | `memory-leak-report.md` |

### 1.2 `todos/` (1 个)

| #  | 文件 |
| -- | ---- |
| 8  | `todos/cron-job-visibility.md` |

### 1.3 `src/` (1 个)

| #  | 文件 |
| -- | ---- |
| 9  | `src/no-explicit-any-leaderboard.md` |

### 1.4 `mcp-server/` (3 个)

| #  | 文件 |
| -- | ---- |
| 10 | `mcp-server/CLAUDE.md` |
| 11 | `mcp-server/README.md` |
| 12 | `mcp-server/tool-docstring-analysis.md` |

### 1.5 `nl-tests/` (36 个)

> 全部 STAY (NL-based E2E 测试输入文件 + 配套 skill-package, 被代码/test runner 消费)

| #     | 文件 |
| ----- | ---- |
| 13    | `nl-tests/README.md` |
| 14    | `nl-tests/TESTING-PROMPT-TEMPLATE.md` |
| 15    | `nl-tests/baselines/README.md` |
| 16    | `nl-tests/harness/validation-contracts.test.md` |
| 17    | `nl-tests/inbox-accordion.test.md` |
| 18    | `nl-tests/inbox-badge.test.md` |
| 19    | `nl-tests/inbox-toast-severity.test.md` |
| 20    | `nl-tests/skill-package/README.md` |
| 21    | `nl-tests/skill-package/SKILL.md` |
| 22    | `nl-tests/skill-package/examples/sample.test.md` |
| 23    | `nl-tests/skill-package/templates/test-execution.md` |
| 24    | `nl-tests/skill-package/templates/test-generation.md` |
| 25-48 | `nl-tests/src/components/{BranchSelector,ChatInterface,CodeEditor,CommandMenu,ConfirmationModal,DarkModeToggle,DiffViewer,ErrorBoundary,FileTree,FloatingTerminal,GitPanel,GlobalSearch,ImageViewer,LanguageSelector,LoginForm,ProjectCreationWizard,QuickSettingsPanel,Settings,Shell,Sidebar,TaskList,ThinkingModeSelector,TodoList,Tooltip}.test.md` (24 个) |

### 1.6 `public/` (2 个)

| #  | 文件 |
| -- | ---- |
| 49 | `public/convert-icons.md` |
| 50 | `public/icons/generate-icons.md` |

### 1.7 `scripts/` (1 个)

| #  | 文件 |
| -- | ---- |
| 51 | `scripts/README.md` |

### 1.8 `e2e/` (1 个)

| #  | 文件 |
| -- | ---- |
| 52 | `e2e/README.md` |

### 1.9 `server/` (10 个)

| #  | 文件 |
| -- | ---- |
| 53 | `server/__tests__/regressions/README.md` |
| 54 | `server/harness/roles/evaluator.md` |
| 55 | `server/harness/roles/generator.md` |
| 56 | `server/harness/roles/validator.md` |
| 57 | `server/services/conductor/prompts/triage.md` |
| 58 | `server/services/hub-agent/prompts/hub-rank.md` |
| 59 | `server/templates/ai-master-agent.md` |
| 60 | `server/templates/ai-master-claude.md` |
| 61 | `server/templates/archaeology-agent-prompt-zh.md` |
| 62 | `server/templates/archaeology-agent-prompt.md` |

**合计**: **62** 个 .md 文件。

---

## 2. 分类决策

### 2.1 类别枚举

- **`STAY`** — 留原位 (入口 / 模块 README / 代码消费 / 测试输入 / co-located 开发说明)
- **`MOVE→docs/<sub>/<file>`** — 应归到 `docs/` 下哪个子目录
- **`ARCHIVE→docs/archive/<sub>/<file>`** — 归档 (research / snapshots; canon §5 禁删, 不在用的一律入 archive)

### 2.2 分类总览

| 类别       | 计数 |
| ---------- | ---- |
| `STAY`     | **56** |
| `MOVE`     | 0 (有 1 个候选 U-1 待审定) |
| `ARCHIVE`  | **6** (其中 3 个含 U-# 候选 promote/STAY) |

### 2.3 STAY (56 个) — 理由分组

| 子组 | 文件 | 留原位理由 |
| ---- | ---- | ---------- |
| **A. 项目入口** | `AGENT.md`, `CLAUDE.md`, `README.md`, `README.zh-CN.md` | 仓库根入口, 工具/Agent 自动加载; 路径不可移 |
| **B. 模块入口** | `mcp-server/CLAUDE.md`, `mcp-server/README.md`, `e2e/README.md`, `scripts/README.md`, `server/__tests__/regressions/README.md` | 模块/目录级 README, 在该目录被阅读才有意义 |
| **C. 代码消费 — prompt 模板** | `server/services/conductor/prompts/triage.md`, `server/services/hub-agent/prompts/hub-rank.md` | 服务端代码运行时按路径读取作 prompt; 移动 = 破代码 |
| **D. 代码消费 — agent role 模板** | `server/harness/roles/{evaluator,generator,validator}.md` | harness 角色 prompt, 代码读取 |
| **E. 代码消费 — 启动时合成** | `server/templates/{ai-master-agent,ai-master-claude}.md` | AGENT.md 第 "AI Master Configuration" 节明确: 服务启动时动态生成 `.claude-code-ui/ai-master/`, **必须留原位** |
| **F. 代码消费 — agent prompt** | `server/templates/archaeology-agent-prompt{,-zh}.md` | 与 ai-master 同级, 代码消费 |
| **G. nl-tests 输入** | 36 个 `nl-tests/**/*.md` | AGENT.md 明确: NL-based E2E 测试 + skill-package, 测试 runner 消费, **必须留原位** |
| **H. co-located 开发说明** | `public/convert-icons.md`, `public/icons/generate-icons.md` | 与产物同目录的本地操作说明 (SVG→PNG 转换指南); 移到 docs/ 反而与产物脱节 |

**STAY 内不需补 frontmatter**: 这些都不是 doc-as-entity 候选 (代码消费品/入口), 不在 P1-4 ingest 范围。canon §3 "conventions/archive 可选简化" 暗示非 docs/ 区天然在 frontmatter 强制之外。

### 2.4 ARCHIVE (6 个) — 逐文件

> **默认 frontmatter** (参照上轮 B 线 plan §3.3 archive 简化字段集):
>
> ```yaml
> ---
> kind: spec            # 或 plan, 仅借语义
> status: accepted      # 或 done
> owner: dingfei
> created: <git-first-date>
> updated: <git-last-date>
> archived_from: <old-path>
> ---
> ```

| #   | 当前路径 | 新路径 | kind   | status   | rename? | U-# | 备注 |
| --- | -------- | ------ | ------ | -------- | ------- | --- | ---- |
| A-1 | `REFACTORING-GUIDE.md` | `docs/archive/research/REFACTORING-GUIDE.md` | spec | accepted | N | —   | 旧 refactoring 项目指南, 内容是"refactoring worktree 守则", 已被本轮 B 线 / conductor-trunk 工作流取代 (cf. `docs/conventions/dev-workflow.md`)。归档保历史 |
| A-2 | `SLASH_COMMANDS_ANALYSIS.md` | `docs/archive/research/SLASH_COMMANDS_ANALYSIS.md` | spec | accepted | N | —   | 单题深度调研报告 (双 slash command 系统/SW 错误根因), 一次性产出, 不再更新 → research |
| A-3 | `memory-leak-report.md` | `docs/archive/research/memory-leak-report.md` | spec | accepted | N | —   | 2026-03-13 全栈 memory leak 检测报告, 一次性调查 → research。与 `docs/reports/2026-03-15-{frontend-,}memory-profiling-report.md` (上轮 B 线已归 archive/research/) 同主题 |
| A-4 | `mcp-server/tool-docstring-analysis.md` | `docs/archive/research/mcp-tool-docstring-analysis.md` | spec | accepted | Y (加 `mcp-` 前缀避歧义) | **U-2** | mcp-server 工具 docstring token 分析表; 一次性优化报告。**候选 STAY** (co-located 模块分析), 默认 ARCHIVE |
| A-5 | `src/no-explicit-any-leaderboard.md` | `docs/archive/snapshots/src-no-explicit-any-leaderboard.md` | plan | done | Y (加 `src-` 前缀) | **U-3** | 2026-02-26 时点 `no-explicit-any` warning leaderboard; 内含复现命令但 snapshot 数据固定 → snapshots。**候选 MOVE→docs/conventions/quality-no-any-tracker.md** (若持续维护), 默认 ARCHIVE |
| A-6 | `todos/cron-job-visibility.md` | `docs/archive/research/cron-job-visibility-spec.md` | spec | accepted | Y (加 `-spec` 后缀, 来源消歧) | **U-1** | "Proposed" 状态的 cron job 可见性 spec, 2026-05-21 起草, 未排期落地。**候选 MOVE→docs/specs/cron-job-visibility.md** (若仍要做), 默认 ARCHIVE 保历史 |

### 2.5 `todos/` 目录处理

- `todos/cron-job-visibility.md` 是该目录唯一文件 (见 §1.2)
- 文件出走后, `todos/` 变空目录, git 不跟踪空目录 → 自动消失
- **无需 `rmdir`**, 不在 commit 范围

---

## 3. 不确定项 (U-#) — 等用户裁定

| 编号 | 主题 | 默认决定 | 备选 / 问询 |
| ---- | ---- | -------- | ----------- |
| **U-1** | `todos/cron-job-visibility.md` | `archive/research/cron-job-visibility-spec.md` | 候选 `docs/specs/cron-job-visibility.md` (若 cron 可见性仍在 roadmap)。决策点: 这个 spec 是否已被替代/作废? 还是仍待排期? |
| **U-2** | `mcp-server/tool-docstring-analysis.md` | `archive/research/mcp-tool-docstring-analysis.md` | 候选 `STAY` (与 mcp-server 模块 co-located 的工具优化历史, 模块内开发者直接查阅更方便)。决策点: 是否还会复用此分析方法? |
| **U-3** | `src/no-explicit-any-leaderboard.md` | `archive/snapshots/src-no-explicit-any-leaderboard.md` | 候选 (a) `conventions/quality-no-any-tracker.md` (若持续更新作质量约束) (b) `STAY` (与 src/ 内代码 co-located)。决策点: 这个 leaderboard 还在维护吗? 上次更新 2026-02-26 已 4 个月没动 |
| **U-4** | `public/{convert-icons,icons/generate-icons}.md` | `STAY` | 备选: 合并到 `docs/conventions/build-icons.md` (统一开发文档)。决策点: 是否要"所有开发指南都归 docs/"? 当前默认遵循 co-located 原则 |
| **U-5** | ARCHIVE 5 个文件 (A-1~A-3 + U-2 + U-3) 是否要补 `git log` first-commit date 作 `created`? | 是, 与上轮 B 线规则一致 (上轮 plan §3.1) | 备选: 全部 `created: 2026-06-11` (本日为归档日)。一致性 vs 简洁的取舍 |

---

## 4. 执行 commit 序列 (留给 stage 2 — 大纲)

> 本节仅大纲, **不在本 stage 执行**。等 U-# 解决后再细化为 step-by-step exec plan。

| # | commit 主题 | 涉及文件 | 说明 |
| - | ----------- | -------- | ---- |
| 1 | `docs(plan): residual .md classification — stage 1` | 本 plan 自身 | **本 stage 唯一产出**, hash 见 stage 1 汇报 |
| 2 | `docs(archive): root residuals → research` | A-1 + A-2 + A-3 (3 个) + frontmatter | 项目根 3 个无主调研报告 |
| 3 | `docs(archive): cron-job-visibility spec → research` | A-6 (1 个), `git mv` 含 `todos/` → `docs/archive/research/` + frontmatter; `todos/` 自动消亡 | U-1 默认走 ARCHIVE; 如改 MOVE 则 commit 主题改 `docs(specs): cron-job-visibility` |
| 4 | `docs(archive): no-explicit-any leaderboard → snapshots` | A-5 (1 个), `git mv src/...` → `docs/archive/snapshots/` + frontmatter | U-3 默认走 snapshots; 备选见 U-3 |
| 5 | `docs(archive): mcp tool docstring analysis → research` | A-4 (1 个), `git mv mcp-server/...` → `docs/archive/research/` + frontmatter | U-2 默认走 ARCHIVE; 若选 STAY 则此 commit 取消 |
| 6 (可选) | `docs: cross-ref updates` | 引用更新 (grep 兜底): AGENT.md/CLAUDE.md/dev-workflow.md 等是否引用 `REFACTORING-GUIDE.md` 等被移动文件 | 仅当 grep 发现引用时存在; 默认无 |

合计: 1 (本 stage) + 4 (移动) + 0~1 (引用更新) = **5~6 commits**, 触及 6 个文件 + N 个引用更新。

---

## 5. 边界 (绝对不动)

以下目录/文件本 plan **绝不触碰** (即使 stage 2 也不):

| 区域 | 理由 |
| ---- | ---- |
| `nl-tests/**` (全 36 个) | NL E2E 测试输入 + skill-package, 测试 runner 直接读路径; 移动 = 破测试 |
| `server/templates/**` (4 个 .md + 已有 `dingtalk-card-template.json`) | AGENT.md 明确: AI Master 启动时动态合成, 必须留原位; archaeology prompt 同理 (代码消费) |
| `server/harness/roles/**` (3 个) | harness 角色 prompt, 代码消费 |
| `server/services/**/prompts/**` (2 个) | 服务端 prompt 模板, 代码消费 |
| `server/__tests__/regressions/README.md` | 与测试目录 co-located 的约定说明 |
| `mcp-server/{README,CLAUDE}.md` | 子模块入口 |
| `e2e/README.md`, `scripts/README.md` | 目录级入口 README |
| `public/**` | co-located 开发说明, 已默认 STAY (U-4 标候选, 不动) |
| `AGENT.md`, `CLAUDE.md`, `README.md`, `README.zh-CN.md` | 项目根入口, 工具自动加载 |
| `docs/{brainstorm,roadmap,specs,superpowers,conventions,archive,plans}/**` | docs/ 区由上轮 B 线 plan 管, 本 plan 不重复管 |
| 任何源码/配置/测试代码 | 仅 `docs/` 内是本 plan 域 (例外: §2.4 ARCHIVE 把 6 个**非 docs/** .md 移入 docs/, 是单向流入, 不出 docs/) |

---

## 6. dogfood 自检

- ✓ 放 `docs/plans/`, 名 `2026-06-11-residual-md-classify.md` 合规 canon §2 (`YYYY-MM-DD-kebab.md`)
- ✓ frontmatter 全集 8 字段 + status=draft (canon §3 枚举)
- ✓ relates_to 指向 canon + 上轮 B 线 plan (谱系闭环)
- ✓ kind=plan, 将随 stage 2 进入 status=in-progress → done
- ✓ 本 plan **不被自己清理** (created=2026-06-11, 已在 `docs/plans/`, 本来就在规范内)
- ✓ 严守 canon §5 "禁止删" — 全部 ARCHIVE, 无 `rm`
- ✓ 严守 co-located 原则 — 56/62 (90%) STAY, 印证多数 .md 是代码/测试消费品, 不该被 docs/ 化
