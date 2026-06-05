// server/__tests__/regressions/hub-rest.test.ts
//
// S5b Task 3.1 — REST contract:
//   GET  /api/hub/state         → { snapshot } (snapshot may be null)
//   POST /api/hub/user-signal   → { id } and persists row + injects virtual

import express from 'express';
import request from 'supertest';

import { db } from '@server/database/connection';
import hubRoutes from '@server/routes/hub';
import { __test_reset, stopHubAgent } from '@server/services/hub-agent';

const TAG = `hub-rest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/hub', hubRoutes);
  return app;
}

beforeEach(() => {
  __test_reset();
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
});
afterEach(async () => {
  db.prepare(`DELETE FROM conductor_hub_user_signals WHERE task_ref LIKE '${TAG}%'`).run();
  await stopHubAgent();
});

describe('regression: hub REST', () => {
  it('GET /api/hub/state returns snapshot key (may be null)', async () => {
    const app = makeApp();
    const res = await request(app).get('/api/hub/state');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('snapshot');
  });

  it('POST /api/hub/user-signal rejects malformed body (missing task_ref)', async () => {
    const app = makeApp();
    const res = await request(app).post('/api/hub/user-signal').send({ task_ref: '' });
    expect(res.status).toBe(400);
  });

  it('POST /api/hub/user-signal rejects unknown signal_type', async () => {
    const app = makeApp();
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: `${TAG}:pge:feature_items:x`, signal_type: 'restart' });
    expect(res.status).toBe(400);
  });

  it('POST /api/hub/user-signal persists pin (no expiry)', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t1`;
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'pin' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('id');

    const row = db
      .prepare('SELECT * FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { task_ref: string; signal_type: string; expires_at: number | null };
    expect(row.task_ref).toBe(ref);
    expect(row.signal_type).toBe('pin');
    expect(row.expires_at).toBeNull();
  });

  it('POST /api/hub/user-signal sets expires_at for snooze with until_ts', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t2`;
    const until = Date.now() + 60_000;
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'snooze', payload: { until_ts: until } });
    expect(res.status).toBe(200);
    const row = db
      .prepare('SELECT expires_at FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { expires_at: number };
    expect(row.expires_at).toBe(until);
  });

  it('POST mark_seen derives expires_at from cfg.mark_seen_ttl_minutes', async () => {
    const app = makeApp();
    const ref = `${TAG}:pge:feature_items:t3`;
    const before = Date.now();
    const res = await request(app)
      .post('/api/hub/user-signal')
      .send({ task_ref: ref, signal_type: 'mark_seen' });
    expect(res.status).toBe(200);
    const row = db
      .prepare('SELECT expires_at FROM conductor_hub_user_signals WHERE id = ?')
      .get(res.body.id) as { expires_at: number };
    // Default mark_seen_ttl_minutes = 240 (4 hours).
    expect(row.expires_at).toBeGreaterThanOrEqual(before + 240 * 60 * 1000 - 5_000);
    expect(row.expires_at).toBeLessThanOrEqual(before + 240 * 60 * 1000 + 5_000);
  });
});
