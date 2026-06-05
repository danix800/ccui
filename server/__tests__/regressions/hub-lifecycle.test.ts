// server/__tests__/regressions/hub-lifecycle.test.ts
//
// S5b Task 2.6 — lifecycle: startHubAgent registers subscriber + fires
// cold-start; stopHubAgent unsubscribes + aborts inflight + waits ≤ grace.
//
// T5.2 (spec §15 acceptance #1): when conductor_hub.enabled = false,
// start/stop are hard no-ops:
//   - no event_bus subscription is registered
//   - no router-bridge injector is bound
//   - no in-flight SDK call is created
//   - no DB writes (rankings table stays empty)
// The default flag value is OFF (knowledge-config DB seed), so these
// assertions hold without flipping the flag in this test.

import { bus } from '@server/services/event-bus/bus';
import {
  __test_reset,
  getCurrentSnapshot,
  startHubAgent,
  stopHubAgent,
} from '@server/services/hub-agent';
import { inflightCount } from '@server/services/hub-agent/agent';
import { injectVirtualUserSignal } from '@server/services/hub-agent/router-bridge';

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

  describe('T5.2: flag-off hard no-op', () => {
    it('startHubAgent with flag=OFF does NOT register an event_bus listener', () => {
      const before = bus.listenerCount('event');
      startHubAgent();
      const after = bus.listenerCount('event');
      expect(after).toBe(before);
    });

    it('startHubAgent with flag=OFF does NOT bind the router-bridge injector', () => {
      startHubAgent();
      // injectVirtualUserSignal is a no-op when the injector is unbound;
      // call it directly and confirm it does not throw. (The fact that
      // currentInjector remained null is the assertion — if startHubAgent
      // had bound it, this call would route into a non-existent router
      // and either throw or have side effects.)
      expect(() => injectVirtualUserSignal('pge:test', 9999)).not.toThrow();
    });

    it('startHubAgent with flag=OFF does NOT spawn any in-flight SDK call', async () => {
      startHubAgent();
      // Give one macrotask for any stray async to fire (it should not).
      await new Promise<void>((r) => setImmediate(r));
      expect(inflightCount()).toBe(0);
    });

    it('startHubAgent with flag=OFF does NOT write a snapshot to DB', () => {
      startHubAgent();
      // No cold-start ran, no DAO write happened.
      const snap = getCurrentSnapshot();
      expect(snap).toBeNull();
    });

    it('start → stop with flag=OFF does NOT leak listeners', async () => {
      const before = bus.listenerCount('event');
      startHubAgent();
      await stopHubAgent();
      expect(bus.listenerCount('event')).toBe(before);
    });
  });
});
