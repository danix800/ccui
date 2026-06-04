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

```mermaid
%%{init: {'theme': 'dark'}}%%
flowchart LR
  S4["S4 detector"] -->|"emit stuck_signal:idle|retry_loop|timed_out|error_storm"| BUS["S3 event bus"]
  BUS -->|"subscribe: source=stuck_signals"| SUB["Conductor subscriber"]
  SUB --> DEB["debouncer Map<session_id>"]
  DEB -->|"timer fires after debounce_seconds"| DRAIN["drain batch"]
  DRAIN --> DEDUP["pre-LLM dedup<br/>(query latest triage:* by source_signal_id)"]
  DEDUP -->|"new or changed"| CTX["context builder"]
  DEDUP -->|"duplicate"| SKIP["skip"]
  CTX --> SPAWN["spawn Claude session<br/>(model = severity-routed)"]
  SPAWN --> PARSE["validate JSON"]
  PARSE -->|"valid"| WRITE["INSERT master_messages<br/>type='triage:<action>'"]
  PARSE -->|"invalid"| SWALLOW["log + skip (no row)"]
```

---

## 3. Module Layout

```
server/services/conductor/
  index.ts          subscriber + lifecycle (start/stop)
  config.ts         knowledge-config reader (typed snapshot)
  severity.ts       subtype → severity mapping (table + config override)
  debouncer.ts      per-session Map<session_id, {timer, signals[]}>
  dedup.ts          query latest triage:* by source_signal_id, hash compare
  context.ts        gather: signal + recent events + FL/PGE + chat tail
  spawner.ts        build prompt, pick model by severity, call new_session
  parser.ts         JSON schema validate → INSERT triage row
  types.ts          TriagePayload, TriageRow, BatchedSignal interfaces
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

Validation: all ints `>= 0`; model strings non-empty; bool strict.

`ConductorConfig` interface exported from `server/utils/knowledge-config.ts` (analog to `StuckSignalsConfig`).

---

## 5. Severity Routing

Hardcoded subtype → severity table in `severity.ts`:

| Stuck signal subtype | Severity |
| --- | --- |
| `stuck_signal:idle` | normal |
| `stuck_signal:retry_loop` | normal |
| `stuck_signal:timed_out` | high |
| `stuck_signal:error_storm` | high |

A batch's effective severity = max of its members (high > normal > low). Effective severity selects `conductor.model_high` vs `conductor.model_normal`.

No `low` severity is produced by S4 detectors today; reserved for future detectors.

---

## 6. Debouncer

In-process `Map<sessionId: string, Bucket>` where:

```typescript
interface Bucket {
  timer: NodeJS.Timeout;        // .unref() to not block shutdown
  signals: BatchedSignal[];     // accumulated since first signal in window
  firstReceivedAt: number;      // epoch ms
}
```

Behavior:

- On incoming `stuck_signal:*`: push to bucket, reset timer to `debounce_seconds`.
- On timer fire: drain bucket atomically (remove from Map, then process the drained array).
- On `stopConductor()`: clear all timers; in-flight drains complete naturally (no forced abort).
- The bucket key is the `target_session_id` extracted from the signal payload (`details.session_id`). Signals without a target session (none today) fall through a `__no_session__` bucket.

---

## 7. Pre-LLM Dedup

For each signal in a drained batch, query:

```sql
SELECT details FROM master_messages
WHERE type LIKE 'triage:%'
  AND json_extract(details, '$.source_signal_id') = ?
  AND created_at > ?  -- now() - dedup_window_seconds
ORDER BY created_at DESC LIMIT 1
```

If a row exists, hash the new signal's `details` (stable JSON stringify → sha1 8 chars) and compare to the prior triage's stored `source_signal_hash`. If unchanged, drop the signal from the batch.

If the entire batch is dropped, no spawn happens.

`source_signal_hash` is stored on every `triage:*` row's `details` (computed at write time in parser.ts).

---

## 8. Context Builder

Inputs: drained batch (1..N signals, all for same session_id).

Outputs a `ConductorContext` object:

```typescript
interface ConductorContext {
  batch: BatchedSignal[];           // the signals themselves
  target_session_id: string | null;
  recent_events: EventRow[];        // last N from events table for target_session
  fl_snapshot: FLSnapshot | null;   // if target_session has an active feature_list
  chat_tail: ChatMessage[];         // last M messages from target_session
  bus_snapshot: { subscriber_count, recent_events_count };  // small health hint
}
```

Lookups use existing DB helpers; no new tables. Cap counts via config keys.

If `target_session_id` is null or session has been deleted, `recent_events / fl_snapshot / chat_tail` are empty arrays; the LLM is told this explicitly in the prompt.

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
- Anthropic client cached module-level (like `task-extraction.ts` line 561).

Rationale for SDK-direct over `new_session`: the user's earlier choice "Spawn short-lived session per batch" was a runtime-isolation decision, not a CCUI-session decision. A full CCUI session is heavyweight (DB row, SSE plumbing, MCP injection) and we don't need any of it — we have one prompt, one response, no tools. The SDK-direct path mirrors the existing task-extractor's design and is cheaper to test (mock `messages.create`).

The response's first text block is the JSON payload. Parser extracts it (strip code fences if present) and validates per §10.

---

## 10. Parser & Write

`parser.ts` validates the JSON payload against the schema:

- All required fields present.
- `severity` and `recommended_action` are in allowed enums.
- `target_session_id` and `source_signal_id` match what we sent (anti-confabulation).
- `next_steps` is a non-empty array, each item well-formed.

On success: INSERT into `master_messages`:

```typescript
{
  type: `triage:${payload.recommended_action}`,
  source: 'conductor',
  priority: payload.severity,         // reuse existing priority col
  suggested_target: payload.target_session_id,
  status: 'unread',
  details: {
    ...payload,
    source_signal_hash: hash(batch[batch.length-1].details),
    batch_size: batch.length,
    triaged_at: new Date().toISOString(),
  }
}
```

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

**Primary defense:** subscriber filter accepts only `source='stuck_signals'`. Triage writes go to `master_messages` (not the event bus), so there is no echo path by construction.

**Defense in depth:** even if the master_messages writer ever started emitting bus events for `triage:*` rows, the source would be `'conductor'` or `'master_messages'`, neither of which the Conductor subscribes to.

**Audit:** unit test asserts that subscribing only to `stuck_signals` source means Conductor never receives its own writes, even when fed a synthetic `triage:*` event.

---

## 13. Concurrency

No locks. Multiple Conductor LLM calls may run in parallel:

- Per-session debounce already collapses signals from the same session.
- Across-session parallelism is the *desired* behavior (different stuck sessions need triage simultaneously).
- Dedup query in §7 catches the "two debounce buckets for same session race" edge case — only one of the two writes will produce a new triage row; the second will see the first's row in the dedup window and skip.

---

## 14. Lifecycle

In `server/index/server-lifecycle.ts`:

```typescript
// after startStuckSignals(...) at line ~145 (post-S4-merge)
const conductorHandle = await startConductor();

// in shutdown
await stopConductor(conductorHandle);
```

`startConductor()`:

1. Read `conductor.enabled`. If false, return a no-op handle.
2. Read full `ConductorConfig` snapshot.
3. Register subscriber on event bus with filter `source === 'stuck_signals'`.
4. Return `{ stop, getState }` handle.

`stopConductor()`:

1. Unsubscribe from bus.
2. Clear all debounce timers.
3. Wait for in-flight LLM calls to settle (max 30s grace, then abandon).

Idempotent: second call to `startConductor` returns the same handle; second `stop` is a no-op.

---

## 15. Test Plan

Regression tests in `server/__tests__/regressions/`:

| File | Coverage |
| --- | --- |
| `conductor-boot.test.ts` | start/stop idempotent; disabled → no subscriber registered |
| `conductor-config.test.ts` | all 7 keys validated; bad values rejected |
| `conductor-severity.test.ts` | subtype → severity mapping table |
| `conductor-debouncer.test.ts` | bucket key by session_id; timer reset on new signal; drain atomic |
| `conductor-dedup.test.ts` | query by source_signal_id; hash compare; skip duplicate; allow change |
| `conductor-parser.test.ts` | JSON validation; schema enums; echo-field anti-confabulation |
| `conductor-loop.test.ts` | synthetic triage:* event does not re-enter subscriber |
| `conductor-e2e.test.ts` | mock event → mock spawn → assert master_messages row written |

Spawner is mocked in all tests (no real LLM calls). E2E uses an injectable `spawnTriageSession` fake.

---

## 16. Out of Scope (deferred)

- **Rate limiting per user / per hour.** No knob in MVP. If runaway spend observed, add `conductor.max_per_hour` later.
- **Replay / backfill of past stuck signals.** Conductor processes only events fired while it's running.
- **Cross-signal correlation across sessions.** Each session's bucket is independent. No "two sessions stuck on the same shared resource" detection.
- **Active intervention (abort/restart).** Roadmap §7 reserves this for v2.
- **Triage history UI.** Belongs to S6 inbox.

---

## 17. Acceptance Criteria

1. `conductor.enabled=true` + S4 emits a `stuck_signal:idle` → within `debounce_seconds + spawn time` a `triage:*` row appears in `master_messages` for the target session.
2. Two identical signals for the same session within `dedup_window_seconds` produce exactly one triage row.
3. A high-severity signal (e.g. `timed_out`) routes to `conductor.model_high`; a `idle` signal routes to `conductor.model_normal`. Verified via spy on spawner.
4. LLM returning malformed JSON produces a log entry and no row; the next signal still produces a row.
5. `conductor.enabled=false` → no subscriber registered, no triage rows ever written.
6. `npm run check` clean; all 8 regression test files pass.

---

## 18. Open Decisions

None at design freeze. All deferrals listed in §16.
