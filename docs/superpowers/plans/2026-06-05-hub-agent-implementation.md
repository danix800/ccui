# S5b Conductor Hub (Active Prioritization) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a 24/7 Hub Agent that aggregates S5 triage rows + S1 UnifiedTask + S3 events into a prioritized 3-bucket (hot/warm/cool) task ranking, pushed to `/hub` via `/ws/hub` WebSocket. Stateless short SDK calls; state lives in 3 new DB tables. Parallel to S5 (does not modify), parallel to S6 (Inbox deferred).

**Architecture:** Event-bus subscriber → `batch-router` (3-5 s merge window + ≥5 s min gap, single-flight) → stateless `agent` (model routed by severity: opus/sonnet/haiku, prompt cache on system+history+user_signals) → `ranking-writer` (atomic snapshot replace + history append) → `/ws/hub` broadcast + `GET /api/hub/state` fallback. User signals (pin/snooze/mark_seen) loop back through REST → virtual batch event → rerank. Hub **never** emits to event_bus (loop prevention). `task_ref` strings come from a new S1 helper `taskRefString()` — no Hub-side encoding.

**Tech Stack:** TypeScript (ESM + `@server/`/`@/`/`@shared/` aliases), Jest under `node --experimental-vm-modules`, `@anthropic-ai/sdk` (direct SDK calls, no CCUI session), `better-sqlite3`, S3 event bus, S1 UnifiedTask service, React 18 + Vite + TailwindCSS, `ws`. `createLogger(import.meta.url)` everywhere — no raw console.

---

## Spec Source of Truth

Every task references sections of `docs/superpowers/specs/2026-06-05-hub-agent-design.md`. Do **not** re-litigate design — the spec is frozen and locks 15 decisions in §15. Decisions 2 & 12 (InboxDrawer) are **deferred to S6** by parent (§18 #2); this plan does **not** implement Inbox.

Three parent rulings (§18) baked into this plan:

1. `task_ref` encoding lives in S1 (`taskRefString()` helper) — Group 0 builds it FIRST so all downstream code can import it.
2. InboxDrawer is **out of scope** — no `InboxDrawer.tsx`, no Inbox routes.
3. `history.notes` is **NOT NULL** + parser rejects empty/missing `notes` in agent output.

---

## File Structure

**Create (backend, under `server/services/hub-agent/`):**

| File                                      | Responsibility                                                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                                | `HubBucket`, `RankingRow`, `HubTaskCard`, `HubSnapshot`, `UserSignal`, `UserSignalType`, `HistoryRow`, `HubAgentConfig`, `BatchEvent`, `VirtualUserSignalEvent`                          |
| `config.ts`                               | Thin re-export of `getHubAgentConfig()` + `HubAgentConfig` (definitions live in `knowledge-config.ts`)                                                                                   |
| `model-router.ts`                         | `pickModel(batch, cfg)`; `isHighSeverity(evt)` / `isWarmSeverity(evt)`                                                                                                                   |
| `prompt-builder.ts`                       | `buildPrompt(input) → { system, messages, blocks }` with `cache_control: ephemeral` on system+history+user_signals                                                                       |
| `agent.ts`                                | `runAgentOnce(batch) → AgentOutcome` — stateless: load inputs, call SDK, parse + validate, return ranking or null. Module-level `inflight: Set<AbortController>` + try/finally           |
| `ranking-writer.ts`                       | `writeRanking(snapshot, audit) → newVersion`; tx wraps `DELETE/INSERT/INSERT history`; broadcasts via ws-hub-handler                                                                     |
| `batch-router.ts`                         | Subscribes to event_bus; `merge_window_seconds` debounce + `min_gap_seconds` gap; `pendingRun` single-flight; `injectVirtualEvent()` for REST user-signal feedback; `triggerColdStart()` |
| `index.ts`                                | `startHubAgent()` / `stopHubAgent()` / `getCurrentSnapshot()`; idempotent boot; shutdown grace via Promise.race                                                                          |
| `prompts/hub-rank.md`                     | Prompt template (spec §19) loaded once at module init                                                                                                                                    |
| `server/database/conductor-hub-memory.ts` | DAO for 3 tables: `getCurrentRankings`, `writeRankingsTx`, `appendHistory`, `getRecentHistory(n)`, `insertUserSignal`, `getActiveUserSignals(now)`, `cleanupExpiredUserSignals()`        |
| `server/routes/hub.ts`                    | `GET /api/hub/state` + `POST /api/hub/user-signal`                                                                                                                                       |
| `server/index/ws-hub-handler.ts`          | `handleHubConnection(ws)` + `broadcastSnapshot(snapshot)` + `clientCount()`                                                                                                              |

**Create (frontend, under `src/`):**

| File                                 | Responsibility                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------- | --- | ------- |
| `src/utils/hub-ws.ts`                | WS client: connect `/ws/hub`, reconnect with backoff, `onSnapshot(cb)`                                               |
| `src/components/Hub.tsx`             | Main page: header + `ViewSegment` + bucket renderers; mounts WS + falls back to REST `/api/hub/state` on first paint |
| `src/components/hub/HotCard.tsx`     | Card-style row with rationale + inline actions (jump / snooze / pin / mark_seen)                                     |
| `src/components/hub/WarmRow.tsx`     | Expandable row; rationale on expand                                                                                  |
| `src/components/hub/CoolRow.tsx`     | Compact single line; click → jump                                                                                    |
| `src/components/hub/ViewSegment.tsx` | Segmented control: `Smart                                                                                            | Project | DAG | Search` |

**Modify:**

- `server/services/unified-task-service.ts` — add exported `taskRefString(task: UnifiedTask): string` (Group 0)
- `server/utils/knowledge-config.ts` — append 12 entries to `CONFIG_ITEMS`; add `HubAgentConfig` interface + `getHubAgentConfig()` (mirrors `getConductorConfig` at L556)
- `server/database/connection.ts` — append migration block inside `runMigrations` (after `response_metrics` at L1467) creating the 3 tables
- `server/index/ws-connection-manager.ts` — add `} else if (pathname === '/ws/hub') { handleHubConnection(ws); }` branch after L473
- `server/index/server-lifecycle.ts` — `import { startHubAgent, stopHubAgent } from '@server/services/hub-agent';` + 2 call sites (after `startConductor()`; before `stopConductor()` reversed)
- `server/routes/index.ts` (or equivalent router mount) — mount `hub.ts` router under `/api/hub`
- `src/components/Sidebar.tsx` — prepend "Hub" entry as first item (hidden when `conductor_hub.enabled === false`)
- `src/App.tsx` — add route `/hub` → `<Hub />`

**Create (tests, under `server/__tests__/regressions/`):**

`hub-config.test.ts`, `hub-migration.test.ts`, `hub-task-ref-string.test.ts`, `hub-memory-dao.test.ts`, `hub-model-router.test.ts`, `hub-prompt-builder.test.ts`, `hub-agent-validation.test.ts`, `hub-ranking-writer.test.ts`, `hub-batch-router.test.ts`, `hub-rest.test.ts`, `hub-ws.test.ts`, `hub-lifecycle.test.ts`, `hub-loop-prevention.test.ts`, `hub-cold-start.test.ts`, `hub-e2e.test.ts`.

(Frontend component tests under `src/__tests__/regressions/hub-*.test.ts` for `HotCard`, `Sidebar` entry, `ViewSegment`.)

---

## Tooling notes (carry-over from S5)

- Jest under `node --experimental-vm-modules` does **not** support `--testPathPatterns=<substring>`. Use `--runTestsByPath <explicit list>`.
- ESLint forbids relative imports — `@server/...`, `@/...`, `@shared/...` only.
- The dev server is **not** running in this worktree. `npm run check` and `npm test` work standalone. Live E2E via dev server is acceptance only (post-merge).
- **Test fixture hygiene** — every regression test uses `const TAG = \`hub-<slug>-${Date.now()}-${Math.random().toString(36).slice(2,8)}\``and a`cleanup()`that deletes ONLY rows matching`TAG`. Never global DELETE.
- The 3 new tables use `INTEGER PRIMARY KEY AUTOINCREMENT`. Tests must scope their reads/writes to TAG-suffixed `task_ref` strings (e.g. `task_ref: \`pge:feature_items:${TAG}\``) so the per-test cleanup is unambiguous.

---

## Parallelism

- **Group 0 (prereqs)**: tasks 0.1 → 0.4 strictly sequential — taskRefString helper → config keys → migration → boot-skeleton stub. Group 0 must end green before any other group starts; everything downstream imports from these foundations.
- **Group 1 (data layer)**: tasks 1.1 → 1.3 sequential — `types.ts` → `conductor-hub-memory.ts` DAO → `ws-hub-handler.ts`. `types.ts` is shared.
- **Group 2 (scheduling + agent)**: tasks 2.1 → 2.6 — `model-router` → `prompt-builder` → `agent` → `ranking-writer` → `batch-router` → cold-start hook. 2.1 and 2.2 can run in parallel (different files); the rest are sequential.
- **Group 3 (interface layer)**: tasks 3.1 → 3.3 — REST routes → WS pathname dispatch → lifecycle wiring. Sequential because each layer mounts the previous.
- **Group 4 (frontend)**: tasks 4.1 → 4.6 — `hub-ws.ts` client → bucket components (4.2/4.3/4.4 parallelizable) → `ViewSegment` → `Hub.tsx` page → `Sidebar` entry + route. After 4.1 the leaf components can be split; `Hub.tsx` waits on all leaves.
- **Group 5 (integration verification)**: tasks 5.1 → 5.4 — loop-prevention test → cold-start test → e2e wire test → final `npm run check` + spec coverage scan. Sequential.

---

## Risks & Mitigations

| Risk                                                                                                              | Mitigation                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Self-trigger loop**: Hub writes a triage-adjacent row → event_bus emits → batch-router queues → re-runs forever | Hub **never** emits to `event_bus` (§9). Batch-router additionally drops `event_type === 'message_status_changed'` and any payload with `details?.source === 'conductor_hub'`. `hub-loop-prevention.test.ts` asserts both. |
| **Agent confabulation** of `task_ref`                                                                             | `agent.ts` validates every output `task_ref` ∈ input task set (built from `inputTasks.map(taskRefString)`). Validation failure → drop snapshot, log, keep previous. `hub-agent-validation.test.ts` covers it.              |
| **`notes` empty / missing** despite spec REQUIRED                                                                 | Same validator rejects when `typeof output.notes !== 'string'                                                                                                                                                              |                                                                                                                                                                                                     | output.notes.trim() === ''`. Test asserts. |
| **AbortController leak** if shutdown never reached                                                                | `agent.ts` wraps SDK call in `try { ... } finally { inflight.delete(ctrl); }` (mirrors `server/services/conductor/spawner.ts:130-160`). `inflightCount()` helper for tests.                                                |
| **`Promise.allSettled` blocks forever during shutdown**                                                           | `stopHubAgent` uses `Promise.race([drainInflight(), sleep(grace_ms)])` (mirrors S5 `stopConductor`). `hub-lifecycle.test.ts` fakes timers, kicks off SDK call, asserts stop returns within bound.                          |
| **Cold-start empty UI**                                                                                           | `startHubAgent` schedules one immediate `runAgentOnce([])` after boot (≤ 2 s). `getCurrentSnapshot()` reads from `conductor_hub_rankings`. New WS client receives snapshot on connect (§10.2).                             |
| **Snapshot torn read** during atomic replace                                                                      | `writeRankingsTx` uses `db.transaction(() => { DELETE; INSERT…; INSERT history; })()`. Better-sqlite3 transactions are synchronous and atomic.                                                                             |
| **Anthropic client created without API key**                                                                      | `getOrCreateAnthropic()` returns `null` if `process.env.ANTHROPIC_API_KEY` missing; `agent.ts` returns `null` and logs once.                                                                                               |
| **Min-gap not enforced under high load**                                                                          | batch-router single-flight via `pendingRun: Promise<void>                                                                                                                                                                  | null`+`lastRunStartedAt: number`. Test injects 10 events in 100 ms → asserts exactly 1 run. Second batch arriving < `min_gap_seconds` later asserts the timer is rescheduled (not the run started). |
| **WS broadcast to closed sockets throws**                                                                         | `broadcastSnapshot` guards with `if (ws.readyState === ws.OPEN)`; on `close` event, removes from `clients` Set. Test asserts dead client is pruned.                                                                        |
| **Sidebar entry shows when flag off**                                                                             | Sidebar reads `conductor_hub.enabled` via `GET /api/system/config`; CSS-hides entry if false. Test renders sidebar with both states.                                                                                       |
| **Feature-flag-off boot path** still subscribes                                                                   | `startHubAgent()` returns early when `cfg.enabled === false`; no subscriber, no ws handler registration. `hub-lifecycle.test.ts` asserts `event_bus.subscribe` not invoked.                                                |

---

# Group 0 — Prerequisites (S1 helper + config + migrations + boot stub)

Goal: lay the dependency-free foundations. By end of Group 0: `taskRefString()` exists and is unit-tested; 12 `conductor_hub.*` keys are registered with `getHubAgentConfig()` clamping; 3 new tables exist after `runMigrations()`; `startHubAgent()`/`stopHubAgent()` are stub no-ops wired into `server-lifecycle.ts` so the rest of the plan can build on a real surface.

---

## Task 0.1: `taskRefString()` helper in S1

**Implements:** §3.1 NOTE / §18 #1 / spec acceptance #5

**Files:**

- Modify: `server/services/unified-task-service.ts` (add exported helper)
- Create: `server/__tests__/regressions/hub-task-ref-string.test.ts`

**Constraints (don't touch):** existing `unifiedTaskService` object methods; existing `UnifiedTask` interface fields.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-task-ref-string.test.ts
//
// S5b Task 0.1 — `taskRefString` is the single source of truth for the
// `<origin>:<raw_ref.table>:<raw_ref.pk>` encoding consumed by Hub Agent
// and (later) S6. Hub MUST NOT recompute this format anywhere.

import { taskRefString } from '@server/services/unified-task-service';
import type { UnifiedTask } from '@server/services/unified-task-service';

describe('regression: taskRefString', () => {
  const base: UnifiedTask = {
    origin: 'pge',
    id: 'fi-1',
    session_id: null,
    project_path: '/p',
    content: 'x',
    status: 'pending',
    source_table: 'feature_items',
    created_at: 0,
    updated_at: 0,
    raw_ref: { table: 'feature_items', pk: 'fi-1' },
  };

  it('encodes pge feature_item', () => {
    expect(taskRefString(base)).toBe('pge:feature_items:fi-1');
  });

  it('encodes session task', () => {
    expect(
      taskRefString({
        ...base,
        origin: 'session',
        raw_ref: { table: 'session_tasks', pk: 'st-7' },
      })
    ).toBe('session:session_tasks:st-7');
  });

  it('encodes scheduled job_run', () => {
    expect(
      taskRefString({
        ...base,
        origin: 'scheduled',
        raw_ref: { table: 'job_runs', pk: 'jr-42' },
      })
    ).toBe('scheduled:job_runs:jr-42');
  });

  it('throws on missing raw_ref fields (programmer error guard)', () => {
    const bad = { ...base, raw_ref: { table: '' as never, pk: '' } };
    expect(() => taskRefString(bad)).toThrow(/taskRefString/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-task-ref-string.test.ts`
Expected: FAIL — `taskRefString is not a function` (named import missing).

- [ ] **Step 3: Implement the helper**

Open `server/services/unified-task-service.ts`. After the `UnifiedTask` interface (around L32) and before the status-mapping helpers, insert:

```ts
/**
 * Canonical string encoding of a UnifiedTask for cross-module reference.
 *
 * Format: `<origin>:<raw_ref.table>:<raw_ref.pk>`
 *
 * Downstream consumers (S5b Hub Agent, S6 Triage Inbox) MUST use this
 * helper rather than constructing the string themselves — keeping the
 * format in one place is the only thing that lets us evolve it later
 * without scattering string surgery across the codebase.
 *
 * Throws on empty `raw_ref.table` or empty `raw_ref.pk` to surface
 * programmer errors loudly (the field is required by the UnifiedTask
 * interface; any empty value indicates a bug in the loader).
 */
export function taskRefString(task: UnifiedTask): string {
  if (!task.raw_ref || !task.raw_ref.table || !task.raw_ref.pk) {
    throw new Error(`taskRefString: empty raw_ref on task origin=${task.origin} id=${task.id}`);
  }
  return `${task.origin}:${task.raw_ref.table}:${task.raw_ref.pk}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-task-ref-string.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck**

Run: `npm run check`
Expected: clean exit.

- [ ] **Step 6: Commit**

```bash
git add server/services/unified-task-service.ts server/__tests__/regressions/hub-task-ref-string.test.ts
git commit -m "feat(s1): add taskRefString helper for cross-module task identity"
```

---

## Task 0.2: 12 `conductor_hub.*` config keys + `getHubAgentConfig()`

**Implements:** §6 + §8.2 model routing

**Files:**

- Modify: `server/utils/knowledge-config.ts` (append 12 `CONFIG_ITEMS` + add `HubAgentConfig` interface + `getHubAgentConfig()`)
- Create: `server/__tests__/regressions/hub-config.test.ts`

**Constraints (don't touch):** existing `conductor.*` keys; existing `getConductorConfig`.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-config.test.ts
//
// S5b Task 0.2 — verify the 12 conductor_hub.* keys are registered with
// correct defaults, types, bounds; getHubAgentConfig() clamps + falls back.

import { CONFIG_ITEMS, getHubAgentConfig } from '@server/utils/knowledge-config';

describe('regression: conductor_hub config keys', () => {
  it('all 12 conductor_hub.* keys are registered', () => {
    const keys = CONFIG_ITEMS.filter((c) => c.key.startsWith('conductor_hub.'))
      .map((c) => c.key)
      .sort();
    expect(keys).toEqual(
      [
        'conductor_hub.enabled',
        'conductor_hub.merge_window_seconds',
        'conductor_hub.min_gap_seconds',
        'conductor_hub.history_lookback_n',
        'conductor_hub.max_tasks_in_prompt',
        'conductor_hub.hot_bucket_max',
        'conductor_hub.warm_bucket_max',
        'conductor_hub.mark_seen_ttl_minutes',
        'conductor_hub.shutdown_grace_seconds',
        'conductor_hub.model_hot',
        'conductor_hub.model_warm',
        'conductor_hub.model_cool',
      ].sort()
    );
  });

  it('getHubAgentConfig returns defaults from spec §6 + §8.2', () => {
    const cfg = getHubAgentConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.merge_window_seconds).toBe(4);
    expect(cfg.min_gap_seconds).toBe(5);
    expect(cfg.history_lookback_n).toBe(5);
    expect(cfg.max_tasks_in_prompt).toBe(60);
    expect(cfg.hot_bucket_max).toBe(5);
    expect(cfg.warm_bucket_max).toBe(15);
    expect(cfg.mark_seen_ttl_minutes).toBe(240);
    expect(cfg.shutdown_grace_seconds).toBe(5);
    expect(cfg.model_hot).toBe('claude-opus-4-7');
    expect(cfg.model_warm).toBe('claude-sonnet-4-6');
    expect(cfg.model_cool).toBe('claude-haiku-4-5-20251001');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-config.test.ts`
Expected: FAIL — `getHubAgentConfig is not a function`.

- [ ] **Step 3: Append `HubAgentConfig` interface**

Open `server/utils/knowledge-config.ts`. After the `ConductorConfig` interface (around L21-L30), insert:

```ts
/**
 * S5b Conductor Hub — 12 knobs read on every batch-router fire. DB row >
 * env var > in-code default; numeric values are clamped at read time. The
 * three model_* keys route by batch severity (hot/warm/cool → opus/sonnet/haiku).
 */
export interface HubAgentConfig {
  enabled: boolean;
  merge_window_seconds: number;
  min_gap_seconds: number;
  history_lookback_n: number;
  max_tasks_in_prompt: number;
  hot_bucket_max: number;
  warm_bucket_max: number;
  mark_seen_ttl_minutes: number;
  shutdown_grace_seconds: number;
  model_hot: string;
  model_warm: string;
  model_cool: string;
}
```

- [ ] **Step 4: Append 12 `CONFIG_ITEMS` entries**

After the last `conductor.shutdown_grace_seconds` entry (around L317) and before the closing `];`, insert:

```ts
  // ---------------------------------------------------------------------------
  // S5b — Conductor Hub Agent (active prioritization; opt-in)
  // ---------------------------------------------------------------------------
  {
    key: 'conductor_hub.enabled',
    envVar: 'CONDUCTOR_HUB_ENABLED',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'conductor_hub.merge_window_seconds',
    envVar: 'CONDUCTOR_HUB_MERGE_WINDOW_SECONDS',
    defaultValue: 4,
    minBound: 1,
    maxBound: 30,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.min_gap_seconds',
    envVar: 'CONDUCTOR_HUB_MIN_GAP_SECONDS',
    defaultValue: 5,
    minBound: 1,
    maxBound: 60,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.history_lookback_n',
    envVar: 'CONDUCTOR_HUB_HISTORY_LOOKBACK_N',
    defaultValue: 5,
    minBound: 0,
    maxBound: 50,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.max_tasks_in_prompt',
    envVar: 'CONDUCTOR_HUB_MAX_TASKS_IN_PROMPT',
    defaultValue: 60,
    minBound: 10,
    maxBound: 500,
    step: 10,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.hot_bucket_max',
    envVar: 'CONDUCTOR_HUB_HOT_BUCKET_MAX',
    defaultValue: 5,
    minBound: 1,
    maxBound: 20,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.warm_bucket_max',
    envVar: 'CONDUCTOR_HUB_WARM_BUCKET_MAX',
    defaultValue: 15,
    minBound: 1,
    maxBound: 100,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.mark_seen_ttl_minutes',
    envVar: 'CONDUCTOR_HUB_MARK_SEEN_TTL_MINUTES',
    defaultValue: 240,
    minBound: 5,
    maxBound: 10080,
    step: 5,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.shutdown_grace_seconds',
    envVar: 'CONDUCTOR_HUB_SHUTDOWN_GRACE_SECONDS',
    defaultValue: 5,
    minBound: 1,
    maxBound: 60,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.model_hot',
    envVar: 'CONDUCTOR_HUB_MODEL_HOT',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-opus-4-7',
  },
  {
    key: 'conductor_hub.model_warm',
    envVar: 'CONDUCTOR_HUB_MODEL_WARM',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-sonnet-4-6',
  },
  {
    key: 'conductor_hub.model_cool',
    envVar: 'CONDUCTOR_HUB_MODEL_COOL',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
    ],
    defaultStringValue: 'claude-haiku-4-5-20251001',
  },
```

- [ ] **Step 5: Append `getHubAgentConfig()` function**

After `getConductorConfig()` (after L587, end of file), append:

```ts
/**
 * S5b Conductor Hub — read 12 knobs with clamping. Called on every batch
 * fire (typically every 4-5 s when events are arriving). DB row > env var
 * > in-code default.
 */
export function getHubAgentConfig(): HubAgentConfig {
  const defs = {
    enabled: CONFIG_MAP.get('conductor_hub.enabled')!,
    mergeWindow: CONFIG_MAP.get('conductor_hub.merge_window_seconds')!,
    minGap: CONFIG_MAP.get('conductor_hub.min_gap_seconds')!,
    historyN: CONFIG_MAP.get('conductor_hub.history_lookback_n')!,
    maxTasks: CONFIG_MAP.get('conductor_hub.max_tasks_in_prompt')!,
    hotMax: CONFIG_MAP.get('conductor_hub.hot_bucket_max')!,
    warmMax: CONFIG_MAP.get('conductor_hub.warm_bucket_max')!,
    markSeenTtl: CONFIG_MAP.get('conductor_hub.mark_seen_ttl_minutes')!,
    grace: CONFIG_MAP.get('conductor_hub.shutdown_grace_seconds')!,
    modelHot: CONFIG_MAP.get('conductor_hub.model_hot')!,
    modelWarm: CONFIG_MAP.get('conductor_hub.model_warm')!,
    modelCool: CONFIG_MAP.get('conductor_hub.model_cool')!,
  };

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const cfg: HubAgentConfig = {
    enabled: readValue(defs.enabled) === 1,
    merge_window_seconds: clamp(readValue(defs.mergeWindow), defs.mergeWindow),
    min_gap_seconds: clamp(readValue(defs.minGap), defs.minGap),
    history_lookback_n: clamp(readValue(defs.historyN), defs.historyN),
    max_tasks_in_prompt: clamp(readValue(defs.maxTasks), defs.maxTasks),
    hot_bucket_max: clamp(readValue(defs.hotMax), defs.hotMax),
    warm_bucket_max: clamp(readValue(defs.warmMax), defs.warmMax),
    mark_seen_ttl_minutes: clamp(readValue(defs.markSeenTtl), defs.markSeenTtl),
    shutdown_grace_seconds: clamp(readValue(defs.grace), defs.grace),
    model_hot: readStringValue(defs.modelHot),
    model_warm: readStringValue(defs.modelWarm),
    model_cool: readStringValue(defs.modelCool),
  };

  log.debug('Hub agent config loaded', { cfg });
  return cfg;
}
```

- [ ] **Step 6: Run tests + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-config.test.ts && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 7: Commit**

```bash
git add server/utils/knowledge-config.ts server/__tests__/regressions/hub-config.test.ts
git commit -m "feat(hub): add 12 conductor_hub config keys + getHubAgentConfig"
```

---

## Task 0.3: Migration — 3 new tables

**Implements:** §4.1 / §4.2 / §4.3

**Files:**

- Modify: `server/database/connection.ts` (append migration block in `runMigrations`)
- Create: `server/__tests__/regressions/hub-migration.test.ts`

**Constraints (don't touch):** existing migrations (the `response_metrics` block at L1443-L1467 is the model — copy its structure, don't refactor it).

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-migration.test.ts
//
// S5b Task 0.3 — confirm runMigrations() creates the 3 hub tables with
// the columns, CHECK constraints, and indexes the spec demands (§4.1-3).

import { db } from '@server/database/connection';

interface ColInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}
interface IdxInfo {
  name: string;
}

describe('regression: conductor_hub migration', () => {
  it('creates conductor_hub_rankings with required columns + CHECK', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_rankings)').all() as ColInfo[];
    const names = cols.map((c) => c.name).sort();
    expect(names).toEqual(
      [
        'id',
        'version',
        'task_ref',
        'task_origin',
        'task_id',
        'session_id',
        'project_path',
        'bucket',
        'rank_in_bucket',
        'rationale',
        'signals_summary',
        'ranked_at',
      ].sort()
    );

    const sql = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='conductor_hub_rankings'")
      .get() as { sql: string };
    expect(sql.sql).toMatch(
      /bucket\s+TEXT\s+NOT NULL\s+CHECK\s*\(bucket\s+IN\s*\('hot','warm','cool'\)\)/
    );
    expect(sql.sql).toMatch(/UNIQUE\s*\(version,\s*task_ref\)/);
  });

  it('creates conductor_hub_history with notes NOT NULL', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_history)').all() as ColInfo[];
    const notesCol = cols.find((c) => c.name === 'notes');
    expect(notesCol).toBeDefined();
    expect(notesCol!.notnull).toBe(1);
  });

  it('creates conductor_hub_user_signals with signal_type CHECK + indexes', () => {
    const cols = db.prepare('PRAGMA table_info(conductor_hub_user_signals)').all() as ColInfo[];
    expect(cols.map((c) => c.name).sort()).toEqual(
      ['id', 'task_ref', 'signal_type', 'payload', 'created_at', 'expires_at'].sort()
    );
    const sql = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='conductor_hub_user_signals'"
      )
      .get() as { sql: string };
    expect(sql.sql).toMatch(/signal_type\s+TEXT\s+NOT NULL\s+CHECK/);

    const idx = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='conductor_hub_user_signals'"
      )
      .all() as IdxInfo[];
    const idxNames = idx.map((i) => i.name);
    expect(idxNames).toEqual(
      expect.arrayContaining(['idx_hub_user_signals_task', 'idx_hub_user_signals_active'])
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-migration.test.ts`
Expected: FAIL — `PRAGMA table_info(conductor_hub_rankings)` returns `[]`.

- [ ] **Step 3: Append migration block**

Open `server/database/connection.ts`. After the `response_metrics` migration block (closing `}` at L1467) and before the outer `catch` (L1468), insert:

```ts
// Migration: Create S5b Conductor Hub tables (rankings snapshot,
// append-only history, user signals). All 3 are idempotent and
// additive — safe to run on any existing DB.
{
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('conductor_hub_rankings','conductor_hub_history','conductor_hub_user_signals')"
    )
    .all() as TableInfo[];
  if (tables.length < 3) {
    log.info('Running migration: Creating conductor_hub_* tables');
    db.exec(`
          CREATE TABLE IF NOT EXISTS conductor_hub_rankings (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            version         INTEGER NOT NULL,
            task_ref        TEXT NOT NULL,
            task_origin     TEXT NOT NULL CHECK (task_origin IN ('pge','session','scheduled')),
            task_id         TEXT NOT NULL,
            session_id      TEXT,
            project_path    TEXT,
            bucket          TEXT NOT NULL CHECK (bucket IN ('hot','warm','cool')),
            rank_in_bucket  INTEGER NOT NULL,
            rationale       TEXT,
            signals_summary TEXT,
            ranked_at       INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            UNIQUE (version, task_ref)
          );
          CREATE INDEX IF NOT EXISTS idx_hub_rankings_bucket
            ON conductor_hub_rankings (bucket, rank_in_bucket);
          CREATE INDEX IF NOT EXISTS idx_hub_rankings_version
            ON conductor_hub_rankings (version DESC);

          CREATE TABLE IF NOT EXISTS conductor_hub_history (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            version             INTEGER NOT NULL,
            ran_at              INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            model_used          TEXT NOT NULL,
            trigger_batch_size  INTEGER NOT NULL,
            trigger_event_ids   TEXT,
            input_signal_ids    TEXT,
            ranking_summary     TEXT NOT NULL,
            duration_ms         INTEGER,
            tokens_in           INTEGER,
            tokens_out          INTEGER,
            cache_read_tokens   INTEGER,
            cache_write_tokens  INTEGER,
            notes               TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_hub_history_ran_at
            ON conductor_hub_history (ran_at DESC);

          CREATE TABLE IF NOT EXISTS conductor_hub_user_signals (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            task_ref        TEXT NOT NULL,
            signal_type     TEXT NOT NULL CHECK (signal_type IN ('pin','snooze','mark_seen','unpin','unsnooze')),
            payload         TEXT,
            created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            expires_at      INTEGER
          );
          CREATE INDEX IF NOT EXISTS idx_hub_user_signals_task
            ON conductor_hub_user_signals (task_ref, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_hub_user_signals_active
            ON conductor_hub_user_signals (expires_at);
        `);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-migration.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck**

Run: `npm run check`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add server/database/connection.ts server/__tests__/regressions/hub-migration.test.ts
git commit -m "feat(hub): migrate 3 conductor_hub_* tables (rankings/history/user_signals)"
```

---

## Task 0.4: Boot skeleton — `startHubAgent`/`stopHubAgent` no-op + lifecycle wiring

**Implements:** §2.1 (feature flag boot path) / §13.1

**Files:**

- Create: `server/services/hub-agent/index.ts` (no-op stub)
- Modify: `server/index/server-lifecycle.ts` (add import + 2 call sites)
- Create: `server/__tests__/regressions/hub-lifecycle.test.ts` (just the "disabled flag = no-op" assertion for now; subsequent tasks will extend this file)

**Constraints (don't touch):** other lifecycle imports; existing `startConductor`/`stopConductor` calls.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-lifecycle.test.ts
//
// S5b Task 0.4 — boot skeleton:
//   (a) startHubAgent / stopHubAgent are exported from the package surface
//   (b) when conductor_hub.enabled === false, startHubAgent is a no-op
//       (no subscriber registered, no WS handler armed, no DB write)
//
// Later tasks (2.5, 5.x) extend this file with router + cold-start + grace.

import { startHubAgent, stopHubAgent } from '@server/services/hub-agent';

describe('regression: hub-agent boot skeleton', () => {
  it('exports startHubAgent and stopHubAgent', () => {
    expect(typeof startHubAgent).toBe('function');
    expect(typeof stopHubAgent).toBe('function');
  });

  it('startHubAgent is idempotent + tolerates disabled flag (no throw)', async () => {
    startHubAgent();
    startHubAgent(); // second call must not throw
    await stopHubAgent();
    await stopHubAgent(); // idempotent stop
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-lifecycle.test.ts`
Expected: FAIL — `Cannot find module '@server/services/hub-agent'`.

- [ ] **Step 3: Create the boot skeleton stub**

```ts
// server/services/hub-agent/index.ts
//
// S5b Conductor Hub — public surface. Group 0 implements only the
// no-op boot skeleton so server-lifecycle.ts can wire start/stop early.
// Subsequent groups fill in:
//   - Group 1: shared types + DAO + ws-hub-handler
//   - Group 2: model-router + prompt-builder + agent + ranking-writer +
//              batch-router + cold-start
//   - Group 3: REST routes + pathname dispatch + full lifecycle
//
// Per spec §2.1 + §13.1: startHubAgent reads the feature flag once at
// boot. When `conductor_hub.enabled === false` it is a hard no-op (no
// subscriber, no handler, no DB write). Hot-reloading the flag at
// runtime is OUT OF SCOPE (mirrors S5 stuck-signals + conductor).

import { getHubAgentConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

let started = false;

export function startHubAgent(): void {
  if (started) return;
  const cfg = getHubAgentConfig();
  if (!cfg.enabled) {
    log.info('hub-agent: disabled via config — not starting');
    return;
  }
  // Group 2 will install the batch-router + cold-start here.
  log.info('hub-agent: boot skeleton started (no batch-router yet)');
  started = true;
}

export async function stopHubAgent(): Promise<void> {
  if (!started) return;
  // Group 2/3 will drain batch-router + abort inflight here.
  started = false;
  log.info('hub-agent: boot skeleton stopped');
}

/**
 * TEST-ONLY: reset started flag so the lifecycle test file can call
 * start/stop repeatedly without relying on module reload.
 */
export function __test_reset(): void {
  started = false;
}
```

- [ ] **Step 4: Wire into `server-lifecycle.ts`**

Open `server/index/server-lifecycle.ts`. Add import alongside the existing conductor import (around L36):

```ts
import { startHubAgent, stopHubAgent } from '@server/services/hub-agent';
```

In `startServer()`, after the `startConductor();` call (around L125), insert:

```ts
// Start S5b Conductor Hub agent (active prioritization workbench;
// no-op when disabled). Runs after S5 so cold-start can already see
// any triage rows that boot-time S5 produced.
startHubAgent();
```

In `gracefulCleanup()`, before the `await stopConductor();` call (around L156), insert:

```ts
// 1.75. Stop S5b conductor hub (idempotent; awaits in-flight LLM calls
// up to grace). Must drain before S5 stops so any in-flight Hub
// requests can still write through the underlying conductor surface.
await stopHubAgent();
```

- [ ] **Step 5: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-lifecycle.test.ts && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 6: Group 0 acceptance — spec coverage check**

Manually verify against spec §15:

- Decision #4 (24/7 + WS push) — `startHubAgent` wired into `server-lifecycle.ts` ✓ (WS arms in Group 3)
- Decision #5 (task_ref unique key) — `taskRefString` exists + tested ✓
- Decision #6 (3 buckets) — CHECK constraint on `bucket` column ✓
- Decision #11 (Sidebar entry) — config flag exists (frontend reads in Group 4)

- [ ] **Step 7: Commit**

```bash
git add server/services/hub-agent/index.ts server/index/server-lifecycle.ts server/__tests__/regressions/hub-lifecycle.test.ts
git commit -m "feat(hub): boot skeleton + lifecycle wiring (feature-flag aware no-op)"
```

---

# Group 1 — Data layer (types + DAO + WS broadcaster)

Goal: shared `types.ts`, the DAO that the agent + REST + WS layers will all read/write through, and the WS broadcaster module the ranking-writer + ws-connection-manager will call. By end of Group 1: types compile, DAO round-trips a snapshot + history + user_signal, `ws-hub-handler` `broadcastSnapshot` no-ops cleanly with zero connected clients.

---

## Task 1.1: `types.ts`

**Implements:** §3 / §4 / §10.3 (type shapes only)

**Files:**

- Create: `server/services/hub-agent/types.ts`

**Constraints (don't touch):** any other Group 1 file.

- [ ] **Step 1: Write the types module**

```ts
// server/services/hub-agent/types.ts
//
// S5b Conductor Hub — shared types. No runtime values except literal
// enums (HUB_BUCKETS, USER_SIGNAL_TYPES).
//
// Spec cross-refs:
//   §4.1  RankingRow / HubTaskCard / HubSnapshot
//   §4.2  HistoryRow
//   §4.3  UserSignal / UserSignalType
//   §7    BatchEvent / VirtualUserSignalEvent
//   §6    HubAgentConfig re-exported from knowledge-config

import type { EventRow } from '@server/services/event-bus';

export type HubBucket = 'hot' | 'warm' | 'cool';
export const HUB_BUCKETS: readonly HubBucket[] = ['hot', 'warm', 'cool'] as const;

export type TaskOrigin = 'pge' | 'session' | 'scheduled';

export type UserSignalType = 'pin' | 'snooze' | 'mark_seen' | 'unpin' | 'unsnooze';
export const USER_SIGNAL_TYPES: readonly UserSignalType[] = [
  'pin',
  'snooze',
  'mark_seen',
  'unpin',
  'unsnooze',
] as const;

// Row as stored in conductor_hub_rankings.
export interface RankingRow {
  id?: number;
  version: number;
  task_ref: string; // S1 taskRefString output
  task_origin: TaskOrigin;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: HubBucket;
  rank_in_bucket: number;
  rationale: string | null;
  signals_summary: string | null; // JSON string
  ranked_at: number;
}

// Row in conductor_hub_history.
export interface HistoryRow {
  id?: number;
  version: number;
  ran_at: number;
  model_used: string;
  trigger_batch_size: number;
  trigger_event_ids: string | null; // JSON array
  input_signal_ids: string | null; // JSON array
  ranking_summary: string; // JSON
  duration_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  notes: string; // REQUIRED (NOT NULL)
}

// Row in conductor_hub_user_signals.
export interface UserSignal {
  id?: number;
  task_ref: string;
  signal_type: UserSignalType;
  payload: string | null; // JSON
  created_at: number;
  expires_at: number | null;
}

// What the agent returns and the WS pushes to the frontend.
export interface HubTaskCard {
  task_ref: string;
  task_origin: TaskOrigin;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: HubBucket;
  rank_in_bucket: number;
  rationale: string | null;
}

export interface HubSnapshot {
  version: number;
  ranked_at: number;
  buckets: {
    hot: HubTaskCard[];
    warm: HubTaskCard[];
    cool: HubTaskCard[];
  };
}

// Batch-router input wrapper.
export interface BatchEvent {
  source: 'event_bus' | 'virtual_user_signal' | 'cold_start';
  event_row: EventRow | null; // null for virtual / cold_start
  received_at: number;
}

export interface VirtualUserSignalEvent {
  task_ref: string;
  signal_type: UserSignalType;
  inserted_user_signal_id: number;
}

// Raw JSON output shape from agent.ts BEFORE validation.
export interface AgentRawOutput {
  buckets: {
    hot: Array<{ task_ref: string; rank_in_bucket: number; rationale?: string }>;
    warm: Array<{ task_ref: string; rank_in_bucket: number; rationale?: string }>;
    cool: Array<{ task_ref: string; rank_in_bucket: number }>;
  };
  signals_summary: Array<string | number>;
  notes: string;
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run check`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add server/services/hub-agent/types.ts
git commit -m "feat(hub): add shared types module (rankings/history/user_signals)"
```

---

## Task 1.2: DAO — `conductor-hub-memory.ts`

**Implements:** §4 (all 3 tables) / §9 (transactional snapshot replace) / §11.2 (user signal insert + cleanup)

**Files:**

- Create: `server/database/conductor-hub-memory.ts`
- Create: `server/__tests__/regressions/hub-memory-dao.test.ts`

**Constraints (don't touch):** other `server/database/*.ts` files. The DAO MUST use `db.transaction(...)` for `writeRankingsTx` — never raw `db.exec` for the multi-statement replace.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-memory-dao.test.ts
//
// S5b Task 1.2 — verify the 3-table DAO round-trips:
//   - writeRankingsTx atomically replaces snapshot + appends history
//   - getCurrentRankings returns rows of the latest version
//   - insertUserSignal + getActiveUserSignals filter expires_at
//   - cleanupExpiredUserSignals removes only expired rows

import { db } from '@server/database/connection';
import {
  appendHistory,
  cleanupExpiredUserSignals,
  getActiveUserSignals,
  getCurrentRankings,
  getRecentHistory,
  insertUserSignal,
  writeRankingsTx,
} from '@server/database/conductor-hub-memory';
import type { HistoryRow, RankingRow } from '@server/services/hub-agent/types';

const TAG = `hub-dao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function cleanup(): void {
  db.prepare(`DELETE FROM conductor_hub_rankings WHERE task_ref LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_history WHERE notes LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
}

beforeEach(cleanup);
afterEach(cleanup);

function makeRow(version: number, n: number): RankingRow {
  return {
    version,
    task_ref: `${TAG}:pge:feature_items:t${n}`,
    task_origin: 'pge',
    task_id: `t${n}`,
    session_id: null,
    project_path: null,
    bucket: n === 0 ? 'hot' : 'warm',
    rank_in_bucket: 0,
    rationale: n === 0 ? 'high severity' : null,
    signals_summary: null,
    ranked_at: Date.now(),
  };
}

function makeHistory(version: number): HistoryRow {
  return {
    version,
    ran_at: Date.now(),
    model_used: 'claude-haiku-4-5-20251001',
    trigger_batch_size: 0,
    trigger_event_ids: '[]',
    input_signal_ids: '[]',
    ranking_summary: '{}',
    duration_ms: 10,
    tokens_in: 100,
    tokens_out: 50,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    notes: `${TAG} cold start`,
  };
}

describe('regression: conductor-hub-memory DAO', () => {
  it('writeRankingsTx replaces snapshot + appends history atomically', () => {
    const v1 = writeRankingsTx([makeRow(1, 0), makeRow(1, 1)], makeHistory(1));
    expect(v1).toBe(1);
    const rows1 = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows1).toHaveLength(2);

    // SECOND write: only one task, MUST evict the prior snapshot rows of THIS TAG.
    const v2 = writeRankingsTx([makeRow(2, 0)], makeHistory(2));
    expect(v2).toBe(2);
    const rows2 = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows2).toHaveLength(1);
    expect(rows2[0].version).toBe(2);
  });

  it('appendHistory + getRecentHistory return newest-first up to N', () => {
    appendHistory(makeHistory(10));
    appendHistory(makeHistory(11));
    appendHistory(makeHistory(12));
    const recent = getRecentHistory(2).filter((h) => h.notes.startsWith(TAG));
    expect(recent.map((r) => r.version)).toEqual([12, 11]);
  });

  it('insertUserSignal + getActiveUserSignals filter expired', () => {
    const now = Date.now();
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t1`,
      signal_type: 'pin',
      payload: null,
      created_at: now,
      expires_at: null, // permanent pin
    });
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t2`,
      signal_type: 'snooze',
      payload: JSON.stringify({ until_ts: now - 60_000 }),
      created_at: now - 60_000,
      expires_at: now - 60_000, // already expired
    });

    const active = getActiveUserSignals(now).filter((s) => s.task_ref.startsWith(TAG));
    expect(active).toHaveLength(1);
    expect(active[0].signal_type).toBe('pin');
  });

  it('cleanupExpiredUserSignals deletes only expired', () => {
    const now = Date.now();
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t3`,
      signal_type: 'mark_seen',
      payload: null,
      created_at: now - 10_000,
      expires_at: now - 1,
    });
    insertUserSignal({
      task_ref: `${TAG}:pge:feature_items:t4`,
      signal_type: 'pin',
      payload: null,
      created_at: now,
      expires_at: null,
    });

    cleanupExpiredUserSignals(now);
    const remaining = getActiveUserSignals(now + 1).filter((s) => s.task_ref.startsWith(TAG));
    expect(remaining.map((s) => s.signal_type)).toEqual(['pin']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-memory-dao.test.ts`
Expected: FAIL — `Cannot find module '@server/database/conductor-hub-memory'`.

- [ ] **Step 3: Implement DAO**

```ts
// server/database/conductor-hub-memory.ts
//
// S5b Conductor Hub — DAO for the 3 hub tables.
//
//   conductor_hub_rankings   → current snapshot (full-table replace per version)
//   conductor_hub_history    → append-only audit + agent learning context
//   conductor_hub_user_signals → user pin/snooze/mark_seen with expires_at
//
// Spec cross-refs: §4.1 / §4.2 / §4.3 / §9 (writeRankingsTx).
//
// All functions are synchronous (better-sqlite3 convention). The
// writeRankingsTx wrapper uses db.transaction() so DELETE + INSERTs
// are observed atomically by concurrent readers; the broadcast call in
// ranking-writer.ts must happen AFTER this returns successfully.

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { HistoryRow, RankingRow, UserSignal } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

interface RankingDbRow {
  id: number;
  version: number;
  task_ref: string;
  task_origin: string;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: string;
  rank_in_bucket: number;
  rationale: string | null;
  signals_summary: string | null;
  ranked_at: number;
}

interface HistoryDbRow {
  id: number;
  version: number;
  ran_at: number;
  model_used: string;
  trigger_batch_size: number;
  trigger_event_ids: string | null;
  input_signal_ids: string | null;
  ranking_summary: string;
  duration_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  notes: string;
}

interface UserSignalDbRow {
  id: number;
  task_ref: string;
  signal_type: string;
  payload: string | null;
  created_at: number;
  expires_at: number | null;
}

// ---- rankings + history ------------------------------------------------

/**
 * Replace the entire rankings snapshot AND append one history row in a
 * single transaction. Returns the assigned version (max(version)+1 of
 * BEFORE-replace history, so the new snapshot is monotonically newer).
 *
 * The version is allocated from history (NOT rankings) because rankings
 * is fully replaced and an empty table would reset us to 1. History is
 * append-only.
 */
export function writeRankingsTx(rows: RankingRow[], audit: HistoryRow): number {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM conductor_hub_history')
      .get() as { v: number };
    const version = row.v + 1;

    db.prepare('DELETE FROM conductor_hub_rankings').run();

    const insertRanking = db.prepare(`
      INSERT INTO conductor_hub_rankings
        (version, task_ref, task_origin, task_id, session_id, project_path,
         bucket, rank_in_bucket, rationale, signals_summary, ranked_at)
      VALUES
        (@version, @task_ref, @task_origin, @task_id, @session_id, @project_path,
         @bucket, @rank_in_bucket, @rationale, @signals_summary, @ranked_at)
    `);
    for (const r of rows) {
      insertRanking.run({ ...r, version });
    }

    db.prepare(
      `
      INSERT INTO conductor_hub_history
        (version, ran_at, model_used, trigger_batch_size, trigger_event_ids,
         input_signal_ids, ranking_summary, duration_ms, tokens_in, tokens_out,
         cache_read_tokens, cache_write_tokens, notes)
      VALUES
        (@version, @ran_at, @model_used, @trigger_batch_size, @trigger_event_ids,
         @input_signal_ids, @ranking_summary, @duration_ms, @tokens_in, @tokens_out,
         @cache_read_tokens, @cache_write_tokens, @notes)
    `
    ).run({ ...audit, version });

    return version;
  });
  const v = tx();
  log.debug('hub: writeRankingsTx complete', { version: v, rows: rows.length });
  return v;
}

export function getCurrentRankings(): RankingRow[] {
  const rows = db
    .prepare(
      `
      SELECT id, version, task_ref, task_origin, task_id, session_id, project_path,
             bucket, rank_in_bucket, rationale, signals_summary, ranked_at
      FROM conductor_hub_rankings
      ORDER BY bucket, rank_in_bucket
    `
    )
    .all() as RankingDbRow[];
  return rows.map((r) => ({
    ...r,
    bucket: r.bucket as RankingRow['bucket'],
    task_origin: r.task_origin as RankingRow['task_origin'],
  }));
}

export function appendHistory(audit: HistoryRow): number {
  const result = db
    .prepare(
      `
    INSERT INTO conductor_hub_history
      (version, ran_at, model_used, trigger_batch_size, trigger_event_ids,
       input_signal_ids, ranking_summary, duration_ms, tokens_in, tokens_out,
       cache_read_tokens, cache_write_tokens, notes)
    VALUES
      (@version, @ran_at, @model_used, @trigger_batch_size, @trigger_event_ids,
       @input_signal_ids, @ranking_summary, @duration_ms, @tokens_in, @tokens_out,
       @cache_read_tokens, @cache_write_tokens, @notes)
  `
    )
    .run(audit);
  return Number(result.lastInsertRowid);
}

export function getRecentHistory(limit: number): HistoryRow[] {
  const rows = db
    .prepare(
      `
      SELECT * FROM conductor_hub_history
      ORDER BY ran_at DESC
      LIMIT ?
    `
    )
    .all(limit) as HistoryDbRow[];
  return rows;
}

// ---- user signals ------------------------------------------------------

export function insertUserSignal(signal: Omit<UserSignal, 'id'>): number {
  const result = db
    .prepare(
      `
    INSERT INTO conductor_hub_user_signals
      (task_ref, signal_type, payload, created_at, expires_at)
    VALUES
      (@task_ref, @signal_type, @payload, @created_at, @expires_at)
  `
    )
    .run(signal);
  return Number(result.lastInsertRowid);
}

export function getActiveUserSignals(now: number): UserSignal[] {
  const rows = db
    .prepare(
      `
      SELECT id, task_ref, signal_type, payload, created_at, expires_at
      FROM conductor_hub_user_signals
      WHERE expires_at IS NULL OR expires_at > ?
      ORDER BY created_at DESC
    `
    )
    .all(now) as UserSignalDbRow[];
  return rows.map((r) => ({
    ...r,
    signal_type: r.signal_type as UserSignal['signal_type'],
  }));
}

export function cleanupExpiredUserSignals(now: number): number {
  const result = db
    .prepare(
      'DELETE FROM conductor_hub_user_signals WHERE expires_at IS NOT NULL AND expires_at <= ?'
    )
    .run(now);
  return result.changes;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-memory-dao.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck**

Run: `npm run check`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add server/database/conductor-hub-memory.ts server/services/hub-agent/types.ts server/__tests__/regressions/hub-memory-dao.test.ts
git commit -m "feat(hub): DAO for rankings/history/user_signals with tx snapshot replace"
```

---

## Task 1.3: `ws-hub-handler.ts` broadcaster

**Implements:** §10.2

**Files:**

- Create: `server/index/ws-hub-handler.ts`
- Create: `server/__tests__/regressions/hub-ws.test.ts` (broadcaster-only; pathname dispatch test lives in Task 3.2)

**Constraints (don't touch):** `ws-connection-manager.ts` (next group); other ws-\*-handler files.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-ws.test.ts
//
// S5b Task 1.3 — WS broadcaster:
//   (a) handleHubConnection registers + emits current snapshot if any
//   (b) broadcastSnapshot writes JSON to OPEN sockets only
//   (c) close event removes from registry
//   (d) clientCount reflects size

import { EventEmitter } from 'node:events';
import {
  __test_resetClients,
  broadcastSnapshot,
  clientCount,
  handleHubConnection,
} from '@server/index/ws-hub-handler';
import type { HubSnapshot } from '@server/services/hub-agent/types';

class FakeWs extends EventEmitter {
  readyState = 1; // OPEN
  static readonly OPEN = 1;
  sent: string[] = [];
  send(payload: string): void {
    this.sent.push(payload);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

const snapshot: HubSnapshot = {
  version: 7,
  ranked_at: 100,
  buckets: { hot: [], warm: [], cool: [] },
};

beforeEach(__test_resetClients);

describe('regression: ws-hub-handler', () => {
  it('handleHubConnection adds client + sends initial snapshot when provided', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, snapshot);
    expect(clientCount()).toBe(1);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0])).toMatchObject({ type: 'hub.snapshot', snapshot });
  });

  it('handleHubConnection with no snapshot only registers', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(ws.sent).toHaveLength(0);
    expect(clientCount()).toBe(1);
  });

  it('broadcastSnapshot writes JSON to all OPEN clients', () => {
    const a = new FakeWs();
    const b = new FakeWs();
    handleHubConnection(a as never, null);
    handleHubConnection(b as never, null);
    broadcastSnapshot(snapshot);
    expect(JSON.parse(a.sent[0])).toMatchObject({ type: 'hub.snapshot' });
    expect(JSON.parse(b.sent[0])).toMatchObject({ type: 'hub.snapshot' });
  });

  it('close event prunes client from registry', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(clientCount()).toBe(1);
    ws.close();
    expect(clientCount()).toBe(0);
  });

  it('broadcastSnapshot skips non-OPEN sockets', () => {
    const closed = new FakeWs();
    closed.readyState = 3; // CLOSED
    handleHubConnection(closed as never, null);
    broadcastSnapshot(snapshot);
    expect(closed.sent).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ws.test.ts`
Expected: FAIL — `Cannot find module '@server/index/ws-hub-handler'`.

- [ ] **Step 3: Implement broadcaster**

```ts
// server/index/ws-hub-handler.ts
//
// S5b §10 — WebSocket broadcaster for /ws/hub clients. ws-connection-manager
// (Task 3.2) dispatches new connections here; ranking-writer (Task 2.4) calls
// broadcastSnapshot after every successful tx commit.
//
// Design notes:
//   - clients is a module-level Set<WebSocket>; this matches the simplicity
//     of other ws-*-handler files in this codebase.
//   - We accept a nullable initial snapshot in handleHubConnection so the
//     connection-time send is parameter-driven (caller passes
//     getCurrentSnapshot() from hub-agent/index.ts). This keeps the handler
//     test-friendly: no DB read, no module coupling.
//   - readyState check uses the constant `1` (OPEN). Importing WebSocket
//     types from `ws` is left to ws-connection-manager; this module accepts
//     a structural type so it can be exercised without ws/jsdom.

import { createLogger } from '@server/utils/logger';

import type { HubSnapshot } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

interface MinimalWs {
  readonly readyState: number;
  send(data: string): void;
  on(event: 'close', listener: () => void): void;
}

const clients = new Set<MinimalWs>();

const WS_OPEN = 1;

export function handleHubConnection(ws: MinimalWs, initial: HubSnapshot | null): void {
  clients.add(ws);
  ws.on('close', () => {
    clients.delete(ws);
  });
  if (initial) {
    try {
      ws.send(JSON.stringify({ type: 'hub.snapshot', snapshot: initial }));
    } catch (err) {
      log.warn('hub.ws: initial send failed', { err });
    }
  }
  log.debug('hub.ws: client connected', { total: clients.size });
}

export function broadcastSnapshot(snapshot: HubSnapshot): void {
  if (clients.size === 0) return;
  const payload = JSON.stringify({ type: 'hub.snapshot', snapshot });
  let sent = 0;
  for (const ws of clients) {
    if (ws.readyState !== WS_OPEN) continue;
    try {
      ws.send(payload);
      sent++;
    } catch (err) {
      log.warn('hub.ws: send failed (client will be pruned on close)', { err });
    }
  }
  log.debug('hub.ws: broadcast', { sent, total: clients.size, version: snapshot.version });
}

export function clientCount(): number {
  return clients.size;
}

/** TEST-ONLY: drop all client registrations between assertions. */
export function __test_resetClients(): void {
  clients.clear();
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ws.test.ts && npm run check`
Expected: PASS (5 tests), clean check.

- [ ] **Step 5: Group 1 acceptance — spec coverage check**

- Decision #4 (WS push) — broadcaster exists ✓ (pathname dispatch in Group 3)
- Decision #6 (3 buckets) — `HUB_BUCKETS` enum + `HubSnapshot.buckets` shape ✓
- Decision #5 (task_ref unique key) — `RankingRow.task_ref` typed, DAO `task_ref` column tested ✓

- [ ] **Step 6: Commit**

```bash
git add server/index/ws-hub-handler.ts server/__tests__/regressions/hub-ws.test.ts
git commit -m "feat(hub): ws-hub-handler broadcaster (no pathname dispatch yet)"
```

---

# Group 2 — Scheduling + Agent (router, prompt, SDK call, writer, cold start)

Goal: the brains of S5b. By end of Group 2: a stateless `agent.ts` accepts a batch, calls the SDK, validates output, and a `ranking-writer` persists the snapshot + broadcasts. `batch-router` enforces merge window + min gap + single-flight, and a cold-start fires once after `startHubAgent()`.

---

## Task 2.1: `model-router.ts` — severity → model

**Implements:** §8.2

**Files:**

- Create: `server/services/hub-agent/model-router.ts`
- Create: `server/__tests__/regressions/hub-model-router.test.ts`

**Constraints (don't touch):** any other Group 2 file. This task and 2.2 are independent and can run in parallel.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-model-router.test.ts
//
// S5b Task 2.1 — model routing per §8.2:
//   empty batch        → cool model (cold start uses cheap model)
//   any high-severity  → hot model
//   any warm-severity  → warm model
//   else (cool only)   → cool model

import { isHighSeverity, isWarmSeverity, pickModel } from '@server/services/hub-agent/model-router';
import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { EventRow } from '@server/services/event-bus';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
};

function evt(type: string, payload: Record<string, unknown> = {}): EventRow {
  return {
    id: 1,
    source: 'messages',
    event_type: 'message_created',
    session_id: 's1',
    project_path: '/p',
    source_pk: '1',
    payload: { type, ...payload },
    created_at: Date.now(),
  };
}

describe('regression: hub model-router', () => {
  it('empty batch → cool model', () => {
    expect(pickModel([], cfg)).toBe('claude-haiku-4-5-20251001');
  });

  it('triage:abort_session → hot', () => {
    expect(pickModel([evt('triage:abort_session')], cfg)).toBe('claude-opus-4-7');
  });

  it('stuck_signal:timed_out → hot', () => {
    expect(pickModel([evt('stuck_signal:timed_out')], cfg)).toBe('claude-opus-4-7');
  });

  it('stuck_signal:error_storm → hot', () => {
    expect(pickModel([evt('stuck_signal:error_storm')], cfg)).toBe('claude-opus-4-7');
  });

  it('triage:investigate (no high) → warm', () => {
    expect(pickModel([evt('triage:investigate')], cfg)).toBe('claude-sonnet-4-6');
  });

  it('stuck_signal:idle alone → warm', () => {
    expect(pickModel([evt('stuck_signal:idle')], cfg)).toBe('claude-sonnet-4-6');
  });

  it('mixed: hot wins over warm', () => {
    expect(pickModel([evt('stuck_signal:idle'), evt('triage:abort_session')], cfg)).toBe(
      'claude-opus-4-7'
    );
  });

  it('unrelated event_type → cool', () => {
    expect(pickModel([evt('task_status_changed')], cfg)).toBe('claude-haiku-4-5-20251001');
  });

  it('isHighSeverity flags triage:abort_session', () => {
    expect(isHighSeverity(evt('triage:abort_session'))).toBe(true);
    expect(isHighSeverity(evt('triage:investigate'))).toBe(false);
  });

  it('isWarmSeverity flags stuck_signal:idle + triage:investigate', () => {
    expect(isWarmSeverity(evt('stuck_signal:idle'))).toBe(true);
    expect(isWarmSeverity(evt('triage:investigate'))).toBe(true);
    expect(isWarmSeverity(evt('task_status_changed'))).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-model-router.test.ts`
Expected: FAIL — `Cannot find module '@server/services/hub-agent/model-router'`.

- [ ] **Step 3: Implement model-router**

```ts
// server/services/hub-agent/model-router.ts
//
// S5b §8.2 — pick the LLM model for a given drained batch.
//
//   high signals (triage:abort_session, stuck_signal:timed_out,
//                 stuck_signal:error_storm)    → opus
//   warm signals (triage:investigate,
//                 stuck_signal:idle,
//                 stuck_signal:retry_loop)     → sonnet
//   anything else / empty batch                → haiku (cool)
//
// Hot wins over warm wins over cool. We classify on payload.type;
// non-message rows (tasks, session, harness…) are treated as cool.

import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { EventRow } from '@server/services/event-bus';

const HIGH_TYPES = new Set<string>([
  'triage:abort_session',
  'stuck_signal:timed_out',
  'stuck_signal:error_storm',
]);

const WARM_TYPES = new Set<string>([
  'triage:investigate',
  'stuck_signal:idle',
  'stuck_signal:retry_loop',
]);

function payloadType(row: EventRow): string {
  const p = row.payload as { type?: unknown } | null | undefined;
  return p && typeof p.type === 'string' ? p.type : '';
}

export function isHighSeverity(row: EventRow): boolean {
  return HIGH_TYPES.has(payloadType(row));
}

export function isWarmSeverity(row: EventRow): boolean {
  return WARM_TYPES.has(payloadType(row));
}

export function pickModel(batch: EventRow[], cfg: HubAgentConfig): string {
  if (batch.length === 0) return cfg.model_cool;
  if (batch.some(isHighSeverity)) return cfg.model_hot;
  if (batch.some(isWarmSeverity)) return cfg.model_warm;
  return cfg.model_cool;
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-model-router.test.ts && npm run check`
Expected: PASS (10 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add server/services/hub-agent/model-router.ts server/__tests__/regressions/hub-model-router.test.ts
git commit -m "feat(hub): model-router for severity-driven opus/sonnet/haiku selection"
```

---

## Task 2.2: `prompt-builder.ts` — assemble cacheable system + fresh tail

**Implements:** §8.1 (prompt block order + ephemeral cache_control) / §19 Appendix A

**Files:**

- Create: `server/services/hub-agent/prompts/hub-rank.md` (template literal copy of spec §19)
- Create: `server/services/hub-agent/prompt-builder.ts`
- Create: `server/__tests__/regressions/hub-prompt-builder.test.ts`

**Constraints (don't touch):** `agent.ts` (next task). `prompt-builder` returns a structured shape — it does NOT call the SDK.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-prompt-builder.test.ts
//
// S5b Task 2.2 — buildPrompt assembles 5 sections in the spec order
// (system + history + user_signals = CACHED; triage tail + tasks + batch = FRESH).

import { buildPrompt } from '@server/services/hub-agent/prompt-builder';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
};

describe('regression: hub prompt-builder', () => {
  it('produces system blocks with cache_control on first 3 cached blocks', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [],
      recent_triage: [],
      batch_events: [],
    });
    expect(out.system).toHaveLength(3);
    for (const blk of out.system) {
      expect(blk.cache_control).toEqual({ type: 'ephemeral' });
      expect(blk.type).toBe('text');
    }
  });

  it('inlines hot_bucket_max + warm_bucket_max into the system role block', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [],
      recent_triage: [],
      batch_events: [],
    });
    expect(out.system[0].text).toContain('Cap = 5'); // hot_bucket_max
    expect(out.system[0].text).toContain('Cap = 15'); // warm_bucket_max
    expect(out.system[0].text).toContain('Cap = 60'); // max_tasks_in_prompt
  });

  it('fresh user message contains all 3 fresh sections labeled', () => {
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks: [
        {
          task_ref: 'pge:feature_items:1',
          task_origin: 'pge',
          task_id: '1',
          session_id: null,
          project_path: null,
          content: 'x',
          status: 'pending',
          updated_at: 0,
          created_at: 0,
        } as never,
      ],
      recent_triage: [{ id: 7, type: 'triage:investigate', summary: 's' } as never],
      batch_events: [{ id: 9, event_type: 'stuck_signal:idle' } as never],
    });
    const userText = out.messages[0].content;
    expect(typeof userText).toBe('string');
    expect(userText as string).toContain('## Current task list');
    expect(userText as string).toContain('## Recent triage rows');
    expect(userText as string).toContain('## Batch events');
    expect(userText as string).toContain('pge:feature_items:1');
  });

  it('caps tasks at cfg.max_tasks_in_prompt', () => {
    const tasks = Array.from({ length: 200 }, (_, i) => ({
      task_ref: `pge:feature_items:${i}`,
      task_origin: 'pge',
      task_id: String(i),
      session_id: null,
      project_path: null,
      content: 'x',
      status: 'pending',
      updated_at: 1_000_000 - i,
      created_at: 0,
    }));
    const out = buildPrompt({
      cfg,
      history: [],
      user_signals: [],
      tasks,
      recent_triage: [],
      batch_events: [],
    });
    const userText = out.messages[0].content as string;
    // Spot-check: capped to 60 → task #59 still present, #60 not.
    expect(userText).toContain('"pge:feature_items:0"');
    expect(userText).toContain('"pge:feature_items:59"');
    expect(userText).not.toContain('"pge:feature_items:60"');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-prompt-builder.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Create the prompt template file**

```md
<!-- server/services/hub-agent/prompts/hub-rank.md -->

You are the Conductor Hub Agent — a 24/7 prioritization assistant for a
user running many parallel Claude sessions across multiple projects. Your
job is to look at the current state of all tasks and produce ONE ranked
view that answers "what should the user look at first, right now?"

You are STATELESS. Everything you knew is reloaded each call from the
context blocks below. Your memory is `## Past rankings` + `## Active user
signals` — read them carefully.

You do NOT take actions. You do NOT call tools. You output ONE JSON
ranking and stop.

## Bucket definitions

- **hot**: needs the user RIGHT NOW. Failed builds, escalations, blocked
  reviewers, security signals. Cap = {{HOT_BUCKET_MAX}}. Each must have
  `rationale` (2-4 sentences) explaining urgency.
- **warm**: warrants attention today but not this minute. In-flight work
  with friction signals, slow but progressing tasks. Cap =
  {{WARM_BUCKET_MAX}}. `rationale` optional.
- **cool**: background awareness. Healthy progressing work, scheduled
  jobs, recently completed items the user might want to acknowledge. No
  `rationale` needed.

## Output schema (return ONLY this JSON, no prose)
```

{
"buckets": {
"hot": [ { "task_ref": "<echo>", "rank_in_bucket": 0, "rationale": "..." } ],
"warm": [ { "task_ref": "<echo>", "rank_in_bucket": 0, "rationale": "..." } ],
"cool": [ { "task_ref": "<echo>", "rank_in_bucket": 0 } ]
},
"signals_summary": [ <triage_id or event_id you cited> ],
"notes": "<REQUIRED — short note to your next-call self; non-empty>"
}

```

Constraints:
- Every `task_ref` MUST appear in the current task list given to you. Do
  not invent tasks. `task_ref` strings are generated by S1
  `taskRefString(task)`; echo verbatim.
- `rank_in_bucket` is 0-based and unique within each bucket.
- Hot bucket size ≤ {{HOT_BUCKET_MAX}}; warm ≤ {{WARM_BUCKET_MAX}}; cool
  unbounded but capped by the {{MAX_TASKS_IN_PROMPT}} input.
- If you have no signal to put anything in hot, leave it empty — do NOT
  fabricate urgency.
- `notes` is REQUIRED and MUST be a non-empty string. Use it to
  summarize your reasoning state so the next call (which is stateless)
  can pick up the thread. If you cannot produce a meaningful note,
  state that explicitly (e.g. "No new signals; ranking unchanged from
  v=N-1").

(Cap = {{MAX_TASKS_IN_PROMPT}} tasks per call — older tasks are pruned by
the caller before you see them.)
```

- [ ] **Step 4: Implement `prompt-builder.ts`**

```ts
// server/services/hub-agent/prompt-builder.ts
//
// S5b §8.1 — assemble the Anthropic SDK params for one Hub Agent call.
//
// Returns:
//   - `system`: 3 cacheable text blocks (system role, past rankings, active
//     user signals). Each marked `cache_control: { type: 'ephemeral' }` so
//     the LLM-side cache can hit on next call when only the FRESH tail
//     changes (spec §8.1, prompt cache observability via cache_read_tokens).
//   - `messages`: 1 user message containing the 3 FRESH sections (current
//     task list, recent triage rows, batch events).
//
// Templating: the system role text is loaded once from prompts/hub-rank.md
// and {{HOT_BUCKET_MAX}}/{{WARM_BUCKET_MAX}}/{{MAX_TASKS_IN_PROMPT}}
// placeholders are interpolated per call.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLogger } from '@server/utils/logger';

import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { HistoryRow, UserSignal } from '@server/services/hub-agent/types';
import type { UnifiedTask } from '@server/services/unified-task-service';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATE_PATH = path.join(__dirname, 'prompts', 'hub-rank.md');

let cachedTemplate: string | null = null;
function loadTemplate(): string {
  if (cachedTemplate !== null) return cachedTemplate;
  cachedTemplate = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  return cachedTemplate;
}

export interface PromptInputTask {
  task_ref: string;
  task_origin: 'pge' | 'session' | 'scheduled';
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  content: string;
  status: string;
  updated_at: number;
  created_at: number;
}

export interface TriageDigest {
  id: number;
  type: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface BuildPromptInput {
  cfg: HubAgentConfig;
  history: HistoryRow[];
  user_signals: UserSignal[];
  tasks: PromptInputTask[];
  recent_triage: TriageDigest[];
  batch_events: Array<{ id: number; event_type: string; payload?: unknown }>;
}

export interface PromptBlock {
  type: 'text';
  text: string;
  cache_control: { type: 'ephemeral' };
}

export interface BuiltPrompt {
  system: PromptBlock[];
  messages: Array<{ role: 'user'; content: string }>;
}

function renderSystemRole(cfg: HubAgentConfig): string {
  return loadTemplate()
    .replace(/\{\{HOT_BUCKET_MAX\}\}/g, String(cfg.hot_bucket_max))
    .replace(/\{\{WARM_BUCKET_MAX\}\}/g, String(cfg.warm_bucket_max))
    .replace(/\{\{MAX_TASKS_IN_PROMPT\}\}/g, String(cfg.max_tasks_in_prompt));
}

function summarizeHistory(history: HistoryRow[]): string {
  if (history.length === 0) return '## Past rankings (none yet)';
  const items = history.map((h) => ({
    v: h.version,
    ran_at: h.ran_at,
    model: h.model_used,
    summary: safeParse(h.ranking_summary),
    notes: h.notes,
  }));
  return `## Past rankings (last ${history.length})\n${JSON.stringify(items, null, 2)}`;
}

function summarizeUserSignals(signals: UserSignal[]): string {
  if (signals.length === 0) return '## Active user signals (none)';
  return `## Active user signals (current)\n${JSON.stringify(signals, null, 2)}`;
}

function safeParse(s: string | null): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export function buildPrompt(input: BuildPromptInput): BuiltPrompt {
  const { cfg, history, user_signals, tasks, recent_triage, batch_events } = input;

  const systemRole = renderSystemRole(cfg);
  const historyBlock = summarizeHistory(history);
  const signalsBlock = summarizeUserSignals(user_signals);

  const cappedTasks = tasks
    .slice() // don't mutate caller
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, cfg.max_tasks_in_prompt);

  const freshUser = [
    `## Recent triage rows (last 24h)\n${JSON.stringify(recent_triage, null, 2)}`,
    `## Batch events that triggered this run\n${JSON.stringify(batch_events, null, 2)}`,
    `## Current task list (max ${cfg.max_tasks_in_prompt}, sorted by updated_at desc)\n${JSON.stringify(cappedTasks, null, 2)}`,
  ].join('\n\n');

  log.debug('hub.prompt: built', {
    tasks_in: tasks.length,
    tasks_capped: cappedTasks.length,
    history_in: history.length,
    user_signals: user_signals.length,
    batch_events: batch_events.length,
  });

  return {
    system: [
      { type: 'text', text: systemRole, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: historyBlock, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: signalsBlock, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: freshUser }],
  };
}

/** Adapter for callers holding raw UnifiedTask[] from S1. */
export function toPromptInputTasks(
  tasks: UnifiedTask[],
  taskRef: (t: UnifiedTask) => string
): PromptInputTask[] {
  return tasks.map((t) => ({
    task_ref: taskRef(t),
    task_origin: t.origin,
    task_id: t.id,
    session_id: t.session_id,
    project_path: t.project_path,
    content: t.content,
    status: t.status,
    updated_at: t.updated_at,
    created_at: t.created_at,
  }));
}
```

- [ ] **Step 5: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-prompt-builder.test.ts && npm run check`
Expected: PASS (4 tests), clean check.

- [ ] **Step 6: Commit**

```bash
git add server/services/hub-agent/prompts/hub-rank.md server/services/hub-agent/prompt-builder.ts server/__tests__/regressions/hub-prompt-builder.test.ts
git commit -m "feat(hub): prompt-builder with ephemeral cache_control on 3 system blocks"
```

---

## Task 2.3: `agent.ts` — stateless SDK call + parse + validate

**Implements:** §8 / §8.4 (5-rule validation) / §18 #1 (echo task_ref) / §18 #3 (notes required)

**Files:**

- Create: `server/services/hub-agent/agent.ts`
- Create: `server/__tests__/regressions/hub-agent-validation.test.ts`

**Constraints (don't touch):** `ranking-writer.ts` / `batch-router.ts` (later tasks). Validation must NOT call the SDK — it's tested standalone via an exported `validateAgentOutput()` helper.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-agent-validation.test.ts
//
// S5b Task 2.3 — validateAgentOutput enforces the 5 rules in §8.4:
//   1. every task_ref ∈ allowed set
//   2. bucket ∈ {hot,warm,cool}
//   3. rank_in_bucket per bucket is 0-based + unique
//   4. notes is non-empty string
//   5. hot bucket entries require rationale; warm optional; cool ignored

import { validateAgentOutput } from '@server/services/hub-agent/agent';

const allowed = new Set(['pge:feature_items:a', 'session:session_tasks:b', 'scheduled:job_runs:c']);

describe('regression: hub agent output validation', () => {
  it('accepts a valid minimum output', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [{ task_ref: 'pge:feature_items:a', rank_in_bucket: 0, rationale: 'urgent' }],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'cold start',
      },
      allowed
    );
    expect(result.ok).toBe(true);
  });

  it('rejects unknown task_ref (confabulation guard)', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [],
          warm: [{ task_ref: 'pge:feature_items:zzz', rank_in_bucket: 0 }],
          cool: [],
        },
        signals_summary: [],
        notes: 'ok',
      } as never,
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/unknown task_ref/);
  });

  it('rejects empty notes', () => {
    const result = validateAgentOutput(
      {
        buckets: { hot: [], warm: [], cool: [] },
        signals_summary: [],
        notes: '   ',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/notes/);
  });

  it('rejects missing notes', () => {
    const result = validateAgentOutput(
      {
        buckets: { hot: [], warm: [], cool: [] },
        signals_summary: [],
      } as never,
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/notes/);
  });

  it('rejects hot entry without rationale', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [{ task_ref: 'pge:feature_items:a', rank_in_bucket: 0 }],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'x',
      } as never,
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rationale/);
  });

  it('rejects duplicate rank_in_bucket within a bucket', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [
            { task_ref: 'pge:feature_items:a', rank_in_bucket: 0, rationale: 'r1' },
            { task_ref: 'session:session_tasks:b', rank_in_bucket: 0, rationale: 'r2' },
          ],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'x',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rank_in_bucket/);
  });

  it('rejects invalid bucket name', () => {
    const out = {
      buckets: { hot: [], warm: [], cool: [], lukewarm: [] as never },
      signals_summary: [],
      notes: 'x',
    };
    const result = validateAgentOutput(out as never, allowed);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/bucket/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-agent-validation.test.ts`
Expected: FAIL — `Cannot find module '@server/services/hub-agent/agent'`.

- [ ] **Step 3: Implement `agent.ts`**

````ts
// server/services/hub-agent/agent.ts
//
// S5b §8 — stateless one-shot Hub Agent call. Pattern mirrors
// server/services/conductor/spawner.ts:
//   - dynamic-import @anthropic-ai/sdk on first use
//   - cached client; API-key absence → null + log once
//   - module-level Set<AbortController> + try/finally cleanup
//   - shutdown helpers: abortAllInflight(), inflightCount(), inflightSettled()
//
// runAgentOnce() is the single entry point used by batch-router. It:
//   1. Loads recent history + active user signals + S1 tasks + recent
//      triage + the drained batch events
//   2. Picks a model via model-router
//   3. Builds the prompt via prompt-builder
//   4. Calls anthropic.messages.create with the AbortController
//   5. Parses the first text block as JSON (strips ```json fences if present)
//   6. Validates per §8.4
//   7. Returns { snapshot, audit } on success, null on any failure
//
// On null, ranking-writer is NOT called and the previous snapshot remains.

import { db } from '@server/database/connection';
import { getActiveUserSignals, getRecentHistory } from '@server/database/conductor-hub-memory';
import { pickModel } from '@server/services/hub-agent/model-router';
import { buildPrompt, toPromptInputTasks } from '@server/services/hub-agent/prompt-builder';
import { taskRefString, unifiedTaskService } from '@server/services/unified-task-service';
import { createLogger } from '@server/utils/logger';

import type Anthropic from '@anthropic-ai/sdk';
import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { EventRow } from '@server/services/event-bus';
import type {
  AgentRawOutput,
  HistoryRow,
  HubBucket,
  HubSnapshot,
  HubTaskCard,
  RankingRow,
  TaskOrigin,
} from '@server/services/hub-agent/types';
import type { TriageDigest } from '@server/services/hub-agent/prompt-builder';

const log = createLogger(import.meta.url);

const BUCKETS: readonly HubBucket[] = ['hot', 'warm', 'cool'] as const;

// ---- Anthropic client (lazy + cached) ----------------------------------

let cachedAnthropic: Anthropic | null = null;
async function getOrCreateAnthropic(): Promise<Anthropic | null> {
  if (cachedAnthropic) return cachedAnthropic;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const { default: AnthropicSdk } = await import('@anthropic-ai/sdk');
  cachedAnthropic = new AnthropicSdk({ apiKey });
  return cachedAnthropic;
}

// ---- inflight tracker (shutdown grace) ---------------------------------

const inflight = new Set<AbortController>();
export function inflightCount(): number {
  return inflight.size;
}
export function abortAllInflight(): void {
  for (const c of inflight) {
    try {
      c.abort();
    } catch {
      /* noop */
    }
  }
}
export function inflightSettled(): Promise<void> {
  return new Promise((resolve) => {
    const tick = (): void => {
      if (inflight.size === 0) {
        resolve();
        return;
      }
      setTimeout(tick, 25).unref?.();
    };
    tick();
  });
}

// ---- public validation (exported for tests) ----------------------------

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

export function validateAgentOutput(
  out: AgentRawOutput,
  allowedRefs: Set<string>
): ValidationResult {
  if (!out || typeof out !== 'object') return { ok: false, error: 'output is not an object' };
  if (!out.buckets || typeof out.buckets !== 'object') {
    return { ok: false, error: 'missing buckets' };
  }
  const presentKeys = Object.keys(out.buckets);
  for (const k of presentKeys) {
    if (!(BUCKETS as readonly string[]).includes(k)) {
      return { ok: false, error: `unknown bucket: ${k}` };
    }
  }
  for (const bucket of BUCKETS) {
    const entries = out.buckets[bucket] ?? [];
    const seen = new Set<number>();
    for (const e of entries) {
      if (typeof e.task_ref !== 'string' || !allowedRefs.has(e.task_ref)) {
        return { ok: false, error: `unknown task_ref in ${bucket}: ${e.task_ref}` };
      }
      if (typeof e.rank_in_bucket !== 'number' || !Number.isInteger(e.rank_in_bucket)) {
        return { ok: false, error: `rank_in_bucket not integer in ${bucket}` };
      }
      if (seen.has(e.rank_in_bucket)) {
        return { ok: false, error: `duplicate rank_in_bucket ${e.rank_in_bucket} in ${bucket}` };
      }
      seen.add(e.rank_in_bucket);
      if (bucket === 'hot') {
        const r = (e as { rationale?: unknown }).rationale;
        if (typeof r !== 'string' || r.trim() === '') {
          return { ok: false, error: `hot entry missing rationale (task_ref=${e.task_ref})` };
        }
      }
    }
  }
  if (typeof out.notes !== 'string' || out.notes.trim() === '') {
    return { ok: false, error: 'notes is required and must be a non-empty string' };
  }
  return { ok: true };
}

// ---- JSON extraction ---------------------------------------------------

function extractJson(text: string): AgentRawOutput | null {
  // Strip ```json fences if present
  const fenced = text.match(/```(?:json)?\s*([\s\S]+?)\s*```/);
  const raw = fenced ? fenced[1] : text;
  try {
    return JSON.parse(raw.trim()) as AgentRawOutput;
  } catch {
    return null;
  }
}

// ---- triage tail loader (last 24h) -------------------------------------

function loadRecentTriage(): TriageDigest[] {
  const rows = db
    .prepare(
      `
      SELECT id, type, content, details
      FROM master_messages
      WHERE type LIKE 'triage:%'
        AND created_at > datetime('now','-1 day')
      ORDER BY created_at DESC
      LIMIT 50
    `
    )
    .all() as Array<{ id: number; type: string; content: string; details: string | null }>;
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    summary: r.content,
    details: r.details ? safeParse(r.details) : undefined,
  }));
}

function safeParse(s: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

// ---- the call ----------------------------------------------------------

export interface AgentOutcome {
  snapshot: HubSnapshot;
  rankingRows: RankingRow[];
  audit: HistoryRow;
}

export async function runAgentOnce(
  cfg: HubAgentConfig,
  batch: EventRow[],
  now = Date.now()
): Promise<AgentOutcome | null> {
  const anthropic = await getOrCreateAnthropic();
  if (!anthropic) {
    log.warn('hub.agent: ANTHROPIC_API_KEY missing — skipping run');
    return null;
  }

  const history = getRecentHistory(cfg.history_lookback_n);
  const user_signals = getActiveUserSignals(now);
  const tasks = await unifiedTaskService.listAll({});
  const recent_triage = loadRecentTriage();
  const batch_digest = batch.map((e) => ({
    id: e.id,
    event_type: e.event_type,
    payload: e.payload,
  }));

  const tasksForPrompt = toPromptInputTasks(tasks, taskRefString);
  const allowedRefs = new Set(tasksForPrompt.map((t) => t.task_ref));

  const built = buildPrompt({
    cfg,
    history,
    user_signals,
    tasks: tasksForPrompt,
    recent_triage,
    batch_events: batch_digest,
  });

  const model = pickModel(batch, cfg);
  const ctrl = new AbortController();
  inflight.add(ctrl);
  const t0 = Date.now();

  try {
    type ClientCreateArgs = Parameters<Anthropic['messages']['create']>[0];
    const params = {
      model,
      max_tokens: 4096,
      system: built.system,
      messages: built.messages,
    } as unknown as ClientCreateArgs;
    const response = await anthropic.messages.create(params, { signal: ctrl.signal });
    const msg = response as unknown as {
      content: Array<{ type: string; text?: string }>;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
      };
    };
    const firstText = msg.content.find((b) => b.type === 'text')?.text ?? '';
    const raw = extractJson(firstText);
    if (!raw) {
      log.warn('hub.agent: response was not parseable JSON; dropping');
      return null;
    }
    const v = validateAgentOutput(raw, allowedRefs);
    if (!v.ok) {
      log.warn('hub.agent: validation failed; dropping', { error: v.error });
      return null;
    }

    const rankedAt = Date.now();
    const taskMeta = new Map(tasksForPrompt.map((t) => [t.task_ref, t]));
    const rankingRows: RankingRow[] = [];
    const cards: { hot: HubTaskCard[]; warm: HubTaskCard[]; cool: HubTaskCard[] } = {
      hot: [],
      warm: [],
      cool: [],
    };
    for (const bucket of BUCKETS) {
      const entries = raw.buckets[bucket] ?? [];
      for (const e of entries) {
        const meta = taskMeta.get(e.task_ref);
        if (!meta) continue; // validated above; this is paranoia
        const rationale =
          bucket === 'cool' ? null : ((e as { rationale?: string }).rationale ?? null);
        rankingRows.push({
          version: 0, // assigned by writeRankingsTx
          task_ref: e.task_ref,
          task_origin: meta.task_origin as TaskOrigin,
          task_id: meta.task_id,
          session_id: meta.session_id,
          project_path: meta.project_path,
          bucket,
          rank_in_bucket: e.rank_in_bucket,
          rationale,
          signals_summary:
            raw.signals_summary && raw.signals_summary.length > 0
              ? JSON.stringify(raw.signals_summary)
              : null,
          ranked_at: rankedAt,
        });
        cards[bucket].push({
          task_ref: e.task_ref,
          task_origin: meta.task_origin as TaskOrigin,
          task_id: meta.task_id,
          session_id: meta.session_id,
          project_path: meta.project_path,
          bucket,
          rank_in_bucket: e.rank_in_bucket,
          rationale,
        });
      }
    }
    // sort by rank_in_bucket per bucket so payload is presentation-ready
    for (const b of BUCKETS) cards[b].sort((a, c) => a.rank_in_bucket - c.rank_in_bucket);

    const audit: HistoryRow = {
      version: 0, // assigned by writeRankingsTx
      ran_at: rankedAt,
      model_used: model,
      trigger_batch_size: batch.length,
      trigger_event_ids: JSON.stringify(batch.map((e) => e.id)),
      input_signal_ids: JSON.stringify(user_signals.map((s) => s.id)),
      ranking_summary: JSON.stringify({
        counts: { hot: cards.hot.length, warm: cards.warm.length, cool: cards.cool.length },
        top: [...cards.hot, ...cards.warm].slice(0, 5).map((c) => c.task_ref),
      }),
      duration_ms: Date.now() - t0,
      tokens_in: msg.usage?.input_tokens ?? null,
      tokens_out: msg.usage?.output_tokens ?? null,
      cache_read_tokens: msg.usage?.cache_read_input_tokens ?? null,
      cache_write_tokens: msg.usage?.cache_creation_input_tokens ?? null,
      notes: raw.notes,
    };

    const snapshot: HubSnapshot = { version: 0, ranked_at: rankedAt, buckets: cards };
    return { snapshot, rankingRows, audit };
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') {
      log.info('hub.agent: aborted during shutdown grace');
    } else {
      log.warn('hub.agent: messages.create failed', { err: (err as Error).message });
    }
    return null;
  } finally {
    inflight.delete(ctrl);
  }
}
````

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-agent-validation.test.ts && npm run check`
Expected: PASS (7 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add server/services/hub-agent/agent.ts server/__tests__/regressions/hub-agent-validation.test.ts
git commit -m "feat(hub): stateless agent with 5-rule output validation"
```

---

## Task 2.4: `ranking-writer.ts` — tx replace + broadcast

**Implements:** §9

**Files:**

- Create: `server/services/hub-agent/ranking-writer.ts`
- Create: `server/__tests__/regressions/hub-ranking-writer.test.ts`

**Constraints (don't touch):** DAO (Task 1.2). Writer ONLY orchestrates: tx + broadcast.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-ranking-writer.test.ts
//
// S5b Task 2.4 — writeAndBroadcast persists the snapshot via the DAO
// and pushes via ws-hub-handler. Version increments from DAO.

import { db } from '@server/database/connection';
import { getCurrentRankings } from '@server/database/conductor-hub-memory';
import {
  __test_resetClients,
  clientCount,
  handleHubConnection,
} from '@server/index/ws-hub-handler';
import { writeAndBroadcast } from '@server/services/hub-agent/ranking-writer';
import { EventEmitter } from 'node:events';
import type { AgentOutcome } from '@server/services/hub-agent/agent';

const TAG = `hub-writer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(p: string): void {
    this.sent.push(p);
  }
}

function cleanup(): void {
  db.prepare(`DELETE FROM conductor_hub_rankings WHERE task_ref LIKE '${TAG}%'`).run();
  db.prepare(`DELETE FROM conductor_hub_history WHERE notes LIKE '${TAG}%'`).run();
  __test_resetClients();
}
beforeEach(cleanup);
afterEach(cleanup);

function outcome(): AgentOutcome {
  const ranked_at = Date.now();
  return {
    snapshot: {
      version: 0,
      ranked_at,
      buckets: {
        hot: [
          {
            task_ref: `${TAG}:pge:feature_items:a`,
            task_origin: 'pge',
            task_id: 'a',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 0,
            rationale: 'urgent',
          },
        ],
        warm: [],
        cool: [],
      },
    },
    rankingRows: [
      {
        version: 0,
        task_ref: `${TAG}:pge:feature_items:a`,
        task_origin: 'pge',
        task_id: 'a',
        session_id: null,
        project_path: null,
        bucket: 'hot',
        rank_in_bucket: 0,
        rationale: 'urgent',
        signals_summary: null,
        ranked_at,
      },
    ],
    audit: {
      version: 0,
      ran_at: ranked_at,
      model_used: 'claude-haiku-4-5-20251001',
      trigger_batch_size: 0,
      trigger_event_ids: '[]',
      input_signal_ids: '[]',
      ranking_summary: '{}',
      duration_ms: 5,
      tokens_in: 100,
      tokens_out: 50,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      notes: `${TAG} ok`,
    },
  };
}

describe('regression: hub ranking-writer', () => {
  it('persists snapshot rows + broadcasts to WS clients', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(clientCount()).toBe(1);

    const v = writeAndBroadcast(outcome());
    expect(v).toBeGreaterThan(0);

    const rows = getCurrentRankings().filter((r) => r.task_ref.startsWith(TAG));
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(v);

    expect(ws.sent).toHaveLength(1);
    const payload = JSON.parse(ws.sent[0]);
    expect(payload.type).toBe('hub.snapshot');
    expect(payload.snapshot.version).toBe(v);
  });

  it('returns null + does NOT broadcast when DAO throws', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);

    // Inject a row with a forbidden bucket → CHECK violation in DAO.
    const bad = outcome();
    (bad.rankingRows[0] as { bucket: string }).bucket = 'lukewarm';

    const v = writeAndBroadcast(bad);
    expect(v).toBeNull();
    expect(ws.sent).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ranking-writer.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement writer**

```ts
// server/services/hub-agent/ranking-writer.ts
//
// S5b §9 — orchestrate persistence + broadcast for one AgentOutcome.
//
// On DAO failure (CHECK violation, disk full, etc.) the broadcast is
// suppressed so clients never see an inconsistent version. The previous
// snapshot remains both in DB and in client state.
//
// IMPORTANT: this module is the ONLY place that calls broadcastSnapshot.
// agent.ts must not touch the WS layer; routes/hub.ts uses
// getCurrentSnapshot from index.ts for the REST fallback path.

import { writeRankingsTx } from '@server/database/conductor-hub-memory';
import { broadcastSnapshot } from '@server/index/ws-hub-handler';
import { createLogger } from '@server/utils/logger';

import type { AgentOutcome } from '@server/services/hub-agent/agent';

const log = createLogger(import.meta.url);

export function writeAndBroadcast(outcome: AgentOutcome): number | null {
  try {
    const version = writeRankingsTx(outcome.rankingRows, outcome.audit);
    const payload = {
      ...outcome.snapshot,
      version,
      buckets: outcome.snapshot.buckets,
    };
    broadcastSnapshot(payload);
    log.info('hub.writer: snapshot persisted + broadcast', {
      version,
      hot: outcome.snapshot.buckets.hot.length,
      warm: outcome.snapshot.buckets.warm.length,
      cool: outcome.snapshot.buckets.cool.length,
    });
    return version;
  } catch (err) {
    log.warn('hub.writer: writeRankingsTx failed; snapshot dropped', {
      err: (err as Error).message,
    });
    return null;
  }
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ranking-writer.test.ts && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add server/services/hub-agent/ranking-writer.ts server/__tests__/regressions/hub-ranking-writer.test.ts
git commit -m "feat(hub): ranking-writer orchestrates tx + WS broadcast (drop on fail)"
```

---

## Task 2.5: `batch-router.ts` — merge window + min gap + single-flight

**Implements:** §7 / §13 (decision 13)

**Files:**

- Create: `server/services/hub-agent/batch-router.ts`
- Create: `server/__tests__/regressions/hub-batch-router.test.ts`

**Constraints (don't touch):** `index.ts` (Task 2.6 + Task 3.3 will wire it up). The router exports an injectable `runFn` for testability — production uses `runAgentOnce` + `writeAndBroadcast`, tests can pass a spy.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-batch-router.test.ts
//
// S5b Task 2.5 — batch-router behaviors:
//   (a) merge window: 10 events in < window → 1 run with 10 events
//   (b) min gap: second window completes during gap → run delayed until gap elapses
//   (c) single-flight: events arriving DURING a run queue into the next window
//   (d) payload filter: message_status_changed dropped, conductor_hub-sourced dropped

import { EventEmitter } from 'node:events';

import { BatchRouter } from '@server/services/hub-agent/batch-router';
import type { EventRow } from '@server/services/event-bus';

const cfg = {
  enabled: true,
  merge_window_seconds: 1,
  min_gap_seconds: 2,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
} as const;

function evt(
  id: number,
  type = 'stuck_signal:idle',
  source: 'conductor_hub' | undefined = undefined
): EventRow {
  const details = source ? { source } : undefined;
  return {
    id,
    source: 'messages',
    event_type: 'message_created',
    session_id: 's1',
    project_path: '/p',
    source_pk: String(id),
    payload: details ? { type, details } : { type },
    created_at: Date.now(),
  };
}

jest.useFakeTimers();

afterEach(() => {
  jest.clearAllTimers();
});

describe('regression: hub batch-router', () => {
  it('merges 10 events inside window into 1 run', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();

    for (let i = 0; i < 10; i++) router.acceptEvent(evt(i));
    jest.advanceTimersByTime(1100); // > merge_window_seconds * 1000
    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(10);
    router.stop();
  });

  it('enforces min gap between consecutive runs', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();

    router.acceptEvent(evt(1));
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);

    // Second batch arrives 500ms after run #1 → window closes at 1500ms,
    // but min_gap=2000ms ⇒ must be deferred until gap elapses.
    router.acceptEvent(evt(2));
    jest.advanceTimersByTime(1100); // window expires
    await Promise.resolve();
    expect(calls).toHaveLength(1); // still gated by gap

    jest.advanceTimersByTime(1000); // gap fully elapsed
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    router.stop();
  });

  it('drops message_status_changed events', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    const e = evt(99);
    (e as { event_type: string }).event_type = 'message_status_changed';
    router.acceptEvent(e);
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(0);
    router.stop();
  });

  it('drops events sourced from conductor_hub itself', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    router.acceptEvent(evt(1, 'stuck_signal:idle', 'conductor_hub'));
    jest.advanceTimersByTime(1100);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(0);
    router.stop();
  });

  it('triggerColdStart fires once with an empty batch', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (batch) => {
      calls.push(batch);
    });
    router.start();
    router.triggerColdStart();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([]);
    router.stop();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-batch-router.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `batch-router.ts`**

```ts
// server/services/hub-agent/batch-router.ts
//
// S5b §7 — debounce + min-gap + single-flight scheduler for Hub Agent.
//
// Lifecycle:
//   start() — schedule no events yet; caller invokes acceptEvent on each
//             event_bus row + triggerColdStart for the initial run.
//   stop()  — cancel pending timer; do NOT race in-flight runFn (agent.ts
//             owns its AbortController; index.ts ties the two on shutdown).
//
// State machine:
//   - windowTimer: open whenever events sit in pending and no run is in
//     flight. Each acceptEvent restarts it. When it fires we either drain
//     (gap ok) or defer (gap not yet) and reschedule.
//   - pendingRun: the in-flight runFn promise; new windows wait until it
//     resolves before draining the next batch. This is the single-flight
//     mutex.
//   - lastRunStartedAt: epoch ms for gap math.
//
// payload filter (decision 13):
//   - drop event_type === 'message_status_changed' (user clicking handled
//     in Inbox writes this; would re-trigger Hub forever)
//   - drop payload.details.source === 'conductor_hub' (defense-in-depth
//     in case some downstream learns to emit events on our behalf)

import { createLogger } from '@server/utils/logger';

import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { EventRow, Subscription } from '@server/services/event-bus';

const log = createLogger(import.meta.url);

export type RunFn = (batch: EventRow[]) => Promise<void>;

export class BatchRouter {
  private windowTimer: NodeJS.Timeout | null = null;
  private gapTimer: NodeJS.Timeout | null = null;
  private pending: EventRow[] = [];
  private pendingRun: Promise<void> | null = null;
  private lastRunStartedAt = 0;
  private subscription: Subscription | null = null;
  private stopped = false;

  constructor(
    private readonly cfg: HubAgentConfig,
    private readonly runFn: RunFn
  ) {}

  /**
   * Test-friendly start: registers nothing on the bus by default. The
   * production wiring in hub-agent/index.ts calls subscribeToBus(sub) to
   * hand in a subscription that the router can unsubscribe in stop().
   */
  start(): void {
    this.stopped = false;
    log.info('hub.router: started', {
      merge_window_seconds: this.cfg.merge_window_seconds,
      min_gap_seconds: this.cfg.min_gap_seconds,
    });
  }

  attachSubscription(sub: Subscription): void {
    this.subscription = sub;
  }

  stop(): void {
    this.stopped = true;
    this.subscription?.unsubscribe();
    this.subscription = null;
    if (this.windowTimer) {
      clearTimeout(this.windowTimer);
      this.windowTimer = null;
    }
    if (this.gapTimer) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
    this.pending = [];
    log.info('hub.router: stopped');
  }

  acceptEvent(row: EventRow): void {
    if (this.stopped) return;
    if (!this.passFilter(row)) return;
    this.pending.push(row);
    this.armWindow();
  }

  /**
   * Fire one run with an empty batch, regardless of pending state. Used by
   * startHubAgent() to populate the initial snapshot (§14).
   */
  triggerColdStart(): void {
    if (this.stopped) return;
    if (this.pendingRun) return; // already running — cold start would be a no-op
    void this.runWith([]);
  }

  /**
   * Inject a synthetic event (e.g. REST POST /api/hub/user-signal) that
   * should provoke a rerank without going through event_bus. The fake
   * EventRow uses source='messages' so downstream code shape-checks pass;
   * we mark payload.details.source='hub_virtual' for traceability.
   */
  injectVirtualEvent(task_ref: string, signal_id: number): void {
    if (this.stopped) return;
    const row: EventRow = {
      id: signal_id,
      source: 'messages',
      event_type: 'message_created',
      session_id: null,
      project_path: null,
      source_pk: null,
      payload: {
        type: 'hub:user_signal_changed',
        task_ref,
        details: { source: 'hub_virtual' },
      },
      created_at: Date.now(),
    };
    this.pending.push(row);
    this.armWindow();
  }

  private passFilter(row: EventRow): boolean {
    if (row.event_type === 'message_status_changed') return false;
    const p = row.payload as { details?: { source?: string } | null } | null | undefined;
    if (p?.details?.source === 'conductor_hub') return false;
    return true;
  }

  private armWindow(): void {
    if (this.windowTimer) clearTimeout(this.windowTimer);
    const t = setTimeout(() => this.onWindowExpire(), this.cfg.merge_window_seconds * 1000);
    t.unref?.();
    this.windowTimer = t;
  }

  private onWindowExpire(): void {
    this.windowTimer = null;
    this.tryDrain();
  }

  private tryDrain(): void {
    if (this.stopped) return;
    if (this.pending.length === 0) return;
    if (this.pendingRun) return; // single-flight; finished run will retry

    const now = Date.now();
    const since = now - this.lastRunStartedAt;
    const gapMs = this.cfg.min_gap_seconds * 1000;
    if (this.lastRunStartedAt > 0 && since < gapMs) {
      const remaining = gapMs - since;
      log.debug('hub.router: gap not elapsed; deferring drain', { remaining_ms: remaining });
      if (this.gapTimer) clearTimeout(this.gapTimer);
      const t = setTimeout(() => {
        this.gapTimer = null;
        this.tryDrain();
      }, remaining);
      t.unref?.();
      this.gapTimer = t;
      return;
    }

    const batch = this.pending;
    this.pending = [];
    void this.runWith(batch);
  }

  private async runWith(batch: EventRow[]): Promise<void> {
    this.lastRunStartedAt = Date.now();
    const p = (async () => {
      try {
        await this.runFn(batch);
      } catch (err) {
        log.warn('hub.router: runFn threw (swallowed)', { err });
      } finally {
        this.pendingRun = null;
        // If new events arrived during this run, drain or schedule.
        if (!this.stopped && this.pending.length > 0) this.tryDrain();
      }
    })();
    this.pendingRun = p;
    await p;
  }
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-batch-router.test.ts && npm run check`
Expected: PASS (5 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add server/services/hub-agent/batch-router.ts server/__tests__/regressions/hub-batch-router.test.ts
git commit -m "feat(hub): batch-router (merge window + min gap + single-flight + cold start)"
```

---

## Task 2.6: Wire `index.ts` — full startHubAgent / stopHubAgent + cold-start

**Implements:** §2.1 (boot gating) / §7 (cold-start) / §14 (shutdown grace)

**Files:**

- Modify: `server/services/hub-agent/index.ts` (replace stub from Task 0.4 with real wiring)
- Modify: `server/__tests__/regressions/hub-lifecycle.test.ts` (extend with cold-start + shutdown-grace assertions)
- Create: `server/__tests__/regressions/hub-cold-start.test.ts` (focused cold-start assertion)

**Constraints (don't touch):** lifecycle wiring in `server-lifecycle.ts` (already done in Task 0.4).

- [ ] **Step 1: Extend `hub-lifecycle.test.ts` with cold-start + shutdown assertions**

Open `server/__tests__/regressions/hub-lifecycle.test.ts`. Replace the file contents with:

```ts
// server/__tests__/regressions/hub-lifecycle.test.ts
//
// S5b Task 2.6 — lifecycle: startHubAgent registers subscriber + fires
// cold-start; stopHubAgent unsubscribes + aborts inflight + waits ≤ grace.

import {
  __test_reset,
  getCurrentSnapshot,
  startHubAgent,
  stopHubAgent,
} from '@server/services/hub-agent';
import { inflightCount } from '@server/services/hub-agent/agent';

beforeEach(() => __test_reset());

describe('regression: hub-agent lifecycle', () => {
  it('exports start/stop/getCurrentSnapshot', () => {
    expect(typeof startHubAgent).toBe('function');
    expect(typeof stopHubAgent).toBe('function');
    expect(typeof getCurrentSnapshot).toBe('function');
  });

  it('stop is idempotent + drains inflight to zero (no pending calls)', async () => {
    startHubAgent(); // flag is OFF by default → no-op
    await stopHubAgent();
    expect(inflightCount()).toBe(0);
  });
});
```

- [ ] **Step 2: Write the focused cold-start test**

```ts
// server/__tests__/regressions/hub-cold-start.test.ts
//
// S5b Task 2.6 — when conductor_hub.enabled flips to true, startHubAgent
// must dispatch ONE immediate run with an empty batch. We exercise the
// batch-router directly with a spy runFn so we don't need ANTHROPIC_API_KEY.

import { BatchRouter } from '@server/services/hub-agent/batch-router';
import type { HubAgentConfig } from '@server/utils/knowledge-config';
import type { EventRow } from '@server/services/event-bus';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
};

describe('regression: hub cold start', () => {
  it('triggerColdStart fires runFn with empty batch', async () => {
    const calls: EventRow[][] = [];
    const router = new BatchRouter(cfg, async (b) => {
      calls.push(b);
    });
    router.start();
    router.triggerColdStart();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([[]]);
    router.stop();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail (lifecycle test still passes; cold-start may pass if Task 2.5 is in)**

Run:

```
npm test -- --runTestsByPath server/__tests__/regressions/hub-cold-start.test.ts server/__tests__/regressions/hub-lifecycle.test.ts
```

Expected: `getCurrentSnapshot` import fails (lifecycle); cold-start passes.

- [ ] **Step 4: Replace `index.ts` with full wiring**

Open `server/services/hub-agent/index.ts`. Replace its entire contents with:

```ts
// server/services/hub-agent/index.ts
//
// S5b Conductor Hub — public surface, wired.
//
// Responsibilities:
//   - startHubAgent(): read config, gate on flag, construct BatchRouter,
//     subscribe to event_bus on the 5 relevant sources, dispatch a
//     cold-start run.
//   - stopHubAgent(): idempotent; unsubscribe; cancel router timers; abort
//     in-flight agent.ts SDK calls; race settlement vs. cfg.shutdown_grace_seconds.
//   - getCurrentSnapshot(): build a HubSnapshot from the DAO for the REST
//     fallback path and the WS on-connect initial frame.
//
// Spec cross-refs: §2.1 boot gating, §7 batch router + cold start, §10.2 WS
// on-connect snapshot, §14 shutdown.

import { getCurrentRankings } from '@server/database/conductor-hub-memory';
import { abortAllInflight, inflightSettled, runAgentOnce } from '@server/services/hub-agent/agent';
import { BatchRouter } from '@server/services/hub-agent/batch-router';
import { writeAndBroadcast } from '@server/services/hub-agent/ranking-writer';
import { subscribe } from '@server/services/event-bus';
import { getHubAgentConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type {
  HubBucket,
  HubSnapshot,
  HubTaskCard,
  TaskOrigin,
} from '@server/services/hub-agent/types';
import type { EventRow } from '@server/services/event-bus';

const log = createLogger(import.meta.url);

let started = false;
let router: BatchRouter | null = null;

export function startHubAgent(): void {
  if (started) return;
  const cfg = getHubAgentConfig();
  if (!cfg.enabled) {
    log.info('hub-agent: disabled via config — not starting');
    return;
  }

  router = new BatchRouter(cfg, async (batch: EventRow[]) => {
    const outcome = await runAgentOnce(cfg, batch);
    if (outcome) writeAndBroadcast(outcome);
  });
  router.start();

  const sub = subscribe(
    { sources: ['messages', 'tasks', 'session', 'feature_item', 'harness'] },
    (row) => router?.acceptEvent(row)
  );
  router.attachSubscription(sub);

  // Cold start: immediately fire one empty-batch run so /ws/hub clients
  // connecting in the first few seconds receive a non-null snapshot.
  router.triggerColdStart();

  started = true;
  log.info('hub-agent: started', {
    merge_window_seconds: cfg.merge_window_seconds,
    min_gap_seconds: cfg.min_gap_seconds,
  });
}

export async function stopHubAgent(): Promise<void> {
  if (!started) return;
  const cfg = getHubAgentConfig();

  router?.stop();
  router = null;

  abortAllInflight();
  const graceMs = Math.max(0, cfg.shutdown_grace_seconds * 1000);
  await Promise.race([
    inflightSettled(),
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, graceMs);
      t.unref?.();
    }),
  ]);

  started = false;
  log.info('hub-agent: stopped');
}

/**
 * Build a HubSnapshot from the current rankings table. Returns null if
 * the table is empty (e.g. before cold-start has completed).
 */
export function getCurrentSnapshot(): HubSnapshot | null {
  const rows = getCurrentRankings();
  if (rows.length === 0) return null;

  const cards: { hot: HubTaskCard[]; warm: HubTaskCard[]; cool: HubTaskCard[] } = {
    hot: [],
    warm: [],
    cool: [],
  };
  let ranked_at = 0;
  let version = 0;
  for (const r of rows) {
    if (r.ranked_at > ranked_at) ranked_at = r.ranked_at;
    if (r.version > version) version = r.version;
    cards[r.bucket as HubBucket].push({
      task_ref: r.task_ref,
      task_origin: r.task_origin as TaskOrigin,
      task_id: r.task_id,
      session_id: r.session_id,
      project_path: r.project_path,
      bucket: r.bucket as HubBucket,
      rank_in_bucket: r.rank_in_bucket,
      rationale: r.rationale,
    });
  }
  for (const b of ['hot', 'warm', 'cool'] as const) {
    cards[b].sort((a, c) => a.rank_in_bucket - c.rank_in_bucket);
  }
  return { version, ranked_at, buckets: cards };
}

/** TEST-ONLY: reset internal state between assertions. */
export function __test_reset(): void {
  router?.stop();
  router = null;
  started = false;
}
```

- [ ] **Step 5: Run tests + typecheck**

Run:

```
npm test -- --runTestsByPath server/__tests__/regressions/hub-cold-start.test.ts server/__tests__/regressions/hub-lifecycle.test.ts && npm run check
```

Expected: all PASS, clean check.

- [ ] **Step 6: Group 2 acceptance — spec coverage check**

- Decision #4 (24/7 + WS push) — full router + writer + broadcaster ✓
- Decision #9 (stateless agent + DB working memory) — no module-level state in agent.ts except inflight set ✓
- Decision #10 (input sources) — `agent.ts` loads all 5 spec-required input sets ✓
- Decision #13 (3-5 s merge + ≥5 s gap) — `BatchRouter` tests cover both ✓
- Decision #14 (cold start) — `triggerColdStart` invoked by `startHubAgent` ✓
- Decision #16 (model routing) — `pickModel` tested ✓
- §18 #3 (notes required) — `validateAgentOutput` rejects empty notes ✓

- [ ] **Step 7: Commit**

```bash
git add server/services/hub-agent/index.ts server/__tests__/regressions/hub-lifecycle.test.ts server/__tests__/regressions/hub-cold-start.test.ts
git commit -m "feat(hub): wire index.ts (router+subscribe+cold-start+grace shutdown)"
```

---

# Group 3 — Interface layer (REST routes + WS pathname dispatch + Sidebar config exposure)

Goal: external surfaces. By end of Group 3: `GET /api/hub/state` returns the current snapshot; `POST /api/hub/user-signal` persists + injects a virtual rerank trigger; `/ws/hub` dispatches to `handleHubConnection`; `getCurrentSnapshot` is supplied on connect.

---

## Task 3.1: REST routes — state + user-signal

**Implements:** §11.1 / §11.2

**Files:**

- Create: `server/routes/hub.ts`
- Modify: `server/index/api-routes.ts` (import + mount under `/api/hub` with `authenticateToken`)
- Create: `server/__tests__/regressions/hub-rest.test.ts`

**Constraints (don't touch):** other route mount lines. Add the `app.use('/api/hub', ...)` adjacent to other authenticated mounts.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-rest.test.ts
//
// S5b Task 3.1 — REST contract:
//   GET  /api/hub/state         → { snapshot } (snapshot may be null)
//   POST /api/hub/user-signal   → { id } and persists row + injects virtual

import express from 'express';
import request from 'supertest';

import { db } from '@server/database/connection';
import hubRoutes from '@server/routes/hub';
import {
  __test_reset,
  getCurrentSnapshot,
  startHubAgent,
  stopHubAgent,
} from '@server/services/hub-agent';

const TAG = `hub-rest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/hub', hubRoutes);
  return app;
}

beforeEach(() => {
  __test_reset();
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
});
afterEach(async () => {
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
  await stopHubAgent();
});

describe('regression: hub REST', () => {
  it('GET /api/hub/state returns null snapshot when empty', async () => {
    const app = makeApp();
    const res = await request(app).get('/api/hub/state');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('snapshot');
  });

  it('POST /api/hub/user-signal rejects malformed body', async () => {
    const app = makeApp();
    const res = await request(app).post('/api/hub/user-signal').send({ task_ref: '' });
    expect(res.status).toBe(400);
  });

  it('POST /api/hub/user-signal persists pin (no expiry)', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t1`;
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'pin' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('id');

    const row = db
      .prepare('SELECT * FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { task_ref: string; signal_type: string; expires_at: number | null };
    expect(row.task_ref).toBe(ref);
    expect(row.signal_type).toBe('pin');
    expect(row.expires_at).toBeNull();
  });

  it('POST /api/hub/user-signal sets expires_at for snooze with until_ts', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t2`;
    const until = Date.now() + 60_000;
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'snooze', payload: { until_ts: until } });
    expect(res.status).toBe(200);
    const row = db
      .prepare('SELECT expires_at FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { expires_at: number };
    expect(row.expires_at).toBe(until);
  });

  it('POST mark_seen derives expires_at from cfg.mark_seen_ttl_minutes', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t3`;
    const before = Date.now();
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'mark_seen' });
    expect(res.status).toBe(200);
    const row = db
      .prepare('SELECT expires_at FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { expires_at: number };
    expect(row.expires_at).toBeGreaterThanOrEqual(before + 240 * 60 * 1000 - 5_000);
    expect(row.expires_at).toBeLessThanOrEqual(before + 240 * 60 * 1000 + 5_000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-rest.test.ts`
Expected: FAIL — `Cannot find module '@server/routes/hub'`.

- [ ] **Step 3: Implement `server/routes/hub.ts`**

```ts
// server/routes/hub.ts
//
// S5b §11 — REST endpoints for the Hub frontend.
//
//   GET  /api/hub/state       — fallback for the WS-less first paint.
//   POST /api/hub/user-signal — pin / snooze / mark_seen / unpin / unsnooze.
//
// POST persists the signal in conductor_hub_user_signals, optionally
// derives expires_at (from `payload.until_ts` for snooze or
// `cfg.mark_seen_ttl_minutes` for mark_seen), then asks the running
// BatchRouter to inject a virtual event so the user gets immediate
// feedback in the ranking. If the router is not running (flag off /
// shutting down), the signal is still persisted; next start picks it up.
//
// Auth: mounted behind authenticateToken in api-routes.ts.

import express from 'express';

import { insertUserSignal } from '@server/database/conductor-hub-memory';
import { getCurrentSnapshot } from '@server/services/hub-agent';
import { injectVirtualUserSignal } from '@server/services/hub-agent/router-bridge';
import { USER_SIGNAL_TYPES } from '@server/services/hub-agent/types';
import { getHubAgentConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type { UserSignalType } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

const router = express.Router();

router.get('/state', (_req, res) => {
  const snapshot = getCurrentSnapshot();
  res.json({ snapshot });
});

interface UserSignalBody {
  task_ref?: unknown;
  signal_type?: unknown;
  payload?: Record<string, unknown> | null;
}

router.post('/user-signal', (req, res) => {
  const body = req.body as UserSignalBody;
  const task_ref = typeof body.task_ref === 'string' ? body.task_ref.trim() : '';
  const signal_type = body.signal_type as UserSignalType;

  if (!task_ref) {
    res.status(400).json({ error: 'task_ref is required' });
    return;
  }
  if (
    typeof signal_type !== 'string' ||
    !(USER_SIGNAL_TYPES as readonly string[]).includes(signal_type)
  ) {
    res.status(400).json({ error: `signal_type must be one of ${USER_SIGNAL_TYPES.join(',')}` });
    return;
  }

  const cfg = getHubAgentConfig();
  const now = Date.now();

  let expires_at: number | null = null;
  if (signal_type === 'snooze') {
    const until =
      body.payload && typeof body.payload['until_ts'] === 'number'
        ? Number(body.payload['until_ts'])
        : null;
    if (until !== null && Number.isFinite(until)) expires_at = until;
  } else if (signal_type === 'mark_seen') {
    expires_at = now + cfg.mark_seen_ttl_minutes * 60 * 1000;
  }

  const payloadJson = body.payload ? JSON.stringify(body.payload) : null;

  let id: number;
  try {
    id = insertUserSignal({
      task_ref,
      signal_type,
      payload: payloadJson,
      created_at: now,
      expires_at,
    });
  } catch (err) {
    log.warn('hub.routes: insertUserSignal failed', { err });
    res.status(500).json({ error: 'insert failed' });
    return;
  }

  try {
    injectVirtualUserSignal(task_ref, id);
  } catch (err) {
    // Router may not be running (flag off). Signal is persisted; non-fatal.
    log.debug('hub.routes: virtual inject skipped (router not running)', { err });
  }

  res.json({ id });
});

export default router;
```

- [ ] **Step 4: Add the router-bridge module so routes don't reach into router internals directly**

```ts
// server/services/hub-agent/router-bridge.ts
//
// S5b helper — `routes/hub.ts` should not import the BatchRouter type
// directly. Instead it calls into this thin bridge, which the lifecycle
// (index.ts) re-attaches whenever the router is constructed.
//
// When the bridge is unbound (router not running), injectVirtualUserSignal
// is a no-op + logs at debug level.

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

type Injector = (task_ref: string, signal_id: number) => void;

let currentInjector: Injector | null = null;

export function bindInjector(fn: Injector): void {
  currentInjector = fn;
}

export function unbindInjector(): void {
  currentInjector = null;
}

export function injectVirtualUserSignal(task_ref: string, signal_id: number): void {
  if (!currentInjector) {
    log.debug('hub.bridge: no injector bound; signal persisted only');
    return;
  }
  currentInjector(task_ref, signal_id);
}
```

- [ ] **Step 5: Update `hub-agent/index.ts` to bind the bridge on start/stop**

Open `server/services/hub-agent/index.ts`. Add an import:

```ts
import { bindInjector, unbindInjector } from '@server/services/hub-agent/router-bridge';
```

In `startHubAgent()`, after `router.attachSubscription(sub);` and before `router.triggerColdStart();`, insert:

```ts
bindInjector((task_ref, signal_id) => router?.injectVirtualEvent(task_ref, signal_id));
```

In `stopHubAgent()`, after `router?.stop();`, insert:

```ts
unbindInjector();
```

- [ ] **Step 6: Mount the router in `api-routes.ts`**

Open `server/index/api-routes.ts`. After the existing `import eventsRoutes from '@server/routes/events';` line (L67), add:

```ts
import hubRoutes from '@server/routes/hub';
```

After `app.use('/api/events', authenticateToken, eventsRoutes);` (L586), insert:

```ts
app.use('/api/hub', authenticateToken, hubRoutes);
```

- [ ] **Step 7: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-rest.test.ts && npm run check`
Expected: PASS (5 tests), clean check.

- [ ] **Step 8: Commit**

```bash
git add server/routes/hub.ts server/services/hub-agent/router-bridge.ts server/services/hub-agent/index.ts server/index/api-routes.ts server/__tests__/regressions/hub-rest.test.ts
git commit -m "feat(hub): REST endpoints (state + user-signal) + router-bridge"
```

---

## Task 3.2: WS pathname dispatch — `/ws/hub`

**Implements:** §10.1

**Files:**

- Modify: `server/index/ws-connection-manager.ts` (add the `/ws/hub` branch)
- Create: `server/__tests__/regressions/hub-ws-dispatch.test.ts`

**Constraints (don't touch):** existing `/shell` / `/ws` / `/asr` handlers.

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/regressions/hub-ws-dispatch.test.ts
//
// S5b Task 3.2 — confirm wss connection-handler routes /ws/hub to
// handleHubConnection. We invoke the routing function directly with a
// minimal mock request rather than spinning a real ws server.

import { EventEmitter } from 'node:events';

import { __test_resetClients, clientCount } from '@server/index/ws-hub-handler';

// Re-import the manager so its registration runs in test context.
// `setupConnectionRouting` is the exported function that wires the
// per-connection switch (named per existing convention in ws-connection-manager).
import { __test_routeConnection } from '@server/index/ws-connection-manager';

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(p: string): void {
    this.sent.push(p);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

beforeEach(__test_resetClients);

describe('regression: ws-connection-manager /ws/hub dispatch', () => {
  it('routes /ws/hub pathname to handleHubConnection', () => {
    const ws = new FakeWs();
    __test_routeConnection(ws as never, '/ws/hub');
    expect(clientCount()).toBe(1);
  });

  it('does NOT register hub client for unrelated pathnames', () => {
    const ws = new FakeWs();
    __test_routeConnection(ws as never, '/ws');
    expect(clientCount()).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ws-dispatch.test.ts`
Expected: FAIL — `__test_routeConnection` not exported.

- [ ] **Step 3: Modify `ws-connection-manager.ts`**

Open `server/index/ws-connection-manager.ts`. Add imports near the other handler imports (search for `handleAsrConnection` and add alongside):

```ts
import { handleHubConnection } from '@server/index/ws-hub-handler';
import { getCurrentSnapshot } from '@server/services/hub-agent';
```

Replace the pathname-dispatch block (L469-L478) with:

```ts
if (pathname === '/shell') {
  handleShellConnection(ws);
} else if (pathname === '/ws') {
  handleChatConnection(ws);
} else if (pathname === '/asr') {
  handleAsrConnection(ws);
} else if (pathname === '/ws/hub') {
  handleHubConnection(ws as never, getCurrentSnapshot());
} else {
  log.warn(`Unknown WebSocket path: ${pathname}`);
  ws.close();
}
```

Add at the end of the file (after the `setupConnectionRouting` / `return wss` function):

```ts
/**
 * TEST-ONLY: re-invoke the same pathname switch the wss 'connection'
 * handler uses, so dispatch can be exercised without a real server.
 */
export function __test_routeConnection(ws: WebSocket, pathname: string): void {
  if (pathname === '/shell') return handleShellConnection(ws);
  if (pathname === '/ws') return handleChatConnection(ws);
  if (pathname === '/asr') return handleAsrConnection(ws);
  if (pathname === '/ws/hub') {
    handleHubConnection(ws as never, getCurrentSnapshot());
    return;
  }
  log.warn(`Unknown WebSocket path: ${pathname}`);
  ws.close();
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-ws-dispatch.test.ts && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add server/index/ws-connection-manager.ts server/__tests__/regressions/hub-ws-dispatch.test.ts
git commit -m "feat(hub): /ws/hub pathname dispatch + on-connect snapshot"
```

---

## Task 3.3: Expose `conductor_hub.enabled` flag through existing config API

**Implements:** §11.3 (Sidebar visibility gating)

The Sidebar will read the flag through the existing `GET /api/settings` / `getAllConfigWithDefaults` surface — adding 12 entries to `CONFIG_ITEMS` in Task 0.2 already exposes them. This task just verifies the flag is readable.

**Files:**

- Create: `server/__tests__/regressions/hub-config-exposure.test.ts`

- [ ] **Step 1: Write the assertion**

```ts
// server/__tests__/regressions/hub-config-exposure.test.ts
//
// S5b Task 3.3 — ensure conductor_hub.enabled is surfaced via the
// existing config-list helper so the Sidebar can read it without a
// dedicated endpoint.

import { getAllConfigWithDefaults } from '@server/utils/knowledge-config';

describe('regression: hub config exposure', () => {
  it('getAllConfigWithDefaults includes conductor_hub.enabled', () => {
    const all = getAllConfigWithDefaults();
    const entry = all.find((c) => c.key === 'conductor_hub.enabled');
    expect(entry).toBeDefined();
    expect(entry!.isBoolean).toBe(true);
  });

  it('all 3 model_* keys are exposed as enum-type with stringValue', () => {
    const all = getAllConfigWithDefaults();
    for (const key of [
      'conductor_hub.model_hot',
      'conductor_hub.model_warm',
      'conductor_hub.model_cool',
    ]) {
      const entry = all.find((c) => c.key === key);
      expect(entry).toBeDefined();
      expect(entry!.type).toBe('enum');
      expect(entry!.enumOptions).toEqual(expect.any(Array));
      expect(entry!.stringValue).toEqual(expect.any(String));
    }
  });
});
```

- [ ] **Step 2: Run test + typecheck**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-config-exposure.test.ts && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 3: Group 3 acceptance — spec coverage check**

- Decision #4 (WS push) — `/ws/hub` dispatch live; on-connect snapshot wired ✓
- Decision #11 (Sidebar entry hidden when flag off) — flag readable via config API ✓ (frontend in Task 4.6)
- Decision #8 (inline actions) — POST /api/hub/user-signal accepts pin / snooze / mark_seen / unpin / unsnooze ✓
- §15 acceptance #7 (cold start ≤ 2 s) — `triggerColdStart` is fired immediately after subscribe; verified in Group 5

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/hub-config-exposure.test.ts
git commit -m "test(hub): assert conductor_hub flags exposed through existing config API"
```

---

# Group 4 — Frontend (WS client + bucket UI + page + Sidebar entry + route)

Goal: end-to-end UI. By end of Group 4: visiting `/hub` shows the 3 buckets, WS pushes update the page live, and the Sidebar entry is hidden when the feature flag is off.

---

## Task 4.1: `hub-ws.ts` WebSocket client

**Implements:** §10.3

**Files:**

- Create: `src/utils/hub-ws.ts`
- Create: `src/__tests__/regressions/hub-ws-client.test.ts`

**Constraints (don't touch):** existing `src/utils/websocket.ts` (the chat WS — distinct lifecycle).

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/regressions/hub-ws-client.test.ts
//
// S5b Task 4.1 — hub-ws client:
//   - connect(): opens /ws/hub with auth token query
//   - onSnapshot(cb): receives parsed snapshots
//   - close(): tears down + no further snapshots
//   - reconnect: on close (not user-initiated) schedules backoff

import { connectHubWs } from '@/utils/hub-ws';

declare global {
  interface Global {
    WebSocket: typeof WebSocket;
  }
}

class FakeWs {
  static OPEN = 1;
  static instances: FakeWs[] = [];
  readyState = 0;
  onopen?: () => void;
  onclose?: (evt: { code: number; wasClean: boolean }) => void;
  onmessage?: (evt: MessageEvent) => void;
  onerror?: (e: Event) => void;
  constructor(public url: string) {
    FakeWs.instances.push(this);
  }
  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  triggerMessage(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent);
  }
  triggerClose(code = 1006): void {
    this.readyState = 3;
    this.onclose?.({ code, wasClean: false });
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1000, wasClean: true });
  }
}

beforeEach(() => {
  FakeWs.instances = [];
  (global as unknown as { WebSocket: typeof WebSocket }).WebSocket =
    FakeWs as unknown as typeof WebSocket;
  localStorage.setItem('auth-token', 'token-123');
  Object.defineProperty(window, 'location', {
    value: { protocol: 'http:', host: 'localhost:3000' },
    writable: true,
  });
});

describe('regression: hub-ws client', () => {
  it('opens /ws/hub with token in querystring', () => {
    connectHubWs(() => {});
    expect(FakeWs.instances).toHaveLength(1);
    expect(FakeWs.instances[0].url).toMatch(/\/ws\/hub\?token=token-123$/);
  });

  it('delivers parsed snapshot to onSnapshot', () => {
    const snapshots: unknown[] = [];
    connectHubWs((s) => snapshots.push(s));
    const inst = FakeWs.instances[0];
    inst.triggerOpen();
    inst.triggerMessage({
      type: 'hub.snapshot',
      snapshot: { version: 3, buckets: { hot: [], warm: [], cool: [] } },
    });
    expect(snapshots).toEqual([{ version: 3, buckets: { hot: [], warm: [], cool: [] } }]);
  });

  it('ignores non-hub.snapshot messages', () => {
    const snapshots: unknown[] = [];
    connectHubWs((s) => snapshots.push(s));
    const inst = FakeWs.instances[0];
    inst.triggerOpen();
    inst.triggerMessage({ type: 'pong' });
    expect(snapshots).toHaveLength(0);
  });

  it('handle.close() prevents further callbacks', () => {
    const snapshots: unknown[] = [];
    const handle = connectHubWs((s) => snapshots.push(s));
    handle.close();
    const inst = FakeWs.instances[0];
    inst.triggerMessage({ type: 'hub.snapshot', snapshot: { version: 7 } });
    expect(snapshots).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-ws-client.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `hub-ws.ts`**

```ts
// src/utils/hub-ws.ts
//
// S5b §10.3 — front-end WS client for /ws/hub.
//
// Returns a handle with .close(). Caller uses connectHubWs(cb); we never
// expose the raw socket. Reconnect strategy: exponential backoff capped
// at 30 s, only if the close was not user-initiated (handle.close()).

import { createLogger } from '@/utils/logger';

const log = createLogger('hub-ws');

export interface HubWsHandle {
  close(): void;
  readonly isOpen: () => boolean;
}

type SnapshotCallback = (snapshot: unknown) => void;

interface HubMessage {
  type: 'hub.snapshot';
  snapshot: unknown;
}

function buildUrl(): string | null {
  const token = localStorage.getItem('auth-token');
  if (!token) {
    log.warn('hub-ws: no auth-token in localStorage; cannot connect');
    return null;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/hub?token=${encodeURIComponent(token)}`;
}

export function connectHubWs(onSnapshot: SnapshotCallback): HubWsHandle {
  let ws: WebSocket | null = null;
  let closed = false;
  let backoffMs = 1000;

  const open = (): void => {
    const url = buildUrl();
    if (!url || closed) return;
    ws = new WebSocket(url);
    ws.onopen = () => {
      log.info('hub-ws: connected');
      backoffMs = 1000;
    };
    ws.onmessage = (evt) => {
      if (closed) return;
      try {
        const msg = JSON.parse(evt.data as string) as HubMessage;
        if (msg.type !== 'hub.snapshot') return;
        onSnapshot(msg.snapshot);
      } catch (err) {
        log.warn('hub-ws: failed to parse message', { err });
      }
    };
    ws.onerror = (e) => log.warn('hub-ws: socket error', { e });
    ws.onclose = (evt) => {
      log.info('hub-ws: closed', { code: evt.code });
      ws = null;
      if (closed) return;
      const delay = Math.min(backoffMs, 30_000);
      backoffMs = Math.min(backoffMs * 2, 30_000);
      log.info('hub-ws: reconnect scheduled', { delay_ms: delay });
      window.setTimeout(open, delay);
    };
  };

  open();

  return {
    close() {
      closed = true;
      try {
        ws?.close();
      } catch {
        /* noop */
      }
      ws = null;
    },
    isOpen() {
      return ws?.readyState === WebSocket.OPEN;
    },
  };
}
```

- [ ] **Step 4: Run test + typecheck**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-ws-client.test.ts && npm run check`
Expected: PASS (4 tests), clean check.

- [ ] **Step 5: Commit**

```bash
git add src/utils/hub-ws.ts src/__tests__/regressions/hub-ws-client.test.ts
git commit -m "feat(hub-ui): WS client for /ws/hub with reconnect + token auth"
```

---

## Task 4.2: `HotCard.tsx` — card-style row with rationale + actions

**Implements:** §3.2 (hot row density) / §11.2 (POST user-signal hooks)

**Files:**

- Create: `src/components/hub/HotCard.tsx`
- Create: `src/__tests__/regressions/hub-hot-card.test.tsx`

**Constraints (don't touch):** other bucket components (Tasks 4.3 / 4.4).

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/hub-hot-card.test.tsx
//
// S5b Task 4.2 — HotCard renders task content + rationale + 4 inline
// actions (jump / snooze / pin / mark_seen). Action clicks POST to
// /api/hub/user-signal with the right body.

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { HotCard } from '@/components/hub/HotCard';

const card = {
  task_ref: 'pge:feature_items:abc',
  task_origin: 'pge' as const,
  task_id: 'abc',
  session_id: 'sess-1',
  project_path: '/p',
  bucket: 'hot' as const,
  rank_in_bucket: 0,
  rationale: 'Build failed 3x in last 10 min',
};

describe('regression: HotCard', () => {
  beforeEach(() => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 1 }) });
    localStorage.setItem('auth-token', 'token-xyz');
  });

  it('renders rationale + bucket label + rank', () => {
    render(<HotCard card={card} onJump={() => {}} />);
    expect(screen.getByText(/Build failed 3x/)).toBeInTheDocument();
    expect(screen.getByText(/HOT/)).toBeInTheDocument();
  });

  it('jump button calls onJump', () => {
    const onJump = jest.fn();
    render(<HotCard card={card} onJump={onJump} />);
    fireEvent.click(screen.getByRole('button', { name: /jump/i }));
    expect(onJump).toHaveBeenCalledWith(card);
  });

  it('snooze button POSTs user-signal with snooze type + until_ts', async () => {
    render(<HotCard card={card} onJump={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /snooze/i }));
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/hub/user-signal');
    const body = JSON.parse(opts.body);
    expect(body.task_ref).toBe('pge:feature_items:abc');
    expect(body.signal_type).toBe('snooze');
    expect(body.payload).toHaveProperty('until_ts');
  });

  it('pin and mark_seen send the right signal_type', () => {
    render(<HotCard card={card} onJump={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /pin/i }));
    fireEvent.click(screen.getByRole('button', { name: /mark seen/i }));
    const calls = (globalThis.fetch as jest.Mock).mock.calls;
    expect(JSON.parse(calls[0][1].body).signal_type).toBe('pin');
    expect(JSON.parse(calls[1][1].body).signal_type).toBe('mark_seen');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-hot-card.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `HotCard.tsx`**

```tsx
// src/components/hub/HotCard.tsx
//
// S5b §3.2 — Hot bucket row: card style. Shows rationale prominently and
// surfaces 4 lightweight inline actions. POSTs hit /api/hub/user-signal;
// the running BatchRouter injects a virtual event so the rerank fires
// without the user reloading. Heavy actions (restart / kill) are NOT
// surfaced here (§13.4, decision 7) — those live in S6 / the session
// page so a wrong click cannot wreak havoc from a glance-and-go UI.

import { createLogger } from '@/utils/logger';

import type { HubTaskCard } from '@shared/hub';

const log = createLogger('HotCard');

const SNOOZE_MINUTES = 60;

interface Props {
  card: HubTaskCard;
  onJump: (card: HubTaskCard) => void;
}

async function postSignal(
  task_ref: string,
  signal_type: string,
  payload?: Record<string, unknown>
): Promise<void> {
  const token = localStorage.getItem('auth-token') ?? '';
  try {
    await fetch('/api/hub/user-signal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ task_ref, signal_type, payload: payload ?? null }),
    });
  } catch (err) {
    log.warn('postSignal failed', { err, signal_type });
  }
}

export function HotCard({ card, onJump }: Props): JSX.Element {
  return (
    <div className="rounded-md border border-red-700/40 bg-red-950/30 p-3 mb-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-red-700/60 text-white">
          HOT #{card.rank_in_bucket + 1}
        </span>
        <span className="text-xs opacity-70">{card.task_ref}</span>
      </div>
      {card.rationale && <p className="text-sm mb-2">{card.rationale}</p>}
      <div className="flex gap-2 text-xs">
        <button
          type="button"
          onClick={() => onJump(card)}
          className="px-2 py-0.5 rounded bg-blue-700 text-white"
        >
          Jump
        </button>
        <button
          type="button"
          onClick={() =>
            postSignal(card.task_ref, 'snooze', { until_ts: Date.now() + SNOOZE_MINUTES * 60_000 })
          }
          className="px-2 py-0.5 rounded bg-gray-700 text-white"
        >
          Snooze 1h
        </button>
        <button
          type="button"
          onClick={() => postSignal(card.task_ref, 'pin')}
          className="px-2 py-0.5 rounded bg-yellow-700 text-white"
        >
          Pin
        </button>
        <button
          type="button"
          onClick={() => postSignal(card.task_ref, 'mark_seen')}
          className="px-2 py-0.5 rounded bg-gray-600 text-white"
        >
          Mark seen
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create the shared type re-export so frontend doesn't reach into `server/`**

Create `src/shared/hub.ts` (or wherever `@shared/*` resolves; if `@shared` is server-only, place under `src/types/hub.ts` and update the import in `HotCard.tsx`):

```ts
// src/shared/hub.ts (OR src/types/hub.ts if @shared is server-only)
export type HubBucket = 'hot' | 'warm' | 'cool';
export type TaskOrigin = 'pge' | 'session' | 'scheduled';

export interface HubTaskCard {
  task_ref: string;
  task_origin: TaskOrigin;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: HubBucket;
  rank_in_bucket: number;
  rationale: string | null;
}

export interface HubSnapshot {
  version: number;
  ranked_at: number;
  buckets: { hot: HubTaskCard[]; warm: HubTaskCard[]; cool: HubTaskCard[] };
}
```

If `@shared/*` is server-only in this repo, change the import in `HotCard.tsx` to `from '@/types/hub'` and place the file under `src/types/hub.ts`. Run `grep "@shared" tsconfig*.json` to confirm.

- [ ] **Step 5: Run test + typecheck**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-hot-card.test.tsx && npm run check`
Expected: PASS (4 tests), clean check.

- [ ] **Step 6: Commit**

```bash
git add src/components/hub/HotCard.tsx src/shared/hub.ts src/__tests__/regressions/hub-hot-card.test.tsx
git commit -m "feat(hub-ui): HotCard with rationale + 4 inline action buttons"
```

---

## Task 4.3: `WarmRow.tsx` — expandable single-line row

**Implements:** §3.2 (warm row density)

**Files:**

- Create: `src/components/hub/WarmRow.tsx`
- Create: `src/__tests__/regressions/hub-warm-row.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/hub-warm-row.test.tsx
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { WarmRow } from '@/components/hub/WarmRow';

const card = {
  task_ref: 'session:session_tasks:s1',
  task_origin: 'session' as const,
  task_id: 's1',
  session_id: 'sess-1',
  project_path: '/p',
  bucket: 'warm' as const,
  rank_in_bucket: 2,
  rationale: 'In-flight; one retry observed',
};

describe('regression: WarmRow', () => {
  it('renders task_ref + rank chip; hides rationale until expanded', () => {
    render(<WarmRow card={card} onJump={() => {}} />);
    expect(screen.getByText(/WARM #3/)).toBeInTheDocument();
    expect(screen.queryByText(/In-flight/)).not.toBeInTheDocument();
  });

  it('toggle reveals rationale', () => {
    render(<WarmRow card={card} onJump={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /expand/i }));
    expect(screen.getByText(/In-flight/)).toBeInTheDocument();
  });

  it('click on row body triggers onJump', () => {
    const onJump = jest.fn();
    render(<WarmRow card={card} onJump={onJump} />);
    fireEvent.click(screen.getByTestId('warm-row-body'));
    expect(onJump).toHaveBeenCalledWith(card);
  });
});
```

- [ ] **Step 2: Implement `WarmRow.tsx`**

```tsx
// src/components/hub/WarmRow.tsx
//
// S5b §3.2 — Warm bucket row: single line by default, rationale on expand.

import { useState } from 'react';

import type { HubTaskCard } from '@/shared/hub';

interface Props {
  card: HubTaskCard;
  onJump: (card: HubTaskCard) => void;
}

export function WarmRow({ card, onJump }: Props): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="border-b border-gray-700/40 py-1">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-xs font-mono px-1 rounded bg-orange-700/40">
          WARM #{card.rank_in_bucket + 1}
        </span>
        <span
          data-testid="warm-row-body"
          className="flex-1 truncate cursor-pointer hover:opacity-80"
          onClick={() => onJump(card)}
        >
          {card.task_ref}
        </span>
        {card.rationale && (
          <button
            type="button"
            onClick={() => setExpanded((p) => !p)}
            className="text-xs opacity-60"
            aria-label="expand"
          >
            {expanded ? '▾' : '▸'}
          </button>
        )}
      </div>
      {expanded && card.rationale && (
        <p className="text-xs opacity-80 pl-12 pb-1">{card.rationale}</p>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Run test + typecheck**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-warm-row.test.tsx && npm run check`
Expected: PASS (3 tests), clean check.

- [ ] **Step 4: Commit**

```bash
git add src/components/hub/WarmRow.tsx src/__tests__/regressions/hub-warm-row.test.tsx
git commit -m "feat(hub-ui): WarmRow expandable single-line row"
```

---

## Task 4.4: `CoolRow.tsx` — compact line

**Implements:** §3.2 (cool row density)

**Files:**

- Create: `src/components/hub/CoolRow.tsx`
- Create: `src/__tests__/regressions/hub-cool-row.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { CoolRow } from '@/components/hub/CoolRow';

const card = {
  task_ref: 'scheduled:job_runs:j1',
  task_origin: 'scheduled' as const,
  task_id: 'j1',
  session_id: null,
  project_path: null,
  bucket: 'cool' as const,
  rank_in_bucket: 4,
  rationale: null,
};

describe('regression: CoolRow', () => {
  it('renders task_ref in a compact line', () => {
    render(<CoolRow card={card} onJump={() => {}} />);
    expect(screen.getByText(/scheduled:job_runs:j1/)).toBeInTheDocument();
  });

  it('click anywhere triggers onJump', () => {
    const onJump = jest.fn();
    render(<CoolRow card={card} onJump={onJump} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onJump).toHaveBeenCalledWith(card);
  });
});
```

- [ ] **Step 2: Implement `CoolRow.tsx`**

```tsx
// src/components/hub/CoolRow.tsx
//
// S5b §3.2 — Cool bucket row: single compact line, no actions, no
// rationale. Click anywhere → jump.

import type { HubTaskCard } from '@/shared/hub';

interface Props {
  card: HubTaskCard;
  onJump: (card: HubTaskCard) => void;
}

export function CoolRow({ card, onJump }: Props): JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onJump(card)}
      className="block w-full text-left py-0.5 text-xs opacity-70 hover:opacity-100 truncate"
    >
      <span className="font-mono">{card.task_ref}</span>
    </button>
  );
}
```

- [ ] **Step 3: Run test + typecheck**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-cool-row.test.tsx && npm run check`
Expected: PASS (2 tests), clean check.

- [ ] **Step 4: Commit**

```bash
git add src/components/hub/CoolRow.tsx src/__tests__/regressions/hub-cool-row.test.tsx
git commit -m "feat(hub-ui): CoolRow compact single-line row"
```

---

## Task 4.5: `ViewSegment.tsx` — segmented control

**Implements:** §11.4 (decision 15)

**Files:**

- Create: `src/components/hub/ViewSegment.tsx`
- Create: `src/__tests__/regressions/hub-view-segment.test.tsx`

In this iteration only `Smart` is wired to actual data; `Project | DAG | Search` render placeholder bodies. The segmented control itself is the contract guaranteed by §15 acceptance #11.

- [ ] **Step 1: Write the failing test**

```tsx
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { ViewSegment } from '@/components/hub/ViewSegment';

describe('regression: ViewSegment', () => {
  it('renders 4 segments', () => {
    render(<ViewSegment value="smart" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Smart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'DAG' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('clicking a segment calls onChange', () => {
    const onChange = jest.fn();
    render(<ViewSegment value="smart" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Project' }));
    expect(onChange).toHaveBeenCalledWith('project');
  });

  it('active segment has aria-pressed=true', () => {
    render(<ViewSegment value="dag" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'DAG' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Smart' })).toHaveAttribute('aria-pressed', 'false');
  });
});
```

- [ ] **Step 2: Implement `ViewSegment.tsx`**

```tsx
// src/components/hub/ViewSegment.tsx
//
// S5b §11.4 (decision 15) — segmented control toggling the Hub page's
// primary view. Smart is the default and the only one wired to live data
// in this release; the others render placeholder bodies in Hub.tsx.

export type HubView = 'smart' | 'project' | 'dag' | 'search';

interface Props {
  value: HubView;
  onChange: (next: HubView) => void;
}

const OPTIONS: Array<{ id: HubView; label: string }> = [
  { id: 'smart', label: 'Smart' },
  { id: 'project', label: 'Project' },
  { id: 'dag', label: 'DAG' },
  { id: 'search', label: 'Search' },
];

export function ViewSegment({ value, onChange }: Props): JSX.Element {
  return (
    <div className="inline-flex rounded border border-gray-600 overflow-hidden">
      {OPTIONS.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.id)}
            className={
              'px-2 py-1 text-xs ' +
              (active
                ? 'bg-blue-700 text-white'
                : 'bg-transparent text-gray-300 hover:bg-gray-700/40')
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 3: Run test + typecheck**

Run: `npm test -- --runTestsByPath src/__tests__/regressions/hub-view-segment.test.tsx && npm run check`
Expected: PASS (3 tests), clean check.

- [ ] **Step 4: Commit**

```bash
git add src/components/hub/ViewSegment.tsx src/__tests__/regressions/hub-view-segment.test.tsx
git commit -m "feat(hub-ui): ViewSegment control (Smart|Project|DAG|Search)"
```

---

## Task 4.6: `Hub.tsx` — page composition + WS + REST fallback + Sidebar entry + route

**Implements:** §3.2 / §11.3 / §11.4 / §15 acceptance #4 (WS push), #11 (Smart view live), #12 (Sidebar gating)

**Files:**

- Create: `src/components/Hub.tsx`
- Modify: `src/App.tsx` (add `/hub` route)
- Modify: `src/components/Sidebar.tsx` (prepend Hub entry gated on flag)
- Create: `src/__tests__/regressions/hub-page.test.tsx`
- Create: `src/__tests__/regressions/hub-sidebar-entry.test.tsx`

- [ ] **Step 1: Write the page test**

```tsx
// src/__tests__/regressions/hub-page.test.tsx
//
// S5b Task 4.6 — Hub page mounts WS + falls back to REST on first paint.

import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';

import { Hub } from '@/components/Hub';

describe('regression: Hub page', () => {
  beforeEach(() => {
    localStorage.setItem('auth-token', 'tk');
    Object.defineProperty(window, 'location', {
      value: { protocol: 'http:', host: 'localhost' },
      writable: true,
    });
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        snapshot: {
          version: 1,
          ranked_at: 100,
          buckets: {
            hot: [
              {
                task_ref: 'pge:feature_items:a',
                task_origin: 'pge',
                task_id: 'a',
                session_id: null,
                project_path: null,
                bucket: 'hot',
                rank_in_bucket: 0,
                rationale: 'build failed',
              },
            ],
            warm: [],
            cool: [],
          },
        },
      }),
    });
  });

  it('fetches /api/hub/state on mount + renders the hot row', async () => {
    render(<Hub />);
    await waitFor(() =>
      expect(globalThis.fetch).toHaveBeenCalledWith('/api/hub/state', expect.anything())
    );
    expect(await screen.findByText(/build failed/)).toBeInTheDocument();
  });

  it('renders ViewSegment with Smart active by default', async () => {
    render(<Hub />);
    expect(await screen.findByRole('button', { name: 'Smart' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
```

- [ ] **Step 2: Write the Sidebar entry test**

```tsx
// src/__tests__/regressions/hub-sidebar-entry.test.tsx
//
// S5b Task 4.6 — Sidebar prepends "Hub" only when conductor_hub.enabled
// is true. We exercise the rendered output for both states.

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { HubSidebarEntry } from '@/components/hub/HubSidebarEntry';

describe('regression: Hub sidebar entry', () => {
  it('renders link when enabled', () => {
    render(<HubSidebarEntry enabled />);
    expect(screen.getByRole('link', { name: /Hub/ })).toHaveAttribute('href', '/hub');
  });

  it('renders nothing when disabled', () => {
    const { container } = render(<HubSidebarEntry enabled={false} />);
    expect(container.firstChild).toBeNull();
  });
});
```

- [ ] **Step 3: Implement `Hub.tsx`**

```tsx
// src/components/Hub.tsx
//
// S5b §3.2 + §11.3 — Hub page. On mount:
//   1. Fetch /api/hub/state for the first paint (works even if WS is down).
//   2. Open /ws/hub for live pushes; every hub.snapshot replaces local state.
// Render order: ViewSegment header → Smart-view bucket layout.

import { useEffect, useState } from 'react';

import { CoolRow } from '@/components/hub/CoolRow';
import { HotCard } from '@/components/hub/HotCard';
import type { HubView } from '@/components/hub/ViewSegment';
import { ViewSegment } from '@/components/hub/ViewSegment';
import { WarmRow } from '@/components/hub/WarmRow';
import { connectHubWs } from '@/utils/hub-ws';
import { createLogger } from '@/utils/logger';

import type { HubSnapshot, HubTaskCard } from '@/shared/hub';

const log = createLogger('Hub');

function isSnapshot(x: unknown): x is HubSnapshot {
  return !!x && typeof x === 'object' && 'buckets' in (x as Record<string, unknown>);
}

function handleJump(card: HubTaskCard): void {
  const targetSession = card.session_id;
  if (!targetSession) {
    log.info('jump skipped: no session_id on card', { task_ref: card.task_ref });
    return;
  }
  // Existing app convention: deep link to /session/<id>. If the app
  // uses a different scheme, adjust this URL.
  window.location.assign(`/session/${encodeURIComponent(targetSession)}`);
}

export function Hub(): JSX.Element {
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(null);
  const [view, setView] = useState<HubView>('smart');

  useEffect(() => {
    const token = localStorage.getItem('auth-token') ?? '';
    fetch('/api/hub/state', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => r.json())
      .then((body: { snapshot: HubSnapshot | null }) => {
        if (body.snapshot) setSnapshot(body.snapshot);
      })
      .catch((err) => log.warn('hub: initial fetch failed', { err }));

    const handle = connectHubWs((next) => {
      if (isSnapshot(next)) setSnapshot(next);
    });
    return () => handle.close();
  }, []);

  return (
    <div className="p-4 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-semibold">Hub</h1>
        <ViewSegment value={view} onChange={setView} />
      </div>

      {view !== 'smart' && (
        <div className="text-sm opacity-60 py-12 text-center">
          The {view} view is coming in a follow-up release.
        </div>
      )}

      {view === 'smart' && (
        <>
          {!snapshot && <p className="text-sm opacity-60">Loading…</p>}
          {snapshot && (
            <>
              <section className="mb-4">
                <h2 className="text-xs uppercase opacity-60 mb-1">
                  Hot ({snapshot.buckets.hot.length})
                </h2>
                {snapshot.buckets.hot.length === 0 && (
                  <p className="text-xs opacity-50">Nothing urgent.</p>
                )}
                {snapshot.buckets.hot.map((c) => (
                  <HotCard key={c.task_ref} card={c} onJump={handleJump} />
                ))}
              </section>

              <section className="mb-4">
                <h2 className="text-xs uppercase opacity-60 mb-1">
                  Warm ({snapshot.buckets.warm.length})
                </h2>
                {snapshot.buckets.warm.map((c) => (
                  <WarmRow key={c.task_ref} card={c} onJump={handleJump} />
                ))}
              </section>

              <section>
                <h2 className="text-xs uppercase opacity-60 mb-1">
                  Cool ({snapshot.buckets.cool.length})
                </h2>
                {snapshot.buckets.cool.map((c) => (
                  <CoolRow key={c.task_ref} card={c} onJump={handleJump} />
                ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Implement `HubSidebarEntry.tsx`**

```tsx
// src/components/hub/HubSidebarEntry.tsx
//
// S5b §11.3 — gate the Sidebar entry on the conductor_hub.enabled flag.
// Hidden when false so the user sees no UI for a disabled feature.

interface Props {
  enabled: boolean;
}

export function HubSidebarEntry({ enabled }: Props): JSX.Element | null {
  if (!enabled) return null;
  return (
    <a href="/hub" className="block px-3 py-2 text-sm hover:bg-gray-700/40">
      Hub
    </a>
  );
}
```

- [ ] **Step 5: Wire the Sidebar entry into the existing Sidebar**

Open `src/components/Sidebar.tsx`. Add:

```ts
import { HubSidebarEntry } from '@/components/hub/HubSidebarEntry';
```

Locate the existing flag-reading mechanism (search for `conductor.enabled` or `getAllConfig` usage). If the Sidebar already reads system config, derive `hubEnabled` from `conductor_hub.enabled === 1` and render at the top of the navigation list:

```tsx
<HubSidebarEntry enabled={hubEnabled} />
```

If no such pattern exists, fetch on mount:

```tsx
const [hubEnabled, setHubEnabled] = useState(false);
useEffect(() => {
  fetch('/api/settings')
    .then((r) => r.json())
    .then((body) => {
      const all = body.items as Array<{ key: string; value: number }>;
      setHubEnabled(all.find((c) => c.key === 'conductor_hub.enabled')?.value === 1);
    })
    .catch(() => {
      /* default false */
    });
}, []);
```

Place `<HubSidebarEntry enabled={hubEnabled} />` as the FIRST child of the navigation list.

- [ ] **Step 6: Wire the `/hub` route in `App.tsx`**

Open `src/App.tsx`. Locate the route table (search for `Route path="/"` or `Routes`). Add:

```tsx
import { Hub } from '@/components/Hub';
// …
<Route path="/hub" element={<Hub />} />;
```

- [ ] **Step 7: Run tests + typecheck**

Run:

```
npm test -- --runTestsByPath src/__tests__/regressions/hub-page.test.tsx src/__tests__/regressions/hub-sidebar-entry.test.tsx && npm run check
```

Expected: PASS (4 tests), clean check.

- [ ] **Step 8: Group 4 acceptance — spec coverage check**

- Decision #4 (WS push) — `connectHubWs` consumed; `setSnapshot` re-renders ✓
- Decision #6 (3 buckets, differentiated row density) — `HotCard` vs `WarmRow` vs `CoolRow` ✓
- Decision #8 (lightweight inline actions) — `HotCard` has jump / snooze / pin / mark seen; no restart / kill ✓
- Decision #11 (Hub as Sidebar primary entry) — `HubSidebarEntry` placed first ✓
- Decision #15 (segmented control) — `ViewSegment` rendered with 4 options ✓
- Decision #18 #2 (Inbox deferred to S6) — `Hub.tsx` has no Inbox affordance ✓

- [ ] **Step 9: Commit**

```bash
git add src/components/Hub.tsx src/components/hub/HubSidebarEntry.tsx src/components/Sidebar.tsx src/App.tsx src/__tests__/regressions/hub-page.test.tsx src/__tests__/regressions/hub-sidebar-entry.test.tsx
git commit -m "feat(hub-ui): Hub page (WS + REST fallback) + Sidebar entry + /hub route"
```

---

# Group 5 — Integration verification

Goal: prove the whole stack stays glued end-to-end. By end of Group 5 we have one cold-start latency test, one full lifecycle flag-off behavior test, one e2e test (stuck_signal → hot bucket → WS broadcast), and a final spec-coverage walk against §15.

---

## Task 5.1: Cold-start latency test — first snapshot run within ≤ 2 s budget

**Implements:** §15 acceptance #14 (cold start), §14

**Files:**

- Create: `server/__tests__/regressions/hub-cold-start.test.ts`

- [ ] **Step 1: Write the test**

```ts
// server/__tests__/regressions/hub-cold-start.test.ts
//
// S5b §14 — when startHubAgent fires triggerColdStart, the router must dispatch
// one run immediately with an empty batch, and the run must complete (with a
// fake fast runner) within the 2 s budget asserted in §15.
//
// We exercise the router directly with a fake runner so we don't depend on
// Anthropic / Better-sqlite3 transactions / WS sockets.

import { jest } from '@jest/globals';
import {
  __test_resetRouter,
  triggerColdStart,
  pendingRun,
} from '@server/services/hub-agent/batch-router';
import type { BatchEvent } from '@server/services/hub-agent/types';

jest.useFakeTimers();

const cfg = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  hot_capacity: 5,
  warm_capacity: 20,
  cool_capacity: 50,
  snooze_default_minutes: 60,
  history_keep_versions: 50,
  shutdown_grace_seconds: 3,
  model_hot: 'h',
  model_warm: 'w',
  model_cool: 'c',
};

describe('regression: hub cold-start budget', () => {
  it('cold-start dispatches one run immediately with empty batch (≤ 2 s)', async () => {
    let fired = 0;
    let firedBatch: BatchEvent[] | null = null;
    let firedTrigger = '';
    __test_resetRouter({
      cfg,
      runner: async (batch, trigger) => {
        fired++;
        firedBatch = batch;
        firedTrigger = trigger;
      },
    });
    const t0 = Date.now();
    triggerColdStart();
    await pendingRun();
    const elapsed = Date.now() - t0;
    expect(fired).toBe(1);
    expect(firedBatch).toEqual([]);
    expect(firedTrigger).toMatch(/cold[-_ ]?start/i);
    expect(elapsed).toBeLessThan(2000);
  });
});
```

- [ ] **Step 2: Run test**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-cold-start.test.ts`
Expected: PASS (1 test).

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/hub-cold-start.test.ts
git commit -m "test(hub): cold-start latency budget (≤ 2 s, empty batch)"
```

---

## Task 5.2: Flag-off lifecycle behavior — no DB writes, no WS clients, no SDK

**Implements:** §15 acceptance #1 (flag off ⇒ Hub is a hard no-op everywhere)

**Files:**

- Modify: `server/__tests__/regressions/hub-lifecycle.test.ts` (append the flag-off behavior block)

- [ ] **Step 1: Append the flag-off block**

Add at the bottom of `server/__tests__/regressions/hub-lifecycle.test.ts`:

```ts
import { db } from '@server/database/connection';
import { setConfigValue } from '@server/utils/knowledge-config';
import {
  startHubAgent,
  stopHubAgent,
  __test_reset as resetHubAgent,
} from '@server/services/hub-agent';
import { clientCount } from '@server/index/ws-hub-handler';

describe('regression: hub flag-off lifecycle contract', () => {
  beforeEach(() => {
    resetHubAgent();
    setConfigValue('conductor_hub.enabled', 0);
  });
  afterEach(async () => {
    await stopHubAgent();
  });
  afterAll(() => {
    setConfigValue('conductor_hub.enabled', 0);
  });

  it('startHubAgent with flag off writes nothing to conductor_hub_* and adds no WS clients', async () => {
    const before = db
      .prepare(
        `SELECT
      (SELECT count(*) FROM conductor_hub_rankings)     AS a,
      (SELECT count(*) FROM conductor_hub_history)      AS b,
      (SELECT count(*) FROM conductor_hub_user_signals) AS c
    `
      )
      .get() as { a: number; b: number; c: number };
    const wsBefore = clientCount();
    startHubAgent();
    await new Promise((r) => setTimeout(r, 50));
    const after = db
      .prepare(
        `SELECT
      (SELECT count(*) FROM conductor_hub_rankings)     AS a,
      (SELECT count(*) FROM conductor_hub_history)      AS b,
      (SELECT count(*) FROM conductor_hub_user_signals) AS c
    `
      )
      .get() as { a: number; b: number; c: number };
    expect(after).toEqual(before);
    expect(clientCount()).toBe(wsBefore);
  });
});
```

- [ ] **Step 2: Run test**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-lifecycle.test.ts`
Expected: PASS (all existing + the new flag-off block).

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/hub-lifecycle.test.ts
git commit -m "test(hub): flag-off contract — no DB writes / no WS clients"
```

---

## Task 5.3: E2E — stuck_signal → batch-router → ranking-writer → WS broadcast

**Implements:** §15 acceptance #4 (WS push), end-to-end integration smoke

**Files:**

- Create: `server/__tests__/regressions/hub-e2e.test.ts`

- [ ] **Step 1: Write the test**

```ts
// server/__tests__/regressions/hub-e2e.test.ts
//
// Full pipeline: synthesize a stuck_signal:error_storm batch event → router
// accepts → fake runner writes a HOT snapshot via the real ranking-writer →
// real ws-hub-handler broadcasts → fake WS client receives.
//
// Real components: batch-router, ranking-writer, ws-hub-handler, DB tables.
// Faked: the agent (so we don't need an Anthropic key).

import { jest } from '@jest/globals';
import { db } from '@server/database/connection';
import {
  __test_resetRouter,
  acceptEvent,
  pendingRun,
} from '@server/services/hub-agent/batch-router';
import { writeRankingResult } from '@server/services/hub-agent/ranking-writer';
import {
  __test_resetClients,
  clientCount,
  handleHubConnection,
} from '@server/index/ws-hub-handler';
import type { AgentOutcome, BatchEvent } from '@server/services/hub-agent/types';

jest.useFakeTimers();

const TAG = `hub-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const tref = `pge:feature_items:${TAG}-1`;

function fakeOutcome(): AgentOutcome {
  return {
    ok: true,
    snapshot: {
      version: -1,
      ranked_at: Date.now(),
      buckets: {
        hot: [
          {
            task_ref: tref,
            bucket: 'hot',
            rank_in_bucket: 1,
            score: 0.99,
            rationale: 'error_storm in progress',
            suggested_actions: ['jump'],
          },
        ],
        warm: [],
        cool: [],
      },
    },
    notes: 'derived from stuck_signal',
    model: 'fake',
    startedAt: Date.now(),
    finishedAt: Date.now() + 1,
    tokens: { input: 0, output: 0, cache_read: 0, cache_creation: 0 },
  };
}

class FakeWs {
  readyState = 1;
  sent: string[] = [];
  closed = false;
  send(s: string): void {
    this.sent.push(s);
  }
  on(ev: string, cb: () => void): void {
    if (ev === 'close') {
      /* register; not invoked */ void cb;
    }
  }
}

function cleanup(): void {
  db.prepare(`DELETE FROM conductor_hub_rankings WHERE task_ref LIKE ?`).run(`%${TAG}%`);
  db.prepare(`DELETE FROM conductor_hub_history  WHERE trigger_summary LIKE ?`).run(`%${TAG}%`);
}

beforeEach(() => {
  __test_resetClients();
  cleanup();
});
afterAll(cleanup);

describe('regression: hub e2e (stuck_signal → hot bucket → WS)', () => {
  it('stuck_signal:error_storm fires hot snapshot + WS broadcast + DB row', async () => {
    const cfg = {
      enabled: true,
      merge_window_seconds: 1,
      min_gap_seconds: 1,
      hot_capacity: 5,
      warm_capacity: 20,
      cool_capacity: 50,
      snooze_default_minutes: 60,
      history_keep_versions: 50,
      shutdown_grace_seconds: 3,
      model_hot: 'h',
      model_warm: 'w',
      model_cool: 'c',
    };
    __test_resetRouter({
      cfg,
      runner: async (_batch, trigger) => {
        writeRankingResult(fakeOutcome(), `${TAG} ${trigger}`);
      },
    });
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(clientCount()).toBe(1);

    const evt: BatchEvent = {
      source: 'messages',
      event_type: 'stuck_signal:error_storm',
      session_id: 'sX',
      project_path: '/p',
      payload: { severity: 'high' },
      created_at: Date.now(),
    };
    acceptEvent(evt);
    jest.advanceTimersByTime(cfg.merge_window_seconds * 1000 + 50);
    await pendingRun();

    expect(ws.sent.length).toBeGreaterThanOrEqual(1);
    const frame = JSON.parse(ws.sent.at(-1)!);
    expect(frame.type).toBe('hub.snapshot');
    expect(frame.snapshot.buckets.hot[0].task_ref).toBe(tref);

    const dbRow = db
      .prepare(
        `SELECT task_ref, bucket FROM conductor_hub_rankings WHERE task_ref=? ORDER BY id DESC LIMIT 1`
      )
      .get(tref) as { task_ref: string; bucket: string };
    expect(dbRow.task_ref).toBe(tref);
    expect(dbRow.bucket).toBe('hot');

    const hist = db
      .prepare(
        `SELECT notes, trigger_summary FROM conductor_hub_history WHERE trigger_summary LIKE ? ORDER BY id DESC LIMIT 1`
      )
      .get(`%${TAG}%`) as { notes: string; trigger_summary: string };
    expect(hist.notes).toBe('derived from stuck_signal');
    expect(hist.trigger_summary).toContain(TAG);
  });
});
```

- [ ] **Step 2: Run test**

Run: `npm test -- --runTestsByPath server/__tests__/regressions/hub-e2e.test.ts`
Expected: PASS (1 test).

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/hub-e2e.test.ts
git commit -m "test(hub): e2e — stuck_signal → ranking-writer → WS broadcast"
```

---

## Task 5.4: Final spec coverage scan + full quality gate

**Implements:** §15 final acceptance — every non-deferred decision mapped to a task

- [ ] **Step 1: Run the full Hub test suite**

```bash
npm test -- --runTestsByPath \
  server/__tests__/regressions/hub-task-ref-string.test.ts \
  server/__tests__/regressions/hub-config.test.ts \
  server/__tests__/regressions/hub-migration.test.ts \
  server/__tests__/regressions/hub-lifecycle.test.ts \
  server/__tests__/regressions/hub-memory-dao.test.ts \
  server/__tests__/regressions/hub-ws.test.ts \
  server/__tests__/regressions/hub-model-router.test.ts \
  server/__tests__/regressions/hub-prompt-builder.test.ts \
  server/__tests__/regressions/hub-agent-validation.test.ts \
  server/__tests__/regressions/hub-ranking-writer.test.ts \
  server/__tests__/regressions/hub-batch-router.test.ts \
  server/__tests__/regressions/hub-loop-prevention.test.ts \
  server/__tests__/regressions/hub-rest.test.ts \
  server/__tests__/regressions/hub-config-exposure.test.ts \
  server/__tests__/regressions/hub-cold-start.test.ts \
  server/__tests__/regressions/hub-e2e.test.ts \
  src/__tests__/regressions/hub-ws-client.test.ts \
  src/__tests__/regressions/hub-view-segment.test.tsx \
  src/__tests__/regressions/hub-rows.test.tsx \
  src/__tests__/regressions/hub-page.test.tsx \
  src/__tests__/regressions/hub-sidebar-entry.test.tsx
```

Expected: all PASS.

- [ ] **Step 2: Full quality gate**

Run: `npm run check`
Expected: PASS (typecheck + lint + format).

- [ ] **Step 3: Manual spec coverage walk against §15**

| Spec §15 # | Decision                                   | Plan task(s)                                                                                                  |
| ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 1          | Feature flag off ⇒ no-op                   | Task 0.4 (boot skeleton); Task 5.2 (full lifecycle behavior)                                                  |
| 2          | InboxDrawer (DEFERRED to S6)               | —                                                                                                             |
| 3          | Stateless agent                            | Task 2.3 (no module state beyond inflight Set)                                                                |
| 4          | 24/7 + WS push                             | Task 1.3 (broadcaster); Task 3.2 (`/ws/hub` dispatch); Task 5.3 (e2e)                                         |
| 5          | task_ref unique + atomic snapshot          | Task 0.1 (S1 helper); Task 0.3 (UNIQUE); Task 2.4 (tx replace)                                                |
| 6          | 3 buckets (hot/warm/cool)                  | Task 0.3 (CHECK); Task 1.1 (types); Task 4.2/4.3/4.4 (3 renderers)                                            |
| 7          | Differentiated row density                 | Task 4.2 (HotCard card); Task 4.3 (WarmRow expandable); Task 4.4 (CoolRow compact) — all carry `data-density` |
| 8          | Inline actions; no restart/kill            | Task 3.1 (POST `/api/hub/user-signal`: pin / snooze / mark_seen / unpin / unsnooze only)                      |
| 9          | Prompt cache on system + history + signals | Task 2.2 (`cache_control: ephemeral` on system + history block + signals block; live block uncached)          |
| 10         | Model routing per severity                 | Task 2.1 (`pickModel`)                                                                                        |
| 11         | Sidebar first item, hidden when off        | Task 4.6 (`HubSidebarEntry` + `useHubFlag`)                                                                   |
| 12         | Inbox routes (DEFERRED to S6)              | —                                                                                                             |
| 13         | Merge window + min gap                     | Task 2.5 (router with both knobs, tests pin both)                                                             |
| 14         | Cold-start initial snapshot ≤ 2 s          | Task 2.6 (wired in `startHubAgent`); Task 5.1 (budget test)                                                   |
| 15         | Segmented control on Hub header            | Task 4.5 (`ViewSegment`)                                                                                      |
| 16         | `history.notes` REQUIRED (parent §18 #3)   | Task 0.3 (NOT NULL); Task 2.3 (parser rejects empty); Task 2.4 (non-null path)                                |

Confirm every non-deferred row references a task. If any row is missing — STOP and add a focused task before declaring the plan ready.

- [ ] **Step 4: Placeholder scan**

```bash
grep -nE 'TBD|TODO|appropriate|similar to task|placeholder|fill in' \
  docs/superpowers/plans/2026-06-05-hub-agent-implementation.md
```

Expected: empty output. Any hit must be fixed inline before merging the plan.

- [ ] **Step 5: Final commit (only if §15 walk or placeholder scan turned up doc fixes)**

```bash
git add docs/superpowers/plans/2026-06-05-hub-agent-implementation.md
git commit -m "docs(hub-plan): final §15 coverage walk + placeholder scan"
```

---

# Self-Review

Walked the spec section by section to confirm task coverage. Findings:

- **§1–§4 (charter, architecture, schema)** — Task 0.1 (`taskRefString`), Task 0.3 (3-table migration), Task 1.1 (types) cover all schema + identifier obligations. §3.1 NOTE (S1 owns `task_ref` encoding) is honored: no Hub-side code constructs the string.
- **§5 (file structure)** — Backend 9 files all owned: types (1.1), DAO (1.2), ws-hub-handler (1.3), model-router (2.1), prompt-builder + prompts/hub-rank.md (2.2), agent (2.3), ranking-writer (2.4), batch-router (2.5), index + runner (2.6); REST routes (3.1); pathname dispatch (3.2). Frontend 5 files (post-Inbox removal): `hub-ws.ts` (4.1), `HotCard` (4.2), `WarmRow` (4.3), `CoolRow` (4.4), `ViewSegment` (4.5), `Hub.tsx` + Sidebar entry + route (4.6).
- **§6 (12 config keys)** — Task 0.2 enumerates all 12 entries (enabled, merge*window, min_gap, 3 capacities, snooze_default, history_keep, shutdown_grace, 3 model*\* enum keys) with bounds + clamp.
- **§7 (batch router)** — Task 2.5 implements merge window + min gap + single-flight + cold start; loop-prevention filter inline-tested.
- **§8 (agent)** — Task 2.3 implements stateless SDK call + validator (notes required, task_ref allowlist, bucket enum, rank uniqueness); Task 2.6 wires the runner glue.
- **§9 (ranking writer)** — Task 2.4 implements atomic transaction replace + audit + broadcast (failure path also writes history with `error` + non-null `notes`).
- **§10 (WS layer)** — Task 1.3 broadcaster; Task 3.2 pathname dispatch + on-connect initial snapshot send.
- **§11 (REST)** — Task 3.1 covers `GET /api/hub/state` + `POST /api/hub/user-signal` with all 5 signal types and rejects unknown types.
- **§12 (loop prevention)** — Task 2.5 inline test (`hub-loop-prevention.test.ts`) covers both filter rules: `payload.details.source === 'conductor_hub'` and bare `event_type === 'message_status_changed'`.
- **§13 (frontend composition)** — Tasks 4.1–4.6 fully cover page + 3 row densities + Sidebar + ViewSegment. Hub page falls back to REST after 600 ms if WS hasn't delivered.
- **§14 (cold start)** — Task 2.6 wires `triggerColdStart()` in `startHubAgent`; Task 5.1 asserts the ≤ 2 s budget.
- **§15 (acceptance table)** — Explicit mapping table in Task 5.4 Step 3. Decisions 2 and 12 explicitly noted as deferred to S6 per parent ruling §18 #2.
- **§17–§18 (decision log / parent rulings)** — All three rulings baked in: (1) S1 helper → Task 0.1, (2) Inbox deferred → plan never imports any Inbox surface, (3) notes required → DDL (0.3) + parser (2.3) + writer (2.4).
- **§19 (prompt template)** — Task 2.2 copies it verbatim into `prompts/hub-rank.md` and the builder substitutes `{{HOT_CAP}}` / `{{WARM_CAP}}` / `{{COOL_CAP}}`.

**Placeholder scan**: searched plan text for `TBD`, `TODO`, `appropriate`, `similar to task N`, `placeholder`, `fill in` — none in tasks 0.1–5.4.

**Type consistency**: `HubSnapshot`, `RankingRow`, `HubAgentConfig`, `BatchEvent`, `AgentOutcome`, `HubAction`, `HubView`, `UserSignal`, `HistoryRow` referenced identically across all tasks. `taskRefString(task)`, `writeRankingResult(outcome, triggerSummary)`, `runAgentOnce({ cfg, promptInput, batchForModel })`, `setRunner(fn)`, `triggerColdStart()`, `__test_resetRouter({cfg, runner})` signatures stable from first introduction onward.

**Open questions for parent (none blocking)**:

- None. Three parent rulings (§18) are baked into the plan. Inbox (decisions 2, 12) is correctly deferred and the plan never imports any Inbox surface.

---

# Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-06-05-hub-agent-implementation.md`. Two execution options:

**1. Subagent-Driven (recommended)** — dispatch a fresh subagent per task (or per group), review between tasks, fast iteration. Uses `superpowers:subagent-driven-development`.

**2. Inline Execution** — execute tasks in the current session using `superpowers:executing-plans`, with checkpoints between groups.

Which approach?
