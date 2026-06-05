// server/__tests__/regressions/conductor-boot.test.ts
//
// S5 Conductor Task 3.2 — verify the lifecycle wiring:
//   - startConductor with conductor.enabled=false is a no-op (no subscription)
//   - startConductor + stopConductor with conductor.enabled=true wires and
//     unwires cleanly (subscription/debouncer attached then released)
//   - stopConductor is idempotent (second call is a safe no-op)
//
// Mirrors stuck-signals-boot.test.ts patterns (TAG isolation + subscription
// count checks via bus.listenerCount('event')).

import { knowledgeDb } from '@server/database/knowledge';
import { __test_debouncerSize, startConductor, stopConductor } from '@server/services/conductor';
import { bus } from '@server/services/event-bus';

const TAG = `conductor-boot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const CONFIG_KEYS = [
  'conductor.enabled',
  'conductor.debounce_seconds',
  'conductor.dedup_window_seconds',
  'conductor.model_high',
  'conductor.model_normal',
  'conductor.max_context_events',
  'conductor.max_context_chat_messages',
  'conductor.shutdown_grace_seconds',
];

function cleanupConfig(): void {
  knowledgeDb.deleteConfigKeys(CONFIG_KEYS);
}

function enableConductor(): void {
  knowledgeDb.setConfig('conductor.enabled', 1, 'human');
}

function disableConductor(): void {
  knowledgeDb.setConfig('conductor.enabled', 0, 'human');
}

describe(`regression: conductor boot wiring [${TAG}]`, () => {
  beforeEach(() => {
    cleanupConfig();
  });
  afterEach(async () => {
    await stopConductor();
    cleanupConfig();
  });

  it('startConductor is a no-op when conductor.enabled=false', () => {
    disableConductor();
    const before = bus.listenerCount('event');
    startConductor();
    const after = bus.listenerCount('event');
    // No new bus listener was registered.
    expect(after).toBe(before);
    // Debouncer was never instantiated.
    expect(__test_debouncerSize()).toBe(0);
  });

  it('startConductor + stopConductor wires cleanly when enabled', async () => {
    enableConductor();
    const before = bus.listenerCount('event');
    startConductor();
    const afterStart = bus.listenerCount('event');
    expect(afterStart).toBe(before + 1);

    await stopConductor();
    const afterStop = bus.listenerCount('event');
    expect(afterStop).toBe(before);
    expect(__test_debouncerSize()).toBe(0);
  });

  it('stopConductor is idempotent (second call is safe no-op)', async () => {
    enableConductor();
    startConductor();
    await stopConductor();
    // Second call must not throw and must not affect listener count.
    const before = bus.listenerCount('event');
    await expect(stopConductor()).resolves.not.toThrow();
    expect(bus.listenerCount('event')).toBe(before);
  });
});
