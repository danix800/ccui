---
kind: plan
status: done
owner: dingfei
created: 2026-03-31
updated: 2026-03-31
archived_from: docs/plans/2026-03-31-editor-connection-mode-design.md
---

# Editor Connection Mode: Proxy vs Direct

## Summary

Add a configurable connection mode for the code-server editor iframe. Two modes coexist:

- **Proxy mode** (default, current): iframe src = `/api/editor/proxy/?folder=...` — all requests go through the Express `http-proxy` middleware
- **Direct mode**: iframe src = `http://127.0.0.1:${port}/?folder=...` — browser connects directly to code-server, bypassing the Node.js event loop

Direct mode eliminates Node.js proxy overhead (user-space buffer copies, event loop contention, body-parser conflicts) that causes observable lag in VS Code interactions.

## Decisions

- **Storage**: `localStorage` key `editorConnectionMode`, values `'proxy'` | `'direct'`, default `'proxy'`
- **Settings location**: AppearanceTab (persistent) + EditorPanel toolbar (quick toggle)
- **`--trusted-origins`**: Always added to code-server startup args (allows direct-mode WebSocket handshake; no security risk since code-server binds 127.0.0.1 only)
- **Port exposure**: `/api/editor/ensure` already returns `{ port }` — frontend stores it in state for direct mode URL construction
- **Theme sync in direct mode**: Unaffected — theme is set by writing `settings.json` via backend API, not through the iframe
- **File open IPC**: Unaffected — uses Unix socket, not iframe communication
- **Existing proxy routes**: Kept intact, proxy mode remains fully functional

## Architecture

```
Proxy mode:
  Browser → [Vite proxy] → [Express http-proxy] → code-server:31xxx
  (3 hops in dev, 2 in prod)

Direct mode:
  Browser → code-server:31xxx
  (1 hop, zero-copy)
```

### Cross-origin considerations (direct mode)

- iframe is cross-origin (`localhost:5173` vs `127.0.0.1:31xxx`)
- `contentWindow.location.reload()` throws — use iframe `key` prop to force remount instead
- Parent cannot read iframe DOM — not needed (no current cross-origin DOM access)
- `--trusted-origins` on code-server prevents WebSocket 403

## Files to Modify

| File                                                 | Change                                                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/editor/manager.ts`                           | Add `--trusted-origins` to spawn args                                                                                                                               |
| `server/routes/editor.ts`                            | Return `port` in `/api/editor/ensure` response (verify it does already)                                                                                             |
| `src/features/chat/components/EditorPanel.tsx`       | Store `port` in state; read `editorConnectionMode` from localStorage; build iframe URL conditionally; handle cross-origin reload via key; add toolbar toggle button |
| `src/features/settings/components/AppearanceTab.tsx` | Add "Editor Connection Mode" toggle in code editor settings section                                                                                                 |
| `src/i18n/locales/en/settings.json`                  | Add i18n labels for the new setting                                                                                                                                 |
| `src/i18n/locales/zh/settings.json`                  | Add Chinese i18n labels                                                                                                                                             |

## UI Details

### AppearanceTab setting

In the existing "Code Editor" section, add a row:

```
Connection Mode    [Proxy ▾] / [Direct ▾]
```

Use a `<select>` dropdown consistent with existing code editor settings (font size, theme, etc.). Description text: "Direct mode connects to the editor without proxy for better performance."

### EditorPanel toolbar button

Add an icon button (e.g., `Zap` for direct, `Cable` for proxy) in the header bar. Tooltip shows current mode. Click toggles between modes and triggers iframe reload.

## Details

- Switching mode triggers iframe remount (URL changes), not a code-server restart
- Both modes share the same code-server instance — only the connection path differs
- `--trusted-origins '*'` is a no-op security-wise: code-server already has `--auth none` and binds `127.0.0.1`
- Proxy routes remain registered regardless of mode — other consumers (API calls, future features) can still use them
