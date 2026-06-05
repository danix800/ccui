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
import { subscribe } from '@server/services/event-bus';
import { abortAllInflight, inflightSettled, runAgentOnce } from '@server/services/hub-agent/agent';
import { BatchRouter } from '@server/services/hub-agent/batch-router';
import { writeAndBroadcast } from '@server/services/hub-agent/ranking-writer';
import { bindInjector, unbindInjector } from '@server/services/hub-agent/router-bridge';
import { getHubAgentConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type { EventRow } from '@server/services/event-bus';
import type {
  HubBucket,
  HubSnapshot,
  HubTaskCard,
  TaskOrigin,
} from '@server/services/hub-agent/types';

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

  // Wire router-bridge so /api/hub/user-signal can inject virtual events.
  bindInjector((task_ref, signal_id) => router?.injectVirtualEvent(task_ref, signal_id));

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
  // HK-5: unbind the injector BEFORE clearing router. Symmetric with the
  // start() ordering (bindInjector after router is created) and prevents
  // a stray virtual event from racing against a half-torn-down router.
  unbindInjector();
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
  unbindInjector();
  router = null;
  started = false;
}
