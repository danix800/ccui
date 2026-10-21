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

| dsh event | fields | mapped to |
|---|---|---|
| `session` | `sessionId`, `cwd` | `session.created` |
| `status` | `phase`: turn_start/step_start/step_end/turn_end, `turn`, `step`, `reason` | `session.status` |
| `thinking` | `text` | `chat.delta` (kind=thinking) |
| `text` | `text` | `chat.delta` (kind=message) |
| `tool_call` | `callId`, `tool`, `input` | `chat.tool_call` |
| `tool_result` | `callId`, `status`, `result` | `chat.tool_result` |
| `final` | `text` | commit `chat.message` + `session.status(false)` |
| `error` | `message` | `error` |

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

| File | Change |
|---|---|
| `shared/modelConstants.ts` | `DSH_MODELS`, `ModelSystem` += `dsh` |
| `shared/models/core/session.ts` | `SessionProviderSchema` += `dsh` |
| `shared/models/core/settings.ts` | `ProviderTypeSchema` += `dsh` |
| `shared/models/ws/events.ts` | 6 provider enums += `dsh` |
| `shared/models/ws/commands.ts` | `WsDshCommandSchema` + union |
| `server/dsh-cli.ts` | **new** — spawn, NDJSON parse, map, abort, active registry |
| `server/providers/dsh/index.ts` | **new** — `BaseProvider` impl (availability + session ops) |
| `server/providers/index.ts` | register `dsh` |
| `server/index/ws-chat-handler.ts` | `dsh-command` dispatch, abort, status, active sessions |
| `server/services/session-service.ts` | provider normalize + discovery branch |
| `server/services/app-session-service.ts` | provider union |
| `server/adapters/session-list-item.ts` | provider enum |
| `server/routes/agent/agent-endpoint.ts` | provider whitelist (leave unsupported → 400) |
| `src/hooks/useProviderState.ts` | dsh model state |
| `src/features/chat/components/EmptyStateView.tsx` | dsh card + model dropdown |
| `src/features/chat/components/ChatInput/useMessageSubmit.ts` | `dsh-command` submit |
| `src/features/chat/hooks/useProviderBranding.ts` | dsh logo/name |
| `src/components/DshLogo.tsx` | **new** |
| `src/features/chat/components/ChatInterface.tsx` | pass dshModel through |
| i18n `chat.json` (en, zh-CN) | provider info + ready prompt |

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


