# Copy Session Reference from Sidebar Context Menu

## Problem

The `*` mention picker in ChatInput (see `2026-06-04-session-quick-reference-design.md`) lets users insert a session reference by typing `*` and searching. In practice search is still hard to use when:

- The user already has the target session visible in the left sidebar and doesn't want to retype a query.
- The target session's title is generic (e.g. `app-8d88d52a-1a9...`, a quoted markdown snippet, or a long Chinese sentence) and full-text search returns too many or too few hits.

Today the sidebar right-click menu exposes three "copy" actions — App ID, Raw ID, JSONL file path — but none of them produces the rich reference string that ChatInput / Markdown render as a chip. The user must copy the App ID, switch focus to ChatInput, type `*`, paste, then trim the surrounding format by hand.

## Goal

Add a "复制会话引用 / Copy session reference" item to the existing sidebar session context menu. Clicking it writes the canonical session-ref markdown to the clipboard so the user can paste it directly into any ChatInput and have it render as a chip immediately — no `*` picker round-trip required.

Non-goals:

- Do **not** auto-focus or auto-insert into a ChatInput. The semantics are "copy", consistent with the existing App ID / Raw ID / JSONL path items.
- Do **not** add to `linkedSessionIds` (same rationale as the `*` picker — this is a textual reference).
- Do **not** modify the rendering pipeline (`Markdown.tsx`, `SessionRefBadge`, `TextareaWithHighlight`). Paste-and-render already works for any string matching `sessionMentionRegex`.

## UX

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
    A["right-click sidebar session"] --> B["context menu opens"]
    B --> C["click '复制会话引用'"]
    C --> D["clipboard ← `*[title](path::app-id)`"]
    D --> E["toast: 已复制！"]
    E --> F["user pastes into any ChatInput"]
    F --> G["TextareaWithHighlight renders chip"]
```

### Menu item

| Field         | Value                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Label (zh-CN) | `复制会话引用`                                                                                            |
| Label (en)    | `Copy session reference`                                                                                  |
| i18n key      | `sidebar.contextMenu.copySessionRef`                                                                      |
| Icon          | `Asterisk` (lucide-react) — visually echoes the `*` trigger character                                     |
| Position      | First item in the copy group: above `复制会话 App ID`, below the separator after `删除`                   |
| Disabled when | Never — `session.id` and `session.projectPath` are always present                                         |
| Visible when  | All providers (Claude, Cursor, Codex, OpenCode) — the reference is a ChatInput feature, provider-agnostic |

### Toast

Reuse the existing `copyToast` state in `SessionItem` and the existing `tSidebar('contextMenu.copied')` ("已复制！") string. No new toast styling.

### Clipboard payload format

```
*[<safeTitle truncated to 20 chars>](<projectPath>::<app-id>)
```

Identical to what `useSessionMentions.addMention()` inserts today. See "Format de-duplication" below.

## Architecture

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart TD
    subgraph Frontend
        SI["SessionItem.tsx<br/>(sidebar context menu)"]
        US["useSessionMentions.ts<br/>(`*` picker insertion)"]
        UTIL["utils/sessionRef.ts<br/>formatSessionRef()"]
        CLIP["navigator.clipboard"]
    end

    SI -->|handleCopySessionRef| UTIL
    US -->|addMention| UTIL
    SI --> CLIP
```

### File-by-file responsibilities

| File                                                                        | Status | Responsibility                                                                              |
| --------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------- |
| `src/utils/sessionRef.ts`                                                   | new    | Export pure `formatSessionRef({ id, projectPath, title })` — sanitize, truncate, assemble.  |
| `src/utils/__tests__/sessionRef.test.ts`                                    | new    | Boundary cases: normal, brackets, newlines, oversize, empty title.                          |
| `src/hooks/useSessionMentions.ts`                                           | edit   | Replace inline format logic with `formatSessionRef` call.                                   |
| `src/components/sidebar/components/SessionItem.tsx`                         | edit   | Add `handleCopySessionRef` callback + render new menu button; update `menuHeight` estimate. |
| `src/components/sidebar/components/__tests__/SessionItem.copy-ref.test.tsx` | new    | Mock clipboard, assert correct payload + toast.                                             |
| `src/i18n/locales/zh-CN/sidebar.json`                                       | edit   | Add `contextMenu.copySessionRef` = `复制会话引用`.                                          |
| `src/i18n/locales/en/sidebar.json`                                          | edit   | Add `contextMenu.copySessionRef` = `Copy session reference`.                                |

### Format de-duplication

Current implementation in `src/hooks/useSessionMentions.ts:123-128`:

```ts
const addMention = useCallback(
  (session: { id: string; projectPath: string; title: string }): string => {
    const safeTitle = session.title.replace(/[\r\n[\]]+/g, ' ').trim();
    const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
    return `*[${label}](${session.projectPath}::${session.id})`;
  },
  []
);
```

Move this verbatim into `src/utils/sessionRef.ts` as `formatSessionRef`. Then:

- `useSessionMentions.addMention` becomes `return formatSessionRef(session)`.
- `SessionItem.handleCopySessionRef` calls `formatSessionRef({ id: session.id, projectPath: session.projectPath, title: sessionName })`.

This guarantees the menu-copy output and the `*` picker insertion stay byte-identical forever.

### `sessionName` as label source

`SessionItem` already destructures `sessionName` from `sessionData`, which is the same string shown on the sidebar row. Using it means:

- The clipboard content matches what the user just saw and clicked on.
- No extra backend call (vs. the picker, which fetches `lastUserMessage` from the API).
- Sanitization/truncation in `formatSessionRef` defends against quirky titles (markdown leftovers, brackets, etc).

### SessionItem changes

```tsx
const handleCopySessionRef = useCallback(async () => {
  try {
    const ref = formatSessionRef({
      id: session.id,
      projectPath: session.projectPath,
      title: sessionName,
    });
    await navigator.clipboard.writeText(ref);
    closeContextMenu();
    setCopyToast(tSidebar('contextMenu.copied'));
    setTimeout(() => setCopyToast(null), 2000);
  } catch (_error) {
    log.error('failed to copy session ref', { err: _error });
  }
}, [session.id, session.projectPath, sessionName, closeContextMenu, tSidebar]);
```

Render new button in `renderContextMenu`, immediately after the `border-t` separator below "Delete":

```tsx
<div className="border-t border-border my-1" />

{/* Copy session reference — first copy item */}
<button
  className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
  onClick={handleCopySessionRef}
>
  <Asterisk className="w-4 h-4" />
  {tSidebar('contextMenu.copySessionRef')}
</button>

{/* Copy App ID — unchanged */}
...
```

Update `menuHeight` estimates (each row ≈ 34px):

- `isClaudeSession`: 346 → 380
- non-Claude: 256 → 290

## Error handling

- Clipboard write failure → `log.error('failed to copy session ref', { err })`. Menu closes (via the wrapping `try`/`catch` flow) but no toast — consistent with the existing copy handlers.
- Empty `sessionName` → `formatSessionRef` produces `*[](path::id)`. The regex still matches; `SessionRefBadge` falls back to showing project label only. This mirrors the picker's behavior for sessions with no summary and no user message.

## Testing

- `src/utils/__tests__/sessionRef.test.ts` — pure-function boundaries:
  - Normal title → exact string out.
  - Title containing `[`, `]`, `\n`, `\r` → all replaced with spaces, then trimmed.
  - Title length 21 → truncated to first 20 chars + `...`.
  - Title length 20 → no ellipsis.
  - Empty/whitespace title → `*[](path::id)`.
- `src/hooks/__tests__/useSessionMentions.test.tsx` — existing tests of `addMention` should keep passing after the refactor (assertion strings unchanged).
- `src/components/sidebar/components/__tests__/SessionItem.copy-ref.test.tsx` — new:
  - Right-click session → menu visible.
  - Click "复制会话引用" → `navigator.clipboard.writeText` called with `formatSessionRef(...)` output.
  - Toast `"已复制！"` rendered, then cleared after 2s.
- E2E (optional, via `agent-browser`): right-click a sidebar session → click copy item → focus ChatInput → paste → assert chip appears in TextareaWithHighlight.

## Out of scope (YAGNI)

- No direct insertion into a ChatInput from the sidebar (cross-component coupling, and users asked for copy semantics).
- No quick-copy keyboard shortcut (`Ctrl+Shift+C` etc) — context menu is sufficient.
- No changes to `Markdown.tsx`, `SessionRefBadge.tsx`, `TextareaWithHighlight.tsx`, `useSessionMentions` dropdown UI, or any backend endpoint.
- No copy-with-quoted-message-preview ("引用最近一条消息") — keep payload minimal.
- No tracking of how often the menu item is used vs the `*` picker — out of scope for this iteration.
