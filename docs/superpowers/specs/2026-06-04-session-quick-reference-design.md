# Session Quick Reference (`*` Mention)

## Problem

Users frequently ask one session to read another session's content (often cross-project, e.g. a worktree session). Today this requires:

- **Same project**: right-click the target session in the sidebar → copy app-id → paste.
- **Cross project**: right-click target project → copy path → switch project → right-click target session → copy id → paste — then assemble the natural-language reminder by hand.

Verbatim user input from the screenshot illustrates the manual result:

```
/Users/dingfei/Sources/mule-run-release-260528里的app-c0211ab1-f159-4658-9363-3fc88bfe8678正在进行
```

This is slow, error-prone, and discourages cross-session collaboration.

## Goal

Type `*` in the chat input → search any session across projects → select → an inline reference is inserted that:

1. Reads naturally enough that the receiving AI knows what session to look at and can call `session_msgs` directly (path + app_session_id both present, machine-parseable).
2. Renders in the chat input as a colored chip (no UUID noise).
3. Renders in the sent message as a clickable badge that navigates to the referenced session.

Non-goal: this feature does **not** auto-add the picked session to `linkedSessionIds`. It is a textual reference for human + AI use; structured linking remains the job of `LinkedSessionsPicker`.

## UX

### Trigger and picker

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
    A["user types '*'"] --> B["picker opens<br/>default: empty query"]
    B --> C["arrow keys /<br/>type to filter"]
    C --> D["Enter inserts<br/>'*[title](path::app-id)'"]
    D --> E["chip rendered in<br/>input + sent message"]
    E --> F["click chip in message<br/>→ onNavigateToSession"]
```

- Trigger char: `*` (chosen because `@`/`#`/`/` are taken).
- Detection runs after `*` and continues consuming alphanumeric/CJK chars as the query, until a space, newline, or another trigger char ends the mention region — same pattern `useFileMentions` and `useKnowledgeMentions` already implement.
- Picker auto-opens on `*` with no query (lists most recent sessions across projects, current project first). Subsequent characters debounce-filter (300 ms).
- Escape closes; click-outside closes; arrow keys + Enter select; Tab also accepts.
- The picker excludes the **current** session (`excludeIds`), to prevent self-reference.

### Picker item layout (unified for same/cross project)

Single renderer; "same project" is just an ordering bias, not a separate code path.

```
┌─────────────────────────────────────────────────────────┐
│ 看pge v2剩一些backlog,主要还需要做哪些事                  │ ← title (last user msg or summary, 1 line, ~60 chars)
│ 📁 claude-code-ui · main · 1小时前       app-c0211 →     │ ← project label · branch · time · short id
└─────────────────────────────────────────────────────────┘
```

**Title**: prefer `lastUserMessage` (the most recent message authored by the user in that session). If absent (brand-new session), fall back to `summary`. Truncate to 60 chars with ellipsis.

**Project label**: `<projectLabel> · <branch>`.

- `projectLabel` = last path segment, _unless_ the path contains `.worktrees/<name>`, in which case it is `<parentRepoName>/<worktreeName>` (e.g. `claude-code-ui/feat-session-ref`). This keeps worktrees distinguishable from the main checkout while staying short.
- `branch` = current HEAD branch of that worktree. Pulled at picker-open time (one git call per visible project, cached briefly). If the lookup fails or the project is not a git repo, the segment is dropped.

**Time**: relative (`刚刚`, `5 分钟前`, `2 天前`). Reuses existing `formatRelativeTime` util.

**Short id**: `app-` plus the first 8 chars of the UUID, right-aligned, muted color. This is purely visual disambiguation; the full id rides along inside the inserted markdown.

### Default ordering

1. Sessions in the **current** project, by `lastActivity` desc.
2. Then all other projects, by `lastActivity` desc.
3. Limit 20.

Once the user types a query, backend full-text matches against `summary` and `lastUserMessage`, still ranking current-project hits above cross-project hits.

### Inserted markdown

Format inserted into the textarea:

```
*[title](path::app-id)
```

- `title` is the same string shown in the picker (already truncated).
- `path` is the absolute `project_path`.
- `app-id` is the full UUID.
- The `::` separator is chosen because neither absolute paths nor UUIDs contain it, and it survives URL parsing as plain text inside `(...)`.

Example:

```
请去看 *[改造 ChatInput 高亮](/Users/dingfei/Sources/claudecodeui/.worktrees/feat-x::app-c0211ab1-f159-4658-9363-3fc88bfe8678) 里的最新输出
```

The AI in the receiving session sees the full string and can extract both fields via the same regex the renderer uses.

### Rendering

**Inside the textarea (input highlight)**:

- `TextareaWithHighlight` adds a new regex `sessionMentionRegex = /\*\[([^\]]+)\]\(([^)]+::app-[\w-]+)\)/g`.
- Matched span is styled as a purple chip displaying just `📁 <projectLabel> · <title>`.

**Inside a sent message (`Markdown.tsx`)**:

- A new `SessionRefBadge` component renders matches.
- Wiring: we extend the `react-markdown` `components` map. `Markdown.tsx` already accepts arbitrary content; we preprocess (or use a remark plugin) to convert `*[title](path::app-id)` segments into a custom node that the components map renders as `<SessionRefBadge>`.
- The badge shows `📁 <projectLabel> · <title>`, is clickable, and on click invokes the existing `onNavigateToSession(projectPath, appSessionId)` callback (already plumbed through `ChatInterface`).

## Architecture

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart TD
    subgraph Frontend
        IN["ChatInput / TextareaWithHighlight"]
        HOOK["useSessionMentions"]
        DD["SessionMentionDropdown"]
        MD["Markdown.tsx"]
        BADGE["SessionRefBadge"]
    end
    subgraph Backend
        API["/api/internal/knowledge/session-links/search"]
        DB["appSessionDb.searchSessions"]
        GIT["git branch lookup<br/>(cached)"]
    end

    IN --> HOOK
    HOOK --> DD
    DD --> API
    API --> DB
    API --> GIT
    HOOK --> IN
    MD --> BADGE
    BADGE -->|onNavigateToSession| IN
```

### File-by-file responsibilities

| File                                                                | Status | Responsibility                                                                                                           |
| ------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| `src/hooks/useSessionMentions.ts`                                   | new    | `*` detection, debounce query, keyboard nav, insert markdown. Mirrors `useKnowledgeMentions`.                            |
| `src/features/chat/components/ChatInput/SessionMentionDropdown.tsx` | new    | Three-line item layout (title / project · branch · time / short id).                                                     |
| `src/features/chat/components/SessionRefBadge.tsx`                  | new    | Clickable purple chip in rendered messages.                                                                              |
| `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx`  | edit   | Add `sessionMentionRegex` + render path for input chip.                                                                  |
| `src/features/chat/components/Markdown.tsx`                         | edit   | Preprocess / custom components map to swap session refs for `SessionRefBadge`.                                           |
| `src/features/chat/components/ChatInput/index.tsx`                  | edit   | Wire `useSessionMentions` alongside existing file/knowledge/slash hooks; pass `currentProjectPath` and `excludeIds`.     |
| `server/database/app-sessions.ts`                                   | edit   | Extend `searchSessions(q, opts)`: accept `currentProjectPath` (ordering bias) and return `lastUserMessage` and `branch`. |
| `server/routes/internal/knowledge.ts`                               | edit   | Forward new params/fields on the existing search endpoint.                                                               |
| `server/utils/git-branch-cache.ts`                                  | new    | `getBranch(projectPath)` with a short TTL (e.g. 10 s) to avoid spawning git per keystroke.                               |

### Backend changes in detail

`searchSessions` today returns `id, summary, projectPath, projectName, lastActivity, provider`.

Add to the response:

- `lastUserMessage: string | null` — derived from the session's transcript by selecting the most recent `role = 'user'` message, content truncated to 120 chars server-side. Implementation: a single SQL query joining `app_sessions` to its messages table (whichever table the existing renderer uses; verify in implementation).
- `branch: string | null` — populated via `git-branch-cache.getBranch(projectPath)`. Best-effort; missing branch is acceptable.

Add to the request:

- `currentProjectPath?: string` — when present, results from that project sort first (within each rank tier, sort by `lastActivity` desc).

Excluding the current session ID continues to use the existing `excludeIds` param.

## Error handling

- Branch lookup failure → silently drop the branch segment; never block the picker.
- `lastUserMessage` lookup failure → fall back to `summary`; if both empty, show `(无标题)`.
- Click on a stale badge (session was deleted) → `onNavigateToSession` already handles "not found" with a toast; reuse.
- Malformed markdown (user hand-edits the chip text) → the regex either matches or it doesn't; non-matching text renders as plain markdown (no crash).

## Testing

- `src/hooks/__tests__/useSessionMentions.test.tsx` — trigger detection, debounce, keyboard nav, insertion text, exclude-self.
- `src/features/chat/components/ChatInput/__tests__/SessionMentionDropdown.test.tsx` — item layout for worktree vs non-worktree paths, current-project sort bias, empty-state.
- `src/features/chat/components/__tests__/SessionRefBadge.test.tsx` — renders chip, fires `onNavigateToSession` on click.
- `src/features/chat/components/__tests__/Markdown.session-ref.test.tsx` — round-trips `*[t](p::id)` to a badge.
- `server/__tests__/app-sessions-search.test.ts` — `currentProjectPath` ordering bias, `lastUserMessage` truncation, missing-branch fallback.
- E2E via `agent-browser`: open a session, type `*`, select a cross-project session, send the message, click the rendered badge, assert URL navigation.
- Regression test (per project policy) for any bug discovered during implementation goes under `src/__tests__/regressions/` or `server/__tests__/regressions/`.

## Out of scope (YAGNI)

- No auto-population of `linkedSessionIds` — that remains a separate, explicit UI.
- No cost / message-count badges in the picker — the sidebar already surfaces those.
- No grouped "current project / other projects" headers — ordering + project label is enough.
- No fuzzy ranking server-side beyond what `searchSessions` already does; if quality issues surface, address in a follow-up.
- No support for referencing the _current_ session (excluded from results).
