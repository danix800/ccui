import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Tests for PGE task decomposition features:
 * - Feature list creation with brief/scopeFiles
 * - Item-level brief, scopeFiles, assignment
 * - Lock / unlock mechanisms
 * - Budget class management
 * - Dependency system (add, get, auto-resolve)
 * - Lock conflict on update_feature
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '..', '.test-server-state.json');

// POST /harness/reports requires session_id (and related_session_id when
// supplied) to reference real harness_sessions rows. Tests below pass literal
// strings for those ids, so seed minimal rows up front and clean them up after.
const SEEDED_HARNESS_SESSIONS: Array<{
  sessionId: string;
  role: 'generator' | 'evaluator';
  parent: string | null;
}> = [
  { sessionId: 'evaluator-session-1', role: 'evaluator', parent: 'gen-session-x' },
  { sessionId: 'gen-session-x', role: 'generator', parent: null },
];

function openServerDb(): Database.Database {
  const { dbPath } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const conn = new Database(dbPath);
  conn.pragma('busy_timeout = 5000');
  return conn;
}

function uniqueId(prefix = 'fl') {
  return `${prefix}-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Harness PGE task decomposition routes', () => {
  let db: Database.Database | null = null;

  beforeAll(async () => {
    // Ensure test server is authenticated (some internal routes may check auth)
    await testUtils.getAuthToken();

    db = openServerDb();
    const insertApp = db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    );
    const insertHarness = db.prepare(
      'INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id) VALUES (?, ?, ?, ?)'
    );
    for (const row of SEEDED_HARNESS_SESSIONS) {
      insertApp.run(row.sessionId, '/tmp/test-project');
      insertHarness.run(row.sessionId, row.role, row.parent, null);
    }
  });

  afterAll(() => {
    if (!db) return;
    const ids = SEEDED_HARNESS_SESSIONS.map((r) => r.sessionId);
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(`DELETE FROM harness_reports WHERE session_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM harness_sessions WHERE session_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM app_sessions WHERE app_session_id IN (${placeholders})`).run(...ids);
    db.close();
  });

  // ── Feature list creation with new fields ──

  describe('POST /harness/feature-lists (with brief/scopeFiles)', () => {
    it('should create a feature list with brief and scopeFiles', async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'test-session-1',
          name: 'Test FL with Brief',
          brief: 'This is the FL-level brief',
          budgetClass: 'S',
          scopeFiles: ['src/index.ts', 'src/app.ts'],
          features: [
            {
              name: 'Feature A',
              brief: 'Item-level brief for A',
              scopeFiles: ['src/a.ts'],
              assignedSessionId: 'gen-session-1',
            },
            {
              name: 'Feature B',
              description: 'Second feature',
            },
          ],
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id', flId);
      expect(res.body.data.brief).toBe('This is the FL-level brief');
      expect(res.body.data.budgetClass).toBe('S');
      expect(res.body.data.scopeFiles).toEqual(['src/index.ts', 'src/app.ts']);

      // Verify items
      const items = res.body.data.items;
      expect(items).toHaveLength(2);
      expect(items[0].brief).toBe('Item-level brief for A');
      expect(items[0].scopeFiles).toEqual(['src/a.ts']);
      expect(items[0].assignedSessionId).toBe('gen-session-1');
      expect(items[1].brief).toBeNull();
    });

    it('should create a feature list without optional fields (backward compat)', async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'test-session-2',
          name: 'Basic FL',
          features: [{ name: 'Simple Feature' }],
        })
        .expect(201);

      expect(res.body.data.brief).toBeNull();
      expect(res.body.data.budgetClass).toBeNull();
      expect(res.body.data.scopeFiles).toBeNull();
    });

    it('should return 400 when required fields are missing', async () => {
      await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({ name: 'No ID or features' })
        .expect(400);
    });
  });

  // ── Update feature with lock conflict ──

  describe('PUT /harness/feature-items/:featureId (lock conflict)', () => {
    let flId: string;
    let itemId: string;

    beforeAll(async () => {
      flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'planner-1',
          name: 'Lock Test FL',
          features: [{ name: 'Lockable Item' }],
        })
        .expect(201);
      itemId = res.body.data.items[0].id;
    });

    it('should update feature status without sessionId', async () => {
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'in_progress' })
        .expect(200);
    });

    it('should return 409 when locked by another session', async () => {
      // Reset to pending first
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'pending' })
        .expect(200);

      // Lock with session-A
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'in_progress', sessionId: 'session-A' })
        .expect(200);

      // Try to update with session-B → 409
      const res = await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'completed', sessionId: 'session-B' })
        .expect(409);

      expect(res.body.error).toContain('locked');
    });

    it('should allow same session to update locked item', async () => {
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'completed', sessionId: 'session-A' })
        .expect(200);
    });

    it('should return 400 for missing status', async () => {
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ notes: 'no status' })
        .expect(400);
    });

    it('should return 400 for invalid status', async () => {
      await request(BASE)
        .put(`${HARNESS}/feature-items/${itemId}`)
        .send({ status: 'invalid_status' })
        .expect(400);
    });

    it('should return 404 for non-existent item', async () => {
      await request(BASE)
        .put(`${HARNESS}/feature-items/nonexistent-item`)
        .send({ status: 'pending' })
        .expect(404);
    });

    it('should auto-resolve dependencies when item is completed', async () => {
      // Create another FL with two items + dependency
      const fl2 = uniqueId();
      const createRes = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: fl2,
          sessionId: 'planner-dep',
          name: 'Dep Auto Resolve FL',
          features: [{ name: 'Dep Source' }, { name: 'Dep Target' }],
        })
        .expect(201);
      const sourceItemId = createRes.body.data.items[0].id;
      const targetItemId = createRes.body.data.items[1].id;

      // Add dependency: source depends on target
      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: sourceItemId,
          dependsOnType: 'feature_item',
          dependsOnId: targetItemId,
        })
        .expect(201);

      // Complete the target item → should auto-resolve
      await request(BASE)
        .put(`${HARNESS}/feature-items/${targetItemId}`)
        .send({ status: 'completed' })
        .expect(200);

      // Check dependencies of source - should be resolved
      const depRes = await request(BASE)
        .get(`${HARNESS}/dependencies`)
        .query({ sourceType: 'feature_item', sourceId: sourceItemId })
        .expect(200);

      expect(depRes.body.data).toHaveLength(1);
      expect(depRes.body.data[0].status).toBe('resolved');
    });
  });

  // ── Budget class routes ──

  describe('PATCH /harness/feature-lists/:id/budget-class', () => {
    let flId: string;

    beforeAll(async () => {
      flId = uniqueId();
      await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'budget-planner',
          name: 'Budget FL',
          features: [{ name: 'Item' }],
        })
        .expect(201);
    });

    it('should set FL budget class', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-lists/${flId}/budget-class`)
        .send({ budgetClass: 'M' })
        .expect(200);

      // Verify
      const getRes = await request(BASE).get(`${HARNESS}/feature-lists/${flId}`).expect(200);
      expect(getRes.body.data.budgetClass).toBe('M');
    });

    it('should return 400 for invalid budget class', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-lists/${flId}/budget-class`)
        .send({ budgetClass: 'XXL' })
        .expect(400);
    });

    it('should return 404 for non-existent FL', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-lists/nonexistent/budget-class`)
        .send({ budgetClass: 'S' })
        .expect(404);
    });
  });

  describe('PATCH /harness/feature-items/:featureId/budget-class', () => {
    let itemId: string;

    beforeAll(async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'budget-planner-2',
          name: 'Item Budget FL',
          features: [{ name: 'Budget Item' }],
        })
        .expect(201);
      itemId = res.body.data.items[0].id;
    });

    it('should set item budget class', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-items/${itemId}/budget-class`)
        .send({ budgetClass: 'XS' })
        .expect(200);
    });

    it('should return 400 for invalid budget class', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-items/${itemId}/budget-class`)
        .send({ budgetClass: '' })
        .expect(400);
    });

    it('should return 404 for non-existent item', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-items/nonexistent/budget-class`)
        .send({ budgetClass: 'L' })
        .expect(404);
    });
  });

  // ── Assign routes ──

  describe('PATCH /harness/feature-items/:featureId/assign', () => {
    let itemId: string;

    beforeAll(async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'assign-planner',
          name: 'Assign FL',
          features: [{ name: 'Assignable Item' }],
        })
        .expect(201);
      itemId = res.body.data.items[0].id;
    });

    it('should assign item to a session', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-items/${itemId}/assign`)
        .send({ sessionId: 'gen-sess-1' })
        .expect(200);
    });

    it('should return 400 when sessionId is missing', async () => {
      await request(BASE).patch(`${HARNESS}/feature-items/${itemId}/assign`).send({}).expect(400);
    });

    it('should return 404 for non-existent item', async () => {
      await request(BASE)
        .patch(`${HARNESS}/feature-items/nonexistent/assign`)
        .send({ sessionId: 'gen-sess-1' })
        .expect(404);
    });
  });

  // ── Lock / unlock routes ──

  describe('POST /harness/feature-items/:featureId/lock', () => {
    let itemId: string;

    beforeAll(async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'lock-planner',
          name: 'Lock Route FL',
          features: [{ name: 'Lock Item' }],
        })
        .expect(201);
      itemId = res.body.data.items[0].id;
    });

    it('should acquire lock', async () => {
      await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/lock`)
        .send({ sessionId: 'locker-1' })
        .expect(200);
    });

    it('should return 409 when already locked by another session', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/lock`)
        .send({ sessionId: 'locker-2' })
        .expect(409);

      expect(res.body.error).toContain('locked');
    });

    it('should allow re-lock by same session', async () => {
      await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/lock`)
        .send({ sessionId: 'locker-1' })
        .expect(200);
    });

    it('should return 400 when sessionId is missing', async () => {
      await request(BASE).post(`${HARNESS}/feature-items/${itemId}/lock`).send({}).expect(400);
    });
  });

  describe('POST /harness/feature-items/:featureId/unlock', () => {
    let itemId: string;

    beforeAll(async () => {
      const flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'unlock-planner',
          name: 'Unlock Route FL',
          features: [{ name: 'Unlock Item' }],
        })
        .expect(201);
      itemId = res.body.data.items[0].id;

      // Lock it first
      await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/lock`)
        .send({ sessionId: 'owner-session' })
        .expect(200);
    });

    it('should unlock when owned by the session', async () => {
      await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/unlock`)
        .send({ sessionId: 'owner-session' })
        .expect(200);
    });

    it('should return 404 when not locked or not owned', async () => {
      // Item is already unlocked from previous test
      await request(BASE)
        .post(`${HARNESS}/feature-items/${itemId}/unlock`)
        .send({ sessionId: 'other-session' })
        .expect(404);
    });

    it('should return 400 when sessionId is missing', async () => {
      await request(BASE).post(`${HARNESS}/feature-items/${itemId}/unlock`).send({}).expect(400);
    });
  });

  // ── Dependency routes ──

  describe('POST /harness/dependencies', () => {
    let flId: string;
    let item1Id: string;
    let item2Id: string;

    beforeAll(async () => {
      flId = uniqueId();
      const res = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'dep-planner',
          name: 'Dependency FL',
          features: [{ name: 'Item 1' }, { name: 'Item 2' }],
        })
        .expect(201);
      item1Id = res.body.data.items[0].id;
      item2Id = res.body.data.items[1].id;
    });

    it('should add a dependency between items', async () => {
      const depId = uniqueId('dep');
      const res = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: depId,
          sourceType: 'feature_item',
          sourceId: item1Id,
          dependsOnType: 'feature_item',
          dependsOnId: item2Id,
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id', depId);
      expect(res.body.data.status).toBe('pending');
    });

    it('should return 409 for duplicate dependency', async () => {
      const res = await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: item1Id,
          dependsOnType: 'feature_item',
          dependsOnId: item2Id,
        })
        .expect(409);

      expect(res.body.error).toContain('already exists');
    });

    it('should add FL-level dependency', async () => {
      const fl2 = uniqueId();
      await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: fl2,
          sessionId: 'dep-planner-2',
          name: 'Dependent FL',
          features: [{ name: 'Feat' }],
        })
        .expect(201);

      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_list',
          sourceId: fl2,
          dependsOnType: 'feature_list',
          dependsOnId: flId,
        })
        .expect(201);
    });

    it('should return 400 when required fields are missing', async () => {
      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({ id: 'dep-bad', sourceType: 'feature_item' })
        .expect(400);
    });

    it('should return 400 for invalid types', async () => {
      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'invalid_type',
          sourceId: item1Id,
          dependsOnType: 'feature_item',
          dependsOnId: item2Id,
        })
        .expect(400);
    });
  });

  describe('GET /harness/dependencies', () => {
    it('should return dependencies for an entity', async () => {
      // Create FL + items + dependency
      const flId = uniqueId();
      const createRes = await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: flId,
          sessionId: 'dep-get-planner',
          name: 'Dep Query FL',
          features: [{ name: 'A' }, { name: 'B' }],
        })
        .expect(201);

      const aId = createRes.body.data.items[0].id;
      const bId = createRes.body.data.items[1].id;

      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_item',
          sourceId: aId,
          dependsOnType: 'feature_item',
          dependsOnId: bId,
        })
        .expect(201);

      const res = await request(BASE)
        .get(`${HARNESS}/dependencies`)
        .query({ sourceType: 'feature_item', sourceId: aId })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].dependsOnId).toBe(bId);
    });

    it('should return 400 when query params are missing', async () => {
      await request(BASE).get(`${HARNESS}/dependencies`).expect(400);
    });
  });

  // ── Auto-resolve FL dependencies on evaluation approval ──

  describe('POST /harness/reports (auto-resolve FL deps on approval)', () => {
    it('should auto-resolve FL dependencies when evaluation approves', async () => {
      // Create two FLs
      const fl1 = uniqueId();
      const fl2 = uniqueId();

      await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: fl1,
          sessionId: 'approval-planner-1',
          name: 'Approved FL',
          features: [{ name: 'Done' }],
        })
        .expect(201);

      await request(BASE)
        .post(`${HARNESS}/feature-lists`)
        .send({
          id: fl2,
          sessionId: 'approval-planner-2',
          name: 'Dependent FL',
          features: [{ name: 'Waiting' }],
        })
        .expect(201);

      // fl2 depends on fl1
      await request(BASE)
        .post(`${HARNESS}/dependencies`)
        .send({
          id: uniqueId('dep'),
          sourceType: 'feature_list',
          sourceId: fl2,
          dependsOnType: 'feature_list',
          dependsOnId: fl1,
        })
        .expect(201);

      // Submit approval evaluation for fl1 (sessionId doesn't need a real harness session)
      await request(BASE)
        .post(`${HARNESS}/reports`)
        .send({
          id: uniqueId('rpt'),
          sessionId: 'evaluator-session-1',
          type: 'evaluation',
          payload: { summary: 'All good' },
          recommendation: 'approve',
          featureListId: fl1,
          relatedSessionId: 'gen-session-x',
        })
        .expect(201);

      // Check fl2's dependencies — should be resolved
      const depRes = await request(BASE)
        .get(`${HARNESS}/dependencies`)
        .query({ sourceType: 'feature_list', sourceId: fl2 })
        .expect(200);

      expect(depRes.body.data).toHaveLength(1);
      expect(depRes.body.data[0].status).toBe('resolved');
    });
  });
});
