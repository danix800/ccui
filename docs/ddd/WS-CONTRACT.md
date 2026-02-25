# Provider-Agnostic WebSocket Contract (Continuous Improvement)

**Created**: 2026-02-12  
**Status**: Draft (living document)

## Why This Doc Exists

We currently have multiple overlapping “models” and message types across:

- server WebSocket handler(s)
- client WebSocket handlers
- UI view models / component props

Even if upstream providers are “normalized”, the repo still routes and processes messages by provider prefixes (`claude-*`, `cursor-*`, `codex-*`). This leaks provider specifics into the UI layer and encourages `any`/open shapes as glue.

Goal: define **one provider-agnostic WebSocket contract** that becomes the single source of truth for message flow into the frontend.

## Current State (Observed)

- Client routes by `type` prefix: `claude-*` / `cursor-*` / `codex-*`.
- Message payload shapes differ by provider.
- Types for these messages live in multiple places and frequently use `any` for `data`, tool input/output, and callbacks.

## Target State

Server emits a **single discriminated union** of WebSocket events (provider-agnostic). Provider differences are handled in a server-side adapter layer.

### Source of Truth (Implemented)

The implemented contract (runtime-validated with Zod) lives in:

- `shared/models/ws/events.ts`
- `shared/models/ws/validators.ts`

Docs in this file are descriptive; when in doubt, defer to the shared schema.

### Suggested Event Union (Sketch)

This is intentionally small and composable; expand only when required by actual UI needs.

```ts
export type WsEvent =
  | WsChatDeltaEvent
  | WsChatMessageEvent
  | WsChatToolCallEvent
  | WsChatToolResultEvent
  | WsSessionCreatedEvent
  | WsSessionStatusEvent
  | WsProjectsUpdatedEvent
  | WsSessionsActiveEvent
  | WsTokenBudgetEvent
  | WsSystemProgressEvent
  | WsPermissionEvents
  | WsTaskMasterEvents
  | WsErrorEvent;

export interface WsBaseEvent {
  type: WsEvent['type'];
  sessionId?: string;
  timestamp?: number;
}

export interface WsChatDeltaEvent extends WsBaseEvent {
  type: 'chat.delta';
  kind: 'message' | 'thinking';
  delta: string;
}

export interface WsChatMessageEvent extends WsBaseEvent {
  type: 'chat.message';
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface WsChatToolCallEvent extends WsBaseEvent {
  type: 'chat.tool_call';
  toolCallId: string;
  toolName: string;
  input: unknown;
}

export interface WsChatToolResultEvent extends WsBaseEvent {
  type: 'chat.tool_result';
  toolCallId: string;
  output: unknown;
  isError: boolean;
}

export interface WsSessionStatusEvent extends WsBaseEvent {
  type: 'session.status';
  provider: 'claude' | 'cursor' | 'codex';
  isProcessing: boolean;
}

export interface WsSessionCreatedEvent extends WsBaseEvent {
  type: 'session.created';
  sessionId: string;
  provider?: 'claude' | 'cursor' | 'codex';
  providerSessionId?: string;
  model?: string;
  cwd?: string;
}

export interface WsProjectsUpdatedEvent extends WsBaseEvent {
  type: 'projects.updated';
}

export interface WsSessionsActiveEvent extends WsBaseEvent {
  type: 'sessions.active';
  sessions: Array<{
    provider: 'claude' | 'cursor' | 'codex';
    sessionId: string;
    status?: string;
    startedAt?: string;
    startTime?: number;
    projectPath?: string | null;
    lastUserInput?: string | null;
  }>;
}

export interface WsTokenBudgetEvent extends WsBaseEvent {
  type: 'token.budget';
  used: number;
  limit: number;
  remaining: number;
}

export interface WsSystemProgressEvent extends WsBaseEvent {
  type: 'system.progress';
  progress?: number;
  step?: string;
  loadId?: string;
  total?: number;
  current?: number;
  phase?: string;
  message?: string;
}

export type WsPermissionEvents =
  | {
      type: 'permission.request';
      provider?: 'claude' | 'cursor' | 'codex';
      requestId: string;
      toolName: string;
      input: unknown;
      fileBasedHook?: boolean;
    }
  | {
      type: 'permission.cancelled';
      provider?: 'claude' | 'cursor' | 'codex';
      requestId: string;
      reason?: string;
    }
  | {
      type: 'permission.auto_allowed';
      provider?: 'claude' | 'cursor' | 'codex';
      toolName: string;
      reason?: string;
    }
  | {
      type: 'permission.auto_denied';
      provider?: 'claude' | 'cursor' | 'codex';
      toolName: string;
      reason?: string;
    }
  | {
      type: 'permission.timeout_fallback';
      provider?: 'claude' | 'cursor' | 'codex';
      originalRequestId: string;
      toolName?: string;
      message?: string;
    };

export type WsTaskMasterEvents =
  | {
      type: 'taskmaster-project-updated';
      projectName: string;
      taskMasterData: unknown;
      timestamp: string;
    }
  | { type: 'taskmaster-tasks-updated'; projectName: string; tasksData: unknown; timestamp: string }
  | { type: 'taskmaster-mcp-status-changed'; mcpStatus: unknown; timestamp: string }
  | { type: 'taskmaster-update'; updateType: string; data: unknown; timestamp: string };

export interface WsErrorEvent extends WsBaseEvent {
  type: 'error';
  error: string;
}
```

Notes:

- Tool `input/output` use `unknown` by default. Strong typing can be added incrementally via a tool registry (known tools are typed; unknown tools remain `unknown`).
- `sessionId` should be present for chat-related events; make it required once the contract stabilizes.

## Boundary Rules

1. **All incoming WebSocket data is `unknown` until validated** (even if “server-normalized”).
2. Validation happens at the boundary; internal code consumes typed `WsEvent` only.
3. Avoid “open objects” (`[key: string]: any`) in the contract. If extra data is needed, add explicit fields or an `extra?: Record<string, unknown>`.

## Migration Plan (Practical)

1. **Introduce the contract types** in a shared module (prefer `.ts` module over ambient `.d.ts`).
2. Server: adapt provider-specific events into `WsEvent` and emit the new event types.
3. Client: add a new router for `WsEvent` while keeping legacy provider handlers temporarily.
4. Remove legacy `claude-*` / `cursor-*` / `codex-*` event emissions once the UI is fully migrated.

## Provider Onboarding Checklist (Claude/Cursor/Codex + Future: Cline/OpenCode/…)

When adding a new external AI tool/provider, treat its raw messages as **untrusted and unstable**. The onboarding goal is to keep instability inside the adapter and make the rest of the app consume only `WsEvent`.

**Requirements**

1. **Adapter function exists**
   - `parseProviderEvent(input: unknown): WsEvent[]` (or `WsEvent | WsEvent[]`)
   - No raw provider event shape escapes the adapter boundary.
2. **Runtime validation**
   - Validate the provider payload shape you rely on (even if SDK types exist).
   - Fail closed (emit `error` event or drop with telemetry), not `any`.
3. **Sample corpus (golden fixtures)**
   - Record representative raw events for:
     - streaming deltas
     - final messages
     - tool call + tool result
     - errors
     - session lifecycle/status
   - Include edge cases: empty content, multi-block content, tool failures, partial/malformed frames.
4. **Contract tests**
   - For each sample input, assert the adapter output matches `WsEvent` and preserves the intended UI semantics.
   - When upstream changes break formats, tests should fail in one place (the adapter).
5. **Minimal contract extension**
   - If the UI needs new info, extend `WsEvent` explicitly.
   - Avoid `[key: string]: any`; if unavoidable, use `extra?: Record<string, unknown>` and document consumers.

## Sample Corpus Guidelines (How To “Know” The Model)

Because provider message formats evolve, the “truth” should come from **observed samples** rather than assumptions.

**What to capture**

- Raw provider event payloads at the adapter entry (before transformation).
- Provider version / runtime mode if available (CLI/SDK, streaming mode, etc).
- High-level label for the sample (e.g. `delta`, `tool_call`, `tool_result`, `error`).

**Where to store**

- Keep samples under a predictable path (example):
  - `docs/ddd/ws-samples/<provider>/YYYY-MM-DD/<category>.json`
- Samples should be small and redacted; prefer multiple small files over one giant capture.

**Privacy / Security**

- Redact secrets/tokens, filesystem paths, and user content where required.
- If redaction would destroy usefulness, store only in a restricted location and reference it from this doc.

## Contract Testing Strategy (Record/Replay)

**Goal**: detect upstream format changes quickly and keep fixes localized.

**Recommended pattern**

- Unit test the adapter with recorded samples:
  - Input: `unknown` raw provider payload
  - Output: `WsEvent[]`
  - Assertions:
    - event `type` discrimination works
    - required fields present (`sessionId`, `delta`, `toolCallId`, etc as decided)
    - tool payloads remain `unknown` unless explicitly typed
    - error handling emits `error` event with helpful message

**Change management**

- When a provider updates its format:
  1. add new samples
  2. update adapter
  3. (only if necessary) evolve the contract with a documented reason

## Decision Log

- 2026-02-12: Prefer “contract-first at the WebSocket boundary” as the initial consolidation point because it spans server → client and is the biggest amplifier of `any`.
