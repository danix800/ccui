import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: harness fl_create and add_dep lacked input validation.
 *
 * - fl_create accepted features without a `name` field, causing silent DB
 *   inserts with NULL names (hard to diagnose downstream).
 * - fl_create accepted non-existent session IDs, producing orphan feature
 *   lists shown as "Unknown" in the task panel.
 * - add_dep accepted arbitrary entity IDs without checking existence,
 *   creating orphan dependency rows.
 *
 * Fix: validate feature `name` and session existence in fl_create,
 * validate entity existence in add_dep, returning 400 with descriptive messages.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';
const SESSIONS = '/api/internal/sessions';

// A known-valid session ID, seeded in beforeAll.
const VALID_SESSION_ID = 'test-harness-valid-session';
const PROJECT_PATH = '/tmp/test-project';

function uniqueId(prefix = 'fl') {
  return `${prefix}-regress-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Regression: harness input validation', () => {
  beforeAll(async () => {
    await testUtils.getAuthToken();
    // Seed a valid session in session_metadata so fl_create can pass session validation
    await request(BASE).post(`${SESSIONS}/register-metadata`).send({
      sessionId: VALID_SESSION_ID,
      projectPath: PROJECT_PATH,
    });
    // Also seed the session IDs used in the dependency tests
    await request(BASE).post(`${SESSIONS}/register-metadata`).send({
      sessionId: 'test-dep-validation',
      projectPath: PROJECT_PATH,
    });
  });

  // ── fl_create: feature name validation ──

  describe('fl_create rejects features without name', () => {
    it('should return 400 when a feature item has no name field', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: uniqueId(),
          sessionId: VALID_SESSION_ID,
          name: 'Validation Test FL',
          features: [{ description: 'no name field' }],
        })
        .expect(400);

      expect(res.body.error).toContain('missing required "name" field');
    });

    it('should return 400 when name is an empty string', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: uniqueId(),
          sessionId: VALID_SESSION_ID,
          name: 'Validation Test FL',
          features: [{ name: '' }],
        })
        .expect(400);

      expect(res.body.error).toContain('missing required "name" field');
    });

    it('should return 400 when name is whitespace-only', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: uniqueId(),
          sessionId: VALID_SESSION_ID,
          name: 'Validation Test FL',
          features: [{ name: '   ' }],
        })
        .expect(400);

      expect(res.body.error).toContain('missing required "name" field');
    });

    it('should report the correct index in the error message', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: uniqueId(),
          sessionId: VALID_SESSION_ID,
          name: 'Validation Test FL',
          features: [{ name: 'Valid Feature' }, { description: 'missing name at index 1' }],
        })
        .expect(400);

      expect(res.body.error).toContain('index 1');
    });

    it('should still create a feature list when all features have valid names', async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: VALID_SESSION_ID,
          name: 'Valid FL',
          features: [{ name: 'Feature A', description: 'first' }, { name: 'Feature B' }],
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);
    });
  });

  // ── fl_create: session existence validation ──

  describe('fl_create rejects non-existent session IDs', () => {
    it('should return 400 when session_id does not exist', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: uniqueId(),
          sessionId: 'nonexistent-session-id',
          name: 'Orphan FL',
          features: [{ name: 'Feature' }],
        })
        .expect(400);

      expect(res.body.error).toContain('not found');
    });

    it('should succeed when session_id exists', async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: VALID_SESSION_ID,
          name: 'FL with valid session',
          features: [{ name: 'Feature' }],
        })
        .expect(201);

      expect(res.body.success).toBe(true);
    });
  });

  // ── add_dep: entity existence validation ──

  describe('add_dep rejects non-existent entity IDs', () => {
    let flId: string;
    let realItemId: string;

    beforeAll(async () => {
      flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'test-dep-validation',
          name: 'Dep Validation FL',
          features: [{ name: 'Real Item' }],
        })
        .expect(201);
      realItemId = res.body.data.items[0].id;
    });

    it('should return 400 when source entity does not exist', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: 'nonexistent-item-id',
          dependsOnType: 'feature_item',
          dependsOnId: realItemId,
        })
        .expect(400);

      expect(res.body.error).toContain('not found');
      expect(res.body.error).toContain('nonexistent-item-id');
    });

    it('should return 400 when depends-on entity does not exist', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: realItemId,
          dependsOnType: 'feature_item',
          dependsOnId: 'nonexistent-target-id',
        })
        .expect(400);

      expect(res.body.error).toContain('not found');
      expect(res.body.error).toContain('nonexistent-target-id');
    });

    it('should return 400 when source feature_list does not exist', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_list',
          sourceId: 'nonexistent-fl-id',
          dependsOnType: 'feature_list',
          dependsOnId: flId,
        })
        .expect(400);

      expect(res.body.error).toContain('not found');
    });

    it('should succeed when both entities exist', async () => {
      // Create a second FL to use as dependency target
      const fl2 = uniqueId();
      const res2 = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: fl2,
          sessionId: 'test-dep-validation',
          name: 'Dep Target FL',
          features: [{ name: 'Target Item' }],
        })
        .expect(201);
      const targetItemId = res2.body.data.items[0].id;

      const depRes = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: realItemId,
          dependsOnType: 'feature_item',
          dependsOnId: targetItemId,
        })
        .expect(201);

      expect(depRes.body.success).toBe(true);
    });
  });
});
