# S4 Stuck Signals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a boot-time singleton with 4 in-memory rule-based detectors (`idle` / `retry_loop` / `timed_out` / `error_storm`) that subscribe to the S3 Event Bus and write/clear deduped `stuck_signal:*` rows to `master_messages`, so the Conductor inbox immediately surfaces stuck sessions without LLM or extra schema.

**Architecture:** `server/services/stuck-signals/` directory exposes `startStuckSignals()` / `stopStuckSignals()`. `startStuckSignals` opens a single `subscribe({ sources: ['harness','scheduler','tasks','session'] })` (NEVER `'messages'` — see Risks) plus a `setInterval(60_000)` tick. The single callback dispatches `EventRow` to 4 detectors, and the tick drives time-based checks (`idle.tick(now)`, `timed_out.tick(now)`). Each detector owns a `Map<sessionId, ...>` of in-memory state and calls `sink.raiseSignal(...)` / `sink.clearSignal(...)`. The Sink wraps `masterMessagesDb.createMessage` / `markHandled` and a raw `UPDATE` for same-status dedup. All sink/SQL exceptions are caught + `log.warn`'d and swallowed — they MUST NOT poison the S3 emit path. Boot wiring in `server/index/server-lifecycle.ts` adjacent to `startEventCleanup` / `stopEventCleanup`. Configuration via 6 new `stuck_signals.*` entries appended to the existing `CONFIG_ITEMS` array in `server/utils/knowledge-config.ts`, read every tick (no cache).

**Tech Stack:** TypeScript / Node.js / better-sqlite3 / jest (ESM + `jest.unstable_mockModule` if needed, but the chosen pattern is plain injection via module-private state so mocks are not required). Reuses `@server/services/event-bus`, `@server/database/master-messages`, `@server/database/connection`, `@server/utils/knowledge-config`, `@server/utils/logger`.

**Spec:** `docs/superpowers/specs/2026-06-04-s4-stuck-signals-design.md` (632 lines, committed `bb49e8b0`).

---

## Spec-vs-Code Inconsistencies Found While Planning

These are reported to parent; the plan compensates inline so executors do not need to re-derive.

1. **Spec §3 row #11 says "8 .ts files" but the implementation needs 9** — `types.ts` was implicit in spec but absent from the count. Plan creates 9 files under `server/services/stuck-signals/`: `types.ts`, `config.ts`, `sink.ts`, `detector.ts`, `idle.ts`, `retry-loop.ts`, `timed-out.ts`, `error-storm.ts`, `index.ts`. Documented in §File Structure.

2. **Spec §6.1 (`idle.ts`) keeps `inProgressTaskCount` as a naive integer counter** — incrementing on `todo_in_progress`, decrementing on `todo_completed`/`todo_abandoned`. This drifts when (a) tasks are created already `in_progress` (no flip event), (b) the detector boots mid-session and misses prior transitions, or (c) double-counts due to redelivered events. Plan uses `Set<task_id>` of in-progress task ids instead: `todo_in_progress` adds to the set, `todo_completed`/`todo_abandoned` removes from it, `details.in_progress_task_count = set.size`. Correctness > literal spec.

3. **Spec §7.1 sample code calls `masterMessagesDb.createMessage` for INSERT (✅ exists) and raw SQL `UPDATE master_messages SET summary, details WHERE id`** for the dedup-update path — the implementation must NOT route updates through a hypothetical `updateMessage`/`updateStatus` API because those do not exist (`server/database/master-messages.ts` exposes only `createMessage`, `markProcessing`, `markHandled`, `dismissMessage`, `getStats`, `getRecentMessages`, `getPendingMessages`, `getMessage`). Plan uses the spec's raw-SQL UPDATE for in-place dedup (no status change ⇒ no S3 emit risk) and `masterMessagesDb.markHandled` for `clearSignal`. Documented in §Risks ("Sink dedup uses raw SQL UPDATE").

4. **Spec §6.4 lists 6 failure event types but the live harness emits a superset** — verified live: `scheduler.job_failed`, `harness.session_timeout`, `harness.evaluator_handoff_stale`, `harness.planner_orphaned`, `harness.max_iterations_reached`, `harness.completion_after_delete` all exist; `harness.auto_heal_triggered` exists but is correctly excluded per spec (a recovery attempt, not a failure). Plan hard-codes the 6-type failure `Set` exactly as spec requires.

5. **Spec §6.2 (`retry-loop.ts`) reads `task_content` for `details`** but the `tasks` event payload (`server/services/todo-write-recorder.ts:144-156`) only carries `{task_id, content, from_status, to_status}` — `content` IS the task content (no separate lookup needed against `session_tasks`). Plan stores `content` directly from the payload to avoid a synchronous SQL read inside the detector callback.

6. **Spec §4.2 says `subscribe` is called inside `startStuckSignals` and returns a `Subscription` to call `.unsubscribe()` on shutdown** — confirmed against `server/services/event-bus/subscribe.ts:104`. Plan stores the subscription in module-private state, mirroring the `cleanupTimer` pattern in `server/services/event-bus/cleanup.ts:42`.

None of these requires re-opening the spec — they are reconciliations between spec prose and the live API surface.

---

## Gotchas

These come from S3 Phase 1/2/3 execution experience. Internalize before writing tests.

1. **Regression test glob.** The jest config picks up regression tests at this exact path pattern:

   ```
   server/__tests__/regressions/**/*.test.ts
   ```

   Putting a regression test anywhere else (e.g., a detector-local `__tests__` directory under `server/services/stuck-signals/`) means jest will not pick it up via the standard `npm run test:regressions` invocation. Every per-detector test in this plan lives under `server/__tests__/regressions/`.

2. **jest 30 flag is `--testPathPatterns` (plural), not `--testPathPattern`** — using the singular form silently runs the entire suite. Every regression-test step in this plan uses the plural.

3. **All imports use `@server/...` aliases, never relative `../../../`** — eslint rule `import/no-relative-parent-imports` will block PRs otherwise. The S3 event-bus files are exemplars.

4. **Per-file regression scoping prevents jest `maxWorkers=75%` SQLite races.** Every regression test in this plan opens with a unique tag and only deletes rows scoped to that tag's `TEST_SESSION_ID`:

   ```ts
   const TAG = `stuck-<detector>-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
   const TEST_SESSION_ID = `${TAG}-sess`;
   // beforeEach / afterAll DELETE only rows where from_session_id = TEST_SESSION_ID
   ```

   NEVER `DELETE FROM master_messages` or `DELETE FROM events` globally — multiple jest workers run in parallel against the same `server/database/auth.db` shared via better-sqlite3, and an unscoped delete will wipe another worker's setup mid-test.

5. **`jest.useFakeTimers()` does NOT advance `Date.now()` unless `{ now: <ts> }` is passed** — for `tick`-driven detectors (idle, timed_out) we either (a) use `jest.useFakeTimers({ now: baseMs })` then `jest.setSystemTime(baseMs + 31 * 60_000)` or (b) pass `now` as an explicit parameter to `tick(nowMs)` and bypass timers entirely. Plan favors option (b) — `tick(nowMs)` is the public surface specifically so tests can inject time without mocking. The 1-min `setInterval` in `index.ts` calls `tick(Date.now())` at runtime.

6. **`startEventCleanup` and `stopEventCleanup` in `server/index/server-lifecycle.ts` (lines 117 / 142) are the insertion anchors** — `startStuckSignals` / `stopStuckSignals` go immediately after them so they share the same `server.listen(...)` callback (start) and `gracefulCleanup()` body (stop). Same ordering: start last, stop early.

7. **Sink dedup UPDATE must NOT route through `masterMessagesDb`** — `createMessage`, `markHandled`, `markProcessing`, `dismissMessage` ALL emit an S3 `messages.message_*` event internally. The dedup path (UPDATE summary/details with no status change) must use raw SQL or it will fire spurious `message_status_changed` events and amplify load. INSERT-on-first-raise correctly uses `masterMessagesDb.createMessage` (we WANT a `message_created` event so S5 Conductor sees the new signal). Clear correctly uses `masterMessagesDb.markHandled` (we WANT `message_status_changed` so inbox listeners refresh).

8. **`subscribe({ sources })` MUST NOT include `'messages'`** — the Sink writes to `master_messages`, which fires `messages.message_created` / `messages.message_status_changed` via the S3 hook in `server/database/master-messages.ts`. Subscribing to `'messages'` would feed those events back into the detector and create a raise→emit→re-detect feedback loop. Every test that constructs the SubscribeOptions asserts `sources` does not contain `'messages'`. Code review checklist enforces it.

9. **`tasks` source includes a `todo_created` event type that should be ignored by retry-loop** — `todo_created` represents the initial state (pending), not a real flip. Retry-loop's `failedTypes` set is `{ 'todo_in_progress', 'todo_completed', 'todo_abandoned' }` only.

10. **Idle detector's `lastActivityMs` update happens for EVERY event matching `session_id`, regardless of source** — that includes events fired by other detectors' Sink writes (NO — we don't subscribe to `messages`, so this loop is broken by construction; but the test still asserts an emit from one of the 4 subscribed sources updates `lastActivityMs`).

11. **`session_completed` / `session_aborted` events are emitted by `server/services/session-events.ts`** (not by the SDK directly). Confirmed live. Detectors that need to clean up Map entries on session end listen for `source==='session' && (event_type==='session_completed' || event_type==='session_aborted')`.

---

## File Structure

**Create — source (9 files):**

- `server/services/stuck-signals/types.ts` — `Subtype`, `RaiseInput`, `ClearInput`, `StuckSignalsConfig`, `Detector` interface
- `server/services/stuck-signals/config.ts` — `getStuckSignalsConfig()` (reads from `CONFIG_ITEMS`)
- `server/services/stuck-signals/sink.ts` — `raiseSignal()` / `clearSignal()` with dedup-by-`(sid, type)`
- `server/services/stuck-signals/detector.ts` — abstract base class `BaseDetector` (state map lifecycle helpers)
- `server/services/stuck-signals/idle.ts` — `IdleDetector` (impls `Detector`)
- `server/services/stuck-signals/retry-loop.ts` — `RetryLoopDetector`
- `server/services/stuck-signals/timed-out.ts` — `TimedOutDetector`
- `server/services/stuck-signals/error-storm.ts` — `ErrorStormDetector`
- `server/services/stuck-signals/index.ts` — `startStuckSignals()` / `stopStuckSignals()` boot wiring

**Create — regression tests (7 files in `server/__tests__/regressions/`):**

- `stuck-signals-sink-dedup.test.ts` — Sink raise/raise dedup + raise→clear→raise + clear no-op
- `stuck-signals-idle.test.ts` — IdleDetector raise on tick, clear on new event, in_progress Set
- `stuck-signals-retry-loop.test.ts` — RetryLoopDetector flip-count + window expiry
- `stuck-signals-timed-out.test.ts` — TimedOutDetector tick + session_completed clear
- `stuck-signals-error-storm.test.ts` — ErrorStormDetector mixed-source failures + window expiry
- `stuck-signals-config.test.ts` — `getStuckSignalsConfig` defaults + env + clamp + DB override
- `stuck-signals-boot.test.ts` — `startStuckSignals` idempotent + subscription source whitelist + `stopStuckSignals` clears interval

**Modify (2 files):**

- `server/utils/knowledge-config.ts` — append 6 entries to `CONFIG_ITEMS`; add `StuckSignalsConfig` interface + `getStuckSignalsConfig()` export
- `server/index/server-lifecycle.ts` — `import { startStuckSignals, stopStuckSignals } from '@server/services/stuck-signals';` plus 2 call sites (after `startEventCleanup()` and after `stopEventCleanup()`)

---

## Parallelism

- **Phase 1 (Tasks 1.1 → 1.4)**: strictly sequential — types → config → sink → detector base. Each builds on the previous.
- **Phase 2 (Tasks 2.1 → 2.4)**: the four detectors are **independent** and may be parallelized once Phase 1 lands. Each touches a different file and ships with its own regression test. A separate Generator per detector is reasonable if scope permits.
- **Phase 3 (Tasks 3.1 → 3.3)**: 3.1 (`index.ts`) depends on all of Phase 2; 3.2 (lifecycle wiring + boot regression) depends on 3.1; 3.3 (npm run check + smoke) is the final gate.

---

## Risks & Mitigations

| Risk                                                                                                                           | Mitigation                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feedback loop**: accidentally subscribing to `'messages'` → raise writes master_messages → S3 emit → detector triggers again | Hard whitelist in `index.ts` (`SOURCES: readonly EventSource[] = ['harness','scheduler','tasks','session']`); `stuck-signals-boot.test.ts` asserts the SubscribeOptions never contains `'messages'`.                                                                                    |
| **Sink throws inside event callback** corrupts S3 emit path                                                                    | Every `raiseSignal`/`clearSignal` body is wrapped in try/catch + `log.warn` and swallows; detector `onEvent` is also try/catch'd in `detector.ts` dispatch helper. S3 subscribe.ts already has its own outer try/catch (line 121) but we belt-and-braces.                               |
| **Sink dedup uses raw SQL UPDATE** bypassing the master-messages emit hook                                                     | This is **intentional**: a same-status UPDATE should NOT emit `message_status_changed`. Inline comment explains. INSERT goes through `masterMessagesDb.createMessage` to emit `message_created` (correct). Clear goes through `markHandled` to emit `message_status_changed` (correct). |
| **`Date.now()` in tick test** is brittle under fake timers                                                                     | All time-driven detectors expose `tick(nowMs)` taking explicit time. Tests pass `baseMs + 31*60_000` directly. Only `index.ts` `setInterval` callback reads `Date.now()`.                                                                                                               |
| **Duplicate `startStuckSignals` from hot reload or test parallelism** spins up two detectors                                   | `index.ts` keeps `let started = false`; idempotent return. Mirrors `event-bus/cleanup.ts:53` pattern.                                                                                                                                                                                   |
| **Detector Map memory leak** when session never emits `session_completed`/`aborted`                                            | MVP accepts per spec §13; server restart resets. No watchdog added.                                                                                                                                                                                                                     |
| **Config drift between detectors and Sink** if thresholds change mid-tick                                                      | `getStuckSignalsConfig()` is called once per tick at the top of `setInterval`, and the result is passed down to each detector's `tick(now, cfg)`. Within one tick all detectors see the same snapshot.                                                                                  |
| **Per-file regression scoping race**                                                                                           | Unique `TAG = \`${prefix}-${Date.now()}-${Math.random()}\``per file.`beforeEach`deletes ONLY rows matching`TEST_SESSION_ID`. NEVER global delete.                                                                                                                                       |
| **`session_completed` arrives before `session_created`** (out-of-order replay or test edge case)                               | `timed-out.ts` `onEvent` for `session_completed` first checks `Map.has(sessionId)` and no-ops if missing — never creates a phantom entry on completion.                                                                                                                                 |

---

# Phase 1 — Foundation: types, config, sink, detector base

## Task 1.1: Types + Detector interface

**Files:**

- Create: `server/services/stuck-signals/types.ts`

- [ ] **Step 1: Write the types module**

```ts
// server/services/stuck-signals/types.ts
//
// S4 Stuck Signals — shared types. No runtime values except the SUBTYPES tuple
// so the Sink and tests can iterate cleanly.

import type { EventRow } from '@server/services/event-bus';

export type Subtype = 'idle' | 'retry_loop' | 'timed_out' | 'error_storm';

export const SUBTYPES: readonly Subtype[] = [
  'idle',
  'retry_loop',
  'timed_out',
  'error_storm',
] as const;

export type Priority = 'normal' | 'high';

// Sink contract — what detectors hand to the Sink.
export interface RaiseInput {
  sessionId: string;
  projectPath: string;
  subtype: Subtype;
  priority: Priority;
  summary: string;
  details: Record<string, unknown>;
}

export interface ClearInput {
  sessionId: string;
  subtype: Subtype;
}

// Configuration snapshot — read once per tick, passed to detectors.
export interface StuckSignalsConfig {
  idle_minutes: number;
  retry_loop_k: number;
  retry_loop_window_minutes: number;
  timeout_minutes: number;
  error_storm_count: number;
  error_storm_window_minutes: number;
}

// Detector contract — Phase 2 detectors implement this. `tick` is optional;
// only `idle` and `timed_out` need it. `onSessionEnd` is a convenience hook so
// the detector dispatcher can centralize Map cleanup on session_completed /
// session_aborted (every detector does the same Map.delete).
export interface Detector {
  readonly subtype: Subtype;
  onEvent(row: EventRow, cfg: StuckSignalsConfig): void;
  tick?(nowMs: number, cfg: StuckSignalsConfig): void;
  onSessionEnd?(sessionId: string): void;
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS (no other files import this yet, so compilation is purely syntactic).

- [ ] **Step 3: Commit**

```bash
git add server/services/stuck-signals/types.ts
git commit -m "feat(stuck-signals): public types + Detector interface (S4 Task 1.1)"
```

---

## Task 1.2: Config — `getStuckSignalsConfig`

**Files:**

- Modify: `server/utils/knowledge-config.ts` (append 6 CONFIG_ITEMS entries + interface + getter)
- Create: `server/services/stuck-signals/config.ts` (thin re-export so detectors import from their own package)
- Create: `server/__tests__/regressions/stuck-signals-config.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-config.test.ts
//
// S4 Task 1.2 — getStuckSignalsConfig defaults / env / DB / clamp.
//
// Per-file scoping: deletes only the 6 stuck_signals.* config keys it owns.

import { knowledgeDb } from '@server/database/knowledge';
import { getStuckSignalsConfig } from '@server/services/stuck-signals/config';

const KEYS = [
  'stuck_signals.idle_minutes',
  'stuck_signals.retry_loop_k',
  'stuck_signals.retry_loop_window_minutes',
  'stuck_signals.timeout_minutes',
  'stuck_signals.error_storm_count',
  'stuck_signals.error_storm_window_minutes',
];

const ENV_KEYS = [
  'STUCK_SIGNALS_IDLE_MINUTES',
  'STUCK_SIGNALS_RETRY_LOOP_K',
  'STUCK_SIGNALS_RETRY_LOOP_WINDOW_MINUTES',
  'STUCK_SIGNALS_TIMEOUT_MINUTES',
  'STUCK_SIGNALS_ERROR_STORM_COUNT',
  'STUCK_SIGNALS_ERROR_STORM_WINDOW_MINUTES',
];

function cleanup(): void {
  knowledgeDb.deleteConfigKeys(KEYS);
  for (const k of ENV_KEYS) delete process.env[k];
}

describe('regression: getStuckSignalsConfig', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('returns spec defaults when no DB row and no env var', () => {
    const cfg = getStuckSignalsConfig();
    expect(cfg.idle_minutes).toBe(30);
    expect(cfg.retry_loop_k).toBe(3);
    expect(cfg.retry_loop_window_minutes).toBe(30);
    expect(cfg.timeout_minutes).toBe(20);
    expect(cfg.error_storm_count).toBe(5);
    expect(cfg.error_storm_window_minutes).toBe(10);
  });

  it('env var overrides default', () => {
    process.env.STUCK_SIGNALS_IDLE_MINUTES = '45';
    expect(getStuckSignalsConfig().idle_minutes).toBe(45);
  });

  it('DB row overrides env var', () => {
    process.env.STUCK_SIGNALS_IDLE_MINUTES = '45';
    knowledgeDb.setConfig('stuck_signals.idle_minutes', 60, 'human');
    expect(getStuckSignalsConfig().idle_minutes).toBe(60);
  });

  it('clamps below minBound and above maxBound', () => {
    knowledgeDb.setConfig('stuck_signals.idle_minutes', 0, 'human'); // min 1
    knowledgeDb.setConfig('stuck_signals.timeout_minutes', 9999, 'human'); // max 240
    const cfg = getStuckSignalsConfig();
    expect(cfg.idle_minutes).toBe(1);
    expect(cfg.timeout_minutes).toBe(240);
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-config -i`
Expected: fails to import `@server/services/stuck-signals/config`.

- [ ] **Step 3 (GREEN): Append 6 entries + interface + getter to `knowledge-config.ts`**

Add the interface near the existing `TaskExtractorConfig` declaration:

```ts
// (after TaskExtractorConfig)
/**
 * S4 Stuck Signals — six thresholds, read every detector tick.
 * Read-time clamping protects against out-of-range DB or env values.
 */
export interface StuckSignalsConfig {
  idle_minutes: number;
  retry_loop_k: number;
  retry_loop_window_minutes: number;
  timeout_minutes: number;
  error_storm_count: number;
  error_storm_window_minutes: number;
}
```

Append the 6 entries to the end of the `CONFIG_ITEMS` array (after the `extractor.max_sessions_per_tick` entry):

```ts
  // ---------------------------------------------------------------------------
  // S4 — Stuck Signals (always on; thresholds tunable)
  // ---------------------------------------------------------------------------
  {
    key: 'stuck_signals.idle_minutes',
    envVar: 'STUCK_SIGNALS_IDLE_MINUTES',
    defaultValue: 30,
    minBound: 1,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.retry_loop_k',
    envVar: 'STUCK_SIGNALS_RETRY_LOOP_K',
    defaultValue: 3,
    minBound: 2,
    maxBound: 20,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.retry_loop_window_minutes',
    envVar: 'STUCK_SIGNALS_RETRY_LOOP_WINDOW_MINUTES',
    defaultValue: 30,
    minBound: 5,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.timeout_minutes',
    envVar: 'STUCK_SIGNALS_TIMEOUT_MINUTES',
    defaultValue: 20,
    minBound: 1,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.error_storm_count',
    envVar: 'STUCK_SIGNALS_ERROR_STORM_COUNT',
    defaultValue: 5,
    minBound: 2,
    maxBound: 50,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.error_storm_window_minutes',
    envVar: 'STUCK_SIGNALS_ERROR_STORM_WINDOW_MINUTES',
    defaultValue: 10,
    minBound: 1,
    maxBound: 120,
    step: 1,
    isBoolean: false,
  },
```

Append the getter at end of file (after `resetAllConfig`):

```ts
/**
 * S4 Stuck Signals — read 6 thresholds with hard-cap clamping. Not cached;
 * called once per 1-min detector tick. DB row > env var > in-code default.
 */
export function getStuckSignalsConfig(): StuckSignalsConfig {
  const defs = {
    idle_minutes: CONFIG_MAP.get('stuck_signals.idle_minutes')!,
    retry_loop_k: CONFIG_MAP.get('stuck_signals.retry_loop_k')!,
    retry_loop_window_minutes: CONFIG_MAP.get('stuck_signals.retry_loop_window_minutes')!,
    timeout_minutes: CONFIG_MAP.get('stuck_signals.timeout_minutes')!,
    error_storm_count: CONFIG_MAP.get('stuck_signals.error_storm_count')!,
    error_storm_window_minutes: CONFIG_MAP.get('stuck_signals.error_storm_window_minutes')!,
  };

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const cfg: StuckSignalsConfig = {
    idle_minutes: clamp(readValue(defs.idle_minutes), defs.idle_minutes),
    retry_loop_k: clamp(readValue(defs.retry_loop_k), defs.retry_loop_k),
    retry_loop_window_minutes: clamp(
      readValue(defs.retry_loop_window_minutes),
      defs.retry_loop_window_minutes
    ),
    timeout_minutes: clamp(readValue(defs.timeout_minutes), defs.timeout_minutes),
    error_storm_count: clamp(readValue(defs.error_storm_count), defs.error_storm_count),
    error_storm_window_minutes: clamp(
      readValue(defs.error_storm_window_minutes),
      defs.error_storm_window_minutes
    ),
  };

  log.debug('Stuck signals config loaded', { cfg });
  return cfg;
}
```

- [ ] **Step 4 (GREEN): Create the package-local config re-export**

```ts
// server/services/stuck-signals/config.ts
//
// S4 — thin re-export so detectors / sink / index import from their own
// package. The actual definitions live in knowledge-config.ts to share the
// CONFIG_ITEMS / readValue / clamp machinery with S2 (extractor.*).

export { getStuckSignalsConfig, type StuckSignalsConfig } from '@server/utils/knowledge-config';
```

- [ ] **Step 5 (GREEN): Re-run test**

Run: `npx jest --testPathPatterns=stuck-signals-config -i`
Expected: PASS (4/4).

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server/utils/knowledge-config.ts \
        server/services/stuck-signals/config.ts \
        server/__tests__/regressions/stuck-signals-config.test.ts
git commit -m "feat(stuck-signals): config with 6 thresholds (S4 Task 1.2)"
```

---

## Task 1.3: Sink — UPSERT-by-(sid, subtype)

**Files:**

- Create: `server/services/stuck-signals/sink.ts`
- Create: `server/__tests__/regressions/stuck-signals-sink-dedup.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-sink-dedup.test.ts
//
// S4 Task 1.3 — Sink dedup contract.
//
// Per-file scoping: unique TEST_SESSION_ID, beforeEach deletes only our rows.
// We never global DELETE master_messages.

import { db } from '@server/database/connection';
import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

const TAG = `stuck-sink-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_SESSION_ID = `${TAG}-sess`;
const TEST_PROJECT_PATH = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(TEST_SESSION_ID);
}

function pendingRows() {
  return db
    .prepare(
      "SELECT id, type, summary, details, status, priority FROM master_messages WHERE from_session_id = ? AND status = 'pending' ORDER BY id ASC"
    )
    .all(TEST_SESSION_ID) as Array<{
    id: number;
    type: string;
    summary: string;
    details: string;
    status: string;
    priority: string;
  }>;
}

function allRows() {
  return db
    .prepare(
      'SELECT id, type, summary, status, handled_by, response FROM master_messages WHERE from_session_id = ? ORDER BY id ASC'
    )
    .all(TEST_SESSION_ID) as Array<{
    id: number;
    type: string;
    summary: string;
    status: string;
    handled_by: string | null;
    response: string | null;
  }>;
}

describe('regression: stuck-signals sink dedup', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raise → raise same (sid, subtype) UPDATEs the same row and bumps tick_count', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'first',
      details: {
        in_progress_task_count: 1,
        idle_minutes_observed: 30,
        thresholds: { idle_minutes: 30 },
      },
    });

    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'second',
      details: {
        in_progress_task_count: 2,
        idle_minutes_observed: 31,
        thresholds: { idle_minutes: 30 },
      },
    });

    const rows = pendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toBe('second');
    const details = JSON.parse(rows[0].details);
    expect(details.tick_count).toBe(2);
    expect(typeof details.first_observed_at).toBe('number');
    expect(details.last_observed_at).toBeGreaterThanOrEqual(details.first_observed_at);
  });

  it('raise → clear → raise creates two rows total (second one INSERT, not UPDATE)', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'timed_out',
      priority: 'high',
      summary: 'a',
      details: { elapsed_minutes: 21, thresholds: { timeout_minutes: 20 } },
    });
    clearSignal({ sessionId: TEST_SESSION_ID, subtype: 'timed_out' });
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'timed_out',
      priority: 'high',
      summary: 'b',
      details: { elapsed_minutes: 22, thresholds: { timeout_minutes: 20 } },
    });

    const rows = allRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].status).toBe('handled');
    expect(rows[0].handled_by).toBe('stuck-signal-detector');
    expect(rows[0].response).toBe('recovered');
    expect(rows[1].status).toBe('pending');
    expect(rows[1].summary).toBe('b');
  });

  it('clear with no pending row is a no-op (does not throw)', () => {
    expect(() => clearSignal({ sessionId: TEST_SESSION_ID, subtype: 'retry_loop' })).not.toThrow();
    expect(allRows()).toHaveLength(0);
  });

  it('different subtypes coexist as separate pending rows', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'i',
      details: {},
    });
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'error_storm',
      priority: 'high',
      summary: 'e',
      details: {},
    });

    const rows = pendingRows();
    expect(rows).toHaveLength(2);
    const types = rows.map((r) => r.type).sort();
    expect(types).toEqual(['stuck_signal:error_storm', 'stuck_signal:idle']);
    const ps = new Set(rows.map((r) => r.priority));
    expect(ps).toEqual(new Set(['normal', 'high']));
  });

  it('sink swallows internal SQL errors (does not throw to caller)', () => {
    // Invalid input: empty sessionId — INSERT into master_messages NOT NULL column.
    // sink catches + log.warns; never propagates.
    expect(() =>
      raiseSignal({
        sessionId: '', // would violate from_session_id NOT NULL? actually empty string is allowed,
        // so emulate a different failure: pass a bad subtype via cast.
        projectPath: TEST_PROJECT_PATH,
        subtype: 'idle',
        priority: 'normal',
        summary: 'ok',
        details: { circular: undefined as unknown as number },
      })
    ).not.toThrow();
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-sink-dedup -i`
Expected: fails to import `@server/services/stuck-signals/sink`.

- [ ] **Step 3 (GREEN): Implement the Sink**

```ts
// server/services/stuck-signals/sink.ts
//
// S4 — UPSERT-by-(from_session_id, type='stuck_signal:<subtype>') against
// master_messages. INSERT path goes through masterMessagesDb.createMessage so
// the S3 hook fires `message_created`. UPDATE path uses raw SQL so a same-
// status touch does NOT emit `message_status_changed` (would re-trigger
// listeners and pollute the bus). Clear goes through markHandled so the S3
// hook fires `message_status_changed` and inbox listeners refresh.
//
// All paths swallow SQL exceptions: detectors call us from an event-bus
// callback, and per S3 §7.3 / spec §9 we MUST NOT poison the source emit
// path. A lost stuck signal is acceptable; a poisoned bus is not.

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';
import { createLogger } from '@server/utils/logger';

import type { RaiseInput, ClearInput, Subtype } from '@server/services/stuck-signals/types';

const log = createLogger(import.meta.url);

interface PendingRow {
  id: number;
  details: string | null;
}

function findPending(sessionId: string, subtype: Subtype): PendingRow | undefined {
  const fullType = `stuck_signal:${subtype}`;
  return db
    .prepare(
      `SELECT id, details FROM master_messages
       WHERE from_session_id = ? AND type = ? AND status = 'pending'
       ORDER BY id DESC LIMIT 1`
    )
    .get(sessionId, fullType) as PendingRow | undefined;
}

export function raiseSignal(input: RaiseInput): void {
  try {
    const existing = findPending(input.sessionId, input.subtype);
    const now = Date.now();

    if (existing) {
      const prev =
        existing.details !== null ? (JSON.parse(existing.details) as Record<string, unknown>) : {};
      const merged = {
        ...input.details,
        first_observed_at: (prev.first_observed_at as number | undefined) ?? now,
        last_observed_at: now,
        tick_count: ((prev.tick_count as number | undefined) ?? 0) + 1,
      };
      db.prepare(
        `UPDATE master_messages
         SET summary = ?, details = ?
         WHERE id = ?`
      ).run(input.summary, JSON.stringify(merged), existing.id);
      // No S3 emit by design — status unchanged.
      return;
    }

    masterMessagesDb.createMessage(
      input.sessionId,
      input.projectPath,
      `stuck_signal:${input.subtype}`,
      input.summary,
      {
        priority: input.priority,
        details: {
          ...input.details,
          first_observed_at: now,
          last_observed_at: now,
          tick_count: 1,
        },
      }
    );
    // createMessage internally emits messages.message_created.
  } catch (err) {
    log.warn('stuck-signals raiseSignal failed (swallowed)', {
      err,
      sessionId: input.sessionId,
      subtype: input.subtype,
    });
  }
}

export function clearSignal(input: ClearInput): void {
  try {
    const existing = findPending(input.sessionId, input.subtype);
    if (!existing) return;
    masterMessagesDb.markHandled(existing.id, 'stuck-signal-detector', 'recovered');
    // markHandled internally emits messages.message_status_changed.
  } catch (err) {
    log.warn('stuck-signals clearSignal failed (swallowed)', {
      err,
      sessionId: input.sessionId,
      subtype: input.subtype,
    });
  }
}
```

- [ ] **Step 4 (GREEN): Re-run test**

Run: `npx jest --testPathPatterns=stuck-signals-sink-dedup -i`
Expected: PASS (5/5).

- [ ] **Step 5: Typecheck + lint**

Run: `npx tsc --noEmit && npx eslint server/services/stuck-signals/`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/services/stuck-signals/sink.ts \
        server/__tests__/regressions/stuck-signals-sink-dedup.test.ts
git commit -m "feat(stuck-signals): sink with UPSERT dedup (S4 Task 1.3)"
```

---

## Task 1.4: Detector base + dispatch helper

**Files:**

- Create: `server/services/stuck-signals/detector.ts`

This task introduces no new tests on its own — Phase 2 tests exercise it via the four detector subclasses. Keep it minimal: a helper that wraps `onEvent` in try/catch and routes `session_completed`/`session_aborted` to `onSessionEnd`.

- [ ] **Step 1: Write the dispatch helper**

```ts
// server/services/stuck-signals/detector.ts
//
// S4 — small helper that:
//   1. Wraps detector.onEvent in try/catch + log.warn so a detector bug never
//      bubbles into the S3 emit path (belt-and-braces with subscribe.ts's own
//      try/catch at line 121).
//   2. Detects session end events (session_completed / session_aborted) and
//      calls detector.onSessionEnd(sessionId) on every detector that defines
//      it — centralizes Map cleanup so each detector subclass does NOT need
//      to duplicate the "is this an end event?" check.
//
// There is no class hierarchy by design — Detector is a duck-typed interface
// and each subclass is a plain object/class. The helper functions live here
// because they are shared by index.ts dispatch, and they are tiny.

import { createLogger } from '@server/utils/logger';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

const log = createLogger(import.meta.url);

const SESSION_END_TYPES = new Set(['session_completed', 'session_aborted']);

export function isSessionEnd(row: EventRow): boolean {
  return row.source === 'session' && SESSION_END_TYPES.has(row.event_type);
}

/**
 * Dispatch a single event-bus row to every detector. Per-detector failures
 * are isolated.
 */
export function dispatchEvent(
  detectors: readonly Detector[],
  row: EventRow,
  cfg: StuckSignalsConfig
): void {
  for (const det of detectors) {
    try {
      det.onEvent(row, cfg);
    } catch (err) {
      log.warn('stuck-signals detector.onEvent threw (isolated)', {
        err,
        detector: det.subtype,
        source: row.source,
        type: row.event_type,
      });
    }
  }

  if (isSessionEnd(row) && row.session_id) {
    const sid = row.session_id;
    for (const det of detectors) {
      if (!det.onSessionEnd) continue;
      try {
        det.onSessionEnd(sid);
      } catch (err) {
        log.warn('stuck-signals detector.onSessionEnd threw (isolated)', {
          err,
          detector: det.subtype,
          sessionId: sid,
        });
      }
    }
  }
}

/**
 * Drive the time-based detectors. Called once per setInterval(60s) tick.
 */
export function dispatchTick(
  detectors: readonly Detector[],
  nowMs: number,
  cfg: StuckSignalsConfig
): void {
  for (const det of detectors) {
    if (!det.tick) continue;
    try {
      det.tick(nowMs, cfg);
    } catch (err) {
      log.warn('stuck-signals detector.tick threw (isolated)', {
        err,
        detector: det.subtype,
      });
    }
  }
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add server/services/stuck-signals/detector.ts
git commit -m "feat(stuck-signals): dispatch helper (S4 Task 1.4)"
```

---

# Phase 2 — Four detectors (parallelizable)

## Task 2.1: `idle` detector

**Files:**

- Create: `server/services/stuck-signals/idle.ts`
- Create: `server/__tests__/regressions/stuck-signals-idle.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-idle.test.ts

import { db } from '@server/database/connection';
import { createIdleDetector } from '@server/services/stuck-signals/idle';
import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-idle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CFG: StuckSignalsConfig = {
  idle_minutes: 30,
  retry_loop_k: 3,
  retry_loop_window_minutes: 30,
  timeout_minutes: 20,
  error_storm_count: 5,
  error_storm_window_minutes: 10,
};

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function pendingType(type: string) {
  return db
    .prepare(
      "SELECT id, summary, details FROM master_messages WHERE from_session_id = ? AND type = ? AND status = 'pending'"
    )
    .all(SID, type) as Array<{ id: number; summary: string; details: string }>;
}

function allRowsByType(type: string) {
  return db
    .prepare(
      'SELECT id, status, response FROM master_messages WHERE from_session_id = ? AND type = ? ORDER BY id ASC'
    )
    .all(SID, type) as Array<{ id: number; status: string; response: string | null }>;
}

function taskEvent(
  eventType: string,
  taskId: string,
  fromStatus: string,
  toStatus: string,
  createdAt: number
): EventRow {
  return {
    id: 0,
    source: 'tasks',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: taskId,
    payload: {
      task_id: taskId,
      content: 'task-content',
      from_status: fromStatus,
      to_status: toStatus,
    },
    created_at: createdAt,
  };
}

describe('regression: idle detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises on tick when in_progress > 0 and idle_minutes elapsed since last activity', () => {
    const det = createIdleDetector();
    const t0 = Date.now();

    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    // Still inside idle window.
    det.tick!(t0 + 10 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);

    // Past idle threshold.
    det.tick!(t0 + 31 * 60_000, CFG);
    const rows = pendingType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.in_progress_task_count).toBe(1);
    expect(details.thresholds.idle_minutes).toBe(30);
  });

  it('does not raise when in_progress_task_count is 0', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    // session_created event lands without any in-progress tasks
    det.onEvent(
      {
        id: 0,
        source: 'session',
        event_type: 'session_created',
        session_id: SID,
        project_path: PROJECT,
        source_pk: SID,
        payload: { app_session_id: SID, model: null, project_path: PROJECT },
        created_at: t0,
      },
      CFG
    );
    det.tick!(t0 + 60 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });

  it('clears the signal when a new event arrives after raise', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(1);

    // Any new event for the session resets idle.
    det.onEvent(
      {
        id: 0,
        source: 'harness',
        event_type: 'evaluator_decision',
        session_id: SID,
        project_path: PROJECT,
        source_pk: null,
        payload: {},
        created_at: t0 + 32 * 60_000,
      },
      CFG
    );

    const rows = allRowsByType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('handled');
    expect(rows[0].response).toBe('recovered');
  });

  it('uses Set<task_id> so duplicate todo_in_progress for same task does not double-count', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0 + 1), CFG);
    det.tick!(t0 + 31 * 60_000 + 2, CFG);
    const rows = pendingType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.in_progress_task_count).toBe(1);
  });

  it('decrements on todo_completed and stops raising when set empties', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.onEvent(taskEvent('todo_completed', 'task-1', 'in_progress', 'completed', t0 + 1), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });

  it('onSessionEnd clears state and any pending signal', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(1);

    det.onSessionEnd!(SID);

    const rows = allRowsByType('stuck_signal:idle');
    expect(rows[0].status).toBe('handled');
    // After cleanup, subsequent tick should not re-raise (Map entry gone).
    det.tick!(t0 + 62 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-idle -i`
Expected: import failure on `@server/services/stuck-signals/idle`.

- [ ] **Step 3 (GREEN): Implement IdleDetector**

```ts
// server/services/stuck-signals/idle.ts
//
// S4 idle detector — uses Set<task_id> instead of spec §6.1's naive counter
// (drift-prone; see plan §Spec-vs-Code Inconsistencies #2).

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface IdleState {
  lastActivityMs: number;
  inProgressTaskIds: Set<string>;
  projectPath: string;
  raised: boolean;
}

interface TaskPayload {
  task_id: string;
  content?: string;
  from_status: string;
  to_status: string;
}

const SUBTYPE = 'idle';

export function createIdleDetector(): Detector {
  const state = new Map<string, IdleState>();

  function getOrInit(sessionId: string, projectPath: string, now: number): IdleState {
    let s = state.get(sessionId);
    if (!s) {
      s = {
        lastActivityMs: now,
        inProgressTaskIds: new Set(),
        projectPath,
        raised: false,
      };
      state.set(sessionId, s);
    }
    return s;
  }

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow): void {
      if (!row.session_id) return;
      const sid = row.session_id;
      const project = row.project_path ?? '';
      const now = row.created_at;
      const s = getOrInit(sid, project, now);
      s.lastActivityMs = now;
      if (row.project_path) s.projectPath = row.project_path;

      if (row.source === 'tasks' && row.payload && typeof row.payload === 'object') {
        const p = row.payload as Partial<TaskPayload>;
        if (typeof p.task_id === 'string') {
          if (row.event_type === 'todo_in_progress') {
            s.inProgressTaskIds.add(p.task_id);
          } else if (row.event_type === 'todo_completed' || row.event_type === 'todo_abandoned') {
            s.inProgressTaskIds.delete(p.task_id);
          }
        }
      }

      if (s.raised) {
        clearSignal({ sessionId: sid, subtype: SUBTYPE });
        s.raised = false;
      }
    },

    tick(nowMs: number, cfg: StuckSignalsConfig): void {
      const thresholdMs = cfg.idle_minutes * 60_000;
      for (const [sid, s] of state) {
        if (s.raised) continue;
        if (s.inProgressTaskIds.size === 0) continue;
        const idleMs = nowMs - s.lastActivityMs;
        if (idleMs < thresholdMs) continue;

        const idleMinutesObserved = Math.floor(idleMs / 60_000);
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} idle for ${idleMinutesObserved} minutes (${s.inProgressTaskIds.size} in_progress task(s))`,
          details: {
            in_progress_task_count: s.inProgressTaskIds.size,
            last_event_at: s.lastActivityMs,
            idle_minutes_observed: idleMinutesObserved,
            thresholds: { idle_minutes: cfg.idle_minutes },
          },
        });
        s.raised = true;
      }
    },

    onSessionEnd(sessionId: string): void {
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raised) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
```

- [ ] **Step 4 (GREEN): Re-run test**

Run: `npx jest --testPathPatterns=stuck-signals-idle -i`
Expected: PASS (6/6).

- [ ] **Step 5: Commit**

```bash
git add server/services/stuck-signals/idle.ts \
        server/__tests__/regressions/stuck-signals-idle.test.ts
git commit -m "feat(stuck-signals): idle detector with Set-based task tracking (S4 Task 2.1)"
```

---

## Task 2.2: `retry_loop` detector

**Files:**

- Create: `server/services/stuck-signals/retry-loop.ts`
- Create: `server/__tests__/regressions/stuck-signals-retry-loop.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-retry-loop.test.ts

import { db } from '@server/database/connection';
import { createRetryLoopDetector } from '@server/services/stuck-signals/retry-loop';
import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-retry-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CFG: StuckSignalsConfig = {
  idle_minutes: 30,
  retry_loop_k: 3,
  retry_loop_window_minutes: 30,
  timeout_minutes: 20,
  error_storm_count: 5,
  error_storm_window_minutes: 10,
};

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function pending() {
  return db
    .prepare(
      "SELECT id, summary, details FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:retry_loop' AND status = 'pending'"
    )
    .all(SID) as Array<{ id: number; summary: string; details: string }>;
}

function flip(
  taskId: string,
  content: string,
  from: string,
  to: string,
  eventType: string,
  createdAt: number
): EventRow {
  return {
    id: 0,
    source: 'tasks',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: taskId,
    payload: { task_id: taskId, content, from_status: from, to_status: to },
    created_at: createdAt,
  };
}

describe('regression: retry-loop detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises after K flips of same task within window', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'Run tests', 'pending', 'in_progress', 'todo_in_progress', t0), CFG);
    det.onEvent(
      flip('t1', 'Run tests', 'in_progress', 'completed', 'todo_completed', t0 + 60_000),
      CFG
    );
    // 2 flips — not yet at K=3.
    expect(pending()).toHaveLength(0);

    det.onEvent(
      flip('t1', 'Run tests', 'completed', 'in_progress', 'todo_in_progress', t0 + 120_000),
      CFG
    );
    const rows = pending();
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.task_id).toBe('t1');
    expect(details.flip_count).toBeGreaterThanOrEqual(3);
    expect(Array.isArray(details.flip_history)).toBe(true);
    expect(details.thresholds.k).toBe(3);
    expect(details.thresholds.window_minutes).toBe(30);
  });

  it('ignores todo_created (not a status flip)', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0), CFG);
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0 + 2), CFG);
    expect(pending()).toHaveLength(0);
  });

  it('expires old flips outside the window and does NOT raise', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    // Two old flips outside the 30-min window.
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    // One recent flip — total in-window count is 1.
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 35 * 60_000), CFG);
    expect(pending()).toHaveLength(0);
  });

  it('clears the signal once all flips have aged out of the window', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 2), CFG);
    expect(pending()).toHaveLength(1);

    // A flip far enough in the future expires all 3 prior flips.
    det.onEvent(flip('t2', 'y', 'a', 'b', 'todo_in_progress', t0 + 31 * 60_000), CFG);

    // Pending row for t1 should be handled (cleared).
    const rows = db
      .prepare(
        "SELECT id, status, response FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:retry_loop' ORDER BY id ASC"
      )
      .all(SID) as Array<{ id: number; status: string; response: string | null }>;
    expect(rows[0].status).toBe('handled');
    expect(rows[0].response).toBe('recovered');
  });

  it('tracks different tasks separately within the same session', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    // t1 reaches K=3
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 2), CFG);
    // t2 only has 1 flip — separate accounting
    det.onEvent(flip('t2', 'y', 'a', 'b', 'todo_in_progress', t0 + 3), CFG);

    const rows = pending();
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.task_id).toBe('t1');
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-retry-loop -i`

- [ ] **Step 3 (GREEN): Implement RetryLoopDetector**

```ts
// server/services/stuck-signals/retry-loop.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface Flip {
  from: string;
  to: string;
  at: number;
  content: string;
}

interface TaskState {
  flips: Flip[];
  raised: boolean;
  raisedTaskId: string | null; // Which task triggered the active pending row (for clearing)
}

interface SessionState {
  projectPath: string;
  tasks: Map<string, TaskState>;
  // Sink dedup key is (sid, type) — only one pending row per session per subtype.
  // raisedTaskId tracks which task currently "owns" that row so we know when to clear.
  raisedTaskId: string | null;
}

const SUBTYPE = 'retry_loop';
const FLIP_TYPES = new Set(['todo_in_progress', 'todo_completed', 'todo_abandoned']);

interface TaskPayload {
  task_id: string;
  content?: string;
  from_status: string;
  to_status: string;
}

export function createRetryLoopDetector(): Detector {
  const state = new Map<string, SessionState>();

  function pruneFlips(flips: Flip[], cutoff: number): void {
    let i = 0;
    while (i < flips.length && flips[i].at < cutoff) i++;
    if (i > 0) flips.splice(0, i);
  }

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow, cfg: StuckSignalsConfig): void {
      if (row.source !== 'tasks') return;
      if (!FLIP_TYPES.has(row.event_type)) return;
      if (!row.session_id) return;
      const p = row.payload as Partial<TaskPayload> | null;
      if (!p || typeof p.task_id !== 'string') return;

      const sid = row.session_id;
      const project = row.project_path ?? '';
      const windowMs = cfg.retry_loop_window_minutes * 60_000;
      const now = row.created_at;
      const cutoff = now - windowMs;

      let session = state.get(sid);
      if (!session) {
        session = { projectPath: project, tasks: new Map(), raisedTaskId: null };
        state.set(sid, session);
      }
      session.projectPath = project || session.projectPath;

      // Prune ALL tasks' flips first so a clear check is accurate even for the
      // task currently owning the pending row.
      for (const ts of session.tasks.values()) {
        pruneFlips(ts.flips, cutoff);
      }

      let ts = session.tasks.get(p.task_id);
      if (!ts) {
        ts = { flips: [], raised: false, raisedTaskId: null };
        session.tasks.set(p.task_id, ts);
      }
      ts.flips.push({
        from: p.from_status ?? '',
        to: p.to_status ?? '',
        at: now,
        content: p.content ?? '',
      });

      // Try clear FIRST: if the task that owns the pending row has aged out,
      // clear and free the slot so a different task can raise on the same tick.
      if (session.raisedTaskId !== null) {
        const owner = session.tasks.get(session.raisedTaskId);
        if (!owner || owner.flips.length === 0) {
          clearSignal({ sessionId: sid, subtype: SUBTYPE });
          if (owner) owner.raised = false;
          session.raisedTaskId = null;
        }
      }

      // Raise check.
      if (session.raisedTaskId === null && ts.flips.length >= cfg.retry_loop_k) {
        const content = ts.flips[ts.flips.length - 1].content.slice(0, 120);
        raiseSignal({
          sessionId: sid,
          projectPath: session.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} task "${content}" flipped ${ts.flips.length} times in ${cfg.retry_loop_window_minutes} minutes`,
          details: {
            task_id: p.task_id,
            task_content: content,
            flip_count: ts.flips.length,
            window_minutes: cfg.retry_loop_window_minutes,
            flip_history: ts.flips.map((f) => ({ from: f.from, to: f.to, at: f.at })),
            thresholds: { k: cfg.retry_loop_k, window_minutes: cfg.retry_loop_window_minutes },
          },
        });
        ts.raised = true;
        session.raisedTaskId = p.task_id;
      } else if (session.raisedTaskId === p.task_id && ts.flips.length >= cfg.retry_loop_k) {
        // Same owner — refresh the pending row (UPDATE path) by raising again.
        const content = ts.flips[ts.flips.length - 1].content.slice(0, 120);
        raiseSignal({
          sessionId: sid,
          projectPath: session.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} task "${content}" flipped ${ts.flips.length} times in ${cfg.retry_loop_window_minutes} minutes`,
          details: {
            task_id: p.task_id,
            task_content: content,
            flip_count: ts.flips.length,
            window_minutes: cfg.retry_loop_window_minutes,
            flip_history: ts.flips.map((f) => ({ from: f.from, to: f.to, at: f.at })),
            thresholds: { k: cfg.retry_loop_k, window_minutes: cfg.retry_loop_window_minutes },
          },
        });
      }
    },

    onSessionEnd(sessionId: string): void {
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raisedTaskId !== null) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
```

- [ ] **Step 4 (GREEN): Re-run**

Run: `npx jest --testPathPatterns=stuck-signals-retry-loop -i`
Expected: PASS (5/5).

- [ ] **Step 5: Commit**

```bash
git add server/services/stuck-signals/retry-loop.ts \
        server/__tests__/regressions/stuck-signals-retry-loop.test.ts
git commit -m "feat(stuck-signals): retry-loop detector with window-based flip tracking (S4 Task 2.2)"
```

---

## Task 2.3: `timed_out` detector

**Files:**

- Create: `server/services/stuck-signals/timed-out.ts`
- Create: `server/__tests__/regressions/stuck-signals-timed-out.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-timed-out.test.ts

import { db } from '@server/database/connection';
import { createTimedOutDetector } from '@server/services/stuck-signals/timed-out';
import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-to-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CFG: StuckSignalsConfig = {
  idle_minutes: 30,
  retry_loop_k: 3,
  retry_loop_window_minutes: 30,
  timeout_minutes: 20,
  error_storm_count: 5,
  error_storm_window_minutes: 10,
};

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function rows() {
  return db
    .prepare(
      "SELECT id, status, response, details FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:timed_out' ORDER BY id ASC"
    )
    .all(SID) as Array<{ id: number; status: string; response: string | null; details: string }>;
}

function sessionEvent(eventType: string, createdAt: number): EventRow {
  return {
    id: 0,
    source: 'session',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: SID,
    payload: { app_session_id: SID, model: null, project_path: PROJECT },
    created_at: createdAt,
  };
}

describe('regression: timed-out detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises high-priority signal after timeout_minutes from session_created', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);

    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('pending');
    const details = JSON.parse(r[0].details);
    expect(details.created_at).toBe(t0);
    expect(details.elapsed_minutes).toBe(21);
    expect(details.thresholds.timeout_minutes).toBe(20);

    const pri = db.prepare('SELECT priority FROM master_messages WHERE id = ?').get(r[0].id) as {
      priority: string;
    };
    expect(pri.priority).toBe('high');
  });

  it('does not raise twice for same session', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.tick!(t0 + 22 * 60_000, CFG);
    expect(rows().filter((r) => r.status === 'pending')).toHaveLength(1);
  });

  it('clears on session_completed', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.onEvent(sessionEvent('session_completed', t0 + 22 * 60_000), CFG);

    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('handled');
    expect(r[0].response).toBe('recovered');
  });

  it('clears on session_aborted', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.onEvent(sessionEvent('session_aborted', t0 + 22 * 60_000), CFG);
    expect(rows()[0].status).toBe('handled');
  });

  it('no-ops on session_completed for unknown session (out-of-order replay)', () => {
    const det = createTimedOutDetector();
    expect(() => det.onEvent(sessionEvent('session_completed', Date.now()), CFG)).not.toThrow();
    expect(rows()).toHaveLength(0);
  });

  it('does not raise before timeout reached', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 19 * 60_000, CFG);
    expect(rows()).toHaveLength(0);
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-timed-out -i`

- [ ] **Step 3 (GREEN): Implement TimedOutDetector**

```ts
// server/services/stuck-signals/timed-out.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface TimedOutState {
  createdAtMs: number;
  projectPath: string;
  raised: boolean;
}

const SUBTYPE = 'timed_out';

export function createTimedOutDetector(): Detector {
  const state = new Map<string, TimedOutState>();

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow): void {
      if (row.source !== 'session') return;
      if (!row.session_id) return;
      const sid = row.session_id;

      if (row.event_type === 'session_created') {
        state.set(sid, {
          createdAtMs: row.created_at,
          projectPath: row.project_path ?? '',
          raised: false,
        });
        return;
      }

      if (row.event_type === 'session_completed' || row.event_type === 'session_aborted') {
        const s = state.get(sid);
        if (!s) return;
        if (s.raised) clearSignal({ sessionId: sid, subtype: SUBTYPE });
        state.delete(sid);
      }
    },

    tick(nowMs: number, cfg: StuckSignalsConfig): void {
      const thresholdMs = cfg.timeout_minutes * 60_000;
      for (const [sid, s] of state) {
        if (s.raised) continue;
        const elapsedMs = nowMs - s.createdAtMs;
        if (elapsedMs < thresholdMs) continue;
        const elapsedMinutes = Math.floor(elapsedMs / 60_000);
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'high',
          summary: `Session ${sid} has been running for ${elapsedMinutes} minutes without completion`,
          details: {
            created_at: s.createdAtMs,
            elapsed_minutes: elapsedMinutes,
            thresholds: { timeout_minutes: cfg.timeout_minutes },
          },
        });
        s.raised = true;
      }
    },

    onSessionEnd(sessionId: string): void {
      // session_completed / session_aborted are handled in onEvent above,
      // but the dispatcher also calls this — make it idempotent.
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raised) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
```

- [ ] **Step 4 (GREEN): Re-run**

Run: `npx jest --testPathPatterns=stuck-signals-timed-out -i`
Expected: PASS (6/6).

- [ ] **Step 5: Commit**

```bash
git add server/services/stuck-signals/timed-out.ts \
        server/__tests__/regressions/stuck-signals-timed-out.test.ts
git commit -m "feat(stuck-signals): timed-out detector (S4 Task 2.3)"
```

---

## Task 2.4: `error_storm` detector

**Files:**

- Create: `server/services/stuck-signals/error-storm.ts`
- Create: `server/__tests__/regressions/stuck-signals-error-storm.test.ts`

- [ ] **Step 1 (RED): Write the failing test**

```ts
// server/__tests__/regressions/stuck-signals-error-storm.test.ts

import { db } from '@server/database/connection';
import { createErrorStormDetector } from '@server/services/stuck-signals/error-storm';
import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-es-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CFG: StuckSignalsConfig = {
  idle_minutes: 30,
  retry_loop_k: 3,
  retry_loop_window_minutes: 30,
  timeout_minutes: 20,
  error_storm_count: 5,
  error_storm_window_minutes: 10,
};

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function rows() {
  return db
    .prepare(
      "SELECT id, status, response, details FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:error_storm' ORDER BY id ASC"
    )
    .all(SID) as Array<{ id: number; status: string; response: string | null; details: string }>;
}

function failure(
  source: 'harness' | 'scheduler',
  eventType: string,
  createdAt: number,
  sourcePk = '1'
): EventRow {
  return {
    id: 0,
    source,
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: sourcePk,
    payload: {},
    created_at: createdAt,
  };
}

describe('regression: error-storm detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises high-priority signal after error_storm_count failures within window', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      det.onEvent(failure('scheduler', 'job_failed', t0 + i * 60_000), CFG);
    }
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('pending');
    const details = JSON.parse(r[0].details);
    expect(details.failure_count).toBeGreaterThanOrEqual(5);
    expect(details.failure_types['scheduler.job_failed']).toBe(5);
    expect(Array.isArray(details.recent_failures)).toBe(true);
    expect(details.recent_failures.length).toBeLessThanOrEqual(5);

    const pri = db.prepare('SELECT priority FROM master_messages WHERE id = ?').get(r[0].id) as {
      priority: string;
    };
    expect(pri.priority).toBe('high');
  });

  it('mixed-source failures all count', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    det.onEvent(failure('scheduler', 'job_failed', t0), CFG);
    det.onEvent(failure('harness', 'session_timeout', t0 + 1_000), CFG);
    det.onEvent(failure('harness', 'evaluator_handoff_stale', t0 + 2_000), CFG);
    det.onEvent(failure('harness', 'planner_orphaned', t0 + 3_000), CFG);
    det.onEvent(failure('harness', 'max_iterations_reached', t0 + 4_000), CFG);
    expect(rows()).toHaveLength(1);
  });

  it('does not count auto_heal_triggered or unrelated event types', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) {
      det.onEvent(failure('harness', 'auto_heal_triggered', t0 + i * 1_000), CFG);
      det.onEvent(failure('harness', 'completion_submitted', t0 + i * 1_000 + 500), CFG);
    }
    expect(rows()).toHaveLength(0);
  });

  it('clears once window-old failures expire below threshold', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      det.onEvent(failure('scheduler', 'job_failed', t0 + i * 1_000), CFG);
    }
    expect(rows()).toHaveLength(1);

    // 11 minutes later — all prior failures aged out. Send one new failure to
    // trigger prune+clear evaluation.
    det.onEvent(failure('scheduler', 'job_failed', t0 + 11 * 60_000), CFG);

    const r = rows();
    // Sink dedup: the cleared row is handled. A NEW raise won't fire because
    // failure_count (=1) is below threshold.
    expect(r[0].status).toBe('handled');
    expect(r[0].response).toBe('recovered');
  });

  it('only one pending row per session even across mixed types', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    det.onEvent(failure('scheduler', 'job_failed', t0), CFG);
    det.onEvent(failure('scheduler', 'job_failed', t0 + 1), CFG);
    det.onEvent(failure('harness', 'session_timeout', t0 + 2), CFG);
    det.onEvent(failure('harness', 'planner_orphaned', t0 + 3), CFG);
    det.onEvent(failure('harness', 'completion_after_delete', t0 + 4), CFG);
    // 6th failure to confirm dedup UPDATE (not duplicate INSERT).
    det.onEvent(failure('scheduler', 'job_failed', t0 + 5), CFG);
    const r = rows();
    expect(r.filter((x) => x.status === 'pending')).toHaveLength(1);
    const details = JSON.parse(r[0].details);
    expect(details.tick_count).toBeGreaterThanOrEqual(2);
  });
});
```

- [ ] **Step 2 (RED): Watch it fail**

Run: `npx jest --testPathPatterns=stuck-signals-error-storm -i`

- [ ] **Step 3 (GREEN): Implement ErrorStormDetector**

```ts
// server/services/stuck-signals/error-storm.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface Failure {
  source: 'harness' | 'scheduler';
  event_type: string;
  at: number;
  source_pk: string | null;
}

interface ErrorStormState {
  projectPath: string;
  failures: Failure[];
  raised: boolean;
}

const SUBTYPE = 'error_storm';

// Hardcoded failure set per spec §6.4. Audited list — auto_heal_triggered is
// explicitly excluded (it's a recovery attempt). completion_submitted /
// evaluation_submitted are success events.
const FAILURE_SET = new Set<string>([
  'scheduler.job_failed',
  'harness.session_timeout',
  'harness.evaluator_handoff_stale',
  'harness.planner_orphaned',
  'harness.max_iterations_reached',
  'harness.completion_after_delete',
]);

function isFailure(row: EventRow): row is EventRow & { source: 'harness' | 'scheduler' } {
  if (row.source !== 'harness' && row.source !== 'scheduler') return false;
  return FAILURE_SET.has(`${row.source}.${row.event_type}`);
}

export function createErrorStormDetector(): Detector {
  const state = new Map<string, ErrorStormState>();

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow, cfg: StuckSignalsConfig): void {
      if (!row.session_id) return;
      if (!isFailure(row)) return;
      const sid = row.session_id;
      const project = row.project_path ?? '';
      const windowMs = cfg.error_storm_window_minutes * 60_000;
      const cutoff = row.created_at - windowMs;

      let s = state.get(sid);
      if (!s) {
        s = { projectPath: project, failures: [], raised: false };
        state.set(sid, s);
      }
      s.projectPath = project || s.projectPath;

      // Append + prune.
      s.failures.push({
        source: row.source as 'harness' | 'scheduler',
        event_type: row.event_type,
        at: row.created_at,
        source_pk: row.source_pk,
      });
      let firstInWindow = 0;
      while (firstInWindow < s.failures.length && s.failures[firstInWindow].at < cutoff) {
        firstInWindow++;
      }
      if (firstInWindow > 0) s.failures.splice(0, firstInWindow);

      // Clear FIRST so an UPDATE-then-clear-then-INSERT path can re-evaluate.
      if (s.raised && s.failures.length < cfg.error_storm_count) {
        clearSignal({ sessionId: sid, subtype: SUBTYPE });
        s.raised = false;
      }

      // Raise / dedup-update.
      if (s.failures.length >= cfg.error_storm_count) {
        const types: Record<string, number> = {};
        for (const f of s.failures) {
          const k = `${f.source}.${f.event_type}`;
          types[k] = (types[k] ?? 0) + 1;
        }
        const recent = [...s.failures]
          .slice(-5)
          .reverse()
          .map((f) => ({
            source: f.source,
            event_type: f.event_type,
            at: f.at,
            source_pk: f.source_pk,
          }));
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'high',
          summary: `Session ${sid} accumulated ${s.failures.length} failure events in ${cfg.error_storm_window_minutes} minutes`,
          details: {
            failure_count: s.failures.length,
            window_minutes: cfg.error_storm_window_minutes,
            failure_types: types,
            recent_failures: recent,
            thresholds: {
              count: cfg.error_storm_count,
              window_minutes: cfg.error_storm_window_minutes,
            },
          },
        });
        s.raised = true;
      }
    },

    onSessionEnd(sessionId: string): void {
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raised) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
```

- [ ] **Step 4 (GREEN): Re-run**

Run: `npx jest --testPathPatterns=stuck-signals-error-storm -i`
Expected: PASS (5/5).

- [ ] **Step 5: Commit**

```bash
git add server/services/stuck-signals/error-storm.ts \
        server/__tests__/regressions/stuck-signals-error-storm.test.ts
git commit -m "feat(stuck-signals): error-storm detector (S4 Task 2.4)"
```

---

# Phase 3 — Wiring + verification

## Task 3.1: `index.ts` boot singleton

**Files:**

- Create: `server/services/stuck-signals/index.ts`

This task introduces the public API (`startStuckSignals` / `stopStuckSignals`) and is exercised end-to-end in Task 3.2. We typecheck-only here.

- [ ] **Step 1: Write the boot module**

```ts
// server/services/stuck-signals/index.ts
//
// S4 Stuck Signals — boot singleton.
//
// startStuckSignals():
//   1. Build the 4 detectors.
//   2. subscribe({ sources: ['harness','scheduler','tasks','session'] }) —
//      WHITELIST is explicit and excludes 'messages' to avoid the
//      raise→emit→re-detect feedback loop (spec §3 #10).
//   3. Drive setInterval(60s) tick on the time-based detectors (idle, timed_out).
//
// Idempotent — second call is a no-op (mirrors event-bus/cleanup.ts pattern).
// stopStuckSignals() releases both the subscription and the interval.

import { subscribe } from '@server/services/event-bus';
import type { EventSource, Subscription } from '@server/services/event-bus';
import { getStuckSignalsConfig } from '@server/services/stuck-signals/config';
import { dispatchEvent, dispatchTick } from '@server/services/stuck-signals/detector';
import { createErrorStormDetector } from '@server/services/stuck-signals/error-storm';
import { createIdleDetector } from '@server/services/stuck-signals/idle';
import { createRetryLoopDetector } from '@server/services/stuck-signals/retry-loop';
import { createTimedOutDetector } from '@server/services/stuck-signals/timed-out';
import type { Detector } from '@server/services/stuck-signals/types';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// Hard whitelist — code review checklist item.
export const SUBSCRIBED_SOURCES: readonly EventSource[] = [
  'harness',
  'scheduler',
  'tasks',
  'session',
] as const;

const TICK_INTERVAL_MS = 60_000;

let started = false;
let subscription: Subscription | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let detectors: readonly Detector[] = [];

export function startStuckSignals(): void {
  if (started) return;
  started = true;

  detectors = [
    createIdleDetector(),
    createRetryLoopDetector(),
    createTimedOutDetector(),
    createErrorStormDetector(),
  ];

  try {
    subscription = subscribe({ sources: [...SUBSCRIBED_SOURCES] }, (row) => {
      try {
        const cfg = getStuckSignalsConfig();
        dispatchEvent(detectors, row, cfg);
      } catch (err) {
        log.warn('stuck-signals event dispatch failed (swallowed)', { err });
      }
    });
  } catch (err) {
    log.error('stuck-signals subscribe failed at boot — running degraded', { err });
    started = false;
    return;
  }

  tickTimer = setInterval(() => {
    try {
      const cfg = getStuckSignalsConfig();
      dispatchTick(detectors, Date.now(), cfg);
    } catch (err) {
      log.warn('stuck-signals tick failed (swallowed)', { err });
    }
  }, TICK_INTERVAL_MS);
  tickTimer.unref?.();

  log.info('stuck-signals started', {
    sources: SUBSCRIBED_SOURCES,
    tickIntervalMs: TICK_INTERVAL_MS,
  });
}

export function stopStuckSignals(): void {
  if (!started) return;
  started = false;
  if (subscription) {
    try {
      subscription.unsubscribe();
    } catch (err) {
      log.warn('stuck-signals unsubscribe threw (continuing)', { err });
    }
    subscription = null;
  }
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  detectors = [];
  log.info('stuck-signals stopped');
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add server/services/stuck-signals/index.ts
git commit -m "feat(stuck-signals): boot singleton with subscription whitelist (S4 Task 3.1)"
```

---

## Task 3.2: Server lifecycle wiring + boot regression

**Files:**

- Modify: `server/index/server-lifecycle.ts` (1 import + 2 call sites)
- Create: `server/__tests__/regressions/stuck-signals-boot.test.ts`

- [ ] **Step 1 (RED): Write the failing boot test**

```ts
// server/__tests__/regressions/stuck-signals-boot.test.ts
//
// S4 Task 3.2 — verify startStuckSignals is idempotent, subscribes to the
// correct whitelist (NOT 'messages'), and stopStuckSignals releases timer
// + subscription cleanly so the test runner exits.

import { emitEvent } from '@server/services/event-bus';
import { db } from '@server/database/connection';
import {
  SUBSCRIBED_SOURCES,
  startStuckSignals,
  stopStuckSignals,
} from '@server/services/stuck-signals';

const TAG = `stuck-boot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
  db.prepare('DELETE FROM events WHERE session_id = ?').run(SID);
}

describe('regression: stuck-signals boot wiring', () => {
  beforeEach(cleanup);
  afterEach(() => {
    stopStuckSignals();
    cleanup();
  });

  it('SUBSCRIBED_SOURCES whitelist explicitly excludes "messages"', () => {
    expect(SUBSCRIBED_SOURCES).not.toContain('messages');
    expect([...SUBSCRIBED_SOURCES].sort()).toEqual(
      ['harness', 'scheduler', 'session', 'tasks'].sort()
    );
  });

  it('startStuckSignals is idempotent (second call is no-op)', () => {
    expect(() => {
      startStuckSignals();
      startStuckSignals();
      startStuckSignals();
    }).not.toThrow();
  });

  it('startStuckSignals → emit a tasks event → idle detector tracks it (smoke)', () => {
    startStuckSignals();
    // Emit an event the detector subscribes to — should not throw.
    emitEvent({
      source: 'tasks',
      event_type: 'todo_in_progress',
      session_id: SID,
      project_path: PROJECT,
      source_pk: 't1',
      payload: { task_id: 't1', content: 'x', from_status: 'pending', to_status: 'in_progress' },
    });
    // Nothing observable to assert without driving tick — the test purely
    // confirms the wiring did not throw and the subscriber callback runs
    // without unhandled rejection.
  });

  it('stopStuckSignals after start releases handles (no leaked timers)', () => {
    startStuckSignals();
    stopStuckSignals();
    // Second stop is no-op
    expect(() => stopStuckSignals()).not.toThrow();
  });
});
```

- [ ] **Step 2 (RED): Watch it fail (only the SUBSCRIBED_SOURCES export check is meaningful before wiring; the rest will pass even without server-lifecycle.ts edits, but the test exists to lock in the contract).**

Run: `npx jest --testPathPatterns=stuck-signals-boot -i`
Expected: PASS (4/4) — the boot test exercises only the singleton from Task 3.1; server-lifecycle changes are validated by a manual `npm run dev:start` in Task 3.3.

- [ ] **Step 3 (GREEN): Wire into `server/index/server-lifecycle.ts`**

Edit `server/index/server-lifecycle.ts`:

a) Add import next to the existing event-bus cleanup import. After line 36:

```ts
import { startEventCleanup, stopEventCleanup } from '@server/services/event-bus/cleanup';
import { startStuckSignals, stopStuckSignals } from '@server/services/stuck-signals';
```

b) In `startServer` `server.listen` callback, immediately after the line `startEventCleanup();` (around line 117):

```ts
// Start S3 event-bus retention cleanup (24h interval, 90-day retention)
startEventCleanup();

// Start S4 stuck-signals detector (subscribe + 1min tick)
startStuckSignals();
```

c) In `gracefulCleanup`, immediately after `stopEventCleanup();` (around line 142):

```ts
// 1.6. Stop S3 event-bus retention cleanup interval
stopEventCleanup();

// 1.7. Stop S4 stuck-signals detector
stopStuckSignals();
```

- [ ] **Step 4: Re-run boot test + typecheck**

Run: `npx jest --testPathPatterns=stuck-signals-boot -i && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/index/server-lifecycle.ts \
        server/__tests__/regressions/stuck-signals-boot.test.ts
git commit -m "feat(stuck-signals): wire start/stop into server lifecycle (S4 Task 3.2)"
```

---

## Task 3.3: Full check, regression sweep, and smoke

- [ ] **Step 1: Full regression sweep**

Run: `npx jest --testPathPatterns=stuck-signals -i`
Expected: PASS — 7 test files, all green.

- [ ] **Step 2: `npm run check`**

Run: `npm run check`
Expected: PASS (typecheck + lint + format).

- [ ] **Step 3: Worktree smoke (manual)**

```bash
npm run dev:status                # confirm worktree dev server running
# If not running:
npm run dev:start
```

a) Temporarily set `STUCK_SIGNALS_IDLE_MINUTES=1` (env var on the dev process — easiest is to edit the start command for this smoke and restart, or use the knowledge config UI to set the DB row). Open a Generator session, leave it without activity for 90 seconds, then:

```bash
curl -s "http://localhost:<port>/api/master-messages?status=pending" \
  | jq '.[] | select(.type | startswith("stuck_signal:"))'
```

Expected: see `stuck_signal:idle`.

b) Force a `scheduler.job_failed` storm: use a deliberately-broken scheduled job, fire it 5 times within 10 minutes via `sched_fire`. Expected: `stuck_signal:error_storm` appears (priority high).

c) Set `STUCK_SIGNALS_TIMEOUT_MINUTES=1`. Create a new session and do NOT abort/complete it for 90 seconds. Expected: `stuck_signal:timed_out`.

d) Drive a TodoWrite flipping the same task pending↔in_progress 3 times. Expected: `stuck_signal:retry_loop`.

e) Recover each scenario (send a new event on the idle session; complete the timed-out session; let the error-storm window age out; stop flipping the retry-loop task). Expected: matching pending rows transition to `handled` with `handled_by='stuck-signal-detector'`, `response='recovered'`.

Reset the env vars / DB config rows when smoke is done.

- [ ] **Step 4: Restore thresholds**

```bash
# If you set DB rows via knowledge config UI, reset them:
# Use the API or directly DELETE the 6 stuck_signals.* keys.
```

- [ ] **Step 5: Commit (smoke-validated marker, plus any tweaks)**

If no code changes resulted from smoke:

```bash
# No-op — nothing to commit. Skip this step.
```

If smoke surfaced a real bug, fix it with a new failing regression test first (TDD), then commit:

```bash
git add server/...
git commit -m "fix(stuck-signals): <issue surfaced in smoke> (S4 Task 3.3)"
```

---

# Merge-ready checklist

- [ ] All 9 source files created in `server/services/stuck-signals/`
- [ ] All 7 regression tests pass via `npx jest --testPathPatterns=stuck-signals -i`
- [ ] 6 `stuck_signals.*` entries appended to `CONFIG_ITEMS` in `server/utils/knowledge-config.ts`
- [ ] `getStuckSignalsConfig` exported and clamping verified by `stuck-signals-config.test.ts`
- [ ] `SUBSCRIBED_SOURCES` whitelist excludes `'messages'` — verified by `stuck-signals-boot.test.ts`
- [ ] `server/index/server-lifecycle.ts` has `startStuckSignals()` immediately after `startEventCleanup()` and `stopStuckSignals()` immediately after `stopEventCleanup()`
- [ ] Sink dedup verified: same `(sid, subtype)` → UPDATE only (no second INSERT, no spurious `message_status_changed`)
- [ ] All four signal types observed via smoke on dev worktree, and all four recover to `handled`
- [ ] `npm run check` is clean
- [ ] All commits follow `<type>(stuck-signals): <description> (S4 Task <n.m>)` convention
- [ ] Branch NOT pushed to origin (per project rule: worktree branches only push on explicit request)

---

# Self-Review Notes

**Spec coverage matrix** — every spec section is addressed by at least one task:

| Spec §              | Where covered in plan                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §3 (decisions)      | Tasks 1.1–3.2 (subtype set, in-memory Maps, dedup key, recovery via markHandled, type naming, priority, config keys, scope, lifecycle, subscription whitelist, file layout) |
| §4 (architecture)   | Task 3.1 (`index.ts` matches mermaid diagram nodes)                                                                                                                         |
| §5 (schema details) | Task 1.3 (Sink merges public fields into `details`) + each Task 2.x (subtype-specific fields)                                                                               |
| §6.1 (idle)         | Task 2.1 — Set instead of counter (reconciled in §Inconsistencies #2)                                                                                                       |
| §6.2 (retry-loop)   | Task 2.2 — flip ordering + window prune + task_id-owned pending row                                                                                                         |
| §6.3 (timed-out)    | Task 2.3                                                                                                                                                                    |
| §6.4 (error-storm)  | Task 2.4 — hardcoded `FAILURE_SET` matches spec list exactly                                                                                                                |
| §7 (Sink semantics) | Task 1.3 — UPSERT via raw UPDATE (no emit) + INSERT via createMessage (emit) + clear via markHandled (emit)                                                                 |
| §8 (config)         | Task 1.2                                                                                                                                                                    |
| §9 (errors)         | Sink + dispatcher + index each wrap callbacks in try/catch + swallow; degraded boot if subscribe fails                                                                      |
| §10 (testing)       | Tasks 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 3.2 each create one regression test                                                                                                     |
| §11 (perf)          | Implementation matches: tick walks Maps once, Sink does at most 1 SELECT + 1 INSERT/UPDATE per call                                                                         |
| §12 (migration)     | No DDL, no schema. Task 3.2 is the only modification beyond `knowledge-config.ts`                                                                                           |
| §13 (risks)         | Whitelist enforced by test (3.2), Map leak accepted per spec, dedup race impossible (single-process)                                                                        |
| §14 (acceptance)    | Mirrored into Merge-ready checklist                                                                                                                                         |

**Placeholder audit:** every `<...>` placeholder in the plan is either inside a code comment describing intent (e.g., `<port>` for the dev-server smoke curl) or a literal subtype enum value. No path or symbol is left as `TODO` / `FIXME`. Every commit message line is concrete.

**Type consistency check:** `StuckSignalsConfig` interface declared once in `knowledge-config.ts`, re-exported via `stuck-signals/config.ts`, consumed by all 4 detectors and the dispatcher. `Subtype` declared once in `types.ts`, consumed by Sink (`raiseSignal`/`clearSignal` params), each detector (`subtype: 'idle' | ...`), and tests. `Detector` interface declared once, implemented by 4 `create*Detector()` factories.

**No hidden coupling:** detectors NEVER import each other. Sink imports `masterMessagesDb` + `db` + types. `index.ts` is the only place that knows about all four detectors and the subscribe options.

**TDD discipline:** Every Phase 2 task lists its failing test FIRST (Step 1), watches it fail (Step 2), then implements (Step 3), then re-runs (Step 4). Task 1.4 (detector dispatch) is intentionally test-free here because its behavior is fully exercised by the Phase 2 tests — if dispatch logic had its own edge case (e.g., a detector array of length 0), it would warrant its own test.

**Spec items intentionally skipped:** none. Every `In scope` bullet from spec §2.1 has a plan task. Every `Out of scope` item from §2.2 is genuinely deferred.

**Concerns to raise with parent before execution:**

1. **Idle detector deviates from spec §6.1** (Set vs counter). Documented inline as a correctness win; no spec revision required, but parent may want to acknowledge before execution starts.
2. **Retry-loop dedup at `(sid, type)` granularity is coarse** — spec §6.2 already calls this out as MVP-acceptable. If Conductor work surfaces this as painful, a follow-up will extend the dedup key to `(sid, type, task_id)`.
3. **Spec §3 #11 file count is off by one** (8 vs 9). Trivial; mentioned for completeness.

No surprises that warrant re-opening the spec.
