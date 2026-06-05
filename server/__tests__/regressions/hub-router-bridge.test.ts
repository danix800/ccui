// server/__tests__/regressions/hub-router-bridge.test.ts
//
// S5b Task 3.1 — router-bridge: keep routes/hub.ts decoupled from BatchRouter.

import {
  bindInjector,
  injectVirtualUserSignal,
  unbindInjector,
} from '@server/services/hub-agent/router-bridge';

describe('regression: hub router-bridge', () => {
  afterEach(() => unbindInjector());

  it('injectVirtualUserSignal is a silent no-op when no injector is bound', () => {
    expect(() => injectVirtualUserSignal('ref', 1)).not.toThrow();
  });

  it('routes calls to the bound injector', () => {
    const calls: Array<[string, number]> = [];
    bindInjector((ref, id) => calls.push([ref, id]));
    injectVirtualUserSignal('ref-a', 99);
    expect(calls).toEqual([['ref-a', 99]]);
  });

  it('unbindInjector reverts to no-op', () => {
    const calls: Array<[string, number]> = [];
    bindInjector((ref, id) => calls.push([ref, id]));
    unbindInjector();
    injectVirtualUserSignal('ref-b', 1);
    expect(calls).toEqual([]);
  });
});
