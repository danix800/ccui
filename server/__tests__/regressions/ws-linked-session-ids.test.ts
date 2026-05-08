/**
 * Integration test: linkedSessionIds via WebSocket claude-command
 *
 * Verifies that sending a claude-command with linkedSessionIds over WebSocket
 * creates session_links rows in the database (before SDK query starts).
 */
import testUtils from '@root/server/__tests__/setup';

const { TEST_CONFIG } = testUtils;

describe('WebSocket claude-command — linkedSessionIds', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  it('should create bidirectional session links on first message', async () => {
    const ws = testUtils.createWebSocketConnection(token);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
      setTimeout(() => reject(new Error('WS connection timeout')), 5000);
    });

    const appSessionId = `app-ws-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const linkedIds = [
      'app-linked-aaa-1111-2222-3333-444444444444',
      'app-linked-bbb-1111-2222-3333-444444444444',
    ];

    // Send a claude-command with linkedSessionIds (no sessionId = new session)
    ws.send(
      JSON.stringify({
        type: 'claude-command',
        command: 'hello',
        options: {
          projectPath: '/tmp/test-ws-linked-sessions',
          cwd: '/tmp/test-ws-linked-sessions',
          appSessionId,
          linkedSessionIds: linkedIds,
          model: 'claude-sonnet-4-6',
        },
      })
    );

    // Wait for the handler to process ensureAppSession + insertSessionLink
    // (these are synchronous before the async queryClaudeSDK call)
    await new Promise((r) => setTimeout(r, 1000));

    ws.close();

    // Verify session links were created via REST API
    const linksRes = await (await import('supertest'))
      .default(TEST_CONFIG.BASE_URL)
      .get(`/api/internal/knowledge/session-links/${linkedIds[0]}`)
      .set('Authorization', `Bearer ${token}`);

    expect(linksRes.status).toBe(200);
    const links = linksRes.body.links || [];
    // Should have an outgoing link from linkedIds[0] to our appSessionId
    const outgoing = links.filter(
      (l: any) => l.direction === 'outgoing' && l.linkedSessionId === appSessionId
    );
    expect(outgoing.length).toBe(1);
    expect(outgoing[0].linkType).toBe('manual');

    // Also check the reverse direction
    const linksRes2 = await (await import('supertest'))
      .default(TEST_CONFIG.BASE_URL)
      .get(`/api/internal/knowledge/session-links/${appSessionId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(linksRes2.status).toBe(200);
    const links2 = linksRes2.body.links || [];
    // Should have outgoing links to both linkedIds
    const outgoing2 = links2.filter((l: any) => l.direction === 'outgoing');
    expect(outgoing2.length).toBe(2);
  });

  it('should NOT create links when sessionId is present (resume)', async () => {
    const ws = testUtils.createWebSocketConnection(token);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
      setTimeout(() => reject(new Error('WS connection timeout')), 5000);
    });

    const appSessionId = `app-ws-resume-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const linkedIds = ['app-linked-ccc-1111-2222-3333-444444444444'];

    // Send with sessionId set (resume scenario) — links should be skipped
    ws.send(
      JSON.stringify({
        type: 'claude-command',
        command: 'hello again',
        options: {
          projectPath: '/tmp/test-ws-linked-sessions-resume',
          cwd: '/tmp/test-ws-linked-sessions-resume',
          appSessionId,
          sessionId: 'some-existing-provider-session',
          linkedSessionIds: linkedIds,
          model: 'claude-sonnet-4-6',
        },
      })
    );

    await new Promise((r) => setTimeout(r, 1000));
    ws.close();

    // Verify NO links were created
    const linksRes = await (await import('supertest'))
      .default(TEST_CONFIG.BASE_URL)
      .get(`/api/internal/knowledge/session-links/${linkedIds[0]}`)
      .set('Authorization', `Bearer ${token}`);

    expect(linksRes.status).toBe(200);
    const links = linksRes.body.links || [];
    const matchingLinks = links.filter((l: any) => l.linkedSessionId === appSessionId);
    expect(matchingLinks.length).toBe(0);
  });
});
