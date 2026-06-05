# S5: Conductor Session (Passive Triage)

**Status:** design (approved 2026-06-05)
**Author:** main session, paired with user
**Depends on:** [S3 Event Bus](./2026-06-04-s3-event-bus-design.md), [S4 Stuck Signals](./2026-06-04-s4-stuck-signals-design.md)
**Roadmap:** [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md) §6 row S5

---

## 1. Goal

When S4 detects a stuck signal, automatically spawn a short-lived Claude session that reads the signal + surrounding context, produces a structured triage recommendation, and writes it to `master_messages` as a `triage:*` row. User consumes results in the inbox (S6).

**Non-goals (MVP, per roadmap §7):**

- ❌ No `send_msg` to the stuck child session — passive only.
- ❌ No automatic abort / restart of stuck sessions.
- ❌ No multi-turn back-and-forth — single shot per batch.
- ❌ No human-in-the-loop approval before writing the triage row.

---

## 2. Event-Driven Flow

S4 does **not** emit bus events directly. The S3 hook on `masterMessagesDb.createMessage` re-emits *every* master_messages write as a bus row with `source='messages'`, `event_type='message_created'`, `payload={ type, priority, summary, status }`. Conductor identifies stuck signals by inspecting `payload.type` (which carries `stuck_signal:<sub>`), and identifies its own triage writes by `payload.type` starting with `triage:`.

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
  S4["S4 raiseSignal()"] -->|"createMessage(type='stuck_signal:<sub>', ...)"| MM["master_messages"]
  MM -->|"S3 hook emits source='messages'<br/>event_type='message_created'"| BUS["S3 event bus"]
  BUS -->|"subscribe sources=['messages']"| SUB["Conductor subscriber"]
  SUB -->|"payload.type startsWith 'stuck_signal:'?"| FILTER{"payload<br/>filter"}
  FILTER -->|"no (incl. triage:*)"| DROP["drop"]
  FILTER -->|"yes"| DEB["debouncer<br/>Map<row.session_id>"]
  DEB -->|"timer fires after debounce_seconds"| DRAIN["drain batch"]
  DRAIN --> HYDRATE["hydrate: fetch master_messages<br/>by row.source_pk for full details"]
  HYDRATE --> DEDUP["pre-LLM dedup<br/>(query latest triage:* by source_signal_id)"]
  DEDUP -->|"new or changed"| CTX["context builder"]
  DEDUP -->|"duplicate"| SKIP["skip"]
  CTX --> SPAWN["spawn Claude SDK call<br/>(model = severity-routed)"]
  SPAWN --> PARSE["validate JSON"]
  PARSE -->|"valid"| WRITE["createMessage(type='triage:<action>')<br/>details.source='conductor'"]
  PARSE -->|"invalid"| SWALLOW["log + skip (no row)"]
```

---

## 3. Module Layout

```
server/services/conductor/
  index.ts          subscriber + lifecycle (start/stop)
  config.ts         knowledge-config reader (typed snapshot)
  severity.ts       payload.type → severity mapping
  debouncer.ts      per-session Map<sessionId, {timer, signals[]}>
  hydrate.ts        fetch master_messages row by source_pk to recover full details
  dedup.ts          query latest triage:* by source_signal_id, hash compare
  context.ts        gather: signal + recent events + FL/PGE + chat tail
  spawner.ts        build prompt, pick model by severity, call anthropic.messages.create
  parser.ts         JSON schema validate
  writer.ts         createMessage(type='triage:<action>', details.source='conductor', ...)
  prompts/
    triage.md       prompt template
  types.ts          TriagePayload, BatchedSignal, HydratedSignal interfaces
```

Tests mirror the layout under `server/__tests__/regressions/conductor-*.test.ts`.

---

## 4. Configuration (knowledge-config.ts)

Mirrors the S4 pattern (CONFIG_ITEMS array). All keys live under the `conductor.*` namespace.

| Key | Default | Type | Purpose |
| --- | --- | --- | --- |
| `conductor.enabled` | `false` | boolean | Master switch. MVP ships disabled. |
| `conductor.debounce_seconds` | `10` | int | Per-session batch window. |
| `conductor.dedup_window_seconds` | `300` | int | Skip if prior triage for same source_signal_id within window. |
| `conductor.model_high` | `claude-opus-4-7` | string | Model for severity=high batches. |
| `conductor.model_normal` | `claude-sonnet-4-6` | string | Model for severity=normal/low batches. |
| `conductor.max_context_events` | `30` | int | Cap on events injected into prompt. |
| `conductor.max_context_chat_messages` | `20` | int | Cap on chat tail of target session. |
| `conductor.shutdown_grace_seconds` | `5` | int | Max wait on in-flight `messages.create` aborts during shutdown. |

Validation: all ints `>= 0`; model strings non-empty; bool strict.

`ConductorConfig` interface exported from `server/utils/knowledge-config.ts` (analog to `StuckSignalsConfig`). Enabled via the same settings surface the user already uses for S4's `stuck_signals.*` keys.

---

## 5. Severity Routing

Hardcoded `payload.type` → severity table in `severity.ts`:

| `payload.type` | Severity |
| --- | --- |
| `stuck_signal:idle` | normal |
| `stuck_signal:retry_loop` | normal |
| `stuck_signal:timed_out` | high |
| `stuck_signal:error_storm` | high |

A batch's effective severity = max of its members (high > normal > low). Effective severity selects `conductor.model_high` vs `conductor.model_normal`.

No `low` severity is produced by S4 detectors today; reserved for future detectors.

---

## 6. Debouncer

The subscriber receives `EventRow` objects (see S3 spec). For events that pass the payload filter (`payload.type.startsWith('stuck_signal:')`), the bucket key is `row.session_id` (the `from_session_id` of the originating master_messages write, set by `master-messages.ts:124`).

In-process `Map<sessionId: string, Bucket>` where:

```typescript
interface Bucket {
  timer: NodeJS.Timeout;        // .unref() to not block shutdown
  signals: BatchedSignal[];     // accumulated since first signal in window
  firstReceivedAt: number;      // epoch ms
}

interface BatchedSignal {
  source_signal_id: number;     // Number(row.source_pk) — master_messages.id
  session_id: string;           // row.session_id
  project_path: string;         // row.project_path
  payload_type: string;         // payload.type, e.g. 'stuck_signal:idle'
  priority: string;             // payload.priority
  summary: string;              // payload.summary
  received_at: number;          // epoch ms
}
```

Behavior:

- On incoming event passing the payload filter: build a `BatchedSignal` from the bus row, push to bucket, reset timer to `debounce_seconds`.
- On timer fire: drain bucket atomically (remove from Map, then process the drained array). Hydrate each signal via `hydrate.ts` (see §6.1) before passing to dedup.
- On `stopConductor()`: clear all timers; in-flight drains complete naturally (no forced abort).
- Signals with no `session_id` (theoretically possible but not produced by today's S4) fall into a `__no_session__` bucket; processed identically.

### 6.1 Hydration

`hydrate.ts` exports `hydrateSignal(s: BatchedSignal): HydratedSignal | null` which runs `SELECT * FROM master_messages WHERE id = ?` to recover the full `details` JSON that S4's sink wrote (signal-type-specific fields like `idle_seconds`, `retry_window_seconds`, `failure_types`, etc.). The bus `payload` only carries `{ type, priority, summary, status }`; the rich details live in the master_messages row.

Returns `null` if the row was deleted between bus emit and drain (race window: debounce_seconds). The signal is silently dropped from the batch in that case.

---

## 7. Pre-LLM Dedup

For each hydrated signal in a drained batch, query:

```sql
SELECT details FROM master_messages
WHERE type LIKE 'triage:%'
  AND json_extract(details, '$.source_signal_id') = ?
  AND created_at > datetime('now', ?)  -- '-<dedup_window_seconds> seconds'
ORDER BY created_at DESC LIMIT 1
```

Where `?` (first param) is `source_signal_id` = `Number(row.source_pk)` (the master_messages.id of the originating `stuck_signal:*` row, chosen because it persists past the 90-day event-table cleanup).

If a row exists, hash the **entire batch** as `sha1(stableStringify([...batch].sort((a,b) => a.source_signal_id - b.source_signal_id).map(s => ({ source_signal_id: s.source_signal_id, payload_type: s.payload_type, details: s.details }))))` — sort by `source_signal_id` first (so member reordering is stable), then project each signal to the identity tuple that actually participates in the hash. Compare to the prior triage's stored `source_signal_hash`. If unchanged, drop the signal from the batch.

Rationale: hashing only the last signal would miss the case where a multi-type batch was triaged, then a re-raise of an *earlier* signal type arrives alone — the alone-signal's hash would never match the multi-signal stored hash and dedup would silently never fire.

If the entire batch is dropped, no spawn happens.

`source_signal_hash` is stored on every `triage:*` row's `details` (computed at write time in writer.ts).

SQL detail: `datetime('now', ?)` requires the second param as a literal string like `'-300 seconds'`, not a unix timestamp. Writer constructs it as `` `-${cfg.dedup_window_seconds} seconds` ``.

**Race note:** the dedup SELECT and the eventual INSERT are not transactional. With per-session debounce, two parallel triages for the same source_signal_id are only possible across server restarts mid-debounce — acceptable for MVP. Documented as a known race in §13.

---

## 8. Context Builder

Inputs: drained + hydrated batch (1..N `HydratedSignal`s, all sharing `session_id`).

Outputs a `ConductorContext` object:

```typescript
interface ConductorContext {
  batch: HydratedSignal[];          // signals with full details
  target_session_id: string;        // row.session_id (bucket key)
  target_project_path: string;      // from any hydrated row
  recent_events: EventRow[];        // last N from events table for target_session
  fl_snapshot: FLSnapshot | null;   // if target_session has an active feature_list
  chat_tail: ChatMessage[];         // last M messages from target_session
  bus_snapshot: { subscriber_count: number; recent_events_count: number };
  session_missing: boolean;         // true if target session has been deleted
}
```

Lookups use existing DB helpers; no new tables. Cap counts via `conductor.max_context_events`.

**`chat_tail` data source (implementation choice):** the MVP loader reads from `master_messages WHERE from_session_id = ?` — i.e. the orchestration channel for the target session, projected into `ChatMessage` rows with `role='system'` and text formatted as `[<type>] <summary>`. This is **not** the raw conversation transcript. The raw transcript lives in per-session JSONL files indexed by `message_index` (FTS), which requires path resolution and is out of scope for S5. Implication: for orchestration sessions (Planner / Generator / Evaluator) the tail is rich because they communicate over `master_messages`; for ordinary chat sessions it will be sparse or empty. A future Phase can swap `loadChatTail` to read from `message_index`/JSONL without changing the `ChatMessage` shape or any caller. TODO is documented inline in `server/services/conductor/context.ts`.

If `session_missing === true`, the LLM is told this explicitly in the prompt (a regression test asserts the rendered prompt contains a "session no longer exists" line for that case).

---

## 9. Spawner

Single function `spawnTriageSession(ctx: ConductorContext): Promise<TriagePayload | null>`.

Prompt template (lives in `server/services/conductor/prompts/triage.md`):

```
You are the Conductor — a passive triage assistant for parallel Claude
sessions. The user has N sessions running and asked you to surface
which ones need attention.

A "stuck signal" was emitted for session <session_id>. Your job:
read the signal + context below and produce ONE structured triage
recommendation as JSON. Do not call any tools. Do not write files.
Do not message any sessions. Just return JSON.

## Signal batch
<json batch>

## Recent session events
<json events>

## Feature list state
<json fl_snapshot or "none">

## Chat tail
<json chat_tail>

## Output schema
{
  "severity": "high" | "normal" | "low",
  "recommended_action": "wait" | "abort_session" | "escalate_to_user"
                      | "investigate" | "merge_anyway" | "other",
  "target_session_id": "<echo>",
  "source_signal_id": "<echo of latest signal id>",
  "rationale": "<2-4 sentences>",
  "next_steps": [
    { "step": "<imperative>", "owner": "user" | "agent" | "system",
      "urgency": "now" | "soon" | "later" }
  ]
}
```

Spawning:

- Uses `@anthropic-ai/sdk` directly via `anthropic.messages.create(...)` (the same pattern `server/jobs/task-extraction.ts` already uses — no CCUI session is created, no SSE streaming, no UI session row).
- `model = severity === 'high' ? cfg.model_high : cfg.model_normal`
- `max_tokens` capped (default 2048 — JSON payload is small).
- `system` = the prompt template above; `messages` = a single user turn with the JSON context blocks.
- Tools disabled (this LLM call has no tools — pure text-in, text-out).
- Anthropic client cached module-level (matches `task-extraction.ts` cached-Anthropic pattern around lines 554–563).
- Each call gets a fresh `AbortController`; the controller is tracked in a module-level `Set<AbortController>` so `stopConductor()` can call `.abort()` on the survivors during shutdown grace. The spawner wraps the call in `try { ... } finally { set.delete(ctrl); }` so a long-running server doesn't leak controllers.

Rationale for SDK-direct over `new_session`: the user's earlier choice "Spawn short-lived session per batch" was a runtime-isolation decision, not a CCUI-session decision. A full CCUI session is heavyweight (DB row, SSE plumbing, MCP injection) and we don't need any of it — we have one prompt, one response, no tools. The SDK-direct path mirrors the existing task-extractor's design and is cheaper to test (mock `messages.create`).

The response's first text block is the JSON payload. Parser extracts it (strip code fences if present) and validates per §10.

---

## 10. Parser & Write

`parser.ts` validates the JSON payload against the schema:

- All required fields present.
- `severity` and `recommended_action` are in allowed enums.
- `target_session_id` and `source_signal_id` match what we sent (anti-confabulation).
- `next_steps` is a non-empty array, each item well-formed.

On success, `writer.ts` calls the existing `masterMessagesDb.createMessage` helper (no schema migration needed — we pack provenance into `details`):

```typescript
masterMessagesDb.createMessage(
  '__conductor__',                                       // fromSessionId sentinel
  '/Users/dingfei/Sources/claudecodeui/.claude-code-ui/ai-master',  // fromProjectPath
  `triage:${payload.recommended_action}`,                // type
  payload.rationale.slice(0, 200),                       // summary (first sentence-ish)
  {
    priority: payload.severity,        // 'low' | 'normal' | 'high' — overlaps with master_messages enum
    suggestedTarget: payload.target_session_id,
    details: {
      source: 'conductor',             // packed into details (no schema column)
      source_signal_id: payload.source_signal_id,
      source_signal_hash: hash(stableStringify([...batch].sort((a,b) => a.source_signal_id - b.source_signal_id).map(s => ({ source_signal_id: s.source_signal_id, payload_type: s.payload_type, details: s.details })))),
      batch_size: batch.length,
      triaged_at: new Date().toISOString(),
      severity: payload.severity,
      recommended_action: payload.recommended_action,
      target_session_id: payload.target_session_id,
      rationale: payload.rationale,
      next_steps: payload.next_steps,
    },
  }
);
```

Status defaults to `pending` (per init.sql:65); the S6 inbox UI will query by `type LIKE 'triage:%'` and respect the existing status enum (`pending | processing | handled | dismissed`). No new status value is introduced.

Note: writing through `createMessage` causes the S3 hook to emit a `source='messages'` bus event for this row with `payload.type='triage:<action>'`. The Conductor subscriber filter at §12 explicitly drops these.

On validation failure: log via `createLogger`, no row written. The next signal for the same session will retry on a fresh batch.

---

## 11. Failure Handling

| Failure | Behavior |
| --- | --- |
| Spawned session times out / errors | Log, no row. |
| LLM returns non-JSON | Log + raw response excerpt, no row. |
| JSON fails schema validation | Log + validation error, no row. |
| DB INSERT fails | Log, no row. (Will not crash subscriber.) |
| Subscriber callback throws | S3 event bus already isolates per-subscriber; log and continue. |

No retries on any failure. The system is self-healing: the next stuck_signal for the same session triggers a fresh batch attempt.

---

## 12. Loop Prevention

Both stuck-signal writes *and* triage writes hit `master_messages` and therefore both emit bus events with `source='messages'`. A `source`-based filter alone would loop. The defense is a **payload-predicate filter inside the subscriber callback**:

```typescript
function isStuckSignalEvent(row: EventRow): boolean {
  if (row.source !== 'messages') return false;
  if (row.event_type !== 'message_created') return false;
  const t = (row.payload as { type?: string } | null)?.type;
  return typeof t === 'string' && t.startsWith('stuck_signal:');
}
```

The subscriber drops everything else — including the bus events for its own `triage:*` writes (which would have `payload.type` starting with `triage:`).

**Audit test (§15 `conductor-loop.test.ts`):** synthesize a bus row with `source='messages'`, `event_type='message_created'`, `payload.type='triage:investigate'` and assert the subscriber callback short-circuits before reaching the debouncer (no bucket created, no spawner invoked).

**No source-based defense:** there is no `source='conductor'` or `source='triage'` because the S3 hook on master_messages always emits `source='messages'` regardless of writer (`server/database/master-messages.ts:122`). Any future migration that adds source differentiation would simplify this, but the payload predicate remains correct even then.

**Layering (impl note):** the filter implemented in `handleBusRow` is defense-in-depth — two checks fire on every bus row:

1. **Primary guard — `payload.type.startsWith('stuck_signal:')`.** This is what actually prevents loops today. Our own `triage:*` writes echo back with `payload.type='triage:<action>'`, which fails this check and is dropped before the debouncer.
2. **Forward-compat guard — `details.source === 'conductor'`.** Today's `master-messages.createMessage` does *not* include `details` in its S3 bus payload (`server/database/master-messages.ts:122` only emits `{ type, priority, summary, status }`), so this check is currently inert. If/when `createMessage` starts emitting `details` in its bus payload, this guard activates without further code change — any conductor-authored row will short-circuit even if a future signal type happens to share the `triage:` prefix or vice versa.

Either guard alone is sufficient for the present schema. Keeping both is cheap and survives schema evolution.

---

## 13. Concurrency

No locks. Multiple Conductor LLM calls may run in parallel:

- Per-session debounce already collapses signals from the same session into one bucket → one spawn per drained batch.
- Across-session parallelism is the *desired* behavior (different stuck sessions need triage simultaneously).
- The dedup query in §7 catches S4 *re-raises* of the same `source_signal_id` (S4 sink UPSERTs by `(from_session_id, type, status='pending')` and skips the S3 emit on update, so re-raises are rare anyway — see `server/services/stuck-signals/sink.ts:43-58`).
- **Known race (accepted for MVP):** if the server restarts mid-debounce and an old batch + a new batch land within `dedup_window_seconds`, two triage rows for the same `source_signal_id` may be written. Acceptable because (a) UI can dedupe on display, (b) the second row is informationally redundant, not corrupting. Documented as TODO for v2.

---

## 14. Lifecycle

In `server/index/server-lifecycle.ts`, wired immediately after `startStuckSignals()` in startup and just before `stopStuckSignals()` in shutdown (reference by function name, not line number, since lines drift across sprints):

```typescript
// startup: after startStuckSignals()
const conductorHandle = await startConductor();

// shutdown: before stopStuckSignals()
await stopConductor(conductorHandle);
```

`startConductor()`:

1. Read `conductor.enabled`. If false, return a no-op handle (no subscriber registered).
2. Read full `ConductorConfig` snapshot via `config.ts`.
3. Register subscriber on event bus with `subscribe({ sources: ['messages'] }, callback)`. The callback runs the §12 payload predicate before doing anything else.
4. Return `{ stop, getState }` handle.

`stopConductor(handle)`:

1. Unsubscribe from the bus.
2. Clear all debounce timers and drop pending buckets.
3. For each `AbortController` in the in-flight set (§9), call `.abort()` — this rejects the corresponding `messages.create` promise; its catch path is "swallow + log" so no triage row is written.
4. Bound the wait for in-flight rejections: `await Promise.race([Promise.allSettled(inflight), sleep(cfg.shutdown_grace_seconds * 1000)])`. (`Promise.allSettled` alone has no timeout.) Promises that don't settle within the grace are simply abandoned; the process exits.

Idempotent: second call to `startConductor` while one is already running returns the existing handle; second `stop` is a no-op.

---

## 15. Test Plan

Regression tests in `server/__tests__/regressions/`:

| File | Coverage |
| --- | --- |
| `conductor-boot.test.ts` | start/stop idempotent; disabled → no subscriber registered; AbortControllers aborted on stop |
| `conductor-config.test.ts` | all 8 keys validated; bad values rejected |
| `conductor-severity.test.ts` | `payload.type` → severity mapping table; batch max severity |
| `conductor-debouncer.test.ts` | bucket key = `row.session_id`; timer reset on new signal; drain atomic; hydration race (deleted row returns null and is dropped) |
| `conductor-dedup.test.ts` | query by `source_signal_id` (master_messages.id); hash compare; skip duplicate; allow change after window |
| `conductor-parser.test.ts` | JSON validation; schema enums; echo-field anti-confabulation |
| `conductor-loop.test.ts` | bus row `source='messages'` + `payload.type='triage:investigate'` short-circuits before debouncer; assert spawner mock NEVER invoked |
| `conductor-context.test.ts` | `session_missing=true` produces prompt containing "session no longer exists"; max_context_events cap honored |
| `conductor-e2e.test.ts` | synthetic stuck_signal bus event → debounce → hydrate → mock spawn → assert `createMessage('triage:investigate', ...)` called with correct details payload |

Spawner is mocked in all tests (no real LLM calls). The e2e test uses `jest.unstable_mockModule` on `@server/services/conductor/spawner.ts` to inject a fake `spawnTriageSession`.

---

## 16. Out of Scope (deferred)

- **Rate limiting per user / per hour.** No knob in MVP. If runaway spend observed, add `conductor.max_per_hour` later. **Until then**: writer.ts hardcodes a threshold of `20` and after a successful INSERT runs `SELECT count(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at > datetime('now','-1 hour')`. If `> 20`, emit `log.warn('conductor.high_volume', { count_last_hour })`. The count query lives in the same `try/catch` as the INSERT so a failed count never blocks the write. `// TODO: promote 20 to conductor.warn_threshold when needed`.
- **Replay / backfill of past stuck signals.** Conductor processes only events fired while it's running.
- **Cross-signal correlation across sessions.** Each session's bucket is independent. No "two sessions stuck on the same shared resource" detection.
- **Active intervention (abort/restart).** Roadmap §7 reserves this for v2.
- **Triage history UI.** Belongs to S6 inbox.

---

## 17. Acceptance Criteria

1. `conductor.enabled=true` + S4 emits a `stuck_signal:idle` → within `debounce_seconds + spawn time` a `triage:*` row appears in `master_messages` for the target session.
2. **Conductor-side dedup**: two stuck_signal bus events with the *same* `source_pk` (master_messages.id) arriving in **separate drain cycles** (event #1 → wait `debounce_seconds + spawn_time` → event #2) produce exactly one triage row. Test must inject the second event directly into the subscriber bypassing S4's UPSERT short-circuit, since S4 normally suppresses the second emit — see §13. (Two events in the *same* batch produce one triage row by debouncing, not by dedup.)
3. A high-severity signal (e.g. `timed_out`) routes to `conductor.model_high`; an `idle` signal routes to `conductor.model_normal`. Verified via spy on spawner.
4. LLM returning malformed JSON produces a log entry and no row; the next signal still produces a row.
5. `conductor.enabled=false` → no subscriber registered, no triage rows ever written.
6. Loop prevention: a synthetic bus event with `source='messages'` + `payload.type='triage:investigate'` does NOT cause the subscriber to spawn (asserted via spawner mock call count = 0).
7. `npm run check` clean; all 9 regression test files pass under `node --experimental-vm-modules`.

---

## 18. Open Decisions

None at design freeze. All deferrals listed in §16.
