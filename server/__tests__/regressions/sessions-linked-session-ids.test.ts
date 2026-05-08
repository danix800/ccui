/**
 * Regression test: linkedSessionIds parameter in /sessions/create
 *
 * Verifies that passing linkedSessionIds at session creation time
 * results in session_links rows being created, enabling first-turn
 * knowledge injection from the linked sessions.
 */
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

const { TEST_CONFIG } = testUtils;

describe('POST /api/internal/sessions/create — linkedSessionIds', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  it('should create session links for each linkedSessionId', async () => {
    const fakeLinkedIds = [
      'app-aaaaaaaa-1111-2222-3333-444444444444',
      'app-bbbbbbbb-1111-2222-3333-444444444444',
    ];

    // Create a session with linkedSessionIds
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session',
        message: 'test message',
        model: 'claude-sonnet-4-6',
        linkedSessionIds: fakeLinkedIds,
      });

    // Session creation returns 200 with requestId (async start)
    expect(createRes.status).toBe(200);
    const { requestId } = createRes.body;
    expect(requestId).toBeTruthy();

    // Wait briefly for appSessionId to be assigned
    await new Promise((r) => setTimeout(r, 500));

    // Query session links for one of the linked IDs — the new session should appear as target
    const linksRes = await request(TEST_CONFIG.BASE_URL)
      .get(`/api/internal/knowledge/session-links/${fakeLinkedIds[0]}`)
      .set('Authorization', `Bearer ${token}`);

    expect(linksRes.status).toBe(200);
    expect(linksRes.body.links).toBeDefined();
    // At least one link should exist with our linked session as source
    const outgoing = linksRes.body.links.filter((l: any) => l.direction === 'outgoing');
    expect(outgoing.length).toBeGreaterThanOrEqual(1);
  });

  it('should ignore invalid entries in linkedSessionIds gracefully', async () => {
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session-invalid',
        message: 'test message',
        linkedSessionIds: ['not-valid', '', 123, null, 'app-valid-id-here'],
      });

    // Should still succeed — invalid entries are silently skipped
    expect(createRes.status).toBe(200);
    expect(createRes.body.requestId).toBeTruthy();
  });

  it('should work with empty linkedSessionIds array', async () => {
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session-empty',
        message: 'test message',
        linkedSessionIds: [],
      });

    expect(createRes.status).toBe(200);
    expect(createRes.body.requestId).toBeTruthy();
  });
});
