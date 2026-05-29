import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: trueIterationCount was computed as
 *   Math.max(0, iterationCount - timeoutCount - rejectionCount)
 * which under-counted (and could clamp to 0) the real number of
 * evaluator-driven rewrites.
 *
 * Spec §3d (docs/superpowers/specs/2026-05-28-pge-v2-upgrade-design.md)
 * defines trueIterationCount = rejectionCount — the number of times the
 * evaluator explicitly asked for an iteration. This test pins that
 * definition against three event combinations.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';
const SESSION_ID = 'test-validation';

function uniqueId(prefix = 'fl') {
  return `${prefix}-trueiter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function createFeatureList(): Promise<string> {
  const id = uniqueId();
  await request(BASE)
    .post(`${HARNESS}/feature-lists`)
    .send({
      id,
      sessionId: SESSION_ID,
      name: 'trueIterationCount regression FL',
      features: [{ name: 'noop' }],
    })
    .expect(201);
  return id;
}

async function postEvent(featureListId: string, eventType: string): Promise<void> {
  await request(BASE)
    .post(`${HARNESS}/events`)
    .send({ featureListId, eventType, sessionId: SESSION_ID })
    .expect(201);
}

async function getSummary(featureListId: string): Promise<{
  iterationCount: number;
  timeoutCount: number;
  rejectionCount: number;
  trueIterationCount: number;
}> {
  const res = await request(BASE)
    .get(`${HARNESS}/feature-lists/${featureListId}/summary`)
    .expect(200);
  return res.body.data;
}

describe('Regression: trueIterationCount = rejectionCount', () => {
  beforeAll(async () => {
    await testUtils.getAuthToken();
  });

  it('iter=1, timeout=0, reject=0 → trueIterationCount=0', async () => {
    const flId = await createFeatureList();
    await postEvent(flId, 'evaluation_submitted');

    const s = await getSummary(flId);
    expect(s.iterationCount).toBe(1);
    expect(s.timeoutCount).toBe(0);
    expect(s.rejectionCount).toBe(0);
    expect(s.trueIterationCount).toBe(0);
  });

  it('iter=3, timeout=1, reject=2 → trueIterationCount=2', async () => {
    const flId = await createFeatureList();
    await postEvent(flId, 'evaluation_submitted');
    await postEvent(flId, 'evaluation_submitted');
    await postEvent(flId, 'evaluation_submitted');
    await postEvent(flId, 'session_timeout');
    await postEvent(flId, 'iteration_requested');
    await postEvent(flId, 'iteration_requested');

    const s = await getSummary(flId);
    expect(s.iterationCount).toBe(3);
    expect(s.timeoutCount).toBe(1);
    expect(s.rejectionCount).toBe(2);
    expect(s.trueIterationCount).toBe(2);
  });

  it('iter=2, timeout=3, reject=0 → trueIterationCount=0 (no negative clamp)', async () => {
    const flId = await createFeatureList();
    await postEvent(flId, 'evaluation_submitted');
    await postEvent(flId, 'evaluation_submitted');
    await postEvent(flId, 'session_timeout');
    await postEvent(flId, 'session_timeout');
    await postEvent(flId, 'session_timeout');

    const s = await getSummary(flId);
    expect(s.iterationCount).toBe(2);
    expect(s.timeoutCount).toBe(3);
    expect(s.rejectionCount).toBe(0);
    // Old formula: max(0, 2 - 3 - 0) = 0 (clamped) — same end value but for the wrong reason.
    // New formula: trueIterationCount = rejectionCount = 0 — no rejection means no eval-driven rewrites.
    expect(s.trueIterationCount).toBe(0);
  });
});
