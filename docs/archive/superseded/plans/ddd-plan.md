---
kind: plan
status: done
owner: dingfei
created: 2026-02-13
updated: 2026-02-25
archived_from: docs/ddd/PLAN.md
---

# DDD / Type System Consolidation Plan (Executable)

**Created**: 2026-02-12  
**Status**: Draft (living plan)

This plan turns the DDD/typing recommendations into **checkable steps**. It is intentionally scoped to reduce `any` by fixing **boundaries and contracts first**, then expanding into richer domain models.

## Principles (Non-Negotiable)

1. **Single source of truth for contracts**: avoid adding a new parallel “types universe”.
2. **Boundary-first**: external data is `unknown` until validated.
3. **Minimize “open shapes”**: avoid `[key: string]: any`; prefer explicit fields + `extra?: Record<string, unknown>` if required.
4. **Incremental migration**: run new + legacy in parallel only as long as needed, with a clear deletion plan.

## Current Problems This Plan Targets

- Multiple overlapping type sources (examples):
  - `types/domain.d.ts`
  - `src/types/domain.d.ts`
  - `src/types/components.d.ts`
  - `src/types/messageHandlers.ts`
- Provider-aware WS message routing (`claude-*` / `cursor-*` / `codex-*`) leaks upstream formats into UI logic.
- `any` is used as glue at the boundaries, causing type information to evaporate down the stack.

## Milestones & Definition of Done (DoD)

### Milestone 0 — Baseline & Inventory (0.5 day)

**Goal**: make progress measurable and prevent duplicate effort.

**Tasks**

- Capture baseline metrics:
  - current `@typescript-eslint/no-explicit-any` count
  - top N hotspots (files/dirs) by `any` count
- Map message flow for WS:
  - server emit → client router → handlers → UI model

**DoD**

- A short baseline section exists in this doc (or an appendix) with date + counts.
- A “hotspots” list exists with top files/dirs.

#### Baseline (2026-02-12)

Scope: `src/`, `server/`, `types/` (excludes `node_modules/`, `dist/`, etc).

Reproduce:

```bash
# no-explicit-any warnings count (scoped to src/server like the lint script)
npx eslint src server -f json --max-warnings 99999 > /tmp/eslint-report.json
node -e "const fs=require('fs'); const r=JSON.parse(fs.readFileSync('/tmp/eslint-report.json','utf8')); console.log(r.flatMap(f=>f.messages||[]).filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any').length)"

# open-shape counters (approx)
rg "\\bany\\b" src server types | wc -l
rg "\\[key: string\\]: any" src server types | wc -l
rg "Record<string, any>" src server types | wc -l
```

**Counts**

| Metric                                        | Value | How measured                                               |
| --------------------------------------------- | ----: | ---------------------------------------------------------- |
| `@typescript-eslint/no-explicit-any` warnings |  1286 | `eslint src server` (JSON report)                          |
| `any` token occurrences (approx)              |  1391 | `rg "\\bany\\b" src server types` (line hits)              |
| Open index signature (`[key: string]: any`)   |   126 | `rg "\\[key: string\\]: any" src server types` (line hits) |
| Open map type (`Record<string, any>`)         |    42 | `rg "Record<string, any>" src server types` (line hits)    |

**Top hotspots (by ESLint `no-explicit-any`)**

| Warnings | File                                                |
| -------: | --------------------------------------------------- |
|       73 | `src/features/chat/components/ChatInterface.tsx`    |
|       71 | `src/hooks/useSidebar.ts`                           |
|       27 | `src/features/chat/components/MessageComponent.tsx` |
|       24 | `server/index/file-operations.ts`                   |
|       24 | `server/providers/cursor/index.ts`                  |
|       24 | `src/hooks/useWizardState.ts`                       |
|       23 | `src/components/ModalsAndOverlays.tsx`              |
|       20 | `server/index/api-routes.ts`                        |
|       20 | `src/features/chat/hooks/useMessageProcessor.ts`    |
|       19 | `src/hooks/useProviderState.ts`                     |

**Top hotspots (open shapes)**

`[key: string]: any`:

| Hits | File                                              |
| ---: | ------------------------------------------------- |
|    6 | `src/features/git/hooks/useGitOperations.ts`      |
|    6 | `src/features/chat/hooks/useMessageProcessor.ts`  |
|    5 | `src/types/components.d.ts`                       |
|    5 | `src/features/chat/hooks/useSessionLoader.ts`     |
|    4 | `src/hooks/useCommandHandling.ts`                 |
|    4 | `src/features/chat/hooks/useSessionManagement.ts` |

`Record<string, any>`:

| Hits | File                                                              |
| ---: | ----------------------------------------------------------------- |
|    5 | `types/domain.d.ts`                                               |
|    5 | `server/providers/base-provider.ts`                               |
|    4 | `types/README.md`                                                 |
|    3 | `src/handlers/messageHandlers/claude/permissionRequestHandler.ts` |
|    2 | `server/routes/cursor/sessions.ts`                                |
|    2 | `server/providers/index.ts`                                       |

---

#### Updated Baseline (2026-02-13)

After completing Milestones 4-6 tasks:

| Metric                                        | Before | After | Change | Notes                                        |
| --------------------------------------------- | -----: | ----: | -----: | -------------------------------------------- |
| `@typescript-eslint/no-explicit-any` warnings |   1286 |  1185 |   -101 | Reduced by removing `any` from WS boundaries |
| Total ESLint problems                         |      - |  1261 |      - | 0 errors, 1261 warnings                      |

Key improvements:

- Removed `[key: string]: any` from `WebSocketData` interface
- Replaced `any` with `unknown` in `MessageHandlerDeps`
- Replaced `any` with `unknown` in message handler types
- Added proper types to WS event schemas (projects, changedFile)
- Created View Model layer for UI-specific types
- Created tool typing registry with Zod schemas

---

### Milestone 1 — WebSocket Contract Draft (Phase 0/1) (0.5–1 day)

**Goal**: define the provider-agnostic WS contract (and rules) before touching implementation.

**Primary doc**

- `docs/ddd/WS-CONTRACT.md`

**Tasks**

- Agree on event taxonomy (example: `chat.delta`, `chat.message`, `chat.tool_call`, `chat.tool_result`, `session.status`, etc.).
- Decide which fields are required (e.g. whether `sessionId` is always required for chat events).
- Decide how tool payloads are typed:
  - default: `unknown`
  - optional: registry-based typing for known tools

**DoD**

- Contract has a stable discriminated union + clear boundary rules.
- A “compatibility strategy” exists (how legacy `claude-*` etc co-exist during migration).

---

### Milestone 2 — Shared Types + Validation Layer (1–2 days)

**Goal**: create a single importable `.ts` module for the contract and validation at boundaries.

**Implementation sketch (not code yet)**

- Create a new shared module (location to decide) such as:
  - `shared/ws-contract/` (if shared runtime code is desired), or
  - `src/ws/contract.ts` + `server/ws/contract.ts` (if duplication is acceptable short-term)
- Provide:
  - `type WsEvent = ...`
  - `parseWsEvent(input: unknown): WsEvent` (runtime validation)

**Decisions to make**

- Validation library:
  - Option A: Zod/Valibot (good DX, adds dependency)
  - Option B: hand-written type guards (no deps, more code)

**DoD**

- Both server and client compile using the same exported `WsEvent` type.
- Boundary code paths no longer accept `any` for “raw message” (use `unknown` + parser).

---

### Milestone 3 — Server: Provider Adapters → Contract Events (2–4 days)

**Goal**: contain provider-specific formats in the server and emit contract events only.

**Target area**

- WS server handler(s), e.g. `server/index/ws-chat-handler.ts` and related provider integration.

**Tasks**

- Introduce adapter functions:
  - `toWsEventFromClaude(...)`
  - `toWsEventFromCursor(...)`
  - `toWsEventFromCodex(...)`
- Ensure all emitted WS messages match `WsEvent`.
- Keep legacy event emission only if needed for a short compatibility window.

**DoD**

- A dev session can run with the client consuming contract events for the main chat flows:
  - streaming deltas
  - final assistant messages
  - tool call + tool result
  - session status updates

**Risks / Mitigations**

- Streaming formats differ; start with minimum needed for UI behavior, then expand.
- Keep a fallback path to emit legacy events behind a feature flag during transition.

---

### Milestone 4 — Client: Contract Router + Dual-Stack Migration (2–5 days)

**Goal**: move the client from provider-prefix routing to `WsEvent` routing.

**Target area**

- Current router: `src/handlers/messageHandlers/index.ts`
- Types: `src/types/messageHandlers.ts`
- Handlers: `src/handlers/messageHandlers/*`

**Tasks**

- Add a new router `handleWsEvent(event: WsEvent, deps: ...)`.
- Map `WsEvent` → UI state updates (chat messages, tool messages, status).
- Run dual-stack:
  - If event matches new contract: use new router.
  - Else: fall back to legacy provider handlers (temporary).

**DoD**

- UI works using the new contract for primary chat flows.
- Legacy handlers are not required for normal operation (kept only for compatibility/backfill).

---

### Milestone 5 — Delete Legacy WS Protocol (1–2 days)

**Goal**: remove `claude-*`/`cursor-*`/`codex-*` WS event dependence from the frontend.

**Status**: Completed (2026-02-24)

**Tasks**

- Remove legacy router branches and redundant per-provider message types where superseded.
- Simplify `src/types/messageHandlers.ts` to reference `WsEvent` (or replace it).
- Remove “format leakage” logic (e.g. handlers interpreting other providers’ formats).

**DoD**

- No UI code depends on provider-prefixed WS event types for routing.
- `any` reductions are observable in WS-related code.

#### Status update (2026-02-24)

- Server: WebSocket outbounds are contract-only (`WsEvent`); internal code no longer constructs legacy `type` payloads (e.g. `session-status`, `active-sessions`, `projects_updated`, `loading_progress`, `token-budget`).
- Server: WS adapters are limited to provider/raw (`claude-*`/`cursor-*`/`codex-*`) → `WsEvent` mapping.
- Client: WebSocket boundary validates `unknown` → `WsEvent` and drops non-contract messages.

---

### Milestone 6 — Domain Models, DTOs, and View Models (ongoing, in slices)

**Goal**: once boundaries are stable, expand into richer domain modeling without creating parallel type systems.

**Tasks**

- Identify stable bounded contexts:
  - Chat/session/project/taskmaster/settings
- Create explicit mapping layers:
  - DTO (API/DB) → Domain → View Model
- Gradually tighten tool typing via a registry for known tools.

**DoD**

- Each slice ships with:
  - types + mapping functions
  - deletion of equivalent legacy/open shapes
  - updated docs + examples

## Acceptance Metrics (Progress Tracking)

Track these per milestone:

- `@typescript-eslint/no-explicit-any` count (overall and in target directories)
- Count of “open shape” occurrences:
  - `[key: string]: any`
  - `Record<string, any>`
- Number of WS event types:
  - legacy provider-prefixed vs contract types
- UI behavior parity:
  - streaming
  - tool call/result rendering
  - session switching + status updates

## Notes / Open Questions

- Where should the shared contract live to be imported by both server and client without build friction?
- Do we introduce a runtime schema validator dependency (Zod/Valibot) or keep guard functions?
- Do we need a feature flag for switching WS protocol on/off during rollout?
