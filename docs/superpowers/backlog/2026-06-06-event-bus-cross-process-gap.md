---
type: backlog
status: open
discovered_during: trial-test-plan execution (M2 G1b dispatch, 2026-06-06)
priority: deferred-post-trial
---

# Event-Bus Cross-Process Gap

## Current state

`server/services/event-bus/bus.ts` is a per-Node-process `EventEmitter` singleton (one bus instance per process; the comment in the file states this explicitly). `server/services/event-bus/subscribe.ts:104-160` registers listeners on this in-memory bus; backfill + DB polling are only enabled when `since !== undefined`.

All production detectors register without `since`:

- `server/services/stuck-signals/index.ts:56` — `subscribe({sources: [...]}, cb)`
- `server/services/conductor/index.ts:208` — same shape

So they receive only events emitted on _their own_ process's bus instance. Cross-process writers (subprocesses, worker pools, sibling Node processes pointed at the same SQLite file) hit the `events` table but never the in-server listeners.

## Implications

1. **No multi-process worker fan-out**: events emitted by worker process A are invisible to detectors running in worker process B, even though both share the SQLite `events` table. This caps horizontal scale-out: every process must own its own complete subscriber set, or events go undelivered.
2. **No cross-process fixture driving**: trial fixtures that spawn `npx tsx -e 'emitEvent(...)'` write rows to `events` but deliver only to the subprocess's local bus instance — never reaches dev-server detectors. Surfaced during M2 G1b dispatch on 2026-06-06; mitigated by adding a NODE_ENV-gated `POST /api/_debug/events:emit` admin route (M2 FL `fl-trial-debug-emit`) so trial fixtures can request the dev-server process itself to emit.

## Open decision points

1. Is multi-process worker fan-out a target architecture? Today's single-process design caps per-node throughput; if not, this is a documentation issue, not a code issue.
2. If yes: pick a transport — Redis pub/sub vs Postgres `LISTEN/NOTIFY` vs polling-with-cursor on the `events` table. Each has different latency, ordering, and operational profile.
3. If no: explicitly document "single Node process per `auth.db`" as an architectural assumption in `server/services/event-bus/README.md` (does not exist yet) AND add a boot-time guard that refuses to start a second server instance pointing at the same DB file.

## Activation condition

Independent brainstorm session **after trial delivery** (post-G3 merge). Not blocking trial validation — the admin emit route is sufficient for fixture-driven E2E within the trial scope.

## Related drift findings rolled into this backlog

During the same M2 G1b investigation, an orthogonal **log-symbol drift** was also surfaced and rolled in here for tracking continuity:

- Spec/plan asserted `grep -c 'taskExtractor.short_circuit' = 1` and `grep -c 'taskExtractor' = 0` for vc-08 and vc-07 respectively.
- Production code at `server/jobs/task-extraction.ts:461` emits `runTaskExtractionTick.throttled` at `debug` level — neither the symbol nor the log level matches the spec assertion.
- **Resolution**: log-grep sub-assertions dropped from spec/plan; SQL count assertions already prove the same behavior. See spec §5.2 and plan §5.2 for the post-patch wording.
- **Open question (parked)**: Should the trial test plan ever assert against log lines, or should it always assert against structured state (DB/HTTP/return values)? Worth revisiting alongside the bus-gap decision because both relate to "what is the trustworthy observation surface for tests".

## Related artifacts

- `6fdba5c0` — vc-08 stub patch (orthogonal: internal stub semantics, not cross-process)
- M2 FL `fl-trial-debug-emit` (TBD) — admin emit route + fixture rewrite
- Trial test plan: `docs/superpowers/specs/2026-06-06-conductor-trial-test-plan.md` §5.4-5.5 (vc-12..19, vc-35)
