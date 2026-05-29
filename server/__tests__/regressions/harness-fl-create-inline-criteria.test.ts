import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: fl_create returned HTTP 500 when features[].acceptance_criteria
 * was passed as an array of objects in the same call (the "inline" path),
 * because the value was bound directly to SQLite without serialization.
 *
 * The fl_add_criteria path was correct (single serialization helper), but
 * fl_create's insert at createFeatureList ran `f.acceptanceCriteria || null`
 * straight into bind(), triggering:
 *   SQLite3 can only bind numbers, strings, bigints, buffers, and null
 *
 * Fix: serialize array/object acceptanceCriteria in createFeatureList using
 * the same JSON.stringify pattern as fl_add_criteria, and accept Criterion[]
 * in the input type.
 *
 * Pass condition: fl_get renders 2 criteria with id+description per item.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';
const VALID_SESSION_ID = 'test-validation';

function uniqueId(prefix = 'fl') {
  return `${prefix}-regress-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Regression: fl_create accepts inline acceptanceCriteria arrays', () => {
  beforeAll(async () => {
    await testUtils.getAuthToken();
  });

  it('should accept features[].acceptanceCriteria as Criterion[] and persist them', async () => {
    const flId = uniqueId();
    const createRes = await request(BASE)
      .post(`${HARNESS}/feature-lists`)
      .send({
        id: flId,
        sessionId: VALID_SESSION_ID,
        name: 'Inline Criteria Test',
        features: [
          {
            name: 'Feature with inline criteria',
            description: 'Should not blow up at the SQLite bind',
            acceptanceCriteria: [
              { id: 'inline-ac-1', description: 'first criterion' },
              { id: 'inline-ac-2', description: 'second criterion' },
            ],
          },
        ],
      })
      .expect(201);

    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.id).toBe(flId);
    expect(createRes.body.data.items).toHaveLength(1);

    // Read back via the same path fl_get uses
    const getRes = await request(BASE).get(`${HARNESS}/feature-lists/${flId}`).expect(200);
    const item = getRes.body.data.items[0];
    expect(item).toBeDefined();

    // acceptanceCriteria column is stored as a JSON string; parse and verify.
    expect(item.acceptanceCriteria).toBeTruthy();
    const parsed =
      typeof item.acceptanceCriteria === 'string'
        ? JSON.parse(item.acceptanceCriteria)
        : item.acceptanceCriteria;
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ id: 'inline-ac-1', description: 'first criterion' });
    expect(parsed[1]).toMatchObject({ id: 'inline-ac-2', description: 'second criterion' });
  });

  it('should still accept legacy string acceptanceCriteria for backward compatibility', async () => {
    const flId = uniqueId();
    const createRes = await request(BASE)
      .post(`${HARNESS}/feature-lists`)
      .send({
        id: flId,
        sessionId: VALID_SESSION_ID,
        name: 'Legacy String Criteria Test',
        features: [
          {
            name: 'Feature with legacy string criteria',
            acceptanceCriteria: 'all tests pass',
          },
        ],
      })
      .expect(201);

    expect(createRes.body.success).toBe(true);
    const getRes = await request(BASE).get(`${HARNESS}/feature-lists/${flId}`).expect(200);
    expect(getRes.body.data.items[0].acceptanceCriteria).toBe('all tests pass');
  });
});
