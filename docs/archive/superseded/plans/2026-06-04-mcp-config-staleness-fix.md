---
kind: plan
status: done
owner: dingfei
created: 2026-06-04
updated: 2026-06-04
archived_from: docs/plans/2026-06-04-mcp-config-staleness-fix.md
---

# MCP Config Staleness Fix

## Background

AI Master 会话（如 `app-f8784ef1-fcd7-44e1-93a1-cb585e2095d1`）出现"先能用、后断掉、再也连不上 MCP server"的症状。根因调查见 README 末尾的"诊断证据"附录。

简要：

1. `.claude-code-ui/ai-master/.mcp.json` 会被 `ensureAIMasterWorkspace(PORT)` 用调用者当时的 PORT 写入 `CLAUDE_CODE_UI_URL`。
2. 任何在 main repo cwd 启动、PORT≠3000 的辅助进程（worktree 的 `npm run dev` 在 main cwd 跑、测试脚本等）都会覆盖该共享文件，写入错误端口（例如 3001）。
3. `server/claude-sdk/mcp-config.ts:172-173` 的合并顺序让项目级 `.mcp.json` 反过来**覆盖**了步骤 0 自动注入的、来自 `process.env.CLAUDE_CODE_UI_URL`（始终正确的）配置。
4. 一旦 SDK 重新 spawn MCP child（stdio 重连、超时等），就会拿到 stale 端口 → `ECONNREFUSED`。

## Goals

- ✅ 让正确的 `CLAUDE_CODE_UI_URL` 永远不会被 stale 的 `.mcp.json` 覆盖
- ✅ 让 `ensureAIMasterWorkspace` 在端口不可达时拒绝写入 `.mcp.json`，避免污染共享文件
- ✅ 加 regression 测试覆盖两条修复路径

## Non-Goals

- 不重写 MCP server URL 解析逻辑（Python 侧懒解析方案放到下一轮）
- 不改 worktree 隔离机制（每个 worktree 有自己的 ai-master 已经对的）

## Implementation

### Fix 1 — `mcp-config.ts` 合并优先级倒置

**File**: `server/claude-sdk/mcp-config.ts:172-173`

当前（错的）：

```ts
mcpServers = { ...mcpServers, ...projectMcpConfig.mcpServers };
```

这把项目文件放后面，**覆盖**了 step 0 注入的 `claude-code-ui`。

改为：

```ts
// Project-level .mcp.json should ADD entries, not OVERRIDE the auto-injected
// claude-code-ui MCP. Spread project entries first so auto-injected wins for
// same keys. This prevents a stale CLAUDE_CODE_UI_URL in .mcp.json from
// breaking the connection.
mcpServers = { ...projectMcpConfig.mcpServers, ...mcpServers };
```

注意：`mcpServers` 这一行之前累积了 step 0（auto-inject）+ step 1（global ~/.claude.json）的内容。倒置后语义是"项目文件可以**补充**新 server，但不能覆盖已经存在的（包括 auto-injected claude-code-ui）"。

把 log 消息也对应调整一句话提示倒置语义（不强求，保持简洁）。

### Fix 2 — `ensureAIMasterWorkspace` 写前做端口可达性校验

**File**: `server/index/ai-master.ts:148-177`

当前流程：

```ts
// Always overwrite .mcp.json to ensure correct paths and ports
const mcpJsonPath = path.join(AI_MASTER_WORKSPACE, '.mcp.json');
const mcpConfig: MCPConfig = { ... CLAUDE_CODE_UI_URL: `http://localhost:${_PORT}` ... };
await fs.promises.writeFile(mcpJsonPath, JSON.stringify(mcpConfig, null, 2));
log.info('AI Master .mcp.json updated');
```

改为：先 HEAD/GET `http://localhost:${_PORT}/health`，超时或失败就**跳过 .mcp.json 写入**，只更新 CLAUDE.md / AGENT.md，并打 warn：

```ts
// Defensive: only write .mcp.json if the PORT we're about to embed actually
// answers /health. Any aux process (worktree backend test on PORT=3001,
// script that rolled port) starting in main repo cwd would otherwise poison
// the shared .mcp.json with a port the main backend isn't on.
const portReachable = await checkPortReachable(_PORT);
if (!portReachable) {
  log.warn(
    `AI Master .mcp.json NOT updated: backend not reachable on port ${_PORT}. ` +
      `Likely an aux/test process — refusing to poison shared config.`
  );
} else {
  await fs.promises.writeFile(mcpJsonPath, JSON.stringify(mcpConfig, null, 2));
  log.info('AI Master .mcp.json updated');
}
```

`checkPortReachable(port)` 实现要点：

- 使用 `node:http` 发 GET `http://localhost:${port}/health`
- timeout 1000ms
- 任何 2xx/3xx/4xx 响应都算可达（说明后端在听）；ECONNREFUSED / 超时 = 不可达
- 不引新依赖

可以放 `server/index/ai-master.ts` 文件内为私有 helper，或放 `server/index/config.ts` 边上的 `isPortAvailable` 旁。建议放 ai-master.ts 内私有 helper，作用域最小。

### Fix 3（可选，定为加分）— 不改 Fix 1+2 已能根治，但若改：

`server/index/ai-master.ts` 写 `.mcp.json` 时干脆**不要**写 `claude-code-ui` 这一项的 `env.CLAUDE_CODE_UI_URL`，让 `mcp-config.ts` 的 auto-inject 完全负责该值。这样从根本上消除"文件里有过时 URL"的可能。

**先不做** Fix 3，避免改动外溢；保留 Fix 1 + Fix 2 作为本次范围。

## Regression Tests

### Test 1 — `mcp-config.ts` 合并优先级（unit test）

**File**: `server/__tests__/regressions/mcp-config-stale-mcp-json-override.test.ts`

构造：

- mock 一个 `process.cwd()` 项目目录，里面放一个 `.mcp.json`，其中 `claude-code-ui.env.CLAUDE_CODE_UI_URL = 'http://localhost:9999'`（stale）
- 设置 `process.env.CLAUDE_CODE_UI_URL = 'http://localhost:3000'`（live）
- 调用 `loadMcpConfig(cwd)`
- 断言：返回的 `mcpServers['claude-code-ui'].env.CLAUDE_CODE_UI_URL === 'http://localhost:3000'`

这条测试**当前会失败**（捕获 bug），Fix 1 后通过。

### Test 2 — `ensureAIMasterWorkspace` 端口不可达时拒写（unit test）

**File**: `server/__tests__/regressions/ai-master-unreachable-port-skip-mcp-json.test.ts`

构造：

- 给一个**不会响应**的端口（例如选一个高位空闲端口，不要 listen）
- 在临时目录里 cwd 进去，调 `ensureAIMasterWorkspace(thatPort)`
- 断言：CLAUDE.md / AGENT.md 被写入；`.mcp.json` **不被写入**或**保留原内容**（pre-existing 内容应保持）

补充：

- 同样测试端口**可达**时，`.mcp.json` 应被写入（让 `http.createServer().listen(0)` 起一个最小 stub，绑定到某 port，响应 `/health` 200）

## Acceptance Criteria

- [ ] Fix 1 已应用：`server/claude-sdk/mcp-config.ts:172-173` 合并顺序倒置
- [ ] Fix 2 已应用：`server/index/ai-master.ts` 写 `.mcp.json` 前做端口可达性校验
- [ ] Test 1（merge priority regression）新增并通过
- [ ] Test 2（unreachable port skip）新增并通过
- [ ] `npm run check` 通过（typecheck + lint + format）
- [ ] `npm run test` 全量通过（不破坏现有测试）

## Verification

```bash
# 1. Static checks
npm run check

# 2. Run regression tests specifically
npm run test -- mcp-config-stale-mcp-json-override
npm run test -- ai-master-unreachable-port-skip-mcp-json

# 3. Run full backend test suite
npm run test

# 4. Sanity: re-read both changed files, eyeball the diff is minimal & focused
git diff main..HEAD -- server/claude-sdk/mcp-config.ts server/index/ai-master.ts
```

## Out of Scope (do NOT touch)

- Python MCP server (`mcp-server/server.py`) URL 解析逻辑
- 任何 worktree / 端口分配相关代码
- 任何前端代码
- 任何不在 `server/claude-sdk/mcp-config.ts` 和 `server/index/ai-master.ts` 的代码（除测试文件）

## Notes

- 不要 push 到 origin，不要 merge 到 main——只在 worktree 完成实现后报告给 parent
- 不要重启 dev server——main 上有正在跑的会话依赖它
- 如有任何不确定，用 PARENT SESSION IDENTITY block 里的 send_msg 回报 parent

---

## 附录：诊断证据（来自 parent session 的调查）

### 现状

- 主后端 pid=88793，从 `2026-06-04T09:19:51Z` 起一直跑在 port 3000，期间无重启
- `.claude-code-ui/ai-master/.mcp.json` mtime = `2026-06-04 18:02:17 local`，远晚于主后端启动
- 该文件内容曾被改写为 `http://localhost:3001`（不可达，立即 ECONNREFUSED）
- 同目录的 CLAUDE.md / AGENT.md 也是同一 mtime → 这是 `ensureAIMasterWorkspace` 的写入签名
- 主后端 server.log 在 18:02 附近**没有** "AI Master .mcp.json updated" 日志条目
- → 必然是另一个进程（PORT=3001，cwd 在 main repo）触发的写入

### 关键代码位置

- `server/index/server-lifecycle.ts:71` — 启动时调 `ensureAIMasterWorkspace(PORT)`
- `server/index/ai-master.ts:95-185` — 实现，在 148-177 行写 .mcp.json
- `server/claude-sdk/mcp-config.ts:56-106` — `getClaudeCodeUIMcpConfig()`，正确从 `process.env.CLAUDE_CODE_UI_URL` 读
- `server/claude-sdk/mcp-config.ts:115-202` — `loadMcpConfig`，bug 在 172-173 行

### MCP child 死了再起会触发问题的原因

- 老的 MCP child 是早期 spawn 的，env 里 URL 正确，能工作
- 18:02 共享 `.mcp.json` 被污染
- 之后任何一次 child 重启（SDK 自动重连）都会**重新读** `.mcp.json` → 拿到 stale 3001 → ECONNREFUSED
- 用户体感：先能用，后断掉，再也起不来
