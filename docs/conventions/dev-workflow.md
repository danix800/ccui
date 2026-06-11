---
kind: convention
status: accepted
owner: dingfei
created: 2026-04-16
updated: 2026-05-01
---

# Superpowers 技能驱动的开发工作流

本文档描述使用 Claude Code superpowers 系列技能进行功能开发的推荐工作流。

## 核心原则

- **主会话是 orchestrator，不是 implementer**——主会话负责规划和协调，代码修改在 worktree 子会话中完成。
- **计划是零成本的，worktree 成本也很低**——先确定方向再动手，但不必过度纠结顺序。
- **brainstorming 是对话，plan 是文件**——两者分开考虑，plan 文件应落在 worktree 中。

## 推荐流程

```
brainstorming（需求探索） → 设计（方案细化） → 开 worktree → writing-plans（落文件）
  → executing-plans（子会话执行） → verification-before-completion（验证）
  → requesting-code-review（审查） → 用户确认 → finishing-a-development-branch（合并）
```

### 阶段详解

| 阶段             | 技能                             | 执行位置        | 产出                              |
| ---------------- | -------------------------------- | --------------- | --------------------------------- |
| 1. 需求探索      | `brainstorming`                  | 主会话          | 明确做什么、不做什么              |
| 2. 方案设计      | _(无独立技能)_                   | 主会话          | 技术方案、UI 布局、接口定义       |
| 3. 创建 worktree | `using-git-worktrees`            | 主会话          | `.worktrees/<name>` 目录          |
| 4. 写实现计划    | `writing-plans`                  | worktree 内     | `PLAN.md` 文件                    |
| 5. 执行计划      | `executing-plans`                | worktree 子会话 | 代码变更 + commit                 |
| 6. 验证          | `verification-before-completion` | worktree 子会话 | `npm run check` 通过              |
| 7. 代码审查      | `requesting-code-review`         | 主会话          | review 意见                       |
| 8. 合并清理      | `finishing-a-development-branch` | 主会话          | rebase + ff-merge + 删除 worktree |

### 阶段 1：brainstorming — 需求探索（主会话）

对话式探索，目标是确定需求边界：

- 做什么、不做什么（scope）
- 优先级排序
- 核心约束条件

**退出条件**：需求明确，知道要解决什么问题。

### 阶段 2：方案设计（主会话）

> **注意**：superpowers 目前没有独立的 design 技能。`brainstorming` 的描述包含 "design"，但实践中设计工作往往需要更深入的技术分析，与需求探索有本质区别。建议将设计作为独立阶段对待。

在 brainstorming 确定需求后，进行技术方案设计：

- 数据模型 / API 接口设计
- UI 布局和交互方案
- 组件结构和数据流
- 影响面分析（要改哪些文件）
- 技术选型（用什么库、什么模式）

这个阶段仍然是对话式的，可以产出图表（Mermaid）和表格辅助讨论，但不落正式文件。

**退出条件**：技术方案确定，可以列出具体的实施步骤。

**brainstorming vs 设计的区别**：

|            | brainstorming        | 设计                           |
| ---------- | -------------------- | ------------------------------ |
| 回答的问题 | 做什么？为什么做？   | 怎么做？用什么做？             |
| 思考层次   | 需求、价值、优先级   | 架构、接口、数据流             |
| 典型产出   | 需求列表、优先级排序 | 方案图、API 定义、文件影响列表 |
| 可以跳过吗 | 需求很明确时可以     | 改动很简单时可以               |

### 阶段 3：创建 worktree（主会话）

```bash
npm run worktree:create <feature-name>
```

然后注册为项目（如果使用 CCUI）：

```javascript
add_proj({ project_path: '.worktrees/<feature-name>' });
```

### 阶段 4：writing-plans（worktree 内）

在 worktree 中创建 plan 文件，路径约定为 `docs/superpowers/plans/YYYY-MM-DD-<feature-name>-plan.md`（与 spec 的 `docs/superpowers/specs/` 对齐），包含：

- 目标描述
- 分步实施计划（每步列出要改的文件和具体内容）
- 验收标准 checklist
- 验证命令

**为什么 plan 放在 worktree 里？**
子会话可以直接读取，无需从 main 搬文件。这是将 writing-plans 放在 worktree 创建之后的关键原因。

### 阶段 5：executing-plans（worktree 子会话）

**除非用户指定其他方式，首选 PGE（Planner-Generator-Evaluator）工作流执行计划。**

PGE 工作流由主会话（Planner）编排：

1. `fl_create()` 创建功能清单
2. `new_session()` 启动 Generator 子会话（`<role>generator</role>`），传入 plan 文件路径和 feature list ID
3. Generator 完成后回调，Planner 通过 `get_report()` 获取交付报告
4. `new_session()` 启动 Evaluator 子会话（`<role>evaluator</role>`），审查 Generator 的工作
5. 根据 Evaluator 的 recommendation（approve / require_fix / human_review）决定下一步

详细流程参考知识库中的 "Harness Engineering: PGE Workflow" 条目。

**备选方式**（需用户明确指定）：

- Subagent-Driven：每个 task 一个子 agent，task 间 review
- Inline Execution：当前 session 批量执行

### 阶段 6：verification-before-completion（worktree 子会话）

子会话在声称完成前必须运行验证：

```bash
npm run check  # typecheck + lint + format
```

### 阶段 7：requesting-code-review（主会话）

主会话审查 worktree 中的改动：

```bash
cd .worktrees/<feature-name>
git diff main..HEAD
```

### 阶段 8：finishing-a-development-branch（主会话）

**必须等用户明确确认后**才能执行：

```bash
cd .worktrees/<feature-name> && git rebase main
git diff main..HEAD --stat                        # 验证无意外变更
git diff main..HEAD --diff-filter=D --name-only   # 验证无意外删除
cd ../.. && git merge --ff-only feature/<feature-name>
npm run worktree:remove <feature-name>
git branch -d feature/<feature-name>
```

## 何时不需要这个流程

- 纯研究/探索任务——直接回答
- 只改文档/配置——直接在 main 编辑
- 单行修复——直接在 main 修改

## 常见问题

### 先 plan 再 worktree，还是先 worktree 再 plan？

**推荐先 worktree 再 plan**（在 worktree 里写 plan）。原因：

- plan 文件自然落在 worktree 中，子会话直接读取
- 避免在 main 中留下临时 plan 文件
- worktree 创建成本很低（~3 秒），即使方向调整也可以直接删除重建

唯一例外：方向极不确定时，可以先在主会话口头 brainstorming 充分讨论，等方向确定后再开 worktree。

### brainstorming、设计和 writing-plans 的区别是什么？

- **brainstorming**：口头讨论，探索需求——做什么、不做什么、优先级
- **设计**：口头讨论，技术方案——怎么做、用什么、改哪些文件
- **writing-plans**：产出可执行的 plan 文件（`docs/superpowers/plans/YYYY-MM-DD-<feature-name>-plan.md`），包含具体步骤和验收标准

三者是递进关系：brainstorming 确定需求 → 设计确定方案 → writing-plans 把方案落成文件。

> **注意**：superpowers 目前没有独立的 design 技能，`brainstorming` 的描述中包含 "design" 一词，实践中设计工作常在 brainstorming 阶段一并完成。但对于复杂任务，建议显式区分需求探索和方案设计两个阶段。
