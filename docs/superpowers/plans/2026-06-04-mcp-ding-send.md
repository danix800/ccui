# MCP `ding_send` Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose a new MCP tool `ding_send(title, text)` that lets agents post markdown messages to the configured DingTalk group via the existing outbound Stream channel.

**Architecture:** Thin pass-through. New backend route `POST /api/internal/notifications/dingtalk/send` validates input and delegates to the existing `sendDingTalkStreamMarkdown()` helper. New MCP module `notification_tools.py` registers a single async tool that POSTs to that route. No interactivity, no inbound, no webhook, no ntfy, no session injection, no rate limiting.

**Tech Stack:** TypeScript (Express router factory + Jest/supertest), Python (httpx + FastMCP facade pattern).

---

## File Structure

**Backend (TypeScript):**

- Create: `server/routes/internal/notifications.ts` — Express router factory `createNotificationsRouter(deps)` exporting one POST endpoint.
- Modify: `server/routes/internal/index.ts` — import + mount the new router.
- Create: `server/__tests__/routes/internal/notifications.test.ts` — Jest unit tests with `unstable_mockModule` for `@server/notifications`, mounting the router on a small in-process Express app driven via supertest.

**MCP server (Python):**

- Create: `mcp-server/notification_tools.py` — facade-pattern module exporting `get_tools(url, headers_fn, log_fn) -> {"ding_send": async_fn}`.
- Modify: `mcp-server/server.py` — load the module into `_ACTIONS` and register the `("notification_tools", "Notifications")` group.

---

## Hard Constraints (do NOT cross)

- ❌ No inbound message handling.
- ❌ No interactive cards.
- ❌ No webhook channel (Stream only).
- ❌ No ntfy channel.
- ❌ No automatic session-id / title prefix injection — pass user-supplied `title`/`text` through verbatim.
- ❌ No rate limiting.
- ❌ Do NOT start or stop the dev server.
- ❌ Do NOT push branches or merge to main.

---

## Task 1: Backend route — write the failing test first

**Files:**

- Create: `server/__tests__/routes/internal/notifications.test.ts`

- [ ] **Step 1: Write the failing test file**

```typescript
/**
 * Unit tests for the notifications internal route (POST /api/internal/notifications/dingtalk/send).
 * Mocks @server/notifications so we never touch the real DingTalk OpenAPI.
 * Mounts the router on a tiny in-process Express app and drives it with supertest.
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import express from 'express';
import request from 'supertest';

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockSendDingTalkStreamMarkdown =
  jest.fn<(title: string, text: string) => Promise<{ success: boolean; error?: string }>>();

jest.unstable_mockModule('@server/notifications', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// ── Dynamic import after mocking ─────────────────────────────────────────────

const { default: createNotificationsRouter } =
  await import('@server/routes/internal/notifications');

// ── App builder ──────────────────────────────────────────────────────────────

function buildApp() {
  const app = express();
  app.use(express.json());
  // localhostOnly is injected; in this unit test we just pass through.
  const localhostOnly: express.RequestHandler = (_req, _res, next) => next();
  app.use('/api/internal', createNotificationsRouter({ localhostOnly }));
  return app;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('POST /api/internal/notifications/dingtalk/send', () => {
  beforeEach(() => {
    mockSendDingTalkStreamMarkdown.mockReset();
  });

  it('returns 200 + {success: true} when stream send succeeds', async () => {
    mockSendDingTalkStreamMarkdown.mockResolvedValueOnce({ success: true });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello', text: '### Body' })
      .expect(200);

    expect(res.body).toEqual({ success: true });
    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledWith('Hello', '### Body');
  });

  it('returns 200 + {success: false, error} when stream send fails (not 4xx)', async () => {
    mockSendDingTalkStreamMarkdown.mockResolvedValueOnce({
      success: false,
      error: 'Stream not configured or no conversationId',
    });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello', text: 'body' })
      .expect(200);

    expect(res.body).toEqual({
      success: false,
      error: 'Stream not configured or no conversationId',
    });
  });

  it('returns 400 when title is missing', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ text: 'body' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('returns 400 when text is missing', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('returns 400 when title is an empty string', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: '', text: 'body' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- server/__tests__/routes/internal/notifications.test.ts`

Expected: FAIL — module `@server/routes/internal/notifications` not found.

---

## Task 2: Implement the route

**Files:**

- Create: `server/routes/internal/notifications.ts`

- [ ] **Step 1: Write the route**

```typescript
import express from 'express';

import { sendDingTalkStreamMarkdown } from '@server/notifications';
import { createLogger } from '@server/utils/logger';

import type { Router } from 'express';

const log = createLogger(import.meta.url);

interface NotificationsDependencies {
  localhostOnly: express.RequestHandler;
}

export default function createNotificationsRouter(deps: NotificationsDependencies): Router {
  const router = express.Router();

  router.post(
    '/notifications/dingtalk/send',
    deps.localhostOnly,
    async (req, res): Promise<void> => {
      const body = (req.body ?? {}) as { title?: unknown; text?: unknown };
      const { title, text } = body;

      if (
        typeof title !== 'string' ||
        title.length === 0 ||
        typeof text !== 'string' ||
        text.length === 0
      ) {
        log.debug('ding_send rejected: missing title or text', {
          hasTitle: typeof title === 'string' && title.length > 0,
          hasText: typeof text === 'string' && text.length > 0,
        });
        res.status(400).json({ error: 'title and text are required' });
        return;
      }

      log.info('ding_send invoked', { titleLen: title.length, textLen: text.length });
      const result = await sendDingTalkStreamMarkdown(title, text);

      // Failure mode (Stream not configured, DingTalk OpenAPI error, etc.) is reported
      // to the agent as a 200 with {success: false, error}, NOT as a 4xx/5xx — the HTTP
      // call itself succeeded; only the downstream send failed.
      if (result.success) {
        res.status(200).json({ success: true });
      } else {
        log.warn('ding_send downstream failure', { error: result.error });
        res.status(200).json({ success: false, error: result.error });
      }
    }
  );

  return router;
}
```

- [ ] **Step 2: Run the test to verify it passes**

Run: `npm test -- server/__tests__/routes/internal/notifications.test.ts`

Expected: PASS — all 5 tests green.

---

## Task 3: Wire the router into the internal API

**Files:**

- Modify: `server/routes/internal/index.ts`

- [ ] **Step 1: Add the import**

Add this line in alphabetical order, between `createNotebooksRouter` and `createOrchestrationRouter`:

```typescript
import createNotificationsRouter from '@server/routes/internal/notifications';
```

- [ ] **Step 2: Construct the router instance**

Inside `createInternalApiRouter`, immediately after the existing `notebooksRouter` line, add:

```typescript
const notificationsRouter = createNotificationsRouter(authDeps);
```

- [ ] **Step 3: Mount the router**

In the `router.use('/', ...)` block, immediately after `router.use('/', notebooksRouter);`, add:

```typescript
router.use('/', notificationsRouter);
```

- [ ] **Step 4: Run typecheck + lint**

Run: `npm run check`

Expected: PASS — no TS/ESLint errors.

- [ ] **Step 5: Re-run the route test**

Run: `npm test -- server/__tests__/routes/internal/notifications.test.ts`

Expected: PASS (still green).

- [ ] **Step 6: Do NOT commit yet**

Defer commit to Task 6 — the spec calls for a single feat commit covering the full backend + MCP change.

---

## Task 4: MCP tool module

**Files:**

- Create: `mcp-server/notification_tools.py`

- [ ] **Step 1: Write the module**

```python
"""
Notification MCP Tools

Outbound-only notification helpers. Currently exposes ding_send for posting
markdown messages to the configured DingTalk group via the existing Stream
channel on the CCUI backend.

NOTE: This module is imported by server.py at module-level. To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file. Instead we accept the shared objects via ``get_tools()``.
"""

import json
import httpx


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def send_dingtalk_msg(title: str, text: str) -> str:
        """
        Send a markdown message to the configured DingTalk group via Stream channel.

        Prerequisites:
        - User must enable DingTalk Stream in CCUI Settings (AppKey + AppSecret).
        - User must @mention the bot in the target group at least once so CCUI captures the conversationId.

        Args:
            title: Short title (used as DingTalk message preview/notification text).
            text: Markdown body (### headings, **bold**, lists, etc.).

        Returns JSON string: {"success": true} or {"success": false, "error": "..."}.
        """
        endpoint = f"{url}/api/internal/notifications/dingtalk/send"
        log_fn(f"ding_send: POST {endpoint} title={title!r} text[:100]={text[:100]!r}")
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    endpoint,
                    headers=headers_fn(),
                    json={"title": title, "text": text},
                    timeout=20.0,
                )
            # Pass the backend payload through verbatim when it is JSON; otherwise
            # surface the HTTP status + body as an error.
            try:
                payload = resp.json()
            except ValueError:
                log_fn(f"  non-JSON backend response: {resp.status_code} {resp.text[:200]}")
                return json.dumps({
                    "success": False,
                    "error": f"HTTP {resp.status_code}: {resp.text[:200]}",
                })
            log_fn(f"  backend response: status={resp.status_code} body={json.dumps(payload, ensure_ascii=False)[:200]}")
            return json.dumps(payload, ensure_ascii=False)
        except Exception as e:
            log_fn(f"  ERROR: {type(e).__name__}: {e}")
            return json.dumps({"success": False, "error": f"{type(e).__name__}: {e}"})

    return {"ding_send": send_dingtalk_msg}


# ---------------------------------------------------------------------------
# register() — backward compat (matches the pattern used by media.py et al.)
# ---------------------------------------------------------------------------

def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("notification_tools.py registering notification tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("notification_tools.py done — 1 notification tool registered")
```

---

## Task 5: Register the MCP module in the facade

**Files:**

- Modify: `mcp-server/server.py`

- [ ] **Step 1: Add the loader block**

In `server.py`, find the existing `media` loader block (around line 143):

```python
try:
    import media  # noqa: E402
    _ACTIONS.update(media.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +media: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load media: {_e}")
```

Immediately AFTER that block (and before the `markdown_tools` block), insert:

```python
try:
    import notification_tools  # noqa: E402
    _ACTIONS.update(notification_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +notification_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load notification_tools: {_e}")
```

- [ ] **Step 2: Add the group mapping**

In `server.py`, find `_MODULE_GROUPS` (around line 283). Currently:

```python
_MODULE_GROUPS: list[tuple[str, str]] = [
    ("session_tools", "Sessions"),
    ("knowledge_tools", "Knowledge"),
    ("archaeology_tools", "Archaeology"),
    ("code_intelligence_tools", "Code Intelligence"),
    ("markdown_tools", "Code Intelligence"),
    ("harness_tools", "Harness"),
    ("notebook", "Notebooks"),
    ("media", "Media"),
    ("scheduler_tools", "Scheduler"),
]
```

Insert `("notification_tools", "Notifications")` directly after the `("media", "Media")` entry:

```python
_MODULE_GROUPS: list[tuple[str, str]] = [
    ("session_tools", "Sessions"),
    ("knowledge_tools", "Knowledge"),
    ("archaeology_tools", "Archaeology"),
    ("code_intelligence_tools", "Code Intelligence"),
    ("markdown_tools", "Code Intelligence"),
    ("harness_tools", "Harness"),
    ("notebook", "Notebooks"),
    ("media", "Media"),
    ("notification_tools", "Notifications"),
    ("scheduler_tools", "Scheduler"),
]
```

- [ ] **Step 3: Sanity-check Python syntax**

Run: `cd mcp-server && python -c "import ast; ast.parse(open('server.py').read()); ast.parse(open('notification_tools.py').read()); print('syntax OK')"`

Expected: `syntax OK`

- [ ] **Step 4: Sync uv lock (should be a no-op — httpx is already a dep)**

Run: `cd mcp-server && uv sync`

Expected: no changes to `uv.lock`. If anything changes, investigate before continuing.

- [ ] **Step 5: Do NOT commit yet**

Final commit happens at the end of Task 6 (single feat commit covers everything).

---

## Task 6: Full verification pass + final commit

- [ ] **Step 1: Run the full quality gate**

Run: `npm run check`

Expected: PASS — typecheck + lint + format all green.

- [ ] **Step 2: Run the new unit test**

Run: `npm test -- server/__tests__/routes/internal/notifications.test.ts`

Expected: PASS — 5/5 green.

- [ ] **Step 3: Confirm `uv.lock` is unchanged**

Run: `git status mcp-server/uv.lock`

Expected: no modification (clean). If modified, revert: dependency surface didn't change.

- [ ] **Step 4: Verify diff scope (pre-commit)**

Run: `git status --short` (plus `git diff --stat` for uncommitted changes)

Expected: only these files changed (untracked or modified) — nothing else:

- `docs/superpowers/plans/2026-06-04-mcp-ding-send.md` (this plan, untracked)
- `server/routes/internal/notifications.ts` (untracked)
- `server/routes/internal/index.ts` (modified)
- `server/__tests__/routes/internal/notifications.test.ts` (untracked)
- `mcp-server/notification_tools.py` (untracked)
- `mcp-server/server.py` (modified)

Any other entry is leakage — investigate before committing.

- [ ] **Step 5: Single feat commit**

```bash
git add docs/superpowers/plans/2026-06-04-mcp-ding-send.md \
        server/routes/internal/notifications.ts \
        server/routes/internal/index.ts \
        server/__tests__/routes/internal/notifications.test.ts \
        mcp-server/notification_tools.py \
        mcp-server/server.py
git commit -m "feat(notifications): add ding_send MCP tool for outbound DingTalk markdown"
```

Expected: pre-commit hook passes (Husky + lint-staged).

- [ ] **Step 6: Verify the commit**

Run: `git log --oneline main..HEAD` and `git diff --stat main..HEAD`

Expected: one new `feat(notifications):` commit on top of main, touching exactly the six files above.

- [ ] **Step 7: DO NOT push, DO NOT merge, DO NOT restart dev server**

The parent session runs on the live dev server; restarting kills it. Functional smoke (an actual DingTalk send) is reserved for the parent session. This plan ends here.

---

## Acceptance Summary

A worker that completes every checkbox above has shipped:

1. A new internal POST endpoint that validates input, calls `sendDingTalkStreamMarkdown`, and returns 200 with `{success}` (true or false) — never 5xx on a downstream failure, only 400 for invalid input.
2. A new MCP tool `ding_send(title, text)` that returns the backend payload verbatim as a JSON string.
3. Unit tests covering: happy path, downstream failure surfaced as 200, missing title, missing text, empty title.
4. One clean feat commit, untouched `uv.lock`, unchanged dev server.
