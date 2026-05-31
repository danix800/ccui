import { describe, expect, it } from '@jest/globals';

describe('auto-dispatch on dep resolve', () => {
  it('exports computeAutoDispatchCandidates', async () => {
    const mod = await import('@server/harness/auto-dispatch');
    expect(typeof mod.computeAutoDispatchCandidates).toBe('function');
  });

  it('returns empty when allResolvedNotify flag set (legacy behavior)', async () => {
    const { computeAutoDispatchCandidates } = await import('@server/harness/auto-dispatch');
    expect(
      computeAutoDispatchCandidates({ resolvedFeatureId: 'fl-x', allResolvedNotify: true })
    ).toEqual([]);
  });
});
