# Session Orchestrator 抽取设计

> 来源：Sprint 4 收口暴露的 routes/harness.ts:251 与 :308 端口 hardcode（`process.env.PORT || '3456'`）；调查显示 harness 4 处 loopback HTTP 自调用与 dev-manager 的端口滚动机制不一致，根因是 session 路由的"创建/喂消息"业务逻辑藏在 Express handler 里，没抽成可被进程内 import 的函数。
>
> 范围：把 `/api/internal/sessions/create` 与 `/api/internal/sessions/:sessionId/message` 两个 Express handler 的业务逻辑抽到 `server/services/session-orchestrator.ts`，让 harness 4 处 loopback fetch 改为 in-process 直接调用 service。端口问题彻底消失，不再有 loopback HTTP。
>
> 目标：harness 完成本次抽取后，notifyPlannerOfUnblock / dispatchAutoGenerator / watchdog 两处超时通知都不再依赖 `process.env.PORT`，无论 dev-manager 把 server 起在 3000/3001/3050 都能正确工作。

---

## 背景

Sprint 4 复核发现 `server/harness/routes/harness.ts:251` 与 `:308` 都用 `const port = process.env.PORT || '3456';` 做 loopback `http://localhost:${port}/api/internal/sessions/...` 调用。grep 全仓库 `3456` 这个数字只出现这俩地方，server 真实端口起点是 3000（`scripts/dev-manager.js:31`）。`process.env.PORT` 是"期望端口"——dev-manager 注入 `PORT=3000`，但 `server/index.ts:77` 跑 `findAvailablePort(3000)`，3000 被占就滚到 3001/3002，env 里仍是 3000，loopback fetch 打错地方。

**当前 4 处 loopback 调用**：

| 文件位置                               | 行为                                         | 来源          |
| -------------------------------------- | -------------------------------------------- | ------------- |
| `server/harness/routes/harness.ts:251` | `notifyPlannerOfUnblock` → 给 Planner 发消息 | Sprint 2 F-I8 |
| `server/harness/routes/harness.ts:308` | `dispatchAutoGenerator` → 新建 Generator     | Sprint 4 F-D3 |
| `server/harness/watchdog.ts:209`       | Generator 超时通知 Planner                   | Sprint 2      |
| `server/harness/watchdog.ts:390`       | 另一处超时通知                               | Sprint 2      |

**仓库中已有的正确做法（仅参考）**：

- `server/claude-sdk/mcp-config.ts:78` 读 `.claude-code-ui/dev-server.json` 拿真实 port
- `server/harness/observability/server-log-adapter.ts:81` 同样读

本 spec 选择**更彻底的修法**：不修补端口解析，而是消除 loopback HTTP 自调用——这些都是同进程内 in-process call，本应直接函数调用，loopback HTTP 是历史遗留（handler body 内嵌、`pendingSessionRequests` Map、`broadcastToClients` 闭包未抽出）。抽出 service 后端口问题自然消失。

---

## 目标 & 非目标

**目标**：

1. 新建 `server/services/session-orchestrator.ts` 承载 `/sessions/create` 与 `/sessions/:sessionId/message` 的全部业务逻辑。
2. `server/routes/internal/sessions.ts` 退化为薄壳：解析 `req.body` → 调 service → `res.json`。
3. harness 4 处 loopback fetch 全部替换为 `sessionOrchestrator.createSession(...)` / `sessionOrchestrator.sendMessage(...)` 的 in-process 调用。
4. 4 处 `process.env.PORT || '3456'` 全部删除。
5. 添加 ESLint custom rule 防止 `server/harness/` 重新引入 `http://localhost:${port}/api/internal/sessions/` loopback 模式。

**非目标**：

- 不改 WebSocket / Express / Claude SDK 调用语义。
- 不改 routes 的 HTTP API（路径、字段名、状态码、返回体字节级一致）。
- 不动 `server/routes/internal/sessions.ts` 中 `/sessions/:sessionId/abort` 与 `/sessions/:sessionId/summary` 路由（不在 loopback 链路上，留给后续 sprint）。
- 不引入 feature flag 回退到 loopback HTTP（一步到位删 fallback）。
- 不改 mcp-server Python 侧任何代码（Python 走的是另一条 HTTP 路径，由用户/外部调用，不在本抽取范围）。

---

## 架构

```
┌─────────────────────────────────────────────┐
│ server/routes/internal/sessions.ts          │ 薄壳：解析 req.body → service → res.json
└──────────────────┬──────────────────────────┘
                   │
                   ▼ in-process
┌─────────────────────────────────────────────┐
│ server/services/session-orchestrator.ts     │  ← 业务核心
│   - createSession(input)                    │
│   - sendMessage(sessionId, input)           │
│   - getPendingRequest(requestId)            │
│   - setBroadcaster(broadcaster)             │  ← 启动时由 server/index.ts 注入
│   - pendingSessionRequests Map (内部)       │
└──────────────────▲──────────────────────────┘
                   │
        in-process │ (替代 loopback fetch)
                   │
┌──────────────────┴──────────────────────────┐
│ server/harness/routes/harness.ts  (2 处)    │
│ server/harness/watchdog.ts        (2 处)    │
└─────────────────────────────────────────────┘
```

**广播注入点**：`server/index.ts` 在 `wss` 初始化后调用一次 `sessionOrchestrator.setBroadcaster(globalBroadcaster)`。globalBroadcaster 封装 `wss.clients` 遍历 + `transformToContractEvents` + appSessionId/providerSessionId 重写逻辑（来自现行 handler 内 `broadcastToClients` 闭包）。service 不依赖 `app.locals.wss`，仅依赖注入的 broadcaster 抽象。

**单例模式**：service 模块 export `sessionOrchestrator` 单例（实际是 `createSessionOrchestrator(deps)` 的工厂调用结果，在 `server/index.ts` 启动阶段构造）。harness 与 routes 通过 `import { sessionOrchestrator } from '@server/services/session-orchestrator'` 拿到同一实例，与 pendingSessionRequests Map 同生命周期。

---

## Service API

```ts
// server/services/session-orchestrator.ts

import type { DbToolsSettings } from '@server/database/sessions';

export interface CreateSessionInput {
  projectPath: string;
  message: string;
  sessionId?: string;
  model?: string;
  provider?: 'claude' | 'cursor' | 'codex' | 'opencode';
  permissionPolicy?: { mode: string };
  enablePermissionHook?: boolean;
  fromProjectPath?: string;
  parentSessionId?: string;
  fromSessionId?: string;
  toolsSettings?: DbToolsSettings | null;
  linkedSessionIds?: string[];
}

export interface CreateSessionResult {
  success: boolean;
  requestId: string;
  sessionId: string | null;
  appSessionId: string;
  projectPath: string;
  provider: string;
  message: string;
  status: 'starting' | 'running' | 'completed' | 'error';
}

export interface SendMessageInput {
  projectPath: string;
  message: string;
  permissionMode?: string;
  fromProjectPath?: string;
  fromSessionId?: string;
}

export interface SendMessageResult {
  success: boolean;
  sessionId: string;
  message: string; // 例如 "Message sent" / "Message pushed to active session"
}

export interface PendingRequest {
  projectPath: string;
  sessionId: string | null;
  status: string;
  createdAt: number;
  error: string | null;
}

export type Broadcaster = (data: unknown, appSessionId: string) => void;

export interface SessionOrchestrator {
  createSession(input: CreateSessionInput): Promise<CreateSessionResult>;
  sendMessage(rawSessionId: string, input: SendMessageInput): Promise<SendMessageResult>;
  getPendingRequest(requestId: string): PendingRequest | undefined;
  setBroadcaster(broadcaster: Broadcaster): void;
}

export interface SessionOrchestratorDeps {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
}

export function createSessionOrchestrator(deps: SessionOrchestratorDeps): SessionOrchestrator;

// 单例：在 server/index.ts 启动阶段构造并 setBroadcaster
export let sessionOrchestrator: SessionOrchestrator;
export function initSessionOrchestrator(
  deps: SessionOrchestratorDeps,
  broadcaster: Broadcaster
): SessionOrchestrator;
```

**错误处理**：service 内部 throw Error；routes 层 try/catch 转 4xx/5xx；harness 层 try/catch 落入 Sprint 2 F-I8 notify-only 降级路径（与现行 loopback fetch 失败时行为一致）。

**sessionId 格式**：与现行一致——`app-{uuid}` 由 service 内部 `resolveToProviderSessionId` 自动 resolve 成 provider session ID。harness 调用方传 `app-{uuid}` 即可，无需关心格式转换。

---

## 分阶段 cutover（3 phases 串行）

### Phase 1 — Service 抽取（行为不变）

**Goal**：把 `routes/internal/sessions.ts:205-646` 与 `:668-995` 的业务逻辑搬到 `server/services/session-orchestrator.ts`，routes handler 退化为薄壳。既有 HTTP API 字节级一致。

**Changes**：

1. 新建 `server/services/session-orchestrator.ts`：
   - 实现 `createSessionOrchestrator(deps)` 工厂返回 `SessionOrchestrator`
   - 内部持有 `pendingSessionRequests: Map<string, PendingRequest>`
   - 内部持有 `broadcaster: Broadcaster | null = null`（默认 noop，setBroadcaster 注入）
   - `createSession(input)`：搬 `routes/internal/sessions.ts:209-640` 的业务逻辑（生成 requestId / appSessionId、ensureAppSession、insertSessionLink、injectRolePrompt、queryFn 选择、后台 queryFn 调用），用 broadcaster 替换 `broadcastToClients` 闭包
   - `sendMessage(rawSessionId, input)`：搬 `routes/internal/sessions.ts:673-992` 的业务逻辑（resolveToProviderSessionId、pushableInput 路径、queryClaudeSDK 路径），同样用 broadcaster 替换
   - `getPendingRequest(requestId)`：从 `pendingSessionRequests` 读
   - export `let sessionOrchestrator: SessionOrchestrator` + `initSessionOrchestrator(deps, broadcaster)` 在启动阶段构造并存入模块级变量
2. `server/routes/internal/sessions.ts` 改写：
   - 删除内部 `pendingSessionRequests` Map
   - `/sessions/create` handler 改为：`const result = await sessionOrchestrator.createSession(req.body); res.json(result);` + try/catch 转 5xx
   - `/sessions/:sessionId/message` handler 同样改为：`const result = await sessionOrchestrator.sendMessage(req.params.sessionId, req.body); res.json(result);`
   - `/sessions/request/:requestId` handler 改为：`const pending = sessionOrchestrator.getPendingRequest(req.params.requestId); ...`
   - 保留 `localhostOnly` 中间件、参数校验（projectPath / message 必填）的 400 处理
3. `server/index.ts`：
   - 在 `mountRoutes` 之前调用 `initSessionOrchestrator({ ptySessionsMap, AI_MASTER_WORKSPACE }, globalBroadcaster)`
   - `globalBroadcaster: Broadcaster` 实现：遍历 `wss.clients`，每个 client open 时 `transformToContractEvents(data)` → `client.send(JSON.stringify({ ...evt, _contract: true }))`，并处理 sessionId 重写（provider → app）
4. 新增 `server/__tests__/services/session-orchestrator.test.ts`：
   - 直接打 service（不经 HTTP）：
     - `createSession` 返回 requestId + appSessionId，pending Map 写入
     - `sendMessage` 对未存在 session 报错（落入 catch）
     - `getPendingRequest` 读到 createSession 写入的 pending
     - `setBroadcaster` 注入后，session-created 事件触发 broadcaster
5. 既有 routes 测试不变全过（验证 HTTP 契约未破）：
   - `server/__tests__/routes/internal/sessions.test.ts`
   - `server/__tests__/internal.test.ts`（POST /sessions/create / abort / summary）
   - `server/__tests__/sessions.test.ts`
   - `server/__tests__/archive.test.ts`
   - `server/__tests__/regressions/sessions-linked-session-ids.test.ts`
   - `server/__tests__/routes/core/session-title.test.ts`

**Verification**：

- `npm run check` 全过
- 既有 routes/services 测试零改动全过
- 新 service 测试全过

**scope_files**：

- `server/services/session-orchestrator.ts`（新建）
- `server/routes/internal/sessions.ts`（refactor）
- `server/index.ts`（initSessionOrchestrator 注入）
- `server/__tests__/services/session-orchestrator.test.ts`（新建）

---

### Phase 2 — harness 改 in-process（保留 routes 不变）

**Goal**：harness 4 处 loopback fetch 全部替换为 `sessionOrchestrator.{createSession,sendMessage}` 的 in-process 调用。删除 4 处 `process.env.PORT || '3456'`。

**Changes**：

1. `server/harness/routes/harness.ts:251` `notifyPlannerOfUnblock`：
   - 删 `const port = process.env.PORT || '3456';`
   - 删 fetch 块
   - 替换为：
     ```ts
     try {
       const result = await sessionOrchestrator.sendMessage(fl.sessionId, {
         projectPath: plannerSession.project_path,
         message,
       });
       if (result.success) {
         log.info('notified planner of unblocked items', {
           featureListId,
           plannerSessionId: fl.sessionId,
           unlockedItemIds: idList,
         });
       }
     } catch (err) {
       log.warn('planner unblock notification failed', {
         featureListId,
         plannerSessionId: fl.sessionId,
         err,
       });
     }
     ```
2. `server/harness/routes/harness.ts:308` `dispatchAutoGenerator`：
   - 删 `const port = process.env.PORT || '3456';`
   - 删 fetch 块（`fetch(http://localhost:${port}/api/internal/sessions/create, ...)`）
   - 替换为 `await sessionOrchestrator.createSession({ projectPath, message, model, permissionPolicy, fromProjectPath, parentSessionId: input.parentSessionId, linkedSessionIds: [input.parentSessionId] })`
   - 返回 `result.appSessionId`（成功）/ throw（失败）
3. `server/harness/watchdog.ts:207-219`：
   - 删 `const port = process.env.PORT || '3456';`
   - 删 fetch 块
   - 替换为：
     ```ts
     sessionOrchestrator
       .sendMessage(fl.session_id, {
         projectPath: plannerProject.project_path,
         message: `Generator session ${row.session_id.slice(0, 12)} timed out after ${Math.round(this.generatorTimeoutMs / 60000)} minutes.\n\n${notification}`,
       })
       .catch((err) => {
         log.warn('failed to send timeout notification to planner', { err });
       });
     ```
4. `server/harness/watchdog.ts:390` 同样替换。
5. 更新 4 个 harness regression 测试：
   - `server/__tests__/regressions/harness-dependency-notify.test.ts` — mock `sessionOrchestrator.sendMessage` 而非 mock fetch；断言被调用参数包含 `projectPath` 与 `message`
   - `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts` — mock `sessionOrchestrator.createSession`；断言 input.message 包含 4 段标志性字符串
   - `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts` — 断言 input.parentSessionId === plannerSid 且 input.linkedSessionIds === [plannerSid]
   - `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts` — 断言 per-item approve 触发 createSession 一次（dedupe 不变）

**Verification**：

- `npm run check` 全过
- 4 个 harness regression 全过
- `grep -rn "http://localhost:.*api/internal/sessions" server/harness/` 零命中
- `grep -rn "process.env.PORT.*3456" server/` 零命中

**scope_files**：

- `server/harness/routes/harness.ts`
- `server/harness/watchdog.ts`
- `server/__tests__/regressions/harness-dependency-notify.test.ts`
- `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`
- `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`
- `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`

---

### Phase 3 — 清理 + 文档 + ESLint guard

**Goal**：加 ESLint custom rule 防止 harness/ 重新引入 loopback 模式；写架构文档说明 service 抽取后的调用关系。

**Changes**：

1. `eslint.config.mjs`：
   - 在现有 custom rule（Sprint 4 F-U1 git-env allow-list 紧挨着）后追加 rule，对 `server/harness/**/*.ts` 与 `server/harness/**/*.tsx` 文件：
     - 检测字符串字面量 / 模板字符串中包含 `http://localhost:` 且包含 `/api/internal/sessions/` 的，报错
     - 报错信息：`Loopback HTTP self-call to /api/internal/sessions/* is forbidden in server/harness/. Use sessionOrchestrator from '@server/services/session-orchestrator' instead.`
2. `docs/architecture/session-orchestrator.md`（新建）：
   - 说明 service 的职责（session 创建/喂消息的业务核心）
   - 说明 routes 与 harness 都通过 import 单例调用
   - 说明 broadcaster 注入机制
   - 说明历史：原 Express handler 内嵌 → loopback HTTP 自调用 → Sprint 5 抽 service
3. `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`：在文末加一段说明本 spec 已解决 routes/harness.ts 端口 hardcode 问题（不需要修该文档其他内容）。

**Verification**：

- `npm run check` 全过（含 ESLint）
- 试着在 harness 文件加一行 `fetch('http://localhost:3000/api/internal/sessions/foo')` 应被 ESLint 阻止（手动验证一次后回退）

**scope_files**：

- `eslint.config.mjs`
- `docs/architecture/session-orchestrator.md`（新建）
- `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`（追加一段）

---

## 风险 & 缓解

| 风险                                                                       | 缓解                                                                                                                  |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Express handler 内闭包很多（broadcastToClients、minimalWriter）            | service 内部仍是同样的闭包，只是 caller 从 Express req 改为 service 入参；行为字节级一致                              |
| `req.app.locals.wss` 在 service 里取不到                                   | `setBroadcaster` 注入抽象广播器；service 不感知 wss                                                                   |
| `pendingSessionRequests` 在 service 内意味着 routes 死后请求查不到         | service 是单例与 routes 同生命周期；GET `/sessions/request/:requestId` 也走 service                                   |
| harness in-process 调用拿不到 `req.app.locals.wss`                         | setBroadcaster 已解决；广播照常工作                                                                                   |
| Phase 2 mock 改写量大                                                      | regression 都是 vitest/jest 风格；mock `sessionOrchestrator.sendMessage` 比 mock `fetch` 更干净                       |
| TypeScript 循环依赖（harness ↔ services ↔ routes）                         | service 只依赖 db / claude-sdk / utils；harness 单向依赖 service；routes 单向依赖 service。无循环                     |
| `sessionOrchestrator` 单例在 import 时未初始化                             | 用 `let sessionOrchestrator` + `initSessionOrchestrator` 显式初始化；server/index.ts 启动顺序保证 init 在路由挂载之前 |
| 现行 fetch 失败 harness 会 log.warn 并降级，service throw 时降级路径要等价 | Phase 2 改造时显式 try/catch + log.warn，行为与 fetch 失败时一致                                                      |

---

## 验收（vc-\*）

| ID                      | 描述                                                                         | 类型          |
| ----------------------- | ---------------------------------------------------------------------------- | ------------- |
| vc-quality-check        | `npm run check` 全过                                                         | automated cmd |
| vc-routes-api-unchanged | 既有 routes/internal/sessions 测试零改动全过（HTTP 契约不变）                | automated cmd |
| vc-service-direct-tests | `server/__tests__/services/session-orchestrator.test.ts` 直接打 service 全过 | automated cmd |
| vc-harness-no-loopback  | `grep -rn "http://localhost:.*api/internal/sessions" server/harness/` 零命中 | automated cmd |
| vc-port-hardcode-gone   | `grep -rn "process.env.PORT.*3456" server/` 零命中                           | automated cmd |
| vc-eslint-loopback-ban  | 新 ESLint rule 阻止 harness/ 重新引入 loopback（手动验证一次）               | behavioral    |
| vc-harness-regressions  | 4 个 harness regression 改 mock 后全过                                       | automated cmd |
| vc-python-tests         | `cd mcp-server && uv run pytest test_harness_tools.py -v` 全过               | automated cmd |
| vc-no-main-writes       | 主 worktree clean                                                            | automated cmd |
| vc-conventional-commits | feat/fix/refactor/docs(harness/services) 前缀                                | behavioral    |

---

## 实战分批

| 批          | Phases  | 类型         | 说明                                           |
| ----------- | ------- | ------------ | ---------------------------------------------- |
| **Batch 1** | Phase 1 | 单 Generator | service 抽取 + routes 改薄壳 + 新 service test |
| **Batch 2** | Phase 2 | 单 Generator | harness 4 处 cutover + 4 regression mock 改写  |
| **Batch 3** | Phase 3 | 单 Generator | ESLint rule + 架构文档                         |

3 phases 强串行（Phase 2 依赖 Phase 1 的 service 存在；Phase 3 依赖 Phase 2 的 loopback 已删干净才能加 ESLint guard）。

总 commit 估计 **3-5**（每 phase 一个 commit，必要时拆 service 抽取 + routes 改写为两个 commit）。

---

## 实施纪律（本批次必须遵守）

- ✅ 只改 scope_files 列出的文件
- ✅ TS/JS 修改后必须 `npm run check` 全过
- ✅ 所有 Generator commit 必须用 safe_commit（Sprint 1 原语）
- ✅ Phase 1/2/3 严格串行，禁止并行
- ✅ Sprint 3 已落地的 sub-worktree 隔离对每个 Generator 默认开启
- ✅ Phase 1 完成后既有 routes 测试必须零改动全过（HTTP 契约护栏）
- ❌ 不动 Sprint 1/2/3/4 已 approve 的 80 个 commit
- ❌ 不改主 worktree
- ❌ 不重启 dev server（由用户手动决定时机）
- ❌ 不合并 feature/pge-v2-upgrade 到 main（由用户手动决定时机）
- ❌ 不引入 feature flag fallback 到 loopback HTTP（一步到位）
- ❌ 不动 `/sessions/:sessionId/abort` 与 `/sessions/:sessionId/summary` 路由（不在 loopback 链路上）
- ❌ 不改 Python mcp-server 任何代码（外部 HTTP 客户端，不在本抽取范围）

---

## 成功标准

Sprint 5 Session Orchestrator 抽取结束时：

1. `server/services/session-orchestrator.ts` 实现 createSession / sendMessage / getPendingRequest / setBroadcaster
2. `server/routes/internal/sessions.ts` 退化为薄壳，HTTP 契约字节级一致
3. harness 4 处 loopback fetch 全部删除，改为 in-process service 调用
4. `process.env.PORT || '3456'` 4 处全部消失
5. ESLint custom rule 阻止 harness/ 重新引入 loopback HTTP 模式
6. 既有 routes 测试零改动全过；4 个 harness regression 改 mock 后全过；新 service 测试全过
7. `docs/architecture/session-orchestrator.md` 文档说明 service 角色与调用关系

预期效果：抽取完成后，无论 dev-manager 把 server 起在 3000 还是 3050，harness 的 notifyPlannerOfUnblock / dispatchAutoGenerator / watchdog 超时通知都能正确工作；下一轮跑带 `on_resolve='auto_dispatch'` 依赖的 FL 时，端口问题彻底从故障树上消失。
