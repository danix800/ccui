# DSH Provider PoC Plan

- **Status**: in progress
- **Branch**: `feature/dsh-provider`
- **Date**: 2026-10-21
- **Scope**: Add DeepSeek Harness (`dsh`) as a 5th ccui agent via the `headless --json` channel.

## Goal

Prove the vertical slice end to end:

1. Select `dsh` in the UI and pick a model.
2. Send a message → server spawns `dsh --profile headless --json`.
3. NDJSON events are mapped onto the existing `WsEvent` contract.
4. Assistant text, thinking, tool calls/results render in the chat.
5. Abort kills the child process; active-session status reports correctly.

## Non-goals (deferred)

- Historical session discovery for `dsh` (`~/.dsh/sessions/**/session.v*.jsonl.zstd`) — Phase E.
- Interactive permission approval — requires the `acp` profile (`session/request_permission`), Phase B2.
- MCP server injection for dsh sessions.
- Session title/outline support.

## Design

### Channel choice

`dsh --profile headless --json "<task>"` — one process per turn, NDJSON on stdout.
Resume via `--session-id`; abort via `SIGTERM`.

Event vocabulary (verified in `dsh-headless/lib/json-stream-*.js`):

| dsh event     | fields                                                                     | mapped to                                       |
| ------------- | -------------------------------------------------------------------------- | ----------------------------------------------- |
| `session`     | `sessionId`, `cwd`                                                         | `session.created`                               |
| `status`      | `phase`: turn_start/step_start/step_end/turn_end, `turn`, `step`, `reason` | `session.status`                                |
| `thinking`    | `text`                                                                     | `chat.delta` (kind=thinking)                    |
| `text`        | `text`                                                                     | `chat.delta` (kind=message)                     |
| `tool_call`   | `callId`, `tool`, `input`                                                  | `chat.tool_call`                                |
| `tool_result` | `callId`, `status`, `result`                                               | `chat.tool_result`                              |
| `final`       | `text`                                                                     | commit `chat.message` + `session.status(false)` |
| `error`       | `message`                                                                  | `error`                                         |

### Model selection

`dsh` headless has no `--model` flag. The model comes from the composed
`agent-default-model` config row. The runner writes a per-invocation overlay
YAML to a temp file and passes `--patch <file>`:

```yaml
- id: agent-default-model
  config:
    provider: deepseek-official
    model: <model>
```

Empty model → no overlay → dsh default (`deepseek-flash`).

### Files

| File                                                         | Change                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| `shared/modelConstants.ts`                                   | `DSH_MODELS`, `ModelSystem` += `dsh`                       |
| `shared/models/core/session.ts`                              | `SessionProviderSchema` += `dsh`                           |
| `shared/models/core/settings.ts`                             | `ProviderTypeSchema` += `dsh`                              |
| `shared/models/ws/events.ts`                                 | 6 provider enums += `dsh`                                  |
| `shared/models/ws/commands.ts`                               | `WsDshCommandSchema` + union                               |
| `server/dsh-cli.ts`                                          | **new** — spawn, NDJSON parse, map, abort, active registry |
| `server/providers/dsh/index.ts`                              | **new** — `BaseProvider` impl (availability + session ops) |
| `server/providers/index.ts`                                  | register `dsh`                                             |
| `server/index/ws-chat-handler.ts`                            | `dsh-command` dispatch, abort, status, active sessions     |
| `server/services/session-service.ts`                         | provider normalize + discovery branch                      |
| `server/services/app-session-service.ts`                     | provider union                                             |
| `server/adapters/session-list-item.ts`                       | provider enum                                              |
| `server/routes/agent/agent-endpoint.ts`                      | provider whitelist (leave unsupported → 400)               |
| `src/hooks/useProviderState.ts`                              | dsh model state                                            |
| `src/features/chat/components/EmptyStateView.tsx`            | dsh card + model dropdown                                  |
| `src/features/chat/components/ChatInput/useMessageSubmit.ts` | `dsh-command` submit                                       |
| `src/features/chat/hooks/useProviderBranding.ts`             | dsh logo/name                                              |
| `src/components/DshLogo.tsx`                                 | **new**                                                    |
| `src/features/chat/components/ChatInterface.tsx`             | pass dshModel through                                      |
| i18n `chat.json` (en, zh-CN)                                 | provider info + ready prompt                               |

## Acceptance checklist

- [x] `npm run typecheck` passes
- [x] `npm run lint` passes (0 warnings)
- [x] `npm run format:check` passes
- [x] `npm run build` succeeds
- [x] Unit test: dsh NDJSON event → WsEvent mapping (text/tool/final/error)
- [x] Unit test: model selection injected via `--patch` overlay
- [x] Unit test: abort terminates child and reports inactive
- [x] `DshProvider.isAvailable()` probes `dsh --version` (with `DSH_CLI_PATH` override)
- [ ] Manual live run against a real dsh install (blocked in this sandbox: dsh
      rewrites `$DSH_HOME/profiles/<name>/cordis.yml` and the session sandbox is
      workspace-write only)

## Verification commands

```bash
npm run typecheck
npm run lint
npm run build
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/dsh-cli.test.ts --runInBand
```

## Result

MVP vertical slice implemented: provider selection → `dsh-command` → headless
NDJSON → `WsEvent` → chat rendering, plus abort/status/active-session wiring.
History discovery and interactive permissions remain deferred by design.

## Follow-up fix (live run)

First live run surfaced `spawn dsh ENOENT`: an npx-installed `dsh` lives under
`~/.npm/_npx/<hash>/node_modules/.bin/` and is not on the server process PATH.

- `resolveDshBinary()` now resolves in order: `DSH_CLI_PATH` → PATH → newest
  npx-cache install (Windows-aware names), and returns `null` when nothing is
  found so the UI gets an actionable message instead of a bare ENOENT.
- A single `settled` flag removes the duplicate error bubbles (`close` after
  `error` used to emit a second, negative-exit-code message).
- Termination always sends `session.status { isProcessing: false }`, so the
  "Processing…" indicator cannot get stuck when spawn fails before any event.
- Abort now settles as a normal outcome (no red error) and keeps the session
  marked `aborted`.
- `handleDshCommand` swallows the rejection because `runDsh` already reported
  it, avoiding a third duplicate from the outer websocket catch.

## Phase E — history discovery (shipped)

Refreshing the page dropped the session from the sidebar because discovery had
no dsh source. Implemented:

- `server/projects/dsh-sessions.ts`
  - decodes the artifact by **walking zstd frame headers** (one frame per
    append); Node's zstd API decodes only the first frame, so a magic scan
    would mis-split on a false positive
  - mirrors DSH's `projectKey()` cwd encoding and validates the result stays
    under `$DSH_HOME/sessions`
  - maps durable events to the provider message shape: real user turns only
    (`source.kind === 'user'`), reasoning → thinking, assistant text blocks,
    tool-call blocks / `tool/call`, `tool/result`
  - paginates newest-first like the other file-backed providers
  - caches metadata by mtime+size; session-id → directory index with a
    cold-start scan fallback
- wired into `discovery.ts` (`dshSessions`), `project-service.ts`,
  `session-service.ts` (all + `dsh` branches), `DshProvider`
  (`listSessions`/`getSession`/`getMessages`/`deleteSession`)
- sidebar/Tab/SplitView render the dsh logo; `projects.dshSession` i18n
- tests: `server/__tests__/dsh-sessions.test.ts` (multi-frame artifact,
  injected-context filtering, tool mapping, pagination, unknown session)

Verified against the live store: the worktree project yields 2 sessions with
titles and transcripts; the main repo session yields 1065 messages
(4 user / 20 assistant / 200 thinking / 421 tool_use / 420 tool_result).

### Follow-up: outline views

The outline panel showed "No entries" because the outline routes only
special-cased Claude (JSONL) and OpenCode (SQLite).

- `server/projects/dsh-outline.ts` builds the three outline views from the
  decoded durable log: linear (`user_only` / `with_reply` / `with_all_text` /
  `full`), a linear forest (DSH has no in-session branching), and raw events.
- `dsh-sessions.ts` exposes `getDshSessionRawEvents()` for the raw tab.
- `api-routes.ts` routes `provider === 'dsh'` to the new implementation for
  `/outline`, `/outline/tree`, and `/outline/raw`.
- Verified on the main repo session: `user_only` returns the 6 real user turns;
  `full` returns 1401 entries (30 text / 252 thinking / 560 tool_use /
  559 tool_result); raw exposes 2828 durable events.

### Follow-up: provider normalization

The first discovery probe returned `provider: "claude"` for dsh sessions, so
clicking one would have routed to the Claude runtime:

- `server/adapters/session-list-item.ts` `normalizeProvider()` fell back to
  `claude` for unknown values and omitted `dsh` (same omission in
  `session-service.normalizeSessionProvider`). Both now accept `dsh`.
- `session-orchestrator.ts` now accepts `dsh` as a valid provider, dispatches
  to `runDsh`, and no longer overwrites a plain dsh model id with `undefined`
  in the provider-defaults rewrite.
- message counts are always reported for dsh (the artifact is parsed anyway),
  instead of being zeroed for `includeMessageCount: false`.

## Follow-up: ACP runtime (interactive permissions)

The headless profile composes no approval answerer, so `ask` always resolves
`unavailable` and fails closed: out-of-workspace writes are denied and no
permission event can ever reach the UI. Only the ACP profile ships an answerer.

- `server/dsh-acp.ts`: NDJSON JSON-RPC client over `dsh --profile acp`
  - one process per turn; `session/new` on the first turn, `session/resume`
    afterwards (falling back to a new session when resume is refused)
  - maps `session/update` (`agent_message_chunk`, `agent_thought_chunk`,
    `tool_call`, `tool_call_update`) onto the existing `WsEvent` contract
  - bridges `session/request_permission` to `permission.request`, and answers
    it from the UI decision (`allow-once` / `reject-once`)
  - `session/cancel` for Stop; `session/close` flushes persistence before exit
  - model selection via `session/set_config_option`
- `ws-chat-handler`: prefers ACP, falls back to headless with a one-time
  degraded-mode notice; permission responses and abort/status/active-session
  reporting cover both runtimes.
- Verified against the real server: `initialize` and `session/new` succeed
  (the acp profile is auto-initialized by the launcher — no network needed),
  and the advertised model value is a JSON tuple
  (`["deepseek-official","deepseek-v4-flash"]`), not `provider/model`; the
  matcher handles both.
- Deferred: a long-lived connection (to remove the per-turn cold start) and
  history listing through `session/list` (still read from the zstd store).
