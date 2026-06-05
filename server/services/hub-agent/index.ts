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
