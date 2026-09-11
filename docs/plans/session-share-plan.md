---
kind: plan
status: done
owner: dingfei
created: 2026-09-10
updated: 2026-09-11
supersedes: []
superseded_by: []
relates_to:
  - docs/specs/session-share.md
  - docs/brainstorm/session-share.md
---

# Session Share Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付 CCUI 会话分享 — 主人可对任意 `app_session_id` 生成免登公开链接 (`/present/:token`), 未登录访问者复用 `PresentationOverlay` 只读读取消息; 生命周期由 `revoked_at` + `expires_at` (固定 7d) 双兜底; 主人在 `ShareDialog` 打开时无感知续期.

**Architecture:**

- 后端新增 `session_shares` 表 (UNIQUE app_session_id) + `authenticateShareToken` 独立中间件挂载在 `/api/public/present/:token/*`, 与现有 `authenticateToken` 零耦合.
- 4 个 API (公开 GET messages / 主人 POST/DELETE/GET) 状态机 4 态 (Never/Active/Expired/Revoked) 5 转移, 惰性过期判定 (`expires_at > now`), 失效统一 410.
- 前端新增独立公开路由 `/present/:token`, 挂 `PublicPresentationPage` (不套 App 布局 / 无 AuthProvider), 复用零 API 依赖的 `PresentationOverlay`; 主人侧 `ShareDialog` 挂在 `ChatInterface` FAB 组.

**Tech Stack:** better-sqlite3 migration + Express router + `crypto.randomBytes` + React 18 + react-router-dom + i18next + Vitest + agent-browser nl-tests.

**Spec SoT:** `docs/specs/session-share.md` §1–§13.
**Brainstorm SoT:** `docs/brainstorm/session-share.md` Q1–Q10 (decided).

---

## File Structure

**Create (backend):**

- `server/database/migrations/20260910T000010_create_session_shares.sql` — 表 + 索引 DDL (spec §4.1).
- `server/database/session-shares.ts` — repository 模块 (仿 `session-tasks.ts` 模式), 导出 `sessionSharesDb` 对象.
- `server/services/session-share-service.ts` — 状态机 5 转移的业务逻辑 (open/revoke/get), 输出 `status: 'created'|'renewed'|'reactivated'|'rotated'|'revoked'`.
- `server/middleware/share-auth.ts` — `authenticateShareToken` 中间件.
- `server/routes/session-share.ts` — 主人侧路由 (POST/DELETE/GET `/api/sessions/:sessionId/share`).
- `server/routes/public-share.ts` — 公开 GET `/api/public/present/:token/messages`.

**Modify (backend):**

- `server/index/api-routes.ts` L568–640 区域 — 挂载 2 个新 router (公开在 `authenticateToken` 之前, 主人侧混入现有前缀链).
- `server/database/init.sql` L120 后 — 追加 `session_shares` `CREATE TABLE IF NOT EXISTS` 与 migration 同形 (fresh DB 顺序: init.sql 先 → migration `IF NOT EXISTS` no-op).
- `src/types/api.ts` (若存在) 或 `shared/types/session-share.ts` — 新增 API request/response 类型 (`ShareStatus`, `ShareStateResponse`, `PublicMessagesResponse`).

**Create (frontend):**

- `src/features/session-share/PublicPresentationPage.tsx` — 无 App 布局的公开页, 内含 header + `PresentationOverlay`.
- `src/features/session-share/PublicShareHeader.tsx` — 顶部一行元信息 (title / project / model / sharedBy / updatedAt).
- `src/features/session-share/ShareDialog.tsx` — 主人侧弹窗 (URL / 复制 / 停止分享 / 剩余天数).
- `src/features/session-share/useShareApi.ts` — 主人侧 hook, 封装 POST/DELETE/GET.
- `src/features/session-share/usePublicShareData.ts` — 公开页 hook, 单次 GET, 410/404 分支.

**Modify (frontend):**

- `src/App.tsx` L91 附近 — 新增 `<Route path="/present/:token" element={<PublicPresentationPage />} />` (与 App 主布局路由平级但不套 AuthGuard).
- `src/components/ChatInterface.tsx` L2392–2413 — 在 FAB 按钮组增加 "分享" 按钮, `onClick` 打开 `ShareDialog`.
- `src/i18n/locales/zh.json` + `src/i18n/locales/en.json` — 新增 `session_share.*` 键 (至少 6 项, spec §9.6).

**Test files (create):**

- `server/__tests__/regressions/session-share-state-machine.test.ts` — SM-1 ~ SM-6.
- `server/__tests__/regressions/session-share-middleware.test.ts` — 5 个中间件负例 + 1 正例.
- `server/__tests__/regressions/session-share-repo.test.ts` — repository 层 upsert / revoke / lookup.
- `src/__tests__/regressions/session-share-share-dialog.test.tsx` — ShareDialog 三态渲染.
- `src/__tests__/regressions/session-share-public-page.test.tsx` — PublicPresentationPage 200/410/404 三分支.
- `nl-tests/session-share-happy-path.md` — E2E 主流程.

**No new global provider.** Public route挂自己的 `<I18nextProvider><ThemeProvider>`, 复用现有单例.

---

## Phase P1 — 数据层 (Data Layer)

**依赖:** 无 (最先做).
**交付:** `session_shares` 表能建表; repository 层 upsert / revoke / lookup 通过单元测试.
**验收:**

- Migration 幂等 (二次运行 no-op).
- `session-shares.test.ts` 全绿 (upsert 4 分支 + revoke + lookup).
- typecheck + eslint pass.

### Task P1-1: Migration + init.sql

**Files:**

- Create: `server/database/migrations/20260910T000010_create_session_shares.sql`
- Modify: `server/database/init.sql` (append `session_shares` DDL 到相关 CREATE TABLE 段, 与 migration 同形)

- [ ] **Step 1: 写 migration DDL 文件**

Create `server/database/migrations/20260910T000010_create_session_shares.sql`:

```sql
-- Session Share (spec docs/specs/session-share.md §4)
-- 主人可对任意 app_session 生成免登公开分享链接.
-- UNIQUE(app_session_id): 单 token per session (Q7).
-- Lifecycle: expires_at + revoked_at 双兜底, 惰性过期 (Q1/Q9).
--
-- migrationRunner (P1-1) idempotent via schema_version ledger.
-- fresh DB 顺序: init.sql 先 → 本 migration `IF NOT EXISTS` no-op.
CREATE TABLE IF NOT EXISTS session_shares (
    share_token       TEXT PRIMARY KEY,
    app_session_id    TEXT NOT NULL UNIQUE
                       REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    created_by        TEXT NOT NULL,
    created_at        INTEGER NOT NULL,
    expires_at        INTEGER NOT NULL,
    revoked_at        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_session_shares_app_session_id
    ON session_shares(app_session_id);
```

- [ ] **Step 2: 追加 init.sql**

Modify `server/database/init.sql` — 在 `app_sessions` 定义之后 (~L142) 追加同形 DDL. 保持与 migration 完全一致 (CREATE TABLE + CREATE INDEX 两个 `IF NOT EXISTS` 语句).

- [ ] **Step 3: 运行 dev-server 触发 migrationRunner**

Run: `npm run dev:status` (若已启动, 无需重启; migrationRunner 在启动时跑, 未启动则 `npm run dev:start`).

Verify: `sqlite3 server/database/auth.db ".schema session_shares"` 输出上述 DDL.

Verify: `sqlite3 server/database/auth.db "SELECT COUNT(*) FROM schema_migrations WHERE filename='20260910T000010_create_session_shares.sql'"` 返回 `1`.

- [ ] **Step 4: 提交**

```bash
git add server/database/migrations/20260910T000010_create_session_shares.sql server/database/init.sql
git commit -m "feat(session-share)[P1-1]: create session_shares table + init.sql sync"
```

### Task P1-2: repository — 失败测试先行

**Files:**

- Test: `server/__tests__/regressions/session-share-repo.test.ts`

- [ ] **Step 1: 写 repository 测试**

Create `server/__tests__/regressions/session-share-repo.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@server/database/connection';
import { sessionSharesDb } from '@server/database/session-shares';

const APP_SESSION_ID = 'test-session-share-repo';

function seedAppSession() {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions
       (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(APP_SESSION_ID, '/tmp/test', 'test', Date.now(), Date.now());
}

describe('session-shares repo', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedAppSession();
  });

  it('insert new share row (Never → Active)', () => {
    const now = 1_700_000_000_000;
    const token = 'a'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(token);
    expect(row?.revoked_at).toBeNull();
  });

  it('findByToken hits when Active', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'b'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    expect(sessionSharesDb.findByToken('b'.repeat(32))?.app_session_id).toBe(APP_SESSION_ID);
  });

  it('revoke sets revoked_at', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'c'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now + 1000);
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.revoked_at).toBe(now + 1000);
  });

  it('rotate replaces token (Revoked → Active)', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'd'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now + 1000);
    sessionSharesDb.rotate({
      app_session_id: APP_SESSION_ID,
      share_token: 'e'.repeat(32),
      expires_at: now + 8 * 86400_000,
    });
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe('e'.repeat(32));
    expect(row?.revoked_at).toBeNull();
    expect(row?.expires_at).toBe(now + 8 * 86400_000);
  });

  it('renew extends expires_at, keeps token', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'f'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    sessionSharesDb.renew(APP_SESSION_ID, now + 14 * 86400_000);
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe('f'.repeat(32));
    expect(row?.expires_at).toBe(now + 14 * 86400_000);
    expect(row?.revoked_at).toBeNull();
  });

  it('UNIQUE(app_session_id) prevents duplicate rows', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'g'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86400_000,
    });
    expect(() =>
      sessionSharesDb.upsert({
        app_session_id: APP_SESSION_ID,
        share_token: 'h'.repeat(32),
        created_by: 'alice',
        created_at: now,
        expires_at: now + 7 * 86400_000,
      })
    ).toThrow(); // 由 UNIQUE 约束保护; 业务层用 rotate/renew, 不直接二次 upsert
  });
});
```

- [ ] **Step 2: 运行测试, 期望全失败 (repo 模块不存在)**

Run: `npx vitest run server/__tests__/regressions/session-share-repo.test.ts`
Expected: FAIL — `Cannot find module '@server/database/session-shares'`.

### Task P1-3: repository — 最小实现

**Files:**

- Create: `server/database/session-shares.ts`

- [ ] **Step 1: 写 repository 模块**

Create `server/database/session-shares.ts`:

```typescript
/**
 * Session Share repository (spec §4).
 *
 * 一行 = 一个 session 的当前分享记录 (UNIQUE(app_session_id)).
 * 生命周期 4 态由业务层通过 (expires_at, revoked_at) 判定; 本模块只暴露
 * upsert / revoke / rotate / renew / findByToken / findByAppSession, 不做
 * 状态机决策 (交给 service 层).
 */
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface SessionShareRow {
  share_token: string;
  app_session_id: string;
  created_by: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
}

interface UpsertArgs {
  app_session_id: string;
  share_token: string;
  created_by: string;
  created_at: number;
  expires_at: number;
}

interface RotateArgs {
  app_session_id: string;
  share_token: string;
  expires_at: number;
}

export const sessionSharesDb = {
  findByToken(token: string): SessionShareRow | null {
    const row = db.prepare('SELECT * FROM session_shares WHERE share_token = ?').get(token) as
      | SessionShareRow
      | undefined;
    return row ?? null;
  },

  findByAppSession(appSessionId: string): SessionShareRow | null {
    const row = db
      .prepare('SELECT * FROM session_shares WHERE app_session_id = ?')
      .get(appSessionId) as SessionShareRow | undefined;
    return row ?? null;
  },

  /** Never → Active. Fails on UNIQUE violation — caller must use rotate/renew for existing rows. */
  upsert(args: UpsertArgs): void {
    log.debug('upsert', { app_session_id: args.app_session_id });
    db.prepare(
      `INSERT INTO session_shares
         (share_token, app_session_id, created_by, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`
    ).run(args.share_token, args.app_session_id, args.created_by, args.created_at, args.expires_at);
  },

  /** Active/Expired → Active — 保留 token, 只改 expires_at, 清 revoked_at (Q8 复用/续期). */
  renew(appSessionId: string, expiresAt: number): void {
    log.debug('renew', { app_session_id: appSessionId, expiresAt });
    db.prepare(
      `UPDATE session_shares
          SET expires_at = ?, revoked_at = NULL
        WHERE app_session_id = ?`
    ).run(expiresAt, appSessionId);
  },

  /** Revoked → Active — 替换 token + 新 expires_at + 清 revoked_at. */
  rotate(args: RotateArgs): void {
    log.debug('rotate', { app_session_id: args.app_session_id });
    db.prepare(
      `UPDATE session_shares
          SET share_token = ?, expires_at = ?, revoked_at = NULL
        WHERE app_session_id = ?`
    ).run(args.share_token, args.expires_at, args.app_session_id);
  },

  revoke(appSessionId: string, revokedAt: number): void {
    log.debug('revoke', { app_session_id: appSessionId });
    db.prepare(
      `UPDATE session_shares
          SET revoked_at = ?
        WHERE app_session_id = ? AND revoked_at IS NULL`
    ).run(revokedAt, appSessionId);
  },
};
```

- [ ] **Step 2: 运行测试, 期望 PASS**

Run: `npx vitest run server/__tests__/regressions/session-share-repo.test.ts`
Expected: PASS (6 tests green).

- [ ] **Step 3: 提交**

```bash
git add server/database/session-shares.ts server/__tests__/regressions/session-share-repo.test.ts
git commit -m "feat(session-share)[P1-2]: repository layer + regression tests"
```

---

## Phase P2 — 后端 API + 中间件

**依赖:** P1 完成 (repository 可用).
**交付:** 4 个 endpoint 全绿, `authenticateShareToken` 中间件挂载正常.
**验收:**

- state-machine test (SM-1..SM-6) 全绿.
- middleware negative test (5 反 + 1 正) 全绿.
- `curl` 手工验证 4 endpoint 返 200/410/404/403 符合 spec §5.

### Task P2-1: `authenticateShareToken` 中间件 — 失败测试

**Files:**

- Test: `server/__tests__/regressions/session-share-middleware.test.ts`

- [ ] **Step 1: 写中间件测试**

Create `server/__tests__/regressions/session-share-middleware.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { db } from '@server/database/connection';
import { sessionSharesDb } from '@server/database/session-shares';
import { authenticateShareToken } from '@server/middleware/share-auth';

const APP_SESSION_ID = 'test-mw-session';

function makeApp() {
  const app = express();
  app.get(
    '/api/public/present/:token/ping',
    authenticateShareToken,
    // @ts-expect-error test route
    (req, res) => res.json({ ctx: req.shareContext })
  );
  return app;
}

function seedSession() {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(APP_SESSION_ID, '/tmp', 't', Date.now(), Date.now());
}

describe('authenticateShareToken', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedSession();
  });

  it('POSITIVE: valid active token → 200', async () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'a'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86400_000,
    });
    const res = await request(makeApp()).get(`/api/public/present/${'a'.repeat(32)}/ping`);
    expect(res.status).toBe(200);
    expect(res.body.ctx.appSessionId).toBe(APP_SESSION_ID);
  });

  it('NEG-1: unknown token → 410', async () => {
    const res = await request(makeApp()).get(`/api/public/present/${'z'.repeat(32)}/ping`);
    expect(res.status).toBe(410);
  });

  it('NEG-2: malformed token (non-hex / wrong length) → 410', async () => {
    const res = await request(makeApp()).get(`/api/public/present/not-a-hex-token/ping`);
    expect(res.status).toBe(410);
  });

  it('NEG-3: expired token → 410', async () => {
    const past = Date.now() - 86400_000;
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'b'.repeat(32),
      created_by: 'alice',
      created_at: past - 86400_000,
      expires_at: past,
    });
    const res = await request(makeApp()).get(`/api/public/present/${'b'.repeat(32)}/ping`);
    expect(res.status).toBe(410);
  });

  it('NEG-4: revoked token → 410', async () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'c'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now);
    const res = await request(makeApp()).get(`/api/public/present/${'c'.repeat(32)}/ping`);
    expect(res.status).toBe(410);
  });

  it('NEG-5: valid token but underlying session gone → 404', async () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'd'.repeat(32),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86400_000,
    });
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    // CASCADE should have cleared session_shares; force-insert to simulate dangling row
    db.prepare(
      `INSERT OR REPLACE INTO session_shares
         (share_token, app_session_id, created_by, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`
    ).run('d'.repeat(32), APP_SESSION_ID, 'alice', now, now + 86400_000);
    const res = await request(makeApp()).get(`/api/public/present/${'d'.repeat(32)}/ping`);
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: 运行, 期望失败**

Run: `npx vitest run server/__tests__/regressions/session-share-middleware.test.ts`
Expected: FAIL — `Cannot find module '@server/middleware/share-auth'`.

### Task P2-2: `authenticateShareToken` — 最小实现

**Files:**

- Create: `server/middleware/share-auth.ts`

- [ ] **Step 1: 写中间件**

Create `server/middleware/share-auth.ts`:

```typescript
/**
 * Public share-link authentication middleware (spec §6).
 *
 * 不与 authenticateToken 共用逻辑; 挂在 `/api/public/present/:token/*` 前缀.
 * 校验通过时把 req.shareContext 挂到请求上, 供路由 handler 用.
 * 校验失败统一 410 (§6.5), 底层 session 缺失 404 (§5.1 兜底).
 */
import type { Request, Response, NextFunction } from 'express';
import { sessionSharesDb } from '@server/database/session-shares';
import { getAppSessionById } from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);
const TOKEN_RE = /^[0-9a-f]{32}$/;

export interface ShareContext {
  token: string;
  appSessionId: string;
  sharedBy: string;
  expiresAt: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    shareContext?: ShareContext;
  }
}

function mask(token: string): string {
  return `${token.slice(0, 8)}...${token.slice(-4)}`;
}

export const authenticateShareToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const token = req.params.token;
  if (!token || !TOKEN_RE.test(token)) {
    log.debug('share_denied_expired', { token: token ? mask(token) : null, reason: 'malformed' });
    res.status(410).json({ error: 'Share link expired or revoked' });
    return;
  }

  const row = sessionSharesDb.findByToken(token);
  if (!row) {
    log.debug('share_denied_expired', { token: mask(token), reason: 'not_found' });
    res.status(410).json({ error: 'Share link expired or revoked' });
    return;
  }

  if (row.revoked_at !== null) {
    log.debug('share_denied_expired', { token: mask(token), reason: 'revoked' });
    res.status(410).json({ error: 'Share link expired or revoked' });
    return;
  }

  if (row.expires_at <= Date.now()) {
    log.debug('share_denied_expired', { token: mask(token), reason: 'expired' });
    res.status(410).json({ error: 'Share link expired or revoked' });
    return;
  }

  const session = await getAppSessionById(row.app_session_id);
  if (!session) {
    log.warn('share_dangling_session', { token: mask(token), appSessionId: row.app_session_id });
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  req.shareContext = {
    token,
    appSessionId: row.app_session_id,
    sharedBy: row.created_by,
    expiresAt: row.expires_at,
  };
  log.debug('share_accessed', { token: mask(token), appSessionId: row.app_session_id });
  next();
};
```

- [ ] **Step 2: 测试通过**

Run: `npx vitest run server/__tests__/regressions/session-share-middleware.test.ts`
Expected: PASS (6 tests green).

- [ ] **Step 3: 提交**

```bash
git add server/middleware/share-auth.ts server/__tests__/regressions/session-share-middleware.test.ts
git commit -m "feat(session-share)[P2-1]: authenticateShareToken middleware + tests"
```

### Task P2-3: Service 层 — 状态机 + 失败测试

**Files:**

- Test: `server/__tests__/regressions/session-share-state-machine.test.ts`

- [ ] **Step 1: 写状态机测试 (SM-1..SM-6)**

Create `server/__tests__/regressions/session-share-state-machine.test.ts`:

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db } from '@server/database/connection';
import { sessionSharesDb } from '@server/database/session-shares';
import { openShare, revokeShare, getShareState } from '@server/services/session-share-service';

const SID = 'sm-session';

function seed() {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(SID, '/tmp', 't', Date.now(), Date.now());
}

describe('session-share state machine (spec §13.1)', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(SID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(SID);
    seed();
  });

  it('SM-1: Never → Active (POST /share, created)', async () => {
    const r = await openShare({ appSessionId: SID, actor: 'alice' });
    expect(r.status).toBe('created');
    expect(r.token).toMatch(/^[0-9a-f]{32}$/);
    expect(r.expiresAt).toBeGreaterThan(Date.now());
  });

  it('SM-2: Active → Active renewed (same token, extended expiry)', async () => {
    const a = await openShare({ appSessionId: SID, actor: 'alice' });
    const b = await openShare({ appSessionId: SID, actor: 'alice' });
    expect(b.status).toBe('renewed');
    expect(b.token).toBe(a.token);
    expect(b.expiresAt).toBeGreaterThanOrEqual(a.expiresAt);
  });

  it('SM-3: Active → Revoked (DELETE /share)', async () => {
    await openShare({ appSessionId: SID, actor: 'alice' });
    const r = await revokeShare({ appSessionId: SID });
    expect(r.status).toBe('revoked');
    const state = await getShareState(SID);
    expect(state.state).toBe('revoked');
  });

  it('SM-4: Expired → Active reactivated (same token)', async () => {
    const a = await openShare({ appSessionId: SID, actor: 'alice' });
    // force expiry
    db.prepare('UPDATE session_shares SET expires_at = ? WHERE app_session_id = ?').run(
      Date.now() - 1000,
      SID
    );
    const b = await openShare({ appSessionId: SID, actor: 'alice' });
    expect(b.status).toBe('reactivated');
    expect(b.token).toBe(a.token);
    expect(b.expiresAt).toBeGreaterThan(Date.now());
  });

  it('SM-5: Revoked → Active rotated (new token)', async () => {
    const a = await openShare({ appSessionId: SID, actor: 'alice' });
    await revokeShare({ appSessionId: SID });
    const c = await openShare({ appSessionId: SID, actor: 'alice' });
    expect(c.status).toBe('rotated');
    expect(c.token).not.toBe(a.token);
    const row = sessionSharesDb.findByAppSession(SID);
    expect(row?.revoked_at).toBeNull();
  });

  it('SM-6: Active → time passes → GET /messages returns 410 semantics via state=expired', async () => {
    await openShare({ appSessionId: SID, actor: 'alice' });
    db.prepare('UPDATE session_shares SET expires_at = ? WHERE app_session_id = ?').run(
      Date.now() - 1,
      SID
    );
    const state = await getShareState(SID);
    expect(state.state).toBe('expired');
  });
});
```

- [ ] **Step 2: 运行, 期望失败**

Run: `npx vitest run server/__tests__/regressions/session-share-state-machine.test.ts`
Expected: FAIL — `Cannot find module '@server/services/session-share-service'`.

### Task P2-4: Service 层 — 实现

**Files:**

- Create: `server/services/session-share-service.ts`

- [ ] **Step 1: 写 service**

Create `server/services/session-share-service.ts`:

```typescript
/**
 * Session Share service layer (spec §5.2/§5.3/§5.4).
 * 承担状态机 4 态 5 转移的决策. 副作用只走 sessionSharesDb.
 */
import { randomBytes } from 'node:crypto';
import { sessionSharesDb, type SessionShareRow } from '@server/database/session-shares';
import { getAppSessionById } from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type OpenStatus = 'created' | 'renewed' | 'reactivated' | 'rotated';
export type ShareState = 'never' | 'active' | 'expired' | 'revoked';

export interface OpenResult {
  status: OpenStatus;
  token: string;
  expiresAt: number;
}

export interface StateResult {
  state: ShareState;
  token?: string;
  createdAt?: number;
  expiresAt?: number;
  revokedAt?: number;
  daysRemaining?: number;
}

function newToken(): string {
  return randomBytes(16).toString('hex');
}

function classify(row: SessionShareRow | null, now: number): ShareState {
  if (!row) return 'never';
  if (row.revoked_at !== null) return 'revoked';
  if (row.expires_at <= now) return 'expired';
  return 'active';
}

function mask(token: string): string {
  return `${token.slice(0, 8)}...${token.slice(-4)}`;
}

export async function openShare(args: {
  appSessionId: string;
  actor: string;
}): Promise<OpenResult> {
  const session = await getAppSessionById(args.appSessionId);
  if (!session) throw new ShareNotFoundError();

  const now = Date.now();
  const newExpires = now + TTL_MS;
  const row = sessionSharesDb.findByAppSession(args.appSessionId);
  const state = classify(row, now);

  if (state === 'never') {
    const token = newToken();
    sessionSharesDb.upsert({
      app_session_id: args.appSessionId,
      share_token: token,
      created_by: args.actor,
      created_at: now,
      expires_at: newExpires,
    });
    log.info('share_created', {
      appSessionId: args.appSessionId,
      sharedBy: args.actor,
      expiresAt: newExpires,
    });
    return { status: 'created', token, expiresAt: newExpires };
  }

  if (state === 'active') {
    sessionSharesDb.renew(args.appSessionId, newExpires);
    log.info('share_renewed', { appSessionId: args.appSessionId, newExpiresAt: newExpires });
    return { status: 'renewed', token: row!.share_token, expiresAt: newExpires };
  }

  if (state === 'expired') {
    sessionSharesDb.renew(args.appSessionId, newExpires);
    log.info('share_reactivated', { appSessionId: args.appSessionId, newExpiresAt: newExpires });
    return { status: 'reactivated', token: row!.share_token, expiresAt: newExpires };
  }

  // revoked → rotate
  const nextToken = newToken();
  sessionSharesDb.rotate({
    app_session_id: args.appSessionId,
    share_token: nextToken,
    expires_at: newExpires,
  });
  log.info('share_rotated', {
    appSessionId: args.appSessionId,
    oldToken: mask(row!.share_token),
    newExpiresAt: newExpires,
  });
  return { status: 'rotated', token: nextToken, expiresAt: newExpires };
}

export async function revokeShare(args: { appSessionId: string }): Promise<{ status: 'revoked' }> {
  const row = sessionSharesDb.findByAppSession(args.appSessionId);
  if (!row) throw new ShareNotFoundError();
  const now = Date.now();
  if (row.revoked_at === null) {
    sessionSharesDb.revoke(args.appSessionId, now);
    log.info('share_revoked', { appSessionId: args.appSessionId });
  }
  return { status: 'revoked' };
}

export async function getShareState(appSessionId: string): Promise<StateResult> {
  const row = sessionSharesDb.findByAppSession(appSessionId);
  const now = Date.now();
  const state = classify(row, now);

  if (state === 'never') return { state: 'never' };
  if (state === 'revoked') return { state: 'revoked', revokedAt: row!.revoked_at! };
  if (state === 'expired') return { state: 'expired', expiresAt: row!.expires_at };
  const daysRemaining = Math.ceil((row!.expires_at - now) / 86400_000);
  return {
    state: 'active',
    token: row!.share_token,
    createdAt: row!.created_at,
    expiresAt: row!.expires_at,
    daysRemaining,
  };
}

export class ShareNotFoundError extends Error {
  constructor() {
    super('Share not found');
    this.name = 'ShareNotFoundError';
  }
}
```

- [ ] **Step 2: 测试全绿**

Run: `npx vitest run server/__tests__/regressions/session-share-state-machine.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 3: 提交**

```bash
git add server/services/session-share-service.ts server/__tests__/regressions/session-share-state-machine.test.ts
git commit -m "feat(session-share)[P2-2]: service layer state machine + regression tests"
```

### Task P2-5: 主人侧 3 API + 公开 API — 路由挂载

**Files:**

- Create: `server/routes/session-share.ts`, `server/routes/public-share.ts`
- Modify: `server/index/api-routes.ts`

- [ ] **Step 1: 主人侧路由**

Create `server/routes/session-share.ts`:

```typescript
import express, { type Request, type Response } from 'express';
import {
  openShare,
  revokeShare,
  getShareState,
  ShareNotFoundError,
} from '@server/services/session-share-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);
const router = express.Router({ mergeParams: true });

function buildUrl(req: Request, token: string): string {
  const proto = req.protocol;
  const host = req.get('host') ?? 'localhost';
  return `${proto}://${host}/present/${token}`;
}

// POST /api/sessions/:sessionId/share — open / renew / reactivate / rotate
router.post('/:sessionId/share', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user?.username ?? 'unknown';
    const result = await openShare({ appSessionId: req.params.sessionId, actor });
    res.json({
      token: result.token,
      url: buildUrl(req, result.token),
      expiresAt: result.expiresAt,
      status: result.status,
    });
  } catch (err) {
    if (err instanceof ShareNotFoundError) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    log.error('share_open_failed', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// DELETE /api/sessions/:sessionId/share — revoke
router.delete('/:sessionId/share', async (req: Request, res: Response) => {
  try {
    const result = await revokeShare({ appSessionId: req.params.sessionId });
    res.json(result);
  } catch (err) {
    if (err instanceof ShareNotFoundError) {
      res.status(404).json({ error: 'Session not found or never shared' });
      return;
    }
    log.error('share_revoke_failed', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// GET /api/sessions/:sessionId/share — state
router.get('/:sessionId/share', async (req: Request, res: Response) => {
  try {
    const state = await getShareState(req.params.sessionId);
    if (state.state === 'active' && state.token) {
      res.json({ ...state, url: buildUrl(req, state.token) });
      return;
    }
    res.json(state);
  } catch (err) {
    log.error('share_state_failed', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

export default router;
```

- [ ] **Step 2: 公开路由**

Create `server/routes/public-share.ts`:

```typescript
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { getMessagesBySession } from '@server/services/message-service';
import { getAppSessionById } from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);
const router = express.Router({ mergeParams: true });

// GET /api/public/present/:token/messages
router.get('/messages', async (req: Request, res: Response) => {
  const ctx = req.shareContext;
  if (!ctx) {
    res.status(410).json({ error: 'Share link expired or revoked' });
    return;
  }
  try {
    const session = await getAppSessionById(ctx.appSessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : undefined;
    const offset =
      typeof req.query.offset === 'string' ? parseInt(req.query.offset, 10) : undefined;
    const messages = await getMessagesBySession(ctx.appSessionId, { limit, offset });
    res.json({
      title: session.title ?? 'Untitled Session',
      sharedBy: ctx.sharedBy,
      updatedAt: session.updated_at,
      projectBasename: path.basename(session.project_path),
      model: session.model ?? null,
      expiresAt: ctx.expiresAt,
      messages,
    });
  } catch (err) {
    log.error('public_share_messages_failed', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

export default router;
```

> **Note on `getMessagesBySession`:** Verify the exact export name/signature in `server/services/message-service.ts` (or wherever `api-routes.ts` L811 pulls the messages API from) and adjust the import accordingly. The service is expected to return `AppChatMessage[]` for a given session id.

- [ ] **Step 3: 挂载**

Modify `server/index/api-routes.ts`:

在 `app.use('/api', validateApiKey)` 之后, `authenticateToken` 前缀链之前 (~L570 附近) 加:

```typescript
import { authenticateShareToken } from '@server/middleware/share-auth';
import publicShareRoutes from '@server/routes/public-share';
import sessionShareRoutes from '@server/routes/session-share';

// Public share links (no login required) — MUST be before /api/sessions protected mount
app.use('/api/public/present/:token', authenticateShareToken, publicShareRoutes);

// Session-share owner-side APIs (login required)
app.use('/api/sessions', authenticateToken, sessionShareRoutes);
```

**⚠️** `sessionShareRoutes` 挂在 `/api/sessions` 前缀. 如已有其他 `/api/sessions` router, 需并存 — 二者互不覆盖 (Express 支持多 router 挂同前缀, 按注册顺序匹配). 若已有 sessionsRoutes, 在其**之后**追加 sessionShareRoutes 避免抢占.

- [ ] **Step 4: 手工冒烟**

Restart server: `npm run dev:stop && npm run dev:start`

Verify (以 test/test1234 登录取 auth cookie):

```bash
# 需先登录取 token
TOKEN=$(curl -s -X POST http://localhost:PORT/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"test","password":"test1234"}' | jq -r .token)

# 找一个真实 session id
SID=$(sqlite3 server/database/auth.db "SELECT app_session_id FROM app_sessions LIMIT 1")

# POST /share → 期望 200 { status: 'created', token, url, expiresAt }
curl -s -X POST http://localhost:PORT/api/sessions/$SID/share -H "Authorization: Bearer $TOKEN" | jq

# GET /share → 期望 200 { state: 'active', token, ... }
curl -s http://localhost:PORT/api/sessions/$SID/share -H "Authorization: Bearer $TOKEN" | jq

# 拿 token 访问公开 messages → 期望 200 { messages: [...] }
SHARE_TOKEN=$(curl -s http://localhost:PORT/api/sessions/$SID/share -H "Authorization: Bearer $TOKEN" | jq -r .token)
curl -s http://localhost:PORT/api/public/present/$SHARE_TOKEN/messages | jq '.messages | length'

# DELETE → 期望 200 { status: 'revoked' }
curl -s -X DELETE http://localhost:PORT/api/sessions/$SID/share -H "Authorization: Bearer $TOKEN" | jq

# 再访问公开 URL → 期望 410
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:PORT/api/public/present/$SHARE_TOKEN/messages
```

Expected sequence: `200 → 200 → <count>` → `200 → 410`.

- [ ] **Step 5: 提交**

```bash
git add server/routes/session-share.ts server/routes/public-share.ts server/index/api-routes.ts
git commit -m "feat(session-share)[P2-3]: mount owner-side + public routes"
```

---

## Phase P3 — 前端公开路由 (PublicPresentationPage)

**依赖:** P2 完成 (公开 API 可用).
**交付:** 未登录浏览器访问 `/present/:validToken` 展示消息 + filter 切换; `:invalidToken` 显示 410 错误页.
**验收:**

- `session-share-public-page.test.tsx` 200/410/404 三分支通过.
- 浏览器无痕窗口访问真实 token, 见到消息 + PresentationToolbar (filter 三档可切).
- `nl-tests/session-share-happy-path.md` 步骤 3-5 通过 (E2E 部分放 P5).

### Task P3-1: `usePublicShareData` hook + 测试

**Files:**

- Create: `src/features/session-share/usePublicShareData.ts`
- Test: `src/__tests__/regressions/session-share-use-public-data.test.tsx`

- [ ] **Step 1: 写 hook 测试**

Create `src/__tests__/regressions/session-share-use-public-data.test.tsx`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePublicShareData } from '@/features/session-share/usePublicShareData';

const g: any = globalThis;

describe('usePublicShareData', () => {
  beforeEach(() => {
    g.fetch = vi.fn();
  });

  it('200: loads data', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        title: 'T',
        sharedBy: 'alice',
        updatedAt: 1,
        projectBasename: 'p',
        model: null,
        expiresAt: 2,
        messages: [],
      }),
    });
    const { result } = renderHook(() => usePublicShareData('a'.repeat(32)));
    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.data?.title).toBe('T');
  });

  it('410: returns expired state', async () => {
    g.fetch.mockResolvedValueOnce({ ok: false, status: 410, json: async () => ({ error: '' }) });
    const { result } = renderHook(() => usePublicShareData('b'.repeat(32)));
    await waitFor(() => expect(result.current.state).toBe('expired'));
  });

  it('404: returns notfound state', async () => {
    g.fetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({ error: '' }) });
    const { result } = renderHook(() => usePublicShareData('c'.repeat(32)));
    await waitFor(() => expect(result.current.state).toBe('notfound'));
  });
});
```

- [ ] **Step 2: 运行, 期望失败**

Run: `npx vitest run src/__tests__/regressions/session-share-use-public-data.test.tsx`
Expected: FAIL — module missing.

- [ ] **Step 3: 实现 hook**

Create `src/features/session-share/usePublicShareData.ts`:

```typescript
import { useEffect, useState } from 'react';
import type { AppChatMessage } from '@/types/ui-message';
import { createLogger } from '@/utils/logger';

const log = createLogger('usePublicShareData');

export interface PublicShareData {
  title: string;
  sharedBy: string;
  updatedAt: number;
  projectBasename: string;
  model: string | null;
  expiresAt: number;
  messages: AppChatMessage[];
}

export type PublicShareState = 'loading' | 'ready' | 'expired' | 'notfound' | 'error';

export function usePublicShareData(token: string | undefined) {
  const [state, setState] = useState<PublicShareState>('loading');
  const [data, setData] = useState<PublicShareData | null>(null);

  useEffect(() => {
    if (!token) {
      setState('notfound');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/public/present/${token}/messages`);
        if (cancelled) return;
        if (res.status === 410) {
          setState('expired');
          return;
        }
        if (res.status === 404) {
          setState('notfound');
          return;
        }
        if (!res.ok) {
          setState('error');
          return;
        }
        const body = (await res.json()) as PublicShareData;
        setData(body);
        setState('ready');
      } catch (err) {
        log.warn('fetch failed', { err });
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return { state, data };
}
```

- [ ] **Step 4: 测试通过**

Run: `npx vitest run src/__tests__/regressions/session-share-use-public-data.test.tsx`
Expected: PASS.

- [ ] **Step 5: 提交**

```bash
git add src/features/session-share/usePublicShareData.ts src/__tests__/regressions/session-share-use-public-data.test.tsx
git commit -m "feat(session-share)[P3-1]: usePublicShareData hook + tests"
```

### Task P3-2: `PublicShareHeader` + `PublicPresentationPage`

**Files:**

- Create: `src/features/session-share/PublicShareHeader.tsx`
- Create: `src/features/session-share/PublicPresentationPage.tsx`
- Test: `src/__tests__/regressions/session-share-public-page.test.tsx`

- [ ] **Step 1: 写页面测试**

Create `src/__tests__/regressions/session-share-public-page.test.tsx`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PublicPresentationPage } from '@/features/session-share/PublicPresentationPage';

const g: any = globalThis;

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/present/:token" element={<PublicPresentationPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('PublicPresentationPage', () => {
  beforeEach(() => {
    g.fetch = vi.fn();
  });

  it('200: renders header + overlay', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        title: 'Hello Session',
        sharedBy: 'alice',
        updatedAt: Date.now(),
        projectBasename: 'proj',
        model: 'claude-opus-4-7',
        expiresAt: Date.now() + 86400_000,
        messages: [
          { id: 'm1', type: 'user', content: 'hi', timestamp: Date.now() },
        ],
      }),
    });
    renderAt(`/present/${'a'.repeat(32)}`);
    await waitFor(() => expect(screen.getByText(/Hello Session/i)).toBeInTheDocument());
    expect(screen.getByText(/alice/)).toBeInTheDocument();
  });

  it('410: renders expired notice', async () => {
    g.fetch.mockResolvedValueOnce({ ok: false, status: 410, json: async () => ({}) });
    renderAt(`/present/${'b'.repeat(32)}`);
    await waitFor(() =>
      expect(screen.getByText(/expired|失效/i)).toBeInTheDocument()
    );
  });

  it('404: renders session-missing notice', async () => {
    g.fetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) });
    renderAt(`/present/${'c'.repeat(32)}`);
    await waitFor(() =>
      expect(screen.getByText(/not found|不存在/i)).toBeInTheDocument()
    );
  });
});
```

- [ ] **Step 2: 期望失败**

Run: `npx vitest run src/__tests__/regressions/session-share-public-page.test.tsx`
Expected: FAIL — component missing.

- [ ] **Step 3: 实现 header**

Create `src/features/session-share/PublicShareHeader.tsx`:

```tsx
import { formatRelative } from 'date-fns';
interface Props {
  title: string;
  projectBasename: string;
  model: string | null;
  sharedBy: string;
  updatedAt: number;
}

export function PublicShareHeader({ title, projectBasename, model, sharedBy, updatedAt }: Props) {
  const relative = formatRelative(new Date(updatedAt), new Date());
  return (
    <header
      style={{
        height: 48,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '0 16px',
        borderBottom: '1px solid rgba(255,255,255,0.1)',
        background: 'rgb(20,20,20)',
        color: 'rgb(230,230,230)',
        fontSize: 13,
      }}
    >
      <strong>{title}</strong>
      <span>·</span>
      <span>{projectBasename}</span>
      {model && (
        <>
          <span>·</span>
          <span>{model}</span>
        </>
      )}
      <span style={{ marginLeft: 'auto' }}>
        由 {sharedBy} 分享 · 更新于{' '}
        <span title={new Date(updatedAt).toISOString()}>{relative}</span>
      </span>
    </header>
  );
}
```

> **Note:** If `date-fns` is not in package.json, replace with `new Date(updatedAt).toLocaleString()` — check `package.json` first.

- [ ] **Step 4: 实现 page**

Create `src/features/session-share/PublicPresentationPage.tsx`:

```tsx
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { PresentationOverlay } from '@/features/presentation/PresentationOverlay';
import type { FilterLevel } from '@/features/presentation/contentFilter';
import { PublicShareHeader } from './PublicShareHeader';
import { usePublicShareData } from './usePublicShareData';

export function PublicPresentationPage() {
  const { token } = useParams<{ token: string }>();
  const { state, data } = usePublicShareData(token);
  const [filterLevel, setFilterLevel] = useState<FilterLevel>('smart');
  const [fontSize, setFontSize] = useState<number>(16);

  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        {state === 'loading' && <FullScreen>Loading…</FullScreen>}
        {state === 'expired' && <FullScreen>此分享链接已失效 (Share link expired)</FullScreen>}
        {state === 'notfound' && <FullScreen>会话不存在 (Session not found)</FullScreen>}
        {state === 'error' && <FullScreen>加载失败, 请刷新重试</FullScreen>}
        {state === 'ready' && data && (
          <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
            <PublicShareHeader
              title={data.title}
              projectBasename={data.projectBasename}
              model={data.model}
              sharedBy={data.sharedBy}
              updatedAt={data.updatedAt}
            />
            <div style={{ flex: 1, minHeight: 0 }}>
              <PresentationOverlay
                messages={data.messages}
                filterLevel={filterLevel}
                fontSize={fontSize}
                toolbarVisible={true}
                onExit={() => {}}
                onFilterChange={setFilterLevel}
                onFontSizeChange={setFontSize}
              />
            </div>
          </div>
        )}
      </ThemeProvider>
    </I18nextProvider>
  );
}

function FullScreen({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgb(20,20,20)',
        color: 'rgb(230,230,230)',
        fontSize: 16,
      }}
    >
      {children}
    </div>
  );
}
```

> **Note:** Confirm the `PresentationOverlay` props shape and `FilterLevel` export path from `src/features/presentation/`. Adjust imports if they live under `contentFilter.ts` / `types.ts` etc.

- [ ] **Step 5: 测试通过**

Run: `npx vitest run src/__tests__/regressions/session-share-public-page.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 6: 提交**

```bash
git add src/features/session-share/PublicPresentationPage.tsx src/features/session-share/PublicShareHeader.tsx src/__tests__/regressions/session-share-public-page.test.tsx
git commit -m "feat(session-share)[P3-2]: PublicPresentationPage + header + tests"
```

### Task P3-3: 挂载路由 + meta 标签

**Files:**

- Modify: `src/App.tsx`
- Modify: `index.html` (`<meta name="referrer">` / `<meta name="robots">` if not already covered by public page)

- [ ] **Step 1: 挂路由**

Modify `src/App.tsx` — 找到 L91 `/session/:sessionId` 路由所在的 `<Routes>`, **在其之前**加:

```tsx
import { PublicPresentationPage } from '@/features/session-share/PublicPresentationPage';

// ... inside <Routes>:
<Route path="/present/:token" element={<PublicPresentationPage />} />;
```

**⚠️** `PublicPresentationPage` 自带 provider, 不进入 App 主布局 (AuthGuard / Sidebar 等). 若现有 `<App>` 组件包裹了全局 provider 会污染, 需把 `/present/:token` 抬到 provider 之外. 若不方便重构, 可确保 `AuthProvider` 遇未登录允许无 session 状态 (公开页不访问 auth store, 逻辑上不受影响, 但视觉可能受主 layout 干扰). 落地时按现况判断. 目标: 无痕窗口访问 `/present/:token` 看不到登录墙也看不到侧栏.

- [ ] **Step 2: meta 标签**

Modify `index.html` `<head>`:

```html
<meta name="referrer" content="no-referrer" /> <meta name="robots" content="noindex,nofollow" />
```

**注:** 全站加 `no-referrer` 会影响主 App 内的外链 telemetry 若有. 若冲突, 改为在 `PublicPresentationPage` 组件内通过 `document.head.appendChild(meta)` 动态注入 (mount 时 add, unmount 时 remove). 落地时评估.

- [ ] **Step 3: 手工验证**

Open incognito browser to `http://localhost:PORT/present/<real-token>` — 期望看到 header + PresentationToolbar + 消息.
Open incognito browser to `http://localhost:PORT/present/${'z'.repeat(32)}` — 期望 "此分享链接已失效".

- [ ] **Step 4: 提交**

```bash
git add src/App.tsx index.html
git commit -m "feat(session-share)[P3-3]: mount /present/:token public route + meta"
```

---

## Phase P4 — 主人侧分享 UI (ShareDialog + FAB)

**依赖:** P2 完成 (主人 API 可用); P3 可并行, 但 URL 展示需要 P2 保证 buildUrl 输出.
**交付:** ChatInterface 内 "分享" 按钮弹出 dialog, 4 种 status 正确展示, 复制 / 停止 / 关闭 工作正常.
**验收:**

- `session-share-share-dialog.test.tsx` 三态渲染通过 (Never / Active / after-revoke).
- 手工 e2e: 打开一个 session, 点分享 → URL 出现 → 复制成功 (剪贴板可验证) → 停止分享 → 状态切回无分享.

### Task P4-1: `useShareApi` hook + 测试

**Files:**

- Create: `src/features/session-share/useShareApi.ts`
- Test: `src/__tests__/regressions/session-share-use-share-api.test.tsx`

- [ ] **Step 1: 写 hook 测试**

Create `src/__tests__/regressions/session-share-use-share-api.test.tsx`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useShareApi } from '@/features/session-share/useShareApi';

const g: any = globalThis;

describe('useShareApi', () => {
  beforeEach(() => {
    g.fetch = vi.fn();
  });

  it('open() posts and returns response', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'a'.repeat(32),
        url: 'http://x/present/aaa',
        expiresAt: 1,
        status: 'created',
      }),
    });
    const { result } = renderHook(() => useShareApi('sid'));
    await act(async () => {
      await result.current.open();
    });
    expect(result.current.share?.status).toBe('created');
    expect(g.fetch).toHaveBeenCalledWith(
      '/api/sessions/sid/share',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('revoke() deletes and clears share', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ status: 'revoked' }),
    });
    const { result } = renderHook(() => useShareApi('sid'));
    await act(async () => {
      await result.current.revoke();
    });
    expect(g.fetch).toHaveBeenCalledWith(
      '/api/sessions/sid/share',
      expect.objectContaining({ method: 'DELETE' })
    );
  });
});
```

- [ ] **Step 2: 期望失败**

Run: `npx vitest run src/__tests__/regressions/session-share-use-share-api.test.tsx`
Expected: FAIL — module missing.

- [ ] **Step 3: 实现 hook**

Create `src/features/session-share/useShareApi.ts`:

```typescript
import { useCallback, useState } from 'react';
import { createLogger } from '@/utils/logger';

const log = createLogger('useShareApi');

export interface ShareInfo {
  token: string;
  url: string;
  expiresAt: number;
  status: 'created' | 'renewed' | 'reactivated' | 'rotated';
}

export function useShareApi(sessionId: string) {
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/share`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        setError(`HTTP ${res.status}`);
        return null;
      }
      const body = (await res.json()) as ShareInfo;
      setShare(body);
      return body;
    } catch (err) {
      log.warn('open failed', { err });
      setError(String(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  const revoke = useCallback(async () => {
    setLoading(true);
    try {
      await fetch(`/api/sessions/${sessionId}/share`, {
        method: 'DELETE',
        credentials: 'include',
      });
      setShare(null);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  return { share, loading, error, open, revoke };
}
```

- [ ] **Step 4: 测试通过**

Run: `npx vitest run src/__tests__/regressions/session-share-use-share-api.test.tsx`
Expected: PASS.

- [ ] **Step 5: 提交**

```bash
git add src/features/session-share/useShareApi.ts src/__tests__/regressions/session-share-use-share-api.test.tsx
git commit -m "feat(session-share)[P4-1]: useShareApi hook + tests"
```

### Task P4-2: `ShareDialog` — 测试先行

**Files:**

- Test: `src/__tests__/regressions/session-share-share-dialog.test.tsx`

- [ ] **Step 1: 写 dialog 测试**

Create `src/__tests__/regressions/session-share-share-dialog.test.tsx`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { ShareDialog } from '@/features/session-share/ShareDialog';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';

const g: any = globalThis;

function renderDialog() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ShareDialog sessionId="sid" open={true} onClose={() => {}} />
    </I18nextProvider>
  );
}

describe('ShareDialog', () => {
  beforeEach(() => {
    g.fetch = vi.fn();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('mounts and calls POST /share on open', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'a'.repeat(32),
        url: 'http://x/present/aaa',
        expiresAt: Date.now() + 7 * 86400_000,
        status: 'created',
      }),
    });
    renderDialog();
    await waitFor(() =>
      expect(g.fetch).toHaveBeenCalledWith(
        '/api/sessions/sid/share',
        expect.objectContaining({ method: 'POST' })
      )
    );
    await waitFor(() => expect(screen.getByText(/present\/aaa/)).toBeInTheDocument());
  });

  it('shows rotated notice when status=rotated', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'b'.repeat(32),
        url: 'http://x/present/bbb',
        expiresAt: Date.now() + 7 * 86400_000,
        status: 'rotated',
      }),
    });
    renderDialog();
    await waitFor(() => expect(screen.getByText(/rotated|已作废/i)).toBeInTheDocument());
  });

  it('copy button copies url', async () => {
    g.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'a'.repeat(32),
        url: 'http://x/present/aaa',
        expiresAt: Date.now() + 7 * 86400_000,
        status: 'created',
      }),
    });
    renderDialog();
    await waitFor(() => screen.getByText(/copy|复制/i));
    fireEvent.click(screen.getByText(/copy|复制/i));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('http://x/present/aaa');
  });
});
```

- [ ] **Step 2: 期望失败**

Run: `npx vitest run src/__tests__/regressions/session-share-share-dialog.test.tsx`
Expected: FAIL.

### Task P4-3: `ShareDialog` — 实现

**Files:**

- Create: `src/features/session-share/ShareDialog.tsx`

- [ ] **Step 1: 实现 dialog**

Create `src/features/session-share/ShareDialog.tsx`:

```tsx
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useShareApi } from './useShareApi';

interface Props {
  sessionId: string;
  open: boolean;
  onClose: () => void;
}

export function ShareDialog({ sessionId, open, onClose }: Props) {
  const { t } = useTranslation();
  const { share, loading, open: openShare, revoke } = useShareApi(sessionId);

  // 弹窗挂载即 POST /share (Q10: 打开即续期)
  useEffect(() => {
    if (open) {
      void openShare();
    }
  }, [open, openShare]);

  if (!open) return null;

  const daysRemaining = share
    ? Math.max(0, Math.ceil((share.expiresAt - Date.now()) / 86400_000))
    : 0;

  const copy = async () => {
    if (share?.url) {
      await navigator.clipboard.writeText(share.url);
      // TODO(toast): show "copied" toast — reuse project toast util if available
    }
  };

  const stop = async () => {
    await revoke();
  };

  return (
    <div role="dialog" aria-modal="true" data-testid="share-dialog">
      <h2>{t('session_share.dialog.title', '分享此会话')}</h2>
      {loading && <p>{t('common.loading', 'Loading…')}</p>}
      {!loading && share && (
        <>
          {share.status === 'rotated' && (
            <p style={{ color: 'orange' }}>
              {t('session_share.dialog.rotated_notice', '旧链接已作废, 已生成新链接.')}
            </p>
          )}
          <code style={{ fontFamily: 'monospace' }}>{share.url}</code>
          <button onClick={copy}>{t('session_share.dialog.copy_button', '复制链接')}</button>
          <p>
            {t('session_share.dialog.expires_hint', '链接将于 {{days}} 天后过期', {
              days: daysRemaining,
            })}
          </p>
          <button onClick={stop}>{t('session_share.dialog.stop_button', '停止分享')}</button>
        </>
      )}
      {!loading && !share && (
        <>
          <p>{t('session_share.dialog.no_share_hint', '暂无有效分享.')}</p>
          <button onClick={() => void openShare()}>
            {t('session_share.dialog.open_button', '开启分享')}
          </button>
        </>
      )}
      <button onClick={onClose}>{t('common.close', '关闭')}</button>
    </div>
  );
}
```

- [ ] **Step 2: 测试通过**

Run: `npx vitest run src/__tests__/regressions/session-share-share-dialog.test.tsx`
Expected: PASS.

- [ ] **Step 3: 提交**

```bash
git add src/features/session-share/ShareDialog.tsx src/__tests__/regressions/session-share-share-dialog.test.tsx
git commit -m "feat(session-share)[P4-2]: ShareDialog component + tests"
```

### Task P4-4: FAB 按钮 + i18n 文案

**Files:**

- Modify: `src/components/ChatInterface.tsx` L2392-2413
- Modify: `src/i18n/locales/zh.json`, `src/i18n/locales/en.json`

- [ ] **Step 1: 加 FAB "分享" 按钮**

Modify `src/components/ChatInterface.tsx`:

在现有 FAB 按钮组 (L2392-2413) 内加一个 "Share" 按钮:

```tsx
import { Share2 } from 'lucide-react';
import { ShareDialog } from '@/features/session-share/ShareDialog';

// state (放到 component 顶层 state 区)
const [shareOpen, setShareOpen] = useState(false);

// 在 FAB 按钮组内加:
<button
  onClick={() => setShareOpen(true)}
  title={t('session_share.fab.button_tooltip', '分享此会话')}
  aria-label="Share session"
>
  <Share2 size={18} />
</button>

// 在组件 return 末尾加:
<ShareDialog
  sessionId={appSessionId /* 或对应 prop 名 */}
  open={shareOpen}
  onClose={() => setShareOpen(false)}
/>
```

> **Verify:** `appSessionId` 的正确 prop 名 in ChatInterface — 检查 L2392 上下文, 找到当前 session 的 id 变量名 (可能是 `session.id`, `activeSession.app_session_id`, 等).

- [ ] **Step 2: 加 i18n key**

Modify `src/i18n/locales/zh.json`:

```json
{
  "session_share": {
    "dialog": {
      "title": "分享此会话",
      "copy_button": "复制链接",
      "stop_button": "停止分享",
      "open_button": "开启分享",
      "expires_hint": "链接将于 {{days}} 天后过期",
      "rotated_notice": "旧链接已作废, 已生成新链接.",
      "no_share_hint": "暂无有效分享."
    },
    "fab": {
      "button_tooltip": "分享此会话"
    }
  }
}
```

Modify `src/i18n/locales/en.json`:

```json
{
  "session_share": {
    "dialog": {
      "title": "Share this session",
      "copy_button": "Copy link",
      "stop_button": "Stop sharing",
      "open_button": "Enable sharing",
      "expires_hint": "Link expires in {{days}} day(s)",
      "rotated_notice": "Previous link revoked. A new link has been generated.",
      "no_share_hint": "No active share."
    },
    "fab": {
      "button_tooltip": "Share this session"
    }
  }
}
```

> **Verify:** i18n 现有 JSON 是否嵌套结构; 若已用 flat key (`"session_share.dialog.title": "..."`), 保持一致.

- [ ] **Step 3: 手工验证**

Start server: `npm run dev:status` (should be running).

Open browser → 登录 → 打开任意 session → 点击 FAB 分享按钮 → 弹窗出现, URL 展示 → 点 "复制" → 剪贴板对比通过 → 点 "停止分享" → 状态更新为无分享.

- [ ] **Step 4: 提交**

```bash
git add src/components/ChatInterface.tsx src/i18n/locales/zh.json src/i18n/locales/en.json
git commit -m "feat(session-share)[P4-3]: ChatInterface FAB button + i18n"
```

---

## Phase P5 — 集成 / 安全 / E2E 测试

**依赖:** P1-P4 全部完成.
**交付:** 状态机 + 中间件 + 前端 + 完整 happy path 全绿; 安全测试项通过; log masking 校验.
**验收:**

- 所有 `session-share-*` regression tests 全绿.
- `nl-tests/session-share-happy-path.md` 走完全绿.
- `npm run check` (typecheck + lint + format) pass.
- Token 熵测试通过.

### Task P5-1: 安全 / 熵 / masking 单元测试

**Files:**

- Test: `server/__tests__/regressions/session-share-security.test.ts`

- [ ] **Step 1: 写安全测试**

Create `server/__tests__/regressions/session-share-security.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';

describe('session-share security invariants', () => {
  it('token entropy: 32 hex chars', () => {
    const t = randomBytes(16).toString('hex');
    expect(t).toMatch(/^[0-9a-f]{32}$/);
    expect(t).toHaveLength(32);
  });

  it('token collision (empirical): 10k samples all unique', () => {
    const set = new Set<string>();
    for (let i = 0; i < 10_000; i++) set.add(randomBytes(16).toString('hex'));
    expect(set.size).toBe(10_000);
  });
});
```

- [ ] **Step 2: 运行**

Run: `npx vitest run server/__tests__/regressions/session-share-security.test.ts`
Expected: PASS.

- [ ] **Step 3: 提交**

```bash
git add server/__tests__/regressions/session-share-security.test.ts
git commit -m "test(session-share)[P5-1]: token entropy + collision"
```

### Task P5-2: E2E — happy path (nl-tests)

**Files:**

- Create: `nl-tests/session-share-happy-path.md`

- [ ] **Step 1: 写 E2E 脚本**

Create `nl-tests/session-share-happy-path.md`:

```markdown
# Session Share — Happy Path E2E

**Preconditions:** dev server running; test user (`test` / `test1234`) has at least one session with a few messages.

## Steps

1. Login as `test`. Open any existing session (any project).
2. In the ChatInterface FAB group, click the "分享" (Share) button. Assert: a modal titled "分享此会话" appears.
3. Assert: URL of the form `http://<host>/present/<32-hex>` is displayed. Copy the URL. Assert: toast/feedback confirming copy.
4. Open a NEW incognito window. Paste the URL. Load.
5. Assert: the public page renders with:
   - Header row: session title · project basename · model · "由 test 分享 · 更新于 <relative time>"
   - Body: message list matching the owner's PresentationOverlay view (default `smart` filter).
   - Toolbar: filter switch (all / smart / conversation) visible.
6. Toggle filter to `all`. Assert: additional messages / tool details appear. Toggle back to `smart`. Assert: view narrows again.
7. Return to owner window. Reopen the ShareDialog (click FAB Share). Click "停止分享".
8. Assert: dialog updates to "no share" / "开启分享" affordance.
9. Return to incognito window. Refresh. Assert: full-screen message "此分享链接已失效".
10. Return to owner window. Click FAB Share again — dialog opens, new URL is generated. Assert: URL differs from the one in step 3 (rotated). Assert: warning banner "旧链接已作废" visible.

## Failure signals

- Login required in incognito window → mount order bug.
- 404 in incognito on valid token → session lookup fails / CASCADE misfired.
- Toolbar missing → `toolbarVisible` prop not wired.
- Copy fails → clipboard permission or no HTTPS (chromium requires secure context).
```

- [ ] **Step 2: 手工运行 E2E**

Run via agent-browser (skill: `agent-browser`), session name: `session-share-e2e`. Follow every step. Take screenshots at 5 / 9 / 10.

- [ ] **Step 3: 提交**

```bash
git add nl-tests/session-share-happy-path.md
git commit -m "test(session-share)[P5-2]: nl-tests happy path"
```

### Task P5-3: `npm run check` + 收口

**Files:** 无新文件.

- [ ] **Step 1: typecheck + lint + format**

Run: `npm run check`
Expected: PASS.

如有 error, 定位到具体文件修复, 每修一处走 read-before-edit + 提交. **不批量绕过** (`--no-verify` 禁止, CLAUDE.md 硬规).

- [ ] **Step 2: 全量 regression 跑一遍**

Run: `npx vitest run server/__tests__/regressions/session-share-*.test.ts src/__tests__/regressions/session-share-*.test.tsx`
Expected: all PASS.

- [ ] **Step 3: 更新 spec + plan frontmatter status**

Modify `docs/specs/session-share.md` frontmatter `status: active` → 保持 `active` (spec active 表示已 SoT; 见 canon).

Modify `docs/plans/session-share-plan.md` frontmatter `status: draft` → `status: done`.

- [ ] **Step 4: 收口提交**

```bash
git add docs/plans/session-share-plan.md
git commit -m "docs(session-share)[plan]: mark plan status=done after full ship"
```

---

## Cross-cutting Notes

### N-1: `getMessagesBySession` 契约核验

在 P2-5 开始前, 用 Read/Grep 确认 `server/services/message-service.ts` (或等价文件) 中查询 session 消息的函数导出名与返回类型. 现有 messages API 在 `server/index/api-routes.ts` L811 附近, 从那里反查即可. 若返回类型不是 `AppChatMessage[]` 而是 DB 层原始行 (`db_messages` shape), 需要在公开路由内做 mapping — 与主 messages API 共用 mapping 函数, 不复制.

### N-2: `PresentationOverlay` 现有 props 契约

在 P3-2 实现前, 用 Read 确认 `src/features/presentation/PresentationOverlay.tsx` 当前签名 (verified in spec §7.3 上下文, 但需再次对齐现状: `messages`, `filterLevel`, `fontSize`, `toolbarVisible`, `onExit`, `onFilterChange`, `onFontSizeChange`). 若名字微调, 同步改 PublicPresentationPage.

### N-3: 已登录用户"分享"任何 session (MVP)

Spec §5.5 明确 MVP 无 owner 判定. 路由代码里 **不加** 403 分支; API 契约保留 403 是纯前向兼容占位. 后续引入 per-user session 归属时再改.

### N-4: Live-follow 增强路径

Spec §7.4 明确 MVP 不做自动轮询. Public page 首次加载后, 访问者刷新即触发重新拉取. 后续 SSE / WS 增强单独立项, 本 plan **不实现**.

### N-5: `AuthProvider` 与公开路由

`/present/:token` 必须绕过 AuthGuard. 若 `src/App.tsx` 主布局把 AuthProvider 包在 `<Routes>` 外, 公开路由会拿到未初始化的 auth context — 无害 (公开页不读 auth). 但如果 AuthGuard 是路由 wrapper (`<AuthGuard><Route>...</Route></AuthGuard>`), 需把 `/present/:token` 抬到 wrapper 外. 落地时按现况决定; 若发现问题, 加一条对应的 spec §7.6 修订.

---

## Verification Checklist

- [ ] Migration `20260910T000010_create_session_shares.sql` 幂等运行.
- [ ] `session_shares` UNIQUE(app_session_id) 约束验证通过.
- [ ] `authenticateShareToken` middleware 5 反 + 1 正测试全绿.
- [ ] State-machine SM-1..SM-6 全绿.
- [ ] 4 endpoint curl 冒烟返 200/410/404 符合 spec §5.
- [ ] `usePublicShareData` hook 3 分支测试通过.
- [ ] `PublicPresentationPage` 三态渲染测试通过.
- [ ] `ShareDialog` 三态渲染 + 复制 + rotated 提示测试通过.
- [ ] 无痕浏览器手工 happy path 通过 (nl-tests).
- [ ] `npm run check` typecheck + lint + format pass.
- [ ] Token 熵测试 + 10k 唯一性测试通过.
- [ ] Spec §11.1 log 事件在 dev server 日志中可见 (grep `share_created` `share_revoked` 等).
- [ ] Log 中 token 出现均为 masked (前 8 + 后 4).

---

## Post-ship Enhancements (Out of scope for this plan)

- **访问审计** (spec §11.2): 新增 `session_share_accesses` 表 + GET API.
- **Live-follow 自动刷新** (spec §7.4): SSE / WebSocket 推送新消息.
- **Per-user session 归属** (spec §5.5): 引入 `app_sessions.user_id`, 路由加 403 分支.
- **自定义 TTL / 密码保护** (brainstorm Q6): 若上线公网 SaaS 再考虑.
- **访问速率限制** (spec §10.4): 部署层 nginx / 反向代理.

---

## Heal-1 (2026-09-11) — 公开视图内容契约补齐

P3 收官时 `PublicPresentationPage` 只渲染 `SessionMetadataView` (元数据回执), 与 spec §2.1#2 (匿名访问者读 **完整** 消息) 出现漂移. 独立 PGE cycle `session-share-heal-1` 通过 FL `fl-7e69a9e49057` 闭环, 分 5 步 TDD 落地:

| # | Item | Commit | 输出 |
|---|---|---|---|
| H-1a | 后端 RED (regression test 断言 `messages` 数组) | 前置 commit | `server/__tests__/regressions/session-share-public-messages.test.ts` |
| H-1b | 后端 GREEN (`public-share.ts` 加 `loadPublicMessages`) | f43dd34e | provider JSONL 首选, `message_index` 兜底, 上限 500 |
| H-2a | Hook RED (extend `PublicShareData` + assert normalized shape) | 651a277e | `messages: AppChatMessage[]` 字段 + 归一化测试 |
| H-2b | Page GREEN (mount `<PresentationOverlay>`) | 0424b2de | `useState` filter/font, `onExit→navigate('/')`, 移除 `SessionMetadataView` |
| H-3 | nl-test upgrade | cb40ae8e | Phase 2 断言由 metadata testid 改为 overlay + 实际 message 文本 |
| H-4 | Docs sync (this section + spec §14) | 本 commit | spec route rename `/present/` → `/share/`, 追加 §14 Amendments |
| H-5 | 验证 (npm run check + vitest) | 待落 | 11/11 hook+page 测试绿, backend regression 覆盖 |

### 契约变更总览

- **API**: `GET /api/public/share/:token/session` 响应体新增 `messages: PublicShareMessage[]` (对应 `{ id?, message: { role, content }, timestamp?, session_id? }` 结构 — 与 authenticated `/api/projects/:name/sessions/:id/messages` 同源).
- **Hook**: `usePublicShareData` 内 200 分支跑 `convertSessionMessages(...) as unknown as AppChatMessage[]`, 与主人侧 chat interface `ChatInterface.tsx:2838` 同管线.
- **Page**: 成功分支挂 `<PresentationOverlay>` (`fixed inset-0 z-[9999]`), 保留 `<PublicShareHeader>` 于 DOM (被 overlay 视觉遮挡, 但 read-only badge + shared-by attribution meta 仍可 test-find).
- **前端路由**: 前置 P3 已落地 `/share/:token` (spec 原稿写 `/present/:token`, spec §14.1 已同步).

### 未变更 / 未回归

- 主人侧 UI (ShareDialog, FAB) 未触碰.
- 中间件 `authenticateShareToken` 未触碰 (spec §6 契约保持).
- `session_shares` 表 schema + 状态机未触碰 (spec §4 / §12).
- `presentationOverlay` 组件本身未修改, 仅被消费.
