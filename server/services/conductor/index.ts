// server/services/conductor/index.ts
//
// S5 Conductor — passive triage subscriber.
//
// Subscribes to the S3 event bus (`source: 'messages'`), runs the §12 payload
// predicate to drop everything that isn't a fresh `stuck_signal:*` row, then
// pipes the surviving signals through the per-session debouncer (G2 §6) →
// dedup (G2 §7) → context builder (G3 §8) → spawner (G3 §9) → writer (G1 §10).
//
// References:
//   §2  Event-driven flow
//   §3  Module layout (this file is the seam)
//   §12 Loop prevention (payload predicate, defense-in-depth source check)
//   §13 Concurrency (no locks; per-session debounce is the serializer)
//   §14 Lifecycle (start/stop; shutdown grace via Promise.race)
//
// PUBLIC SURFACE:
//   startConductor()        — idempotent; reads config; registers subscriber
//   stopConductor()         — idempotent; unsubscribes; cancels timers; aborts
//                             in-flight SDK calls; waits up to grace window
//   handleBusRow(row)       — exported so tests can drive the filter directly
//                             without spinning the bus
//   __test_debouncerSize()  — TEST-ONLY; how many pending session buckets exist

import { getConductorConfig } from '@server/services/conductor/config';
import { buildContext } from '@server/services/conductor/context';
import { Debouncer } from '@server/services/conductor/debouncer';
import { batchHash, findPriorTriageHash } from '@server/services/conductor/dedup';
import { hydrateSignal } from '@server/services/conductor/hydrate';
import {
  abortAllInflight,
  inflightSettled,
  spawnTriageSession,
} from '@server/services/conductor/spawner';
import { writeTriage } from '@server/services/conductor/writer';
import { subscribe } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';

import type { BatchedSignal, HydratedSignal } from '@server/services/conductor/types';
import type { EventRow, Subscription } from '@server/services/event-bus';

const log = createLogger(import.meta.url);

let started = false;
let subscription: Subscription | null = null;
let debouncer: Debouncer | null = null;

/**
 * §12 payload predicate. Returns the hydratable BatchedSignal or null. This
 * is the ONLY place we examine a raw bus row before letting it touch any
 * batching/spawning state.
 */
function filterBusRow(row: EventRow): BatchedSignal | null {
  // Defense-in-depth: subscribe() already filters by source, but a future
  // wiring change must not silently turn this into an "all sources" handler.
  if (row.source !== 'messages') return null;
  if (row.event_type !== 'message_created') return null;

  const payload = row.payload as
    | {
        type?: unknown;
        priority?: unknown;
        summary?: unknown;
        details?: { source?: unknown } | null;
      }
    | null
    | undefined;
  if (!payload || typeof payload.type !== 'string') return null;

  // §12 — only S4 `stuck_signal:*` rows are eligible. Everything else
  // (including our own `triage:*` writes echoed back through the messages
  // bus) is dropped here.
  if (!payload.type.startsWith('stuck_signal:')) return null;

  // Belt-and-braces: even if a future migration tags rows with details.source,
  // never accept anything authored by conductor itself. The bus payload from
  // master-messages.createMessage does not currently include details, so this
  // is a forward-compat guard.
  if (payload.details && payload.details.source === 'conductor') return null;

  const sourcePk = row.source_pk;
  if (!sourcePk) return null;
  const source_signal_id = Number(sourcePk);
  if (!Number.isFinite(source_signal_id)) return null;

  return {
    source_signal_id,
    session_id: row.session_id ?? '',
    project_path: row.project_path ?? '',
    payload_type: payload.type,
    priority: typeof payload.priority === 'string' ? payload.priority : 'normal',
    summary: typeof payload.summary === 'string' ? payload.summary : '',
    received_at: Date.now(),
  };
}

/**
 * Drain callback wired into the per-session Debouncer. Runs after a quiet
 * window of `cfg.debounce_seconds` for a given session. Hydrates each
 * BatchedSignal, dedups against any recent triage row covering the latest
 * source_signal_id, builds context, spawns the LLM, writes the triage row.
 *
 * Swallows all errors — debouncer.drain catches anyway, but explicit
 * try/catch here keeps the per-step failure surface scoped to "log + skip".
 */
async function processBatch(batch: BatchedSignal[]): Promise<void> {
  if (batch.length === 0) return;
  const cfg = getConductorConfig();

  const hydrated: HydratedSignal[] = [];
  for (const sig of batch) {
    const h = hydrateSignal(sig);
    if (h) hydrated.push(h);
  }
  if (hydrated.length === 0) {
    log.info('conductor: drained batch had no hydratable signals (all rows vanished)', {
      original_size: batch.length,
    });
    return;
  }

  const sortedByIdAsc = [...hydrated].sort((a, b) => a.source_signal_id - b.source_signal_id);
  const latest = sortedByIdAsc[sortedByIdAsc.length - 1];
  const hash = batchHash(hydrated);

  const prior = findPriorTriageHash(latest.source_signal_id, cfg.dedup_window_seconds);
  if (prior !== null && prior === hash) {
    log.info('conductor: dedup hit — skipping triage for unchanged batch', {
      source_signal_id: latest.source_signal_id,
      session_id: latest.session_id,
    });
    return;
  }

  let ctx;
  try {
    ctx = await buildContext(hydrated, cfg);
  } catch (err) {
    log.warn('conductor: buildContext threw — skipping batch', {
      err,
      session_id: latest.session_id,
    });
    return;
  }

  const payload = await spawnTriageSession(ctx, cfg);
  if (!payload) {
    log.info('conductor: spawn returned null payload — skipping write', {
      session_id: latest.session_id,
      source_signal_id: latest.source_signal_id,
    });
    return;
  }

  const triageId = writeTriage(payload, hash, hydrated);
  if (triageId === null) {
    log.warn('conductor: writeTriage failed (returned null)', {
      session_id: latest.session_id,
      source_signal_id: latest.source_signal_id,
    });
    return;
  }

  log.info('conductor: triage row written', {
    triage_id: triageId,
    recommended_action: payload.recommended_action,
    severity: payload.severity,
    target_session_id: payload.target_session_id,
    batch_size: hydrated.length,
  });
}

/**
 * Bus-row entry point. Exported so the loop-prevention test can drive the
 * filter without going through the real event bus.
 *
 * NEVER throws — the bus contract (S3 §7.3) is that subscriber callbacks
 * must not poison the emit path.
 */
export function handleBusRow(row: EventRow): void {
  if (!started || !debouncer) return;
  try {
    const signal = filterBusRow(row);
    if (!signal) return;
    debouncer.enqueue(signal);
  } catch (err) {
    log.warn('conductor.handleBusRow: unexpected error (swallowed)', { err, row_id: row.id });
  }
}

/**
 * Idempotent start. Reads config, instantiates the debouncer, and registers
 * the bus subscriber on `source: ['messages']` (further filtering happens
 * inside filterBusRow).
 *
 * Returns nothing — internal module state holds the subscription and
 * debouncer references. server-lifecycle (G5) calls this once at boot.
 */
export function startConductor(): void {
  if (started) return;
  const cfg = getConductorConfig();
  if (!cfg.enabled) {
    log.info('conductor: disabled via config — not registering subscriber');
    return;
  }

  debouncer = new Debouncer(cfg.debounce_seconds, processBatch);
  subscription = subscribe({ sources: ['messages'] }, handleBusRow);
  started = true;
  log.info('conductor: started', {
    debounce_seconds: cfg.debounce_seconds,
    dedup_window_seconds: cfg.dedup_window_seconds,
  });
}

/**
 * Idempotent stop. Unsubscribes, cancels pending debounce timers, aborts
 * every in-flight `anthropic.messages.create` AbortController, then waits
 * up to `cfg.shutdown_grace_seconds` for those to settle (Promise.race —
 * NEVER bare `await inflightSettled()`, which has no timeout and would
 * hang shutdown if the SDK swallows the abort signal). §14 PATCH.
 */
export async function stopConductor(): Promise<void> {
  if (!started) return;
  const cfg = getConductorConfig();

  subscription?.unsubscribe();
  subscription = null;
  debouncer?.cancelAll();
  debouncer = null;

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
  log.info('conductor: stopped');
}

/** TEST-ONLY. Number of session buckets currently pending in the debouncer. */
export function __test_debouncerSize(): number {
  return debouncer?.size() ?? 0;
}
