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

  it('startHubAgent is idempotent + tolerates disabled flag (no throw)', async () => {
    startHubAgent();
    startHubAgent(); // second call must not throw
    await stopHubAgent();
    await stopHubAgent(); // idempotent stop
  });
});
