// src/__tests__/regressions/inbox-severity-mapping.test.ts
//
// vc-15 — severity mapping table per spec §3.1.

import { describe, expect, it } from 'vitest';

import { mapSeverity, shouldFireToast } from '@/utils/inbox-severity';

describe('regression: inbox severity mapping (vc-15)', () => {
  it.each([
    ['low', 'low'],
    ['normal', 'medium'],
    ['high', 'high'],
  ] as const)('maps details.severity=%s to severity_effective=%s', (raw, expected) => {
    expect(mapSeverity(raw, 'normal')).toBe(expected);
  });

  it('maps priority=urgent to critical when severity is unknown', () => {
    expect(mapSeverity(undefined, 'urgent')).toBe('critical');
  });

  it('maps severityRaw=critical to critical (spec §9.8 forward-compat)', () => {
    expect(mapSeverity('critical', 'normal')).toBe('critical');
  });

  it('falls back to medium for unrecognised inputs (spec §9.8 default)', () => {
    // mapSeverity accepts string at runtime (defensive for JSON data) and
    // returns medium for any value outside the known vocabulary.
    expect(mapSeverity('warning', 'normal')).toBe('medium');
  });

  it('shouldFireToast fires only for high/critical', () => {
    expect(shouldFireToast('low')).toBe(false);
    expect(shouldFireToast('medium')).toBe(false);
    expect(shouldFireToast('high')).toBe(true);
    expect(shouldFireToast('critical')).toBe(true);
  });
});
