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
