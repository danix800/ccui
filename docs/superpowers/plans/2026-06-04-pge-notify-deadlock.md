# PGE Notify Deadlock Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate the recurring PGE deadlock where the Planner stays in "Thinking…" forever after the Generator sends `report_gen` + `send_msg`, by fixing a stale `Pushable` reference left behind when a persistent SDK query is reaped after its 5-minute idle timeout.

**Architecture:** Three concentric layers of defense, applied in order: (A) clear the stale reference at the SDK boundary, (B) make `Pushable` self-aware so any future writer fails loudly, (C) move PGE notifications onto a server-driven path that does not depend on a child session's `send_msg` lifecycle.

**Tech Stack:** Node.js + TypeScript, Anthropic Agent SDK (`@anthropic-ai/claude-agent-sdk`), Jest with `unstable_mockModule` + fake timers, Express + WebSocket.

---

## Background: The Bug in One Picture

```
T+0min  Generator A finishes work
        → calls report_gen (HTTP) ✅ persisted in DB
        → calls send_msg(parent) → orchestrator.sendMessage(plannerSid, …)
                                  → getSession(plannerSid).input.push(msg) ✅ Planner wakes up
T+0min  Planner reads, decides "wait for next Generator" → idle
T+5min  persistent-queries `setTimeout` (BROWSER_SESSION_KEEP_ALIVE_MS) fires
        → closePersistentQuery(plannerSessionKey):
            - wrapper.input.end()         ← Pushable becomes "done"
            - persistentQueries.delete(…) ← reuse cache cleared
            - activeSessions still holds session.input pointing at the DEAD Pushable
T+Xmin  Generator B finishes → send_msg(parent)
        → orchestrator.sendMessage:
            getSession(plannerSid).input ✅ truthy (dead reference)
            input.push(sdkMessage)        ← silently queued, no consumer
        → Planner never wakes. Deadlock.
```

**Why human "ESC + manual chat" works:** the UI message goes through `ws-chat-handler → queryClaudeSDK → createPersistentQuerySession`, which takes the _fresh-query_ branch because `persistentQueries` no longer has an entry — bypassing the dead `Pushable`.

**Three independent root causes** (each fix is valuable on its own):

| Cause                                                                                                      | Fix        |
| ---------------------------------------------------------------------------------------------------------- | ---------- |
| `activeSessions[sid].input` is never cleared when the persistent query is reaped.                          | **Plan A** |
| `Pushable.push` accepts items after `end()`, swallowing them silently.                                     | **Plan B** |
| PGE step transitions depend on a child session staying alive long enough to deliver an in-process message. | **Plan C** |

---

## File Structure

| File                                                                       | Role                                                | Change                                                                                           |
| -------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `server/claude-sdk/utilities.ts`                                           | `Pushable<T>` async iterable                        | Add `isDone()` getter; make `push()` throw after `end()`.                                        |
| `server/claude-sdk/message-loop.ts`                                        | persistent message-loop completion / error branches | Clear `session.input` when persistent query is reaped.                                           |
| `server/claude-sdk/session-management.ts`                                  | `activeSessions` registry                           | Add `clearSessionInput(sessionId)` helper.                                                       |
| `server/services/session-orchestrator.ts`                                  | `sendMessage` cross-session entry point             | Treat a done `Pushable` as a cache miss → fall through to fresh query.                           |
| `server/harness/routes/harness.ts`                                         | `report_gen` HTTP handler                           | After persisting completion, server-side notifies Planner (Plan C).                              |
| `server/__tests__/regressions/pushable-end-rejects-push.test.ts`           | NEW                                                 | Unit test for Plan B Pushable invariant.                                                         |
| `server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts` | NEW                                                 | fakeTimer regression — push to dead Pushable must not silently succeed.                          |
| `server/__tests__/regressions/persistent-query-reap-clears-input.test.ts`  | NEW                                                 | fakeTimer regression — after 5-min reap, `getSession(sid).input` is `undefined`.                 |
| `server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts` | NEW                                                 | HTTP regression — `report_gen` triggers Planner notification even with no live child `send_msg`. |

---

## Task 1 — Plan A: Clear stale Pushable on persistent query reap

**Why first:** smallest, lowest-risk surgical fix; eliminates the immediate deadlock observed in production (worktree `session-quick-ref`, sessions `app-2d201a05…` / `app-ca761d03…`).

**Files:**

- Modify: `server/claude-sdk/session-management.ts` (add `clearSessionInput` near line 186 — after `getSessionInput`)
- Modify: `server/claude-sdk/message-loop.ts:859-905` (persistent branches of `handleQueryCompletion` + `handleQueryError`)
- Modify: `server/claude-sdk/persistent-queries.ts:146-166` (`closePersistentQuery` — also clear the registry-side input)
- Create: `server/__tests__/regressions/persistent-query-reap-clears-input.test.ts`

### Steps

- [ ] **Step 1 — Write the failing regression test**

Create `server/__tests__/regressions/persistent-query-reap-clears-input.test.ts`:

```ts
/**
 * Regression: PGE deadlock — when a persistent SDK query is reaped after
 * BROWSER_SESSION_KEEP_ALIVE_MS of idle time, activeSessions[sid].input
 * must be cleared, so a subsequent orchestrator.sendMessage cannot push to
 * a dead Pushable. Without this, send_msg from a sibling Generator
 * silently queues into a buffer that no consumer is reading from, and the
 * Planner never wakes.
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');
const { addSession, getSession, getSessionInput } =
  await import('@server/claude-sdk/session-management');
const { createPersistentQuery, closePersistentQuery } =
  await import('@server/claude-sdk/persistent-queries');

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

it('clears activeSessions input when the persistent query is reaped', async () => {
  const sid = 'planner-test-sid';
  const sessionKey = `/tmp/proj-${sid}`;
  const input = new Pushable();
  const fakeQuery = { interrupt: jest.fn(), close: jest.fn() } as never;

  addSession(sid, fakeQuery, [], null, '/tmp/proj', null, null, input);
  createPersistentQuery(sessionKey, fakeQuery, input, {} as never);

  // Sanity: input is reachable
  expect(getSessionInput(sid)).toBe(input);

  // Simulate the 5-minute idle reap
  await closePersistentQuery(sessionKey);

  // After reap, the registry MUST NOT hand back a dead Pushable.
  expect(getSessionInput(sid)).toBeUndefined();
  expect(getSession(sid)?.input).toBeUndefined();
});
```

- [ ] **Step 2 — Run the test to confirm it fails**

```bash
cd .worktrees/pge-notify-deadlock
npx jest server/__tests__/regressions/persistent-query-reap-clears-input.test.ts -t 'clears activeSessions' --no-coverage
```

Expected: FAIL — `getSessionInput(sid)` still returns the dead `Pushable`.

- [ ] **Step 3 — Add `clearSessionInput` helper**

Edit `server/claude-sdk/session-management.ts`, after the `getSessionInput` function (~line 186):

```ts
/**
 * Clears the Pushable input reference for a session WITHOUT removing the
 * session record. Call this when the persistent SDK query backing this
 * session is reaped — the session row stays so the UI can read status, but
 * the input pointer must not be handed out to writers (it would push into a
 * dead queue with no consumer).
 */
function clearSessionInput(sessionId: string): void {
  const session = activeSessions.get(sessionId);
  if (session && session.input) {
    log.debug(`Clearing stale input reference for session ${sessionId}`);
    session.input = undefined;
  }
}
```

Then add `clearSessionInput` to the `export { … }` block at the bottom of the file (~line 240-255).

- [ ] **Step 4 — Wire `clearSessionInput` into the reap path**

Edit `server/claude-sdk/persistent-queries.ts`. At the top, the file already lives outside `session-management`; we wire the cleanup from the message-loop side (Step 5) so this module keeps its single responsibility. **No change** to `persistent-queries.ts` itself in this task — its `closePersistentQuery` already ends the Pushable; the missing piece is on the `activeSessions` side.

(Skip — confirm by re-reading `closePersistentQuery` at line 146: it calls `wrapper.input.end()` + deletes from `persistentQueries`. That is correct.)

- [ ] **Step 5 — Clear input in the message-loop completion / error branches**

Edit `server/claude-sdk/message-loop.ts`. Add `clearSessionInput` to the import from `@server/claude-sdk/session-management`:

```ts
import {
  addSession,
  getSession,
  // …existing imports…
  scheduleSessionRemoval,
  updateSessionStatus,
  clearSessionInput, // NEW
} from '@server/claude-sdk/session-management';
```

In `handleQueryCompletion`, persistent branch (~lines 859-870), after `updateSessionStatus(capturedSessionId, 'completed')` add:

```ts
if (capturedSessionId) {
  updateSessionStatus(capturedSessionId, 'completed');
  clearSessionInput(capturedSessionId); // NEW — Pushable no longer has a live consumer
  notifySessionCompleted(/* …existing args… */);
  autoExtractSessionKnowledge(/* …existing args… */);
}
```

In `handleQueryError`, persistent branch (~lines 895-905), do the same after marking failed:

```ts
if (capturedSessionId) {
  updateSessionStatus(capturedSessionId, 'failed');
  clearSessionInput(capturedSessionId); // NEW
  notifySessionFailed(/* …existing args… */);
}
```

**Why this location:** `handleQueryCompletion` runs when the iterator loop in `runPersistentMessageLoop` exits — which happens either because the SDK ended the turn or because `closePersistentQuery` called `wrapper.input.end()` and the iterator yielded `done: true`. Either way the `Pushable` will no longer be drained, so the reference must be dropped.

- [ ] **Step 6 — Also clear from the closePersistentQuery side (defense in depth)**

The reap path in `persistent-queries.ts` does not know which `activeSessions` key matches `sessionKey` (the format is `${cwd}-${sessionId}`). Rather than add a reverse-lookup, rely on Step 5 — the iterator will yield `done: true` immediately after `input.end()`, which drives the loop to `handleQueryCompletion`. **However**, the test in Step 1 calls `closePersistentQuery` directly without an active loop. Adjust the test to instead drive the cleanup via the loop, OR have `closePersistentQuery` also call into session-management when given a `sessionId`.

Pick the simpler path: extend `closePersistentQuery` to accept an optional `sessionId`:

```ts
async function closePersistentQuery(sessionKey: string, sessionId?: string): Promise<void> {
  const wrapper = persistentQueries.get(sessionKey);
  if (wrapper) {
    log.info(`Closing persistent Query for session: ${sessionKey}`);
    if (wrapper.input && typeof wrapper.input.end === 'function') {
      wrapper.input.end();
    }
    wrapper.isActive = false;
  }
  persistentQueries.delete(sessionKey);
  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey)!);
    queryTimeouts.delete(sessionKey);
  }
  // NEW: if caller knows the app session id, drop its input pointer too.
  if (sessionId) {
    const { clearSessionInput } = await import('@server/claude-sdk/session-management');
    clearSessionInput(sessionId);
  }
}
```

Then update the idle-timeout invocation (line 84-86 in `resetQueryTimeout`) to pass the sessionId. But `sessionKey` is `${cwd}-${sessionId}` and the sessionId portion is not separately stored. Add to the wrapper:

```ts
export interface PersistentQueryWrapper {
  query: Query;
  input: Pushable<SDKUserMessage>;
  options: SDKOptions;
  createdAt: number;
  lastUsed: number;
  isActive: boolean;
  messageHandler: unknown | null;
  appSessionId?: string; // NEW
}
```

Have `createPersistentQuery` accept and store it; have `renamePersistentQuery` carry it across renames. Then `closePersistentQuery` reads `wrapper.appSessionId` and passes it through.

**Trade-off note:** if Step 5 already covers the production path (loop exit → `handleQueryCompletion`), Step 6 is belt-and-suspenders. Keep both — the test in Step 1 isolates the registry behavior without running a loop, so Step 6 makes it pass directly. If Step 6 turns out to be invasive, drop it and rewrite the test to drive cleanup through the loop instead.

- [ ] **Step 7 — Run the test to confirm it passes**

```bash
cd .worktrees/pge-notify-deadlock
npx jest server/__tests__/regressions/persistent-query-reap-clears-input.test.ts -t 'clears activeSessions' --no-coverage
```

Expected: PASS.

- [ ] **Step 8 — Run full quality gate**

```bash
cd .worktrees/pge-notify-deadlock
npm run check
```

Expected: PASS (typecheck + lint + format).

- [ ] **Step 9 — Commit**

```bash
git add server/claude-sdk/session-management.ts \
        server/claude-sdk/message-loop.ts \
        server/claude-sdk/persistent-queries.ts \
        server/__tests__/regressions/persistent-query-reap-clears-input.test.ts
git commit -m "fix(sdk): clear activeSessions.input when persistent query is reaped

Eliminates the PGE Planner deadlock where a sibling Generator's send_msg
would silently push into a dead Pushable after the 5-min idle reap, leaving
the Planner permanently in 'Thinking...'. Adds clearSessionInput() and
invokes it from both message-loop completion/error branches and
closePersistentQuery."
```

---

## Task 2 — Plan B: Make `Pushable` reject writes after `end()`

**Why second:** turns silent buffering into a loud error so we never regress this class of bug again — and any caller still holding a stale reference learns about it instead of swallowing the message.

**Files:**

- Modify: `server/claude-sdk/utilities.ts:13-51` — add `isDone()` getter; make `push()` throw after `end()`.
- Modify: `server/services/session-orchestrator.ts:572-617` — treat done Pushable as cache miss.
- Create: `server/__tests__/regressions/pushable-end-rejects-push.test.ts`
- Create: `server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts`

### Steps

- [ ] **Step 1 — Write the failing Pushable unit test**

Create `server/__tests__/regressions/pushable-end-rejects-push.test.ts`:

```ts
/**
 * Regression: Pushable used to silently accept items after end(), so callers
 * pushing into a reaped persistent-query input would have no signal that the
 * message was being dropped (the PGE Planner deadlock symptom). After fix,
 * Pushable exposes isDone() and push() throws after end().
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');

describe('Pushable end semantics', () => {
  it('isDone() returns false initially and true after end()', () => {
    const p = new Pushable<number>();
    expect(p.isDone()).toBe(false);
    p.end();
    expect(p.isDone()).toBe(true);
  });

  it('push() throws after end()', () => {
    const p = new Pushable<number>();
    p.end();
    expect(() => p.push(42)).toThrow(/closed|done|ended/i);
  });

  it('iterator drains queued items before reporting done', async () => {
    const p = new Pushable<number>();
    p.push(1);
    p.push(2);
    p.end();

    const it = p[Symbol.asyncIterator]();
    expect(await it.next()).toEqual({ value: 1, done: false });
    expect(await it.next()).toEqual({ value: 2, done: false });
    expect(await it.next()).toEqual({ value: undefined, done: true });
  });
});
```

- [ ] **Step 2 — Run to confirm failure**

```bash
npx jest server/__tests__/regressions/pushable-end-rejects-push.test.ts --no-coverage
```

Expected: FAIL — `isDone is not a function` / push does not throw.

- [ ] **Step 3 — Update `Pushable`**

Edit `server/claude-sdk/utilities.ts`, replace the `Pushable<T>` class (lines 13-51) with:

```ts
export class Pushable<T = unknown> implements AsyncIterable<T> {
  private queue: T[] = [];
  private resolvers: ((value: IteratorResult<T>) => void)[] = [];
  private done = false;

  isDone(): boolean {
    return this.done;
  }

  push(item: T): void {
    if (this.done) {
      throw new Error('Pushable: push() called after end() — input stream is closed');
    }
    if (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift()!;
      resolve({ value: item, done: false });
    } else {
      this.queue.push(item);
    }
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    while (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift()!;
      resolve({ value: undefined as T, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.queue.length > 0) {
          const value = this.queue.shift()!;
          return Promise.resolve({ value, done: false });
        }
        if (this.done) {
          return Promise.resolve({ value: undefined as T, done: true });
        }
        return new Promise((resolve) => {
          this.resolvers.push(resolve);
        });
      },
    };
  }
}
```

- [ ] **Step 4 — Run Pushable test → PASS**

```bash
npx jest server/__tests__/regressions/pushable-end-rejects-push.test.ts --no-coverage
```

Expected: PASS.

- [ ] **Step 5 — Write the failing orchestrator regression test (with fakeTimers)**

Create `server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts`:

```ts
/**
 * Regression: orchestrator.sendMessage used to push blindly into
 * activeSessions[sid].input. If that Pushable was reaped (5-min idle
 * timeout), the push was silently swallowed and the Planner never woke up.
 *
 * After fix:
 *  - Pushable.isDone() lets callers detect a dead stream.
 *  - sendMessage treats a done Pushable as a cache miss and falls through
 *    to the fresh-query branch (or rejects, depending on policy).
 *
 * Uses jest fake timers to advance BROWSER_SESSION_KEEP_ALIVE_MS (default
 * 300 000 ms) without sleeping in real time.
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');
const { addSession, getSessionInput } = await import('@server/claude-sdk/session-management');
const { createPersistentQuery, resetQueryTimeout } =
  await import('@server/claude-sdk/persistent-queries');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('detects a done Pushable instead of silently swallowing a push', () => {
  const sid = 'planner-stale-sid';
  const sessionKey = `/tmp/proj-${sid}`;
  const input = new Pushable();
  const fakeQuery = { interrupt: jest.fn(), close: jest.fn() } as never;

  addSession(sid, fakeQuery, [], null, '/tmp/proj', null, null, input);
  createPersistentQuery(sessionKey, fakeQuery, input, {} as never);
  resetQueryTimeout(sessionKey);

  // Advance past the 5-minute idle window — setTimeout fires,
  // closePersistentQuery runs, wrapper.input.end() is called.
  jest.advanceTimersByTime(300_001);

  // The Pushable is now done.
  expect(input.isDone()).toBe(true);

  // Callers MUST detect this and not silently lose the message.
  expect(() =>
    input.push({ type: 'user', message: { role: 'user', content: 'x' } } as never)
  ).toThrow(/closed|done|ended/i);
});
```

- [ ] **Step 6 — Run to confirm failure (or pass — see note)**

```bash
npx jest server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts --no-coverage
```

Expected after Steps 3-4: PASS (Pushable change already enforces this). If FAIL, the fakeTimers wiring needs adjustment — verify `setTimeout` in `persistent-queries.ts` is the one being faked (it should be — `jest.useFakeTimers()` patches global `setTimeout`).

- [ ] **Step 7 — Gate `orchestrator.sendMessage` against done Pushables**

Edit `server/services/session-orchestrator.ts` around line 572-604. Replace:

```ts
const sessionByApp = getSession(rawSessionId);
const sessionByProvider = rawSessionId !== sessionId ? getSession(sessionId) : null;
const pushableInput = sessionByApp?.input || sessionByProvider?.input || null;

if (pushableInput) {
  // … existing push logic …
  pushableInput.push(sdkMessage);
  // …
  return {
    /* … */
  };
}
```

with:

```ts
const sessionByApp = getSession(rawSessionId);
const sessionByProvider = rawSessionId !== sessionId ? getSession(sessionId) : null;
const candidateInput = sessionByApp?.input || sessionByProvider?.input || null;

// Defensive: a Pushable left over from a reaped persistent query is not a
// live consumer. Treat it as a cache miss so we take the fresh-query path
// below. Without this guard, push() on a done Pushable would throw (Plan B)
// or silently drop (pre-fix), breaking the PGE Planner notification path.
const pushableInput = candidateInput && !candidateInput.isDone() ? candidateInput : null;

if (!pushableInput && candidateInput?.isDone()) {
  log.warn('sendMessage: discarding stale Pushable for session; will start fresh query', {
    sessionId,
    rawSessionId,
  });
  // Best-effort: clear so the next call hits the fresh path quickly.
  if (sessionByApp) sessionByApp.input = undefined;
  if (sessionByProvider) sessionByProvider.input = undefined;
}

if (pushableInput) {
  // … existing push logic …
}
```

- [ ] **Step 8 — Run full quality gate + targeted tests**

```bash
npm run check
npx jest server/__tests__/regressions/pushable-end-rejects-push.test.ts \
         server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts \
         server/__tests__/regressions/persistent-query-reap-clears-input.test.ts \
         --no-coverage
```

Expected: all green.

- [ ] **Step 9 — Commit**

```bash
git add server/claude-sdk/utilities.ts \
        server/services/session-orchestrator.ts \
        server/__tests__/regressions/pushable-end-rejects-push.test.ts \
        server/__tests__/regressions/session-orchestrator-stale-pushable.test.ts
git commit -m "feat(sdk): Pushable.isDone() + orchestrator gate against stale input

Pushable.push() now throws after end() instead of silently buffering, and
sessionOrchestrator.sendMessage skips done Pushables to take the
fresh-query path. Turns the previously silent PGE deadlock class into a
loud, observable error if it ever recurs."
```

---

## Task 3 — Plan C: Server-driven Planner notification on `report_gen`

**Why third:** removes the structural dependency on a child session being alive long enough to deliver an in-process `send_msg`. Even if Plans A+B regress, the Planner still advances because the harness HTTP handler — which runs in the server process and is not subject to SDK idle reap — does the notification.

**Files:**

- Modify: `server/harness/routes/harness.ts` — locate the `report_gen` HTTP handler and call a new `notifyPlannerOfCompletion` after persisting the report.
- Create: `server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts`

### Steps

- [ ] **Step 1 — Locate the `report_gen` handler**

Open `server/harness/routes/harness.ts` and find the `POST /report-gen` (or equivalent route) handler. Identify where the `report_submitted` / `completion_submitted` event is persisted via `harnessDb.createEvent`.

- [ ] **Step 2 — Write the failing HTTP regression test**

Create `server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts`. Model after `harness-dev-server-stale.test.ts` (same project — see `server/__tests__/regressions/harness-dev-server-stale.test.ts:32-50` for the test-server bootstrap pattern). The test should:

1. Insert an `app_sessions` row for a "Planner" and a "Generator".
2. Insert a `feature_lists` row linking them.
3. Mock `getSessionOrchestrator().sendMessage` to record calls.
4. POST `report_gen` payload for the Generator.
5. Assert `sendMessage` was invoked with the Planner's `session_id` and a message body referencing the Generator's completion.

Skeleton:

```ts
import { jest } from '@jest/globals';

const sendMessageMock = jest.fn(async () => ({ ok: true }));
jest.unstable_mockModule('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({ sendMessage: sendMessageMock }),
}));

// … import test utilities, set up SUFFIX, FL, sessions …

it('notifies Planner via server-side sendMessage after report_gen', async () => {
  await postReportGen({
    /* Generator session, FL id, payload */
  });
  expect(sendMessageMock).toHaveBeenCalledTimes(1);
  const [plannerSid, opts] = sendMessageMock.mock.calls[0];
  expect(plannerSid).toBe(PLANNER_SID);
  expect(opts.message).toMatch(/completion_submitted|report_gen|Generator/);
});
```

Run:

```bash
npx jest server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts --no-coverage
```

Expected: FAIL — no notification path exists yet.

- [ ] **Step 3 — Add `notifyPlannerOfCompletion` (mirrors `notifyPlannerOfUnblockedItems`)**

In `server/harness/routes/harness.ts`, immediately after the existing `notifyPlannerOfUnblockedItems` function, add:

```ts
/**
 * Server-driven notification: after a Generator submits report_gen, ping the
 * Planner so it advances even if the Generator's `send_msg` was dropped by
 * the SDK idle reap or other client-side failure.
 *
 * Idempotency: the Planner is responsible for de-duplicating against the
 * Generator's own send_msg — both messages reference the same
 * completion_submitted event_id, so duplicate-detection is straightforward.
 */
async function notifyPlannerOfCompletion(args: {
  featureListId: string;
  generatorSessionId: string;
  reportSummary?: string;
}): Promise<void> {
  const { featureListId, generatorSessionId, reportSummary } = args;

  const fl = db
    .prepare('SELECT session_id FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
    .get(featureListId) as { session_id: string } | undefined;
  if (!fl?.session_id) return;

  const plannerProject = db
    .prepare('SELECT project_path FROM app_sessions WHERE id = ?')
    .get(fl.session_id) as { project_path: string } | undefined;
  if (!plannerProject?.project_path) return;

  const message =
    `Generator ${generatorSessionId.slice(0, 12)} submitted report_gen for ` +
    `feature_list ${featureListId}. ` +
    (reportSummary ? `Summary: ${reportSummary}\n` : '') +
    `Please verify, then dispatch the Evaluator or next Generator.`;

  try {
    await getSessionOrchestrator().sendMessage(fl.session_id, {
      projectPath: plannerProject.project_path,
      message,
    });
  } catch (err) {
    log.warn('notifyPlannerOfCompletion failed', { err, featureListId });
  }
}
```

- [ ] **Step 4 — Call `notifyPlannerOfCompletion` from the `report_gen` handler**

Find the existing path that persists the `completion_submitted` (or equivalent) event. After the DB write succeeds, call:

```ts
await notifyPlannerOfCompletion({
  featureListId: payload.feature_list_id,
  generatorSessionId: req.body.session_id ?? generatorSessionId,
  reportSummary: payload.summary,
});
```

Wrap in try/catch so a notification failure does NOT roll back the report submission (it has already been persisted and the watchdog stale-handoff check provides a safety net).

- [ ] **Step 5 — Run test → PASS**

```bash
npx jest server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts --no-coverage
```

Expected: PASS.

- [ ] **Step 6 — Quality gate**

```bash
npm run check
```

- [ ] **Step 7 — Commit**

```bash
git add server/harness/routes/harness.ts \
        server/__tests__/regressions/harness-report-gen-notifies-planner.test.ts
git commit -m "feat(harness): server-side Planner notify on report_gen

Adds notifyPlannerOfCompletion alongside notifyPlannerOfUnblockedItems so
the PGE pipeline advances even when the Generator's child-session send_msg
is lost to SDK idle reap. The Planner deduplicates against the
Generator's own send_msg via the completion_submitted event_id."
```

---

## Task 4 — End-to-end verification on the live deadlock

**Files:** none (verification only)

- [ ] **Step 1 — Reproduce on a controlled timeline**

Open two harness sessions (Planner + Generator) inside this worktree. Trigger a `report_gen` from the Generator after the Planner has been idle > 5 min (force-set `BROWSER_SESSION_KEEP_ALIVE_MS=5000` for the dev server). Confirm:

- Planner receives the notification ≤ 1 s after the Generator's HTTP `report_gen` returns.
- Server log shows `notifyPlannerOfCompletion` invoked AND `clearSessionInput` cleared the reaped session's input.
- No `Pushable: push() called after end()` errors in the log (means the orchestrator gate caught the stale reference cleanly).

- [ ] **Step 2 — Run the full regression suite**

```bash
cd .worktrees/pge-notify-deadlock
npx jest server/__tests__/regressions/ --no-coverage
```

Expected: all green.

- [ ] **Step 3 — Final quality gate + commit-ready check**

```bash
npm run check
git status
git log --oneline main..HEAD
```

Expected: three commits (A, B, C), all green.

---

## Out of Scope

- Watchdog stale-handoff thresholds (already configurable via `HARNESS_WATCHDOG_*` env vars).
- Restructuring `activeSessions` vs `persistentQueries` into a single registry — flagged as tech debt but a separate, larger change.
- Changing `BROWSER_SESSION_KEEP_ALIVE_MS` default — tests use `jest.useFakeTimers()` so the production default stays at 5 min.

## Risk Notes

- **Plan B's throwing `push()`** is a behavior change. Audit all `push(` callers in `server/claude-sdk/` and `server/services/` for code paths that might push after `end()` legitimately. Initial grep should turn up only the persistent-query input — but verify.
- **Plan C's notification** is fire-and-forget; if `sendMessage` blocks (e.g. on a long-running approval), the `report_gen` HTTP handler must not await it synchronously in a way that delays the Generator's response. Use `void notifyPlannerOfCompletion(...)` or schedule on `setImmediate`.
- Three commits, three independent rollback points. If Plan C destabilizes a flow we missed, revert it alone and Plan A still removes the original deadlock.
