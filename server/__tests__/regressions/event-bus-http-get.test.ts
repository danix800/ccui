// S3 Event Bus regression — Task 3.1.
//
// Exercises GET /api/events: filtering, paging, cursor semantics, validation.
// Mounts the router on a bare express app (no auth middleware) so this file
// can isolate the route's own behaviour. Auth wiring is covered separately
// in Task 3.2's regression file.
//
// All inserted rows are scoped by per-file source_pk / session_id / project_path
// so parallel jest workers against the shared SQLite do not race.

import express from 'express';
import request from 'supertest';

import { db } from '@server/database/connection';
import eventsRoutes from '@server/routes/events';
import { emitEvent } from '@server/services/event-bus';

const TAG = `evbus-http-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_SESSION_ID = `${TAG}-sess`;
const TEST_PROJECT_PATH = `/tmp/${TAG}`;

const app = express();
app.use('/api/events', eventsRoutes);

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id = ? OR project_path = ? OR source_pk LIKE ?').run(
    TEST_SESSION_ID,
    TEST_PROJECT_PATH,
    `${TAG}%`
  );
}

function seed(extra: Partial<Parameters<typeof emitEvent>[0]> = {}) {
  return emitEvent({
    source: 'harness',
    event_type: 't',
    session_id: TEST_SESSION_ID,
    project_path: TEST_PROJECT_PATH,
    source_pk: `${TAG}-pk`,
    ...extra,
  });
}

describe('regression: GET /api/events', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('returns events scoped by session_id ascending by id with default limit', async () => {
    const a = seed({ event_type: 'a' });
    const b = seed({ event_type: 'b' });

    const res = await request(app).get(`/api/events?session_id=${TEST_SESSION_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.events[0].id).toBe(a.id);
    expect(res.body.events[1].id).toBe(b.id);
    expect(res.body.next_cursor).toBe(b.id);
    expect(res.body.has_more).toBe(false);
    // payload is parsed JSON, not a string
    expect(
      typeof res.body.events[0].payload === 'object' || res.body.events[0].payload === null
    ).toBe(true);
  });

  it('filters by sources (comma-separated)', async () => {
    seed({ source: 'harness', event_type: 'h' });
    const t = seed({ source: 'tasks', event_type: 't1' });

    const res = await request(app).get(`/api/events?session_id=${TEST_SESSION_ID}&sources=tasks`);
    expect(res.status).toBe(200);
    expect(res.body.events.map((e: { id: number }) => e.id)).toEqual([t.id]);
  });

  it('filters by multiple sources', async () => {
    const h = seed({ source: 'harness', event_type: 'h' });
    seed({ source: 'scheduler', event_type: 's', session_id: TEST_SESSION_ID });
    const t = seed({ source: 'tasks', event_type: 't' });

    const res = await request(app).get(
      `/api/events?session_id=${TEST_SESSION_ID}&sources=harness,tasks`
    );
    expect(res.status).toBe(200);
    const ids = res.body.events.map((e: { id: number }) => e.id).sort();
    expect(ids).toEqual([h.id, t.id].sort());
  });

  it('filters by project_path', async () => {
    seed({ project_path: '/tmp/other' });
    const wanted = seed({ project_path: TEST_PROJECT_PATH, event_type: 'wanted' });

    const res = await request(app).get(
      `/api/events?project_path=${encodeURIComponent(TEST_PROJECT_PATH)}`
    );
    expect(res.status).toBe(200);
    const matching = res.body.events.filter((e: { id: number }) => e.id === wanted.id);
    expect(matching).toHaveLength(1);
  });

  it('applies since (exclusive) and until (inclusive) bounds', async () => {
    const a = seed({ event_type: 'a' });
    const b = seed({ event_type: 'b' });
    const c = seed({ event_type: 'c' });

    const res = await request(app).get(
      `/api/events?session_id=${TEST_SESSION_ID}&since=${a.id}&until=${b.id}`
    );
    expect(res.status).toBe(200);
    expect(res.body.events.map((e: { id: number }) => e.id)).toEqual([b.id]);
    void c;
  });

  it('reports has_more=true and next_cursor at last row when count == limit', async () => {
    seed({ event_type: 'a' });
    seed({ event_type: 'b' });
    seed({ event_type: 'c' });

    const res = await request(app).get(`/api/events?session_id=${TEST_SESSION_ID}&limit=2`);
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.has_more).toBe(true);
    expect(res.body.next_cursor).toBe(res.body.events[1].id);
  });

  it('respects offset for paging', async () => {
    const a = seed({ event_type: 'a' });
    const b = seed({ event_type: 'b' });
    const c = seed({ event_type: 'c' });

    const res = await request(app).get(
      `/api/events?session_id=${TEST_SESSION_ID}&limit=2&offset=1`
    );
    expect(res.status).toBe(200);
    expect(res.body.events.map((e: { id: number }) => e.id)).toEqual([b.id, c.id]);
    void a;
  });

  it('next_cursor falls back to since (or 0) when no rows match', async () => {
    seed({ event_type: 'lonely' });
    const res = await request(app).get(
      `/api/events?session_id=${TEST_SESSION_ID}&since=99999999999`
    );
    expect(res.status).toBe(200);
    expect(res.body.events).toEqual([]);
    expect(res.body.has_more).toBe(false);
    expect(res.body.next_cursor).toBe(99999999999);
  });

  it('rejects limit > 1000 with 400', async () => {
    const res = await request(app).get('/api/events?limit=9999');
    expect(res.status).toBe(400);
  });

  it('rejects negative limit with 400', async () => {
    const res = await request(app).get('/api/events?limit=-1');
    expect(res.status).toBe(400);
  });

  it('rejects invalid source with 400', async () => {
    const res = await request(app).get('/api/events?sources=bogus');
    expect(res.status).toBe(400);
  });

  it('rejects non-numeric since with 400', async () => {
    const res = await request(app).get('/api/events?since=notanumber');
    expect(res.status).toBe(400);
  });
});
