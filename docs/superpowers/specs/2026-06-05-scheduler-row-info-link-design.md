# Scheduler Row: Prompt Info + Session Link

**Date**: 2026-06-05
**Worktree**: `scheduler-ui-info-link`
**Scope**: Two targeted UI improvements to `FloatingScheduler`'s job rows.

## Motivation

Users opening the "调度任务" floating panel can't tell two important things about each row:

1. **What will the job actually send?** The `prompt` field exists in the data model but is not rendered anywhere in the row, so the row's purpose is opaque.
2. **Which session does it target?** When `execution_mode === 'target_session'`, the row only shows a static label "指定会话" — the target session ID is neither shown nor clickable.

This spec adds the minimum surface area to address both.

## Non-Goals

- No changes to the sidebar `ScheduledTasksPopover` (different data source, out of scope).
- No persistent caching of session summaries in the scheduler DB. Summaries are joined on read.
- No new "edit prompt" affordance — display only.

## Design

### Change 1 — Prompt tooltip on `i` icon

Add a small `Info` icon (lucide-react, `w-3.5 h-3.5`) at the right of the job title `{job.name}` on the main row of `SchedulerJobRow`. Hovering reveals the full prompt in a tooltip.

**Icon placement** (`src/components/FloatingScheduler.tsx`, around L209-214):

```
[status dot] [job.name] [i]                              [project name]
```

The `i` icon sits inline with the title, before `projectName` on the right side. Use `shrink-0` so the project name doesn't push it out.

**Tooltip behavior**:

- Component: existing `src/components/Tooltip.tsx`
- `position="bottom"`, `delay={200}` (shorter than default 500ms — the icon is small and intentional, the user wants the content fast)
- Content: full `job.prompt`

**Long-content handling**:

- The existing `Tooltip` renders a fixed-position `div` with `whitespace-nowrap`. We need to support multi-line wrapped content with a max height + scroll.
- Add a new optional prop `contentClassName?: string` to `Tooltip` that overrides/augments the inner panel className.
- Pass `contentClassName="max-w-sm whitespace-pre-wrap font-mono text-xs max-h-64 overflow-y-auto break-words"` for the prompt tooltip.
- Tooltip's panel CSS must drop `whitespace-nowrap` when `contentClassName` is provided (or, simpler: always omit `whitespace-nowrap` from the base and let callers opt in).

**Empty prompt fallback**: If `job.prompt` is empty/whitespace, render the icon disabled (gray-300, no hover state) with tooltip content `t('scheduler.noPrompt', 'No prompt')`.

### Change 2 — Target session link with summary

Today, the mode line at L231-235 renders:

```
0 次   指定会话   [model]
```

…with `modeLabel` being a plain `<span>`.

After: when `execution_mode === 'target_session'` AND `job.target_session_id` is set, replace the plain span with:

```
0 次   指定会话: <blue link>{summary or truncated id}</blue link>   [model]
```

**Click behavior**: `onClick={() => onNavigateToSession?.(job.target_session_id!)}`. Use the existing `onNavigateToSession` callback already plumbed into `SchedulerJobRow` (used today by `JobRunsHistory`).

**Visual style**: match `JobRunsHistory` L131-138 — `text-blue-500 hover:underline`, `font-mono` is not needed since we're showing a human title. Truncate at `max-w-[180px]` with `truncate`. `title` attribute = full session_id for native hover hint (Tooltip would be overkill here).

**Summary source**:

- Backend enrichment: when the scheduler list endpoint returns jobs, look up the target session summary for any job with `target_session_id` AND `execution_mode === 'target_session'`. Return a new optional field `target_session_summary?: string`.
- Look up via `server/projects/claude-sessions.ts` — load sessions for `job.project_path` and find the one whose `id === target_session_id`. Use existing in-process cache if available; otherwise read project's session index. Performance: O(N) over the project's sessions list, called only when scheduler list is fetched (rare). Acceptable.
- If lookup fails (session deleted, project_path stale): omit `target_session_summary` from the response.

**Frontend fallback chain** (when rendering):

1. `job.target_session_summary` if present and non-empty
2. `job.target_session_id.slice(0, 10) + '…'` as last resort

**Other modes** (`new_session`, `sticky_session`): unchanged — keep the plain modeLabel span. No link, no summary. `sticky_session` is intentionally excluded because its `target_session_id` reflects the _last spawned_ session and changes over time; linking it would imply a stable target the user can rely on.

## Data Flow

```
GET /scheduler/jobs
  ↓
For each job with target_session_id + target_session:
  lookup summary via claude-sessions.getSessionsForProject(job.project_path)
  attach target_session_summary
  ↓
Frontend FloatingScheduler renders enriched job
  ↓ user hovers `i`
Tooltip shows job.prompt
  ↓ user clicks session link
onNavigateToSession(target_session_id) — existing callback
```

## Files Touched

| File                                   | Change                                                                                                                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/components/Tooltip.tsx`           | Add `contentClassName` prop; remove `whitespace-nowrap` from base panel and let callers opt in (single choice — no `nowrap` toggle). Existing call sites already pass single-line content, so visual regressions are unlikely; verify them during implementation. |
| `src/components/FloatingScheduler.tsx` | Add `Info` icon + Tooltip in title row; conditionally render target session link in mode row; extend `SchedulerJob` type with `target_session_summary?: string`                                                                                                   |
| `server/routes/internal/scheduler.ts`  | Enrich list response with `target_session_summary` (lookup via `server/projects/claude-sessions.ts`)                                                                                                                                                              |
| `server/database/scheduler.ts`         | Extend `ScheduledJobWithHuman` (or add a `ScheduledJobForList` shape) with `target_session_summary?: string` so the route handler can return it without `any`                                                                                                     |
| `src/i18n/locales/en/chat.json`        | Add `scheduler.noPrompt`, `scheduler.targetSessionLabel`                                                                                                                                                                                                          |
| `src/i18n/locales/zh-CN/chat.json`     | Same keys, Chinese translations                                                                                                                                                                                                                                   |

## Error Handling

- **Tooltip with missing prompt**: render disabled icon, "No prompt" tooltip content. Never throw.
- **Backend summary lookup failure**: log at `debug` level, omit field from response. Frontend falls back to truncated session ID. Never block the jobs list response.
- **Stale `target_session_id` (session no longer exists)**: same fallback — render truncated ID, link still clickable (downstream navigation will handle the 404 with its own UX).
- **Empty target_session_id with target mode**: data invariant violation; if it happens, render plain "指定会话" with no link (current behavior).

## Testing

**Frontend regression test**: `src/__tests__/regressions/floating-scheduler-row-display.test.tsx`

- Renders a `SchedulerJobRow` for a target-session job with `target_session_summary` set → asserts blue link is rendered with summary text and click triggers `onNavigateToSession` with the session ID.
- Renders a `new_session` job → asserts modeLabel is plain text, no link.
- Renders a `sticky_session` job → asserts modeLabel is plain text, no link (sticky is intentionally excluded).
- Asserts `Info` icon is present and the title row has the icon as sibling.

**Backend test**: `server/__tests__/regressions/scheduler-target-session-summary.test.ts`

- Creates a job with `execution_mode: 'target_session'` + valid `target_session_id` pointing at a fixture session with known summary → asserts response includes `target_session_summary` equal to the fixture's summary.
- Same setup with non-existent session_id → asserts `target_session_summary` is absent.
- A `sticky_session` job with a `target_session_id` set → asserts `target_session_summary` is absent (only enriched for `target_session` mode).

**Manual verification**:

- Open scheduler panel, hover `i` on a job → prompt appears, scrollable if long.
- Job with `target_session` mode → session title shown, click jumps to that session.
- Job without `target_session` mode → no link, no regression in other rows.

## Out of Scope (Future Work)

- Polling for live session updates (if user opens scheduler after target session is deleted, will see stale label until next list fetch — acceptable).
- Editing the prompt inline.
- Showing session metadata for `sticky_session` mode (target ID changes per run).
