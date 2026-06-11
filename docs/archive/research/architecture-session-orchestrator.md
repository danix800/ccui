---
kind: spec
status: accepted
owner: dingfei
created: 2026-05-31
updated: 2026-05-31
archived_from: docs/architecture/session-orchestrator.md
---

# Session Orchestrator

The session orchestrator owns the business logic for creating Claude (or
Cursor / Codex / OpenCode) sessions and for sending messages to existing
sessions. It exists so callers — Express routes, the harness watchdog, the
harness routes — can drive session lifecycle through in-process function
calls instead of HTTP self-loops.

## Public API

- `getSessionOrchestrator(): SessionOrchestrator` — accessor; throws if not
  initialized.
- `initSessionOrchestrator(deps, broadcaster): SessionOrchestrator` —
  one-time init from `server/index.ts` after the WebSocket server exists.
- `SessionOrchestrator.createSession(input)` — kicks off a new session,
  returns `{ requestId, appSessionId, status: 'starting' }`. The query runs
  in the background; pending state is queryable via `getPendingRequest`.
- `SessionOrchestrator.sendMessage(rawSessionId, input)` — resume an
  existing session with a message. Handles both "pushable input" (active
  SDK session) and "fresh query" paths.
- `SessionOrchestrator.getPendingRequest(requestId)` — read in-flight
  session-creation state (status / sessionId / error).
- `SessionOrchestrator.setBroadcaster(fn)` — inject the WebSocket
  broadcaster; called once by `initSessionOrchestrator`.

## Callers

```
server/routes/internal/sessions.ts — POST /sessions/create
                                   — GET  /sessions/request/:requestId
                                   — POST /sessions/:sessionId/message
server/harness/routes/harness.ts   — notifyPlannerOfUnblock
                                   — dispatchAutoGenerator
server/harness/watchdog.ts         — generator-timeout notify
                                   — stale-handoff notify
```

Routes call the orchestrator and translate the result to HTTP responses.
Harness modules call the orchestrator directly — they never hit
`http://localhost:${port}/api/internal/sessions/...`.

## Broadcaster injection

The orchestrator does not import `ws` directly. Instead it accepts a
`Broadcaster` function (`(data, appSessionId) => void`) via
`setBroadcaster`, supplied at startup by `server/index.ts` via
`buildGlobalBroadcaster(wss)` from
`server/services/session-orchestrator-broadcaster.ts`. This keeps the
service itself wss-free and unit-testable, and isolates the
provider-sessionId rewrite + contract-event translation logic in one
place.

## ESLint guard

`eslint.config.mjs` enforces that no file under `server/harness/` can
contain a string literal or template chunk matching
`http://localhost.*api/internal/sessions`. This prevents the loopback-HTTP
anti-pattern from coming back.

## History

Pre-Sprint-5: `/sessions/create` and `/sessions/:id/message` business
logic was inlined in Express handlers, and harness modules called the
routes back via `fetch('http://localhost:${process.env.PORT}/api/internal/sessions/...')`.
This worked when `dev-manager` allocated port 3000, but silently failed
when port 3000 was taken (`server/index.ts` would roll to 3001 while
`process.env.PORT` stayed `3000`).

Sprint 5 extracted the handlers into this orchestrator, cut all four
harness loopback sites over to in-process calls, deleted the four
`process.env.PORT || '3456'` hardcodes, and added the ESLint guard.
