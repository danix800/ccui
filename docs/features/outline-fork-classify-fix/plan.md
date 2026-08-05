---
kind: plan
status: draft
owner: 怀变
created: 2026-08-06
updated: 2026-08-06
supersedes: []
superseded_by: []
relates_to:
  - docs/features/outline-fork-classify-fix/spec.md
  - docs/features/outline-fork-classify-fix/brainstorm.md
---

# outline-fork-classify-fix — 实施计划

## Goal

按 spec 修复两个分类器 (`classifyFork` / `classifyRawFork`) 对 attachment / tool_result 的误判, 使目标 session 的 outline 视图不再出现 20+ 层假 rewind fork 嵌套; 通过双 regression 测试锁死回归。

**成功标准**:

- 两个 regression 测试文件先红后绿 (先证明失败, 再让 impl 通过)
- `npm run check` 全绿 (typecheck + lint + format)
- 目标 fixture (`b0925ade....jsonl`) 的 forkType 分布: 0 个 rewind (原 214 个)

## Steps (一 FL item 一步)

### F-I1: 新增 regression 测试 — attachment 误判为 rewind

**文件**: `server/__tests__/regressions/outline-tree-builder-attachment-misclassified-as-rewind.test.ts`

**内容**:

- 构造双 fixture: attachment child + user(tool_result content) child 挂同一 parentUuid
- 测试 A: 调用树 builder (buildOutlineForest 或直接 exported 的 classifyFork), 断言 fork 父节点 forkType === 'hook_attachment' (不是 'rewind')
- 测试 B: 调用 raw builder (getSessionRawEntries 或直接 classifyRawFork), 同样断言 forkType === 'hook_attachment'
- **验证**: 独立跑 `npm test -- outline-tree-builder-attachment-misclassified-as-rewind` **必须红** (未修 impl 前), 提交这一步 commit 时不需要绿, 但 commit message 明确注明 "expected red"

**如 classifyFork/classifyRawFork 未 export**: 通过公共入口 (buildOutlineForest / getSessionRawEntries) 间接验证, 或临时 export (spec 未要求, 让 Generator 判断; 优先复用公共入口以免污染 module surface)

### F-I2: 新增 regression 测试 — progress+tool_result 误判为 rewind

**文件**: `server/__tests__/regressions/outline-tree-builder-tool-result-misclassified-as-rewind.test.ts`

**内容** (三个 it):

- it #1: progress child + user(content 是 array 且**全部**块是 tool_result) → forkType === 'multi_turn' (不是 'rewind')
- it #2: progress child + user(content 是 string, 真人输入) → forkType === 'rewind' (真 rewind 路径保留验证)
- it #3 (可选): progress child + user(content 是 array, 混合 tool_result + text) → forkType === 'rewind' (保守判为真用户输入)

**验证**: 独立跑必须红, expected red commit

### F-I3: Schema — ForkTypeSchema 加 hook_attachment + unknown

**文件**: `shared/models/api/messages.ts` (spec §1)

**改动**: `ForkTypeSchema` enum 追加 `'hook_attachment', 'unknown'`

**验证**: `npm run typecheck` 通过 (会推动下面几步一起改)

### F-I4: classifyFork 主体重写 — 按 spec §2 顺序 + 引入 helper

**文件**: `server/projects/outline-tree-builder.ts`

**改动**:

1. 在 module top 或 classifyFork 上方增加 module-private helper `function isRealUserTextChild(entry: RawJSONLEntry): boolean` (语义见 spec §2)
2. classifyFork 判定顺序调整:
   - 保持: compact_boundary → compact
   - **新增**: 任一 child.type === 'attachment' → return 'hook_attachment'
   - 保持: parallel_tools 判定 (assistant+tool_use, hasAssistantChild + hasUserResultChild)
   - 保持: auto_continue (`Continue from where you left off.`)
   - 保持: progress + hasLargeGap → background_task
   - **修改**: `hasUserChild` 换成 `children.some(c => isRealUserTextChild(c))` → 命中即 rewind
   - 保持: 其他 progress → multi_turn
   - **修改**: 兜底 `return 'unknown'` (原 `return 'rewind'`)
3. **同文件 INTERNAL_FORK_TYPES (line 398) 同步扩展**: 加 `'hook_attachment', 'unknown'`

**验证**: F-I1 + F-I2 测试对 classifyFork 部分变绿

### F-I5: classifyRawFork 同步修改

**文件**: `server/projects/claude-sessions.ts:1498-1522`

**改动** (按 spec §4):

1. 顶部加 attachment 判定: `if (children.some(c => c.type === 'attachment')) return 'hook_attachment';`
2. 兜底 `return 'unknown'` (原 `return 'rewind'`)
3. 其他条件保持

**验证**: F-I1 中 raw 侧的测试变绿

### F-I6: 前端 INTERNAL_FORK_TYPES + isParallel 同步

**文件**:

- `src/features/chat/utils/branchOptions.ts:18` — INTERNAL_FORK_TYPES 加 hook_attachment + unknown
- `src/features/chat/components/OutlineTree/OutlineTreeNode.tsx:157-160` — isParallel 判定加 hook_attachment + unknown 两分支

**验证**: `npm run check` 全绿 (typecheck 会验证 forkType 字面量与 schema enum 一致)

### F-I7: 整体验证 — `npm run check` + 两 test 独立跑

**改动**: 无 (纯验证 gate)

**验证**:

- `npm run check` 全绿
- `npm test -- outline-tree-builder-attachment-misclassified-as-rewind` 绿
- `npm test -- outline-tree-builder-tool-result-misclassified-as-rewind` 绿
- spec.md status: draft → accepted
- plan.md status: draft → done (Generator 完成时改)
- brainstorm.md status: 保持 decided

## Verification

**编译时**:

```bash
npm run check   # typecheck + lint + format
```

**运行时** (Generator 阶段):

```bash
npm test -- server/__tests__/regressions/outline-tree-builder-attachment-misclassified-as-rewind.test.ts
npm test -- server/__tests__/regressions/outline-tree-builder-tool-result-misclassified-as-rewind.test.ts
```

**回归证据** (Evaluator 阶段可要求):

- 用目标 fixture (`~/.claude/projects/-Users-dingfei-Sources-Alibaba-inc/b0925ade-...jsonl`) 跑 buildOutlineForest, 断言 forkType 分布: 0 个 rewind
- 或选择跳过 (fixture 路径依赖 dev 环境), 以 regression 测试为准

## 顺序 & 并发

- F-I1 / F-I2 (写测试) 可并行
- F-I3 (schema) 必须先于 F-I4/F-I5/F-I6
- F-I4 / F-I5 (后端) 可并行
- F-I6 (前端) 依赖 F-I3 (schema)
- F-I7 (验证) 最后

**建议单 Generator 顺序执行**: 单个 Generator 覆盖 F-I1..F-I7, 步数不多, 上下文压力可控 (feedback_split_generators 阈值: 多任务才拆); 分类器修改与测试写作强耦合, 拆多 Generator 反而增加交接成本。
