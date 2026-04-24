import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('PUT /api/projects/:projectName/sessions/:sessionId/title', () => {
  let token: string;
  let appSessionId: string | null = null;
  let testProjectPath: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();

    // Create a real temp directory for the test project
    testProjectPath = path.join(__dirname, '../../../../.test-session-title-tmp');
    fs.mkdirSync(testProjectPath, { recursive: true });
    fs.writeFileSync(path.join(testProjectPath, 'test.txt'), 'test');

    // Create a test project
    const createRes = await request(testUtils.TEST_CONFIG.BASE_URL)
      .post('/api/projects/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: testProjectPath });

    encodedProjectName = createRes.body.project?.name || 'test-session-title-tmp';
    testUtils.trackTestProject(encodedProjectName);

    // Create a session via internal API
    const sessionRes = await request(testUtils.TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .send({
        projectPath: testProjectPath,
        message: 'echo test',
        provider: 'claude',
      });

    if (sessionRes.status === 200) {
      appSessionId = sessionRes.body.appSessionId || null;

      // If no appSessionId immediately, poll the request status
      if (!appSessionId && sessionRes.body.requestId) {
        // Wait briefly for session creation
        await new Promise((r) => setTimeout(r, 2000));
        const statusRes = await request(testUtils.TEST_CONFIG.BASE_URL)
          .get(`/api/internal/sessions/request/${sessionRes.body.requestId}`)
          .set('Authorization', `Bearer ${token}`);
        if (statusRes.body.appSessionId) {
          appSessionId = statusRes.body.appSessionId;
        }
      }
    }
  }, 15000);

  afterAll(async () => {
    try {
      fs.rmSync(testProjectPath, { recursive: true, force: true });
    } catch (_e) {
      // Ignore
    }
  });

  it('should reject without authentication', async () => {
    const res = await request(testUtils.TEST_CONFIG.BASE_URL)
      .put(`/api/projects/${encodedProjectName}/sessions/${appSessionId || 'fake-id'}/title`)
      .send({ title: 'My Tag' })
      .expect(401);

    expect(res.body).toHaveProperty('error');
  });

  it('should return 404 for non-existent session', async () => {
    const res = await request(testUtils.TEST_CONFIG.BASE_URL)
      .put(`/api/projects/${encodedProjectName}/sessions/nonexistent-session-id/title`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'test' })
      .expect(404);

    expect(res.body).toHaveProperty('error');
  });

  it('should set a title tag on a session when it exists', async () => {
    if (!appSessionId) {
      // Can't test success path without a real app session
      console.warn('Skipping: no appSessionId available from session creation');
      return;
    }

    const res = await request(testUtils.TEST_CONFIG.BASE_URL)
      .put(`/api/projects/${encodedProjectName}/sessions/${appSessionId}/title`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'my-tag' })
      .expect(200);

    expect(res.body).toHaveProperty('success', true);
  });

  it('should clear title when empty string is sent', async () => {
    if (!appSessionId) {
      console.warn('Skipping: no appSessionId available');
      return;
    }

    const res = await request(testUtils.TEST_CONFIG.BASE_URL)
      .put(`/api/projects/${encodedProjectName}/sessions/${appSessionId}/title`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: '' })
      .expect(200);

    expect(res.body).toHaveProperty('success', true);
  });
});
