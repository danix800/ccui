# Session Share — Happy Path E2E [P5-2]

Covers the owner→viewer round-trip for the session-share feature (spec
`docs/superpowers/specs/session-share/session-share-spec.md`, plan
`docs/plans/session-share-plan.md` §P5-2).

The real public route is `/share/:token` (see `src/App.tsx:111`); the
spec draft still says `/present/:token` but the implementation shipped
the shorter path — this test matches the code.

## Setup

- Dev server running (`npm run dev:status` — client URL is the base for the app tab).
- Test account `test` / `test1234` has at least one existing session with
  a few visible messages. If not, create one via ChatInterface first.
- agent-browser session name: `session-share-e2e`. Two contexts are
  needed — the owner tab (authenticated) and an incognito context that
  MUST have no `auth_token` cookie so the public route is proven
  reachable without a session.
- Close the agent-browser session at the end (`agent-browser close --session session-share-e2e`).

## Steps — create share link (owner)

- Given I login as `test` / `test1234` on `${client_url}`.
- And I open an existing session with visible chat messages.
- When I click `[data-testid="fab-share-button"]` in the ChatInterface FAB group.
- Then a modal titled matching i18n `share:dialog.title`
  ("Share Session" in `en`, "分享会话" in `zh-CN`) appears — the
  heading is rendered as `#share-dialog-title`.
- And `[data-testid="share-dialog-loading"]` may briefly appear while
  `useShareApi` hydrates; wait until it disappears (≤2s).
- When no share exists yet, I click the primary "Create Share Link"
  button (`share:dialog.create`).
- Then `[data-testid="share-dialog-url"]` renders a URL whose path
  matches the regex `/share/[0-9a-f]{32}` (32-hex token per
  spec §6.5). — **SCREENSHOT: `reports/session-share-happy-path/01-owner-dialog-created.png`**
- And `[data-testid="share-dialog-expires"]` shows a non-empty
  expires-at label.
- I copy the URL from the input (its value is authoritative; the
  "Copy URL" button clicks the clipboard API but the input value is
  what the test asserts against).

## Steps — public viewer (incognito)

- Given I open a NEW incognito browser context with NO auth cookies.
- When I navigate to the copied `/share/<token>` URL.
- Then the page loads WITHOUT redirect to `/login` (route sits above
  `<ProtectedApp>`, verified in
  `src/__tests__/regressions/public-share-route.test.tsx`).
- And `[data-testid="public-share-header"]` is visible with:
  - `share:publicHeader.sharedBy` — includes `test` (the owner's username).
  - `share:publicHeader.expiresAt` — formatted local timestamp.
- And `[data-testid="public-share-readonly-badge"]` renders the
  `share:publicHeader.readOnly` label ("Read-only" / "只读").
- And the anonymous viewer sees the FULL transcript via
  `<PresentationOverlay>` (Heal-1 §2.1#2): a fullscreen overlay covers
  the viewport (`div.fixed.inset-0.z-\[9999\]`) and renders one or more
  chat turns from the source session — assert that at least one visible
  user-authored line from the seeded session appears in the DOM (e.g. a
  substring you know exists in the first user message), and that at
  least one assistant reply is present. There is no `public-share-meta-*`
  block on this page any more; the metadata is replaced by the
  transcript itself.
- And the presentation toolbar is visible at the bottom of the overlay
  (filter buttons: All / Smart / Conversation; font-size buttons:
  Normal / Large / X-Large). Clicking `Smart` should not empty the
  message area for a session that has real user/assistant content.
- And `document.title` matches `share:publicPage.documentTitle` (contains "test").
- And `<meta name="robots" content="noindex,nofollow">` is present in
  `<head>` (verified in
  `src/__tests__/regressions/public-share-route.test.tsx`).
- — **SCREENSHOT: `reports/session-share-happy-path/02-public-viewer.png`**

## Steps — revoke (owner)

- Given I switch back to the owner tab (ShareDialog may have closed).
- When I click `[data-testid="fab-share-button"]` again — the dialog
  reopens with the current share still active.
- When I click the "Revoke" button (`share:dialog.revoke`).
- Then the inline confirmation banner appears with
  `share:dialog.confirmRevoke`.
- When I click `[data-testid="share-dialog-confirm-revoke"]`.
- Then within 2s the dialog transitions back to the "no share" state
  showing `share:dialog.noShare` and the "Create Share Link" button.

## Steps — revoked link is gone (incognito)

- Given I switch back to the incognito context on the previously
  loaded `/share/<token>` URL.
- When I reload the page.
- Then `[data-testid="public-share-status"]` renders with body text
  matching `share:publicPage.gone` ("This shared session is no longer
  available…" / "该分享的会话已不可用…").
- And NO `<PresentationOverlay>` fullscreen container is present.
- And NO `[data-testid="public-share-header"]` is present.
- — **SCREENSHOT: `reports/session-share-happy-path/03-public-gone.png`**

## Steps — rotate produces a new token (owner)

- Given I am back in the owner tab.
- When I click `[data-testid="fab-share-button"]` and then "Create
  Share Link" (`share:dialog.create`) — a fresh share is minted.
- Then `[data-testid="share-dialog-url"]` renders a URL matching
  `/share/[0-9a-f]{32}`. Capture this as `URL_A`.
- When I click the "Rotate Token" button (`share:dialog.rotate`).
- Then `[data-testid="share-dialog-url"]` still matches
  `/share/[0-9a-f]{32}` but its value differs from `URL_A` (the
  token portion changed).
- And `[data-testid="share-dialog-expires"]` may show a refreshed
  expires-at label.

## Selectors — quick reference

| Element | Selector |
|---|---|
| FAB share button | `[data-testid="fab-share-button"]` |
| Dialog title | `#share-dialog-title` |
| Dialog loading spinner | `[data-testid="share-dialog-loading"]` |
| Share URL input (readOnly) | `[data-testid="share-dialog-url"]` |
| Expires-at label | `[data-testid="share-dialog-expires"]` |
| Revoke confirm button | `[data-testid="share-dialog-confirm-revoke"]` |
| Public header | `[data-testid="public-share-header"]` |
| Read-only pill | `[data-testid="public-share-readonly-badge"]` |
| Presentation overlay (fullscreen) | `div.fixed.inset-0.z-\[9999\]` (rendered by `<PresentationOverlay>`) |
| Public status block (gone/invalid/network) | `[data-testid="public-share-status"]` |
| Public loading block | `[data-testid="public-share-loading"]` |

## i18n copy references

- Namespace: `share`
  - `dialog.title` — "Share Session" / "分享会话"
  - `dialog.create` — "Create Share Link" / "创建分享链接"
  - `dialog.rotate` — "Rotate Token" / "轮换令牌"
  - `dialog.revoke` — "Revoke" / "撤销"
  - `dialog.confirmRevoke` / `dialog.copyUrl` / `dialog.copied` / `dialog.expires` / `dialog.loading` / `dialog.noShare`
  - `fab.label` / `fab.tooltip` — "Share" / "分享"
  - `publicHeader.sharedBy` / `publicHeader.expiresAt` / `publicHeader.readOnly`
  - `publicPage.gone` / `publicPage.loading` / `publicPage.documentTitle`

## Failure signals

- Incognito context is redirected to `/login` → `/share/:token` route
  is being caught by `<ProtectedApp>` — the route mount order in
  `src/App.tsx` is wrong.
- 404 on the public route for a valid, non-revoked token → session
  lookup fails or the ownership CASCADE fired too early.
- The rotated URL equals the pre-rotate URL → `rotate()` in
  `useShareApi` returned a stale record (must issue a fresh 32-hex token).
- After revoke, incognito still shows the presentation overlay → the
  middleware is not honoring the `revoked_at` column, or the client
  cached the old payload past the reload.
- Copy fails silently → clipboard permission (chromium requires a
  secure context or `--allow-file-access-from-files`); assert the
  input `value` directly instead.
- No `<meta name="robots">` on `/share/:token` → SEO leak — regressions
  in `PublicPresentationPage`'s meta effect.

## Notes

- The spec draft references a rotation warning banner ("旧链接已作废") in
  the ShareDialog; that piece is not implemented at P4/P3 and is not
  asserted here.
- **Heal-1 (2026-09-11)**: the public viewer now renders the FULL
  transcript via `<PresentationOverlay>` — the earlier metadata-only
  "receipt" view is gone. The old `public-share-content` and
  `public-share-meta-*` testids no longer exist. Assertions in this file
  target the overlay's fullscreen container + rendered message content
  instead. Spec §2.1#2 requires this behavior; Heal-1 closes the drift.
- After revoke, incognito no longer shows the transcript container, so
  the "gone" branch is proven by the absence of the overlay + presence
  of `public-share-status`.
