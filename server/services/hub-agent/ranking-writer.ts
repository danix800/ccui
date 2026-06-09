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
import type { RankingRow } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

export function writeAndBroadcast(outcome: AgentOutcome): number | null {
  try {
    // Dedup ranking rows by task_ref before writing: the rankings table has
    // UNIQUE(version, task_ref), and an upstream bug (or model output that
    // repeats the same task) would otherwise blow up the whole transaction.
    // Last write wins — by the time we're here the agent has already made
    // its final ordering decision, and the later row reflects it.
    const dedup = new Map<string, RankingRow>();
    for (const r of outcome.rankingRows) dedup.set(r.task_ref, r);
    const finalRows = [...dedup.values()];
    if (finalRows.length !== outcome.rankingRows.length) {
      log.warn('hub.writer: duplicate task_ref in rankings input; deduped', {
        original: outcome.rankingRows.length,
        deduped: finalRows.length,
      });
    }

    const version = writeRankingsTx(finalRows, outcome.audit);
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
