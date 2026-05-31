# PGE UX Sprint 4 改进设计

> 来源：Sprint 3 (`2026-05-30-pge-ux-sprint3-design.md`) 收尾留下的 10 项 backlog（3 阻塞 + 6 改进 + 1 调查）。
> 范围：Sprint 3 收口批 —— 把"architectural-only"能力收口到生产可用，清掉 Sprint 3 dogfood 已抓到的真 drift 与重复实现。
> 目标：F-I8-2 在 Sprint 4 收口后，下一次有 dep `on_resolve='auto_dispatch'` 的真实 FL 跑下来，Generator 能被 harness 自动派单、收到与人工派单相当的 brief、能 send_msg 回 Planner。

---

## 背景

Sprint 3 落地了 sub-worktree 隔离（F-I2-2）、auto-dispatch 框架（F-I8-2）、fl_validate 内置模板（vc-spec-drift / vc-schema-drift）、scrubbedGitEnv 共用化（F-N3）等架构能力。但子 Planner 收尾时诚实指出：

- **F-I8-2 是 "acceptance-only verdict"**：dispatch_brief 列已建却**无任何写入路径**；`dispatchAutoGenerator` 的 initial_message 只有 4 行裸骨架；POST 体未传 parent/linked；触发点是 FL-level 而非 per-item。生产无法生效。
- **Sprint 3 dogfood 现场抓到 1 处真 drift**：`harness_sessions.assigned_items` 列 init.sql 缺。
- **scrubbedGitEnv 飘移**：F-N3 落地后 routes/harness.ts 与 sub-worktree.ts 又各自重新实现一份。
- **F-N1 关键词 scope 过宽**："test"/"spec" 单字符触发会拒掉正常报告。
- **F-INV1**：`POST /api/internal/harness/sub-worktree/create` 返 401，鉴权链断点未查清。

Sprint 4 不开拓新方向，专注收口。

---

## Sprint 4 范围（10 条 issue）

### F-D1 — dispatch_brief 写入路径 【critical / S】

**问题**：`feature_items.dispatch_brief` 列已建（Sprint 3 F-I8-2）、`getFeatureItem` 已读、`computeAutoDispatchCandidates` 已检查为空就跳过；但**任何 MCP 工具或 HTTP 路由都不写入**这一列。F-I8-2 整条 auto_dispatch 链路对一个不存在的 brief 静默 fallback 到 notify-only。

**修复方案**：

1. `fl_create` schema：每个 feature item 接受 optional `dispatch_brief: str | None`；写入 feature_items 表。
2. 扩展现有 `update_feature`（mcp-server/harness_tools.py:622）新增 `dispatch_brief: Optional[str]` 字段：UPDATE feature_items SET dispatch_brief = ? WHERE id = ?。
3. **DB helper**：harness-db.ts 加 `setDispatchBrief(itemId, brief)`。
4. **校验**：dispatch_brief 长度 >= 50 且 != taskDescription 全文（避免 Planner 偷懒复制 task）。
5. **回归**：jest fixture：fl_create 含 dispatch_brief → getFeatureItem 读到 → update_feature 改值 → 重读已变更。

**验收**：

- fl_create 接受 dispatch_brief，DB 记录可读
- update_feature 改值后 getFeatureItem 返回新值
- dispatch_brief < 50 字符 → schema 拒
- dispatch_brief == taskDescription → schema 拒

**scope_files**：

- `mcp-server/harness_tools.py`（fl_create + update_feature schema）
- `mcp-server/test_harness_tools.py`
- `server/harness/database/harness-db.ts`（setDispatchBrief）
- `server/__tests__/regressions/harness-dispatch-brief-write.test.ts`（新增）

---

### F-D2 — dispatchAutoGenerator envelope 最小加强 【critical / M，依赖 F-D1】

**问题**：当前 envelope 只有 `<role>` / `<feature-list>` / `<assigned-items>` 加 brief 4 行，缺失 Python `create_generator` 拼装的：conventions 摘要、fix-context、role-brief（generator.md 烘焙段）、scope_files 引导。auto-dispatch 的 Generator 拿不到与人工派单同等信息，commit 质量必然下滑。

**修复方案**：在 `server/harness/routes/harness.ts:dispatchAutoGenerator` 内补 4 段：

1. **conventions 摘要**：读 `server/harness/roles/generator.md` 的 "Mandatory Discipline" 节内联进 message。
2. **fix-context**：feature_item.scope_files + feature_item.brief 拼到 message。
3. **role-brief**：复用 Python create_generator 已有的 SafeCommit / ScopeFiles 提示常量（TS 端镜像一份字符串常量，标注 "keep in sync with `mcp-server/harness_tools.py:GENERATOR_BRIEF_TEMPLATE`"）。
4. **scope_files 引导**：把 feature_item.scope_files 数组列出，提示 "你只改这些文件"。

**双源风险兜底**：加单元 test `harness-brief-parity.test.ts`，断言 TS 拼出来的 message 与 Python create_generator 生成的 message 在关键段落（role / scope / brief）一致。

**验收**：

- dispatchAutoGenerator 拼出的 message 长度 >= 1500 字符（人工派单基线的 80%）
- message 含 4 段标志性字符串（conventions / fix-context / role-brief / scope_files）
- parity test 通过：TS 与 Python 生成的 message 在 role/scope/brief 段一致

**scope_files**：

- `server/harness/routes/harness.ts`（dispatchAutoGenerator 重写）
- `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`（新增）
- `mcp-server/test_harness_tools.py`（parity check fixture）

---

### F-D3 — parent/linked 联动 + per-item 触发 【critical / M，依赖 F-D2】

**问题 1**：`dispatchAutoGenerator` POST 体只有 `projectPath / message / model / permissionPolicy / fromProjectPath`，没有 `parentSessionId` / `linkedSessionIds`。auto-dispatch 的 Generator 不知道父 Planner 是谁，`send_msg` 回调断链。

**问题 2**：`submit_evaluation` handler 在 FL approve 时调 `computeAutoDispatchCandidates({ resolvedFeatureId: featureListId })`，但 deps 通常挂在 **feature_item id** 上而非 FL id。FL-level approve 不会触发 per-item 解锁。

**修复方案**：

1. **parent/linked**：dispatchAutoGenerator POST 体加 `linkedSessionIds: [parentSessionId]` + `parentAppSessionId: parentSessionId`。`fl.sessionId` 即 Planner 的 owner_session_id 直接用。
2. **per-item 触发**：`submit_evaluation` 中 recommendation=approve 且 `featureItemId` 非空时，**额外**调用 `computeAutoDispatchCandidates({ resolvedFeatureId: featureItemId })`。原 FL-level 触发保留作兜底。
3. **去重**：auto-dispatch 内部加 `dispatchedThisCycle: Set<itemId>` 防止 FL-level 与 per-item 双触发同一 item 派两次。
4. **回归**：jest fixture：dep A→B with on_resolve='auto_dispatch' → approve A → B 被自动派 → 验证收到的 POST body 含 linkedSessionIds=[plannerSid] + parentAppSessionId=plannerSid。

**验收**：

- dispatchAutoGenerator POST body 含 linkedSessionIds + parentAppSessionId
- per-item approve（非整个 FL approve）即触发候选检查
- 双触发同一 item 不会派两次 Generator

**scope_files**：

- `server/harness/routes/harness.ts`（dispatchAutoGenerator + submit_evaluation per-item 触发）
- `server/harness/auto-dispatch.ts`（dispatchedThisCycle 去重）
- `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`（新增）
- `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`（新增）

---

### F-S1 — init.sql 补齐 harness_sessions.assigned_items 列 【medium / XS】

**问题**：Sprint 3 vc-schema-drift dogfood 抓到的真 drift——harness-db.ts 运行时 ALTER 加了 `harness_sessions.assigned_items TEXT DEFAULT NULL`，但 `server/database/init.sql` 的 CREATE TABLE 没有该列。冷启动新数据库与热升级 schema 不一致。

**修复方案**：init.sql 的 `CREATE TABLE harness_sessions` 加 `assigned_items TEXT DEFAULT NULL` 列；vc-schema-drift 复跑应零差异。

**验收**：

- 新 init.sql 应用到空 DB 后，vc-schema-drift 返回 0 mismatches

**scope_files**：

- `server/database/init.sql`

---

### F-N1-fix — report_gen schema gate 收紧关键词 【high / XS】

**问题**：Sprint 3 F-N1 用 `discoveredIssues 含 "drift" 或 "spec" 字样` 作为 specDrift 漏报检测。"test"/"spec"/"drift" 都是高频词，正常报告也会写"写了 spec 测试"、"unit test for drift detector"，会被误判拒收。

**修复方案**：触发条件改为**明确词组**匹配（大小写不敏感）：

- `spec drift`
- `drift from spec`
- `does not match spec`
- `spec mismatch`
- `inconsistent with spec`
- `diverges from spec`

匹配任一词组且 `specDrift=[]` 且 `specDriftDeclared=false` 时才拒。单一 "test" / "spec" 不再触发。

**验收**：

- pytest 含 4 case：纯 "test" 通过、纯 "spec" 通过、"spec drift" + specDrift=[] 拒、"spec drift" + specDrift=[...] 通过

**scope_files**：

- `mcp-server/harness_tools.py`（schema 校验词组）
- `mcp-server/test_harness_tools.py`

---

### F-U1 — scrubbedGitEnv 共用化 【medium / S】

**问题**：现在 3 处定义 scrubbedGitEnv：

1. `server/__tests__/helpers/git-env.ts`（Sprint 3 F-N3 落地）
2. `server/harness/routes/harness.ts:306-315`（routes 内部重定义一份）
3. `server/harness/sub-worktree.ts`（Sprint 3 F-I2-2 落地，第三份镜像）

ESLint rule 只保 helpers/git-env.ts 不重复，但 routes 内已经飘了。

**修复方案**：

1. 新建 `server/utils/git-env.ts` 作为唯一源（从 `__tests__/helpers/git-env.ts` 升级出来）。
2. `server/__tests__/helpers/git-env.ts` re-export from `@server/utils/git-env`。
3. `routes/harness.ts` 删本地定义，import 自 utils。
4. `sub-worktree.ts` 同。
5. ESLint 自定义 rule 更新：只允许 import 自 `@server/utils/git-env` 或 `@server/__tests__/helpers/git-env`。

**验收**：

- `grep -rn "scrubbedGitEnv" server/ shared/` 仅显示 1 处实现 + N 处 import
- ESLint rule 阻止任何新的本地重定义

**scope_files**：

- `server/utils/git-env.ts`（新建）
- `server/__tests__/helpers/git-env.ts`（改为 re-export）
- `server/harness/routes/harness.ts`（删除本地定义 + import）
- `server/harness/sub-worktree.ts`（同上）
- `eslint.config.mjs`（允许 utils import）

---

### F-U2 — shared/types 提取 specRef / SpecDriftItem 【low / XS】

**问题**：`SpecDriftItem` 类型在 mcp-server Python schema 与 server/harness/spec-drift.ts 各自定义。F-N1 schema 校验、F-I6+I7 检测器、未来 fl_validate 报告输出三处都需要同一形状。

**修复方案**：在 `shared/types/harness.ts` 加：

```ts
export interface SpecDriftItem {
  specRef: string;
  impl: string;
  suggestion?: string;
}
```

spec-drift.ts 与 routes 输出 import 自 shared，Python 侧保持现有 schema（跨语言不强求镜像，但加注释引用）。

**验收**：

- shared/types/harness.ts 含 SpecDriftItem 导出
- spec-drift.ts 与 routes import 后 typecheck 通过

**scope_files**：

- `shared/types/harness.ts`
- `server/harness/spec-drift.ts`
- `server/harness/routes/harness.ts`

---

### F-INV1 — sub-worktree/create 401 调查 【low / S，只产出报告】

**问题**：Sprint 3 实战发现 `POST /api/internal/harness/sub-worktree/create` 返回 401。F-I2-2 现在能跑是因为生产代码走另一条路径（new_generator MCP 工具 → Python create_generator → harness POST 与 sessions/create 同一 endpoint），但 sub-worktree/create 的 HTTP 接口本身鉴权链有问题。

**修复方案**：交付**调查报告**（不在 Sprint 4 修）：

- 复现 401 的 curl 命令
- 鉴权链路追踪：requireAuth 中间件 → internal API key 校验 → harness route 注册顺序
- 与 sessions/create（200）的对比，定位差异
- 输出到 `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`
- 给出 3 个候选修复方案，每个标 effort

**验收**：

- 调查报告含复现命令、鉴权链路追踪、3 候选方案

**scope_files**：

- `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`（新建）

---

## 实战分批

| 批               | Features               | 类型      | 说明                        |
| ---------------- | ---------------------- | --------- | --------------------------- |
| **Batch 1 并行** | F-S1、F-N1-fix、F-INV1 | XS-S 独立 | 3 个 Generator 并行         |
| **Batch 2 并行** | F-U1、F-U2             | S 独立    | 2 个 Generator 并行         |
| **Batch 3 串行** | F-D1 → F-D2 → F-D3     | S-M       | F-I8-2 硬化三联打，严格串行 |

总 commit 估计 **12-16**。

---

## 验收（FL 级 vc-\*）

| ID                      | 描述                                                                                                                               | 类型           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| vc-quality-check        | `npm run check` 全过                                                                                                               | automated cmd  |
| vc-python-tests         | `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过                                                                     | automated cmd  |
| vc-no-main-writes       | 主 worktree clean                                                                                                                  | automated cmd  |
| vc-conventional-commits | feat/fix/refactor/docs(harness) 前缀                                                                                               | behavioral     |
| vc-no-scope-creep       | git diff main..HEAD 不超 scope_files                                                                                               | automated diff |
| vc-fl-validate-dogfood  | 用 Sprint 3 fl_validate 跑本 FL 自己的 vc-\*，全过                                                                                 | automated cmd  |
| vc-schema-drift-zero    | F-S1 落地后 vc-schema-drift 返回零差异                                                                                             | automated cmd  |
| vc-auto-dispatch-e2e    | fixture FL 中验证：dep + on_resolve='auto_dispatch' + dispatch_brief → 真 Generator 被派出 + parent/linked 正确 + envelope 含 4 段 | automated cmd  |

---

## 实施纪律（本批次必须遵守）

- ✅ 只改 scope_files 列出的文件
- ✅ Python 修改后必须 `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过
- ✅ TS/JS 修改后必须 `npm run check` 全过
- ✅ 所有 Generator commit 必须用 safe_commit（Sprint 1 原语）
- ✅ Batch 3（F-D1/D2/D3）严格串行，禁止并行
- ✅ Sprint 3 已落地的 sub-worktree 隔离对每个 Generator 默认开启
- ✅ 改 generator.md / planner.md 时同步检查 `server/templates/ai-master-*.md` 是否还有相关引用（生成式文件不改源）
- ❌ 不动 Sprint 1/2/3 已 approve 的 72 个 commit
- ❌ 不改主 worktree
- ❌ 不重启 dev server（由用户手动决定时机）
- ❌ 不合并 feature/pge-v2-upgrade 到 main（由用户手动决定时机）
- ❌ Sprint 4 不修 401（只调查）
- ❌ 不真正移除 session_id 旧名（仍是 Sprint 5 候选）

---

## 路线图剩余（Sprint 5 / Backlog）

| ID       | 标题                                                                   | Effort                |
| -------- | ---------------------------------------------------------------------- | --------------------- |
| I3-3     | 真正移除 session_id 旧名（Sprint 2 仅 deprecation，Sprint 3-4 仍延后） | S                     |
| INV1-fix | sub-worktree/create 401 实际修复（Sprint 4 仅出报告）                  | TBD per investigation |
| (新发现) | Sprint 4 实战可能暴露的更多 N 级反馈                                   | 待定                  |
| (远期)   | PGE Multi-FL 并行调度（同时跑 2+ FL）                                  | L                     |
| (远期)   | Generator/Evaluator 跨 worktree 共享 knowledge                         | M                     |

---

## 成功标准

Sprint 4 结束时：

1. Planner 可在 fl_create / update_feature 填 dispatch_brief，DB 已写入
2. auto-dispatch 派出的 Generator 收到与人工派单 80%+ 信息密度的 initial_message
3. auto-dispatch Generator 能 send_msg 回 Planner（parent/linked 正确）
4. per-item evaluation approve 即触发 auto-dispatch，不再依赖 FL-level
5. init.sql 与运行时 schema 零 drift
6. report_gen schema gate 不再误判普通 "test"/"spec" 字样
7. scrubbedGitEnv 只有一份实现，3 处 import 同源
8. SpecDriftItem 在 shared/types 集中定义
9. 401 调查报告与修复候选交付

预期效果：Sprint 4 完成后，F-I8-2 从 architectural-only 真正变为生产可用；下一轮跑带 `on_resolve='auto_dispatch'` 依赖的 FL 时，整条链路无人值守。
