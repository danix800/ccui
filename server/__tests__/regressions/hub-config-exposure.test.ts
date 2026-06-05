// server/__tests__/regressions/hub-config-exposure.test.ts
//
// S5b Task 3.3 — ensure conductor_hub.enabled is surfaced via the
// existing config-list helper so the Sidebar can read it without a
// dedicated endpoint (spec §11.3 / §15 vc-14).

import { getAllConfigWithDefaults } from '@server/utils/knowledge-config';

describe('regression: hub config exposure', () => {
  it('getAllConfigWithDefaults includes conductor_hub.enabled as a boolean', () => {
    const all = getAllConfigWithDefaults();
    const entry = all.find((c) => c.key === 'conductor_hub.enabled');
    expect(entry).toBeDefined();
    expect(entry!.isBoolean).toBe(true);
    expect(entry!.minBound).toBe(0);
    expect(entry!.maxBound).toBe(1);
  });

  it('all 3 model_* keys are exposed as enum-type with stringValue', () => {
    const all = getAllConfigWithDefaults();
    for (const key of [
      'conductor_hub.model_hot',
      'conductor_hub.model_warm',
      'conductor_hub.model_cool',
    ]) {
      const entry = all.find((c) => c.key === key);
      expect(entry).toBeDefined();
      expect(entry!.type).toBe('enum');
      expect(entry!.enumOptions).toEqual(expect.any(Array));
      expect(entry!.stringValue).toEqual(expect.any(String));
    }
  });
});
