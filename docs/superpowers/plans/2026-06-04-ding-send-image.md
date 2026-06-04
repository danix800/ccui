# `ding_send` Image Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing `ding_send` MCP tool with an optional `image_path` parameter that uploads a local image to DingTalk and posts it as a `sampleImageMsg` to the configured group via Stream channel.

**Architecture:** Add `sendDingTalkStreamImage(imagePath)` helper in `stream-card-sender.ts` that (1) checks size ≤ 10 MB, (2) uploads via legacy `oapi.dingtalk.com/media/upload` multipart endpoint reusing the existing v1.0 access token, (3) posts `msgKey=sampleImageMsg` with `msgParam={"photoURL":<mediaId>}` to the same `robot/groupMessages/send` endpoint already used by markdown. Route dispatches on presence of `image_path`: if set → image branch (title/text ignored); else → existing markdown branch. MCP tool passes a new optional `image_path` through verbatim.

**Tech Stack:** TypeScript (Node 24 native `fetch`/`FormData`/`Blob`, `node:fs/promises`), Python (existing httpx-based MCP facade), Jest + supertest for route tests.

---

## Hard Constraints (do NOT cross)

- ❌ No voice / video / file upload — image only (YAGNI).
- ❌ No path safety whitelist — agent is trusted to pass legitimate paths.
- ❌ No MIME sniffing — trust DingTalk's `type=image` validation.
- ❌ No mediaId caching — every send re-uploads (KISS; mediaId is reusable per DingTalk docs but caching adds state).
- ❌ Do NOT restart the dev server during this work — parent session depends on it.
- ❌ Do NOT push branches.
- ❌ When `image_path` is set, `title` and `text` are IGNORED (do NOT try to send markdown + image in one call — Stream robot's `robot/groupMessages/send` only accepts one `msgKey` per request).

---

## File Structure

**Backend (TypeScript):**

- Modify: `server/notifications/stream-card-sender.ts` — add `sendDingTalkStreamImage(imagePath)` next to `sendDingTalkStreamMarkdown`; export it.
- Modify: `server/notifications/index.ts` — re-export `sendDingTalkStreamImage` alongside `sendDingTalkStreamMarkdown`.
- Modify: `server/routes/internal/notifications.ts` — dispatch on `image_path`; new branch calls the image helper.
- Modify: `server/__tests__/routes/internal/notifications.test.ts` — add 3 new test cases for the image branch + update existing mocks.

**MCP server (Python):**

- Modify: `mcp-server/notification_tools.py` — add `image_path: str = ""` parameter, include in JSON body when non-empty, expand docstring.

No new files. No changes to `mcp-server/server.py` (the registered tool is already wired through `_ACTIONS`).

---

## Task 1: Update route tests for the image branch (TDD red)

**Files:**

- Modify: `server/__tests__/routes/internal/notifications.test.ts`

- [ ] **Step 1: Add the image-branch mock and tests**

Open `server/__tests__/routes/internal/notifications.test.ts`. Find the mock block:

```typescript
const mockSendDingTalkStreamMarkdown =
  jest.fn<(title: string, text: string) => Promise<{ success: boolean; error?: string }>>();

jest.unstable_mockModule('@server/notifications', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
}));
```

Replace it with:

```typescript
const mockSendDingTalkStreamMarkdown =
  jest.fn<(title: string, text: string) => Promise<{ success: boolean; error?: string }>>();
const mockSendDingTalkStreamImage =
  jest.fn<(imagePath: string) => Promise<{ success: boolean; error?: string }>>();

jest.unstable_mockModule('@server/notifications', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
  sendDingTalkStreamImage: mockSendDingTalkStreamImage,
}));
```

In the `beforeEach` block, add the image mock reset:

```typescript
beforeEach(() => {
  mockSendDingTalkStreamMarkdown.mockReset();
  mockSendDingTalkStreamImage.mockReset();
});
```

At the end of the `describe('POST /api/internal/notifications/dingtalk/send', ...)` block (just before the closing `});`), add these 4 new tests:

```typescript
it('routes to image branch when image_path is provided (text ignored)', async () => {
  mockSendDingTalkStreamImage.mockResolvedValueOnce({ success: true });

  const res = await request(buildApp())
    .post('/api/internal/notifications/dingtalk/send')
    .send({ title: 'Hello', text: 'will be ignored', image_path: '/tmp/screenshot.png' })
    .expect(200);

  expect(res.body).toEqual({ success: true });
  expect(mockSendDingTalkStreamImage).toHaveBeenCalledWith('/tmp/screenshot.png');
  expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
});

it('image branch accepts request without title/text', async () => {
  mockSendDingTalkStreamImage.mockResolvedValueOnce({ success: true });

  const res = await request(buildApp())
    .post('/api/internal/notifications/dingtalk/send')
    .send({ image_path: '/tmp/screenshot.png' })
    .expect(200);

  expect(res.body).toEqual({ success: true });
  expect(mockSendDingTalkStreamImage).toHaveBeenCalledWith('/tmp/screenshot.png');
});

it('returns 200 + {success:false,error} when image upload fails downstream', async () => {
  mockSendDingTalkStreamImage.mockResolvedValueOnce({
    success: false,
    error: 'Image too large: 12345678 bytes (max 10485760)',
  });

  const res = await request(buildApp())
    .post('/api/internal/notifications/dingtalk/send')
    .send({ image_path: '/tmp/huge.png' })
    .expect(200);

  expect(res.body).toEqual({
    success: false,
    error: 'Image too large: 12345678 bytes (max 10485760)',
  });
});

it('returns 400 when image_path is an empty string AND title/text are missing', async () => {
  const res = await request(buildApp())
    .post('/api/internal/notifications/dingtalk/send')
    .send({ image_path: '' })
    .expect(400);

  expect(res.body).toEqual({ error: 'title and text are required' });
  expect(mockSendDingTalkStreamImage).not.toHaveBeenCalled();
  expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run the tests to verify the 4 new ones fail**

Run: `npm run test:backend -- server/__tests__/routes/internal/notifications.test.ts`

Expected: 5 PASS (existing markdown tests still green), 4 FAIL (new image tests — the route doesn't know about `image_path` yet). The exact failures will vary; common ones: `mockSendDingTalkStreamImage` not called (route ignored the field) or the response body is `{error:'title and text are required'}` instead of `{success:true}`.

If existing markdown tests fail instead, the mock module rewrite broke them — fix that before continuing.

- [ ] **Step 3: Do NOT commit yet**

Commit happens at end of Task 6.

---

## Task 2: Implement `sendDingTalkStreamImage` helper

**Files:**

- Modify: `server/notifications/stream-card-sender.ts`

- [ ] **Step 1: Add `fs` and `path` imports**

At the top of `server/notifications/stream-card-sender.ts`, find the existing `import crypto from 'crypto';` line. Add immediately below it:

```typescript
import { promises as fs } from 'node:fs';
import path from 'node:path';
```

- [ ] **Step 2: Add the helper at the end of the file (before the `export {` block)**

In `server/notifications/stream-card-sender.ts`, locate the existing closing brace of `sendDingTalkStreamMarkdown` (around line 430). Immediately AFTER that function and BEFORE the `export {` statement, insert:

```typescript
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Send an image message via DingTalk OpenAPI (Stream robot).
 *
 * Pipeline: validate file → upload via oapi.dingtalk.com/media/upload (multipart) →
 * receive media_id → post msgKey=sampleImageMsg with msgParam={photoURL: mediaId}.
 *
 * Note: oapi.dingtalk.com is the legacy domain but accepts the same v1.0 access token
 * that getAccessToken() returns (DingTalk's new and old tokens are interchangeable).
 */
async function sendDingTalkStreamImage(
  imagePath: string
): Promise<{ success: boolean; error?: string }> {
  const streamConfig = getStreamConfig();
  const conversationId = getGroupConversationId();
  if (!streamConfig || !conversationId) {
    const reason = !streamConfig ? 'Stream not configured' : 'no conversationId';
    log.debug('sendDingTalkStreamImage skipped', { reason });
    return { success: false, error: 'Stream not configured or no conversationId' };
  }

  // File existence + size check
  let stat;
  try {
    stat = await fs.stat(imagePath);
  } catch {
    return { success: false, error: `Image not found: ${imagePath}` };
  }
  if (!stat.isFile()) {
    return { success: false, error: `Not a file: ${imagePath}` };
  }
  if (stat.size > MAX_IMAGE_BYTES) {
    return {
      success: false,
      error: `Image too large: ${stat.size} bytes (max ${MAX_IMAGE_BYTES})`,
    };
  }
  if (stat.size === 0) {
    return { success: false, error: 'Image is empty' };
  }

  const accessToken = await getAccessToken();
  if (!accessToken) {
    return { success: false, error: 'Failed to get DingTalk access token' };
  }

  // Step 1: Upload to legacy media endpoint to obtain mediaId
  let mediaId: string;
  try {
    const buffer = await fs.readFile(imagePath);
    const form = new FormData();
    form.append('media', new Blob([buffer]), path.basename(imagePath));
    const uploadUrl = `https://oapi.dingtalk.com/media/upload?access_token=${encodeURIComponent(
      accessToken
    )}&type=image`;
    log.info('sendDingTalkStreamImage uploading', {
      sizeBytes: stat.size,
      basename: path.basename(imagePath),
    });
    const uploadResp = await fetch(uploadUrl, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!uploadResp.ok) {
      const detail = await uploadResp.text().catch(() => '');
      return {
        success: false,
        error: `Upload HTTP ${uploadResp.status}: ${detail.slice(0, 200)}`,
      };
    }
    const uploadJson = (await uploadResp.json()) as {
      errcode?: number;
      errmsg?: string;
      media_id?: string;
    };
    if (typeof uploadJson.errcode === 'number' && uploadJson.errcode !== 0) {
      return {
        success: false,
        error: `Upload error ${uploadJson.errcode}: ${uploadJson.errmsg}`,
      };
    }
    if (!uploadJson.media_id) {
      return { success: false, error: 'Upload response missing media_id' };
    }
    mediaId = uploadJson.media_id;
    log.info('sendDingTalkStreamImage uploaded', { mediaIdPrefix: mediaId.slice(0, 16) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'upload failed';
    log.warn('sendDingTalkStreamImage upload exception', { error: msg });
    return { success: false, error: msg };
  }

  // Step 2: Send the image message
  try {
    const response = await fetch('https://api.dingtalk.com/v1.0/robot/groupMessages/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': accessToken,
      },
      body: JSON.stringify({
        robotCode: streamConfig.appKey,
        openConversationId: conversationId,
        msgKey: 'sampleImageMsg',
        msgParam: JSON.stringify({ photoURL: mediaId }),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as {
      processQueryKey?: string;
      code?: string;
      message?: string;
    };
    if (json.code) {
      return { success: false, error: `DingTalk error ${json.code}: ${json.message}` };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    log.warn('sendDingTalkStreamImage send exception', { error: msg });
    return { success: false, error: msg };
  }
}
```

- [ ] **Step 3: Add the new function to the file's `export` block**

Find the `export {` block at the bottom of `server/notifications/stream-card-sender.ts`:

```typescript
export {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
  getPendingCardRequest,
  removePendingCardRequest,
};
```

Add `sendDingTalkStreamImage` between markdown and getPending:

```typescript
export {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
  sendDingTalkStreamImage,
  getPendingCardRequest,
  removePendingCardRequest,
};
```

- [ ] **Step 4: Re-export from the package index**

In `server/notifications/index.ts`, find:

```typescript
export {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
} from '@server/notifications/stream-card-sender';
```

Replace with:

```typescript
export {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
  sendDingTalkStreamImage,
} from '@server/notifications/stream-card-sender';
```

- [ ] **Step 5: Typecheck to catch any silly errors**

Run: `npm run check`

Expected: PASS — no TS/ESLint errors. If a lint rule trips on `node:fs` import order, fix the order before continuing (project uses standard import sort).

---

## Task 3: Update the route to dispatch on `image_path`

**Files:**

- Modify: `server/routes/internal/notifications.ts`

- [ ] **Step 1: Update the imports**

In `server/routes/internal/notifications.ts`, find:

```typescript
import { sendDingTalkStreamMarkdown } from '@server/notifications';
```

Replace with:

```typescript
import { sendDingTalkStreamImage, sendDingTalkStreamMarkdown } from '@server/notifications';
```

- [ ] **Step 2: Rewrite the route body to dispatch on `image_path`**

Find the entire `router.post('/notifications/dingtalk/send', ..., async (req, res) => { ... });` block. Replace its body (everything inside the async handler) with:

```typescript
const body = (req.body ?? {}) as {
  title?: unknown;
  text?: unknown;
  image_path?: unknown;
};
const { title, text, image_path } = body;

// Image branch: image_path is a non-empty string. Title/text are ignored.
if (typeof image_path === 'string' && image_path.length > 0) {
  log.info('ding_send invoked (image)', { imagePath: image_path });
  const result = await sendDingTalkStreamImage(image_path);
  if (result.success) {
    res.status(200).json({ success: true });
  } else {
    log.warn('ding_send image downstream failure', { error: result.error });
    res.status(200).json({ success: false, error: result.error });
  }
  return;
}

// Markdown branch (existing behavior): both title and text required.
if (
  typeof title !== 'string' ||
  title.length === 0 ||
  typeof text !== 'string' ||
  text.length === 0
) {
  log.debug('ding_send rejected: missing title or text', {
    hasTitle: typeof title === 'string' && title.length > 0,
    hasText: typeof text === 'string' && text.length > 0,
    hasImagePath: typeof image_path === 'string' && image_path.length > 0,
  });
  res.status(400).json({ error: 'title and text are required' });
  return;
}

log.info('ding_send invoked (markdown)', { titleLen: title.length, textLen: text.length });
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
```

- [ ] **Step 3: Run all 9 route tests**

Run: `npm run test:backend -- server/__tests__/routes/internal/notifications.test.ts`

Expected: 9/9 PASS (5 original markdown + 4 new image).

If any fail, do NOT skip them. Read the test output, fix the route or the test (whichever is wrong), and re-run.

- [ ] **Step 4: Run the full quality gate**

Run: `npm run check`

Expected: PASS — typecheck + lint + format all green.

---

## Task 4: Add `image_path` to the MCP tool

**Files:**

- Modify: `mcp-server/notification_tools.py`

- [ ] **Step 1: Update the tool signature and docstring**

In `mcp-server/notification_tools.py`, find the inner `async def send_dingtalk_msg(...)` function. Replace the entire function body (everything from `async def send_dingtalk_msg` down to its `return` statement) with:

```python
    async def send_dingtalk_msg(title: str = "", text: str = "", image_path: str = "") -> str:
        """
        Send a markdown OR image message to the configured DingTalk group via Stream channel.

        Two modes (mutually exclusive):
        - Markdown: pass title + text (both required). text supports DingTalk markdown
          (### headings, **bold**, lists, ![](url) with PUBLIC https URLs).
        - Image: pass image_path (absolute path to a local image file ≤ 10 MB).
          jpg/png/gif/webp are supported. When image_path is set, title/text are IGNORED
          because DingTalk's Stream robot only accepts one msgKey per call.

        Prerequisites:
        - User must enable DingTalk Stream in CCUI Settings (AppKey + AppSecret).
        - User must @mention the bot in the target group once so CCUI captures the conversationId.

        Args:
            title: Short title for markdown mode (required when image_path is empty).
            text: Markdown body for markdown mode (required when image_path is empty).
            image_path: Absolute path to a local image file (≤ 10 MB). When non-empty,
                this is uploaded to DingTalk and posted as an image; title/text ignored.

        Returns JSON string: {"success": true} or {"success": false, "error": "..."}.
        """
        endpoint = f"{url}/api/internal/notifications/dingtalk/send"
        payload: dict = {"title": title, "text": text}
        if image_path:
            payload["image_path"] = image_path
            log_fn(f"ding_send: POST {endpoint} image_path={image_path!r}")
        else:
            log_fn(f"ding_send: POST {endpoint} title={title!r} text[:100]={text[:100]!r}")
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    endpoint,
                    headers=headers_fn(),
                    json=payload,
                    timeout=60.0,
                )
            # Pass the backend payload through verbatim when it is JSON; otherwise
            # surface the HTTP status + body as an error.
            try:
                payload_out = resp.json()
            except ValueError:
                log_fn(f"  non-JSON backend response: {resp.status_code} {resp.text[:200]}")
                return json.dumps({
                    "success": False,
                    "error": f"HTTP {resp.status_code}: {resp.text[:200]}",
                })
            log_fn(
                f"  backend response: status={resp.status_code} "
                f"body={json.dumps(payload_out, ensure_ascii=False)[:200]}"
            )
            return json.dumps(payload_out, ensure_ascii=False)
        except Exception as e:
            log_fn(f"  ERROR: {type(e).__name__}: {e}")
            return json.dumps({"success": False, "error": f"{type(e).__name__}: {e}"})
```

Note three changes vs the original:

1. New `image_path: str = ""` parameter.
2. Conditional payload: only include `image_path` when non-empty.
3. Timeout raised from `20.0` to `60.0` seconds (upload + send is slower than markdown-only).

- [ ] **Step 2: Sanity-check Python syntax**

Run: `cd mcp-server && python -c "import ast; ast.parse(open('notification_tools.py').read()); print('syntax OK')"`

Expected: `syntax OK`.

- [ ] **Step 3: `uv sync` (must be a no-op)**

Run: `cd mcp-server && uv sync`

Expected: no changes to `uv.lock` — we added zero new dependencies. If anything changed, investigate before continuing.

---

## Task 5: Full verification pass + commit

- [ ] **Step 1: Run the full quality gate**

Run: `npm run check`

Expected: PASS — typecheck + lint + format all green.

- [ ] **Step 2: Run the route tests**

Run: `npm run test:backend -- server/__tests__/routes/internal/notifications.test.ts`

Expected: 9/9 PASS.

- [ ] **Step 3: Confirm uv.lock unchanged**

Run: `git status mcp-server/uv.lock`

Expected: clean. If modified, revert — no Python deps were added.

- [ ] **Step 4: Verify diff scope (pre-commit)**

Run: `git status --short` and `git diff --stat`

Expected exactly these changes — anything else is leakage, investigate before committing:

- `docs/superpowers/plans/2026-06-04-ding-send-image.md` (untracked — this plan)
- `server/notifications/stream-card-sender.ts` (modified)
- `server/notifications/index.ts` (modified)
- `server/routes/internal/notifications.ts` (modified)
- `server/__tests__/routes/internal/notifications.test.ts` (modified)
- `mcp-server/notification_tools.py` (modified)

- [ ] **Step 5: Single feat commit**

```bash
git add docs/superpowers/plans/2026-06-04-ding-send-image.md \
        server/notifications/stream-card-sender.ts \
        server/notifications/index.ts \
        server/routes/internal/notifications.ts \
        server/__tests__/routes/internal/notifications.test.ts \
        mcp-server/notification_tools.py
git commit -m "feat(notifications): add image_path support to ding_send MCP tool"
```

Expected: pre-commit hook passes (Husky + lint-staged).

- [ ] **Step 6: Verify the commit**

Run: `git log --oneline main..HEAD` and `git diff --stat main..HEAD`

Expected: one new `feat(notifications):` commit on top of main, touching exactly the six files above.

- [ ] **Step 7: DO NOT push, DO NOT merge, DO NOT restart dev server**

The parent session runs on the live dev server; restarting kills it. Functional smoke (an actual DingTalk image send) is reserved for the parent session. This plan ends here.

---

## Acceptance Summary

A worker that completes every checkbox above has shipped:

1. A new backend helper `sendDingTalkStreamImage(imagePath)` that uploads a local image to DingTalk and posts it as `sampleImageMsg` to the configured group, with 10 MB size guard.
2. The `/api/internal/notifications/dingtalk/send` route dispatches on `image_path`: when present and non-empty, calls the new helper; otherwise existing markdown behavior is preserved.
3. The MCP `ding_send` tool accepts an optional `image_path: str = ""` parameter and forwards it verbatim; timeout raised to 60 s for upload latency.
4. 9 route tests pass (5 original markdown + 4 new image scenarios).
5. One clean feat commit, untouched `uv.lock`, unchanged dev server.
