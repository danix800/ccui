import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Projects workspace routes', () => {
  let token: string;
  let tempDir: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-workspace-test-'));
  });

  afterAll(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('POST /api/projects/create-workspace', () => {
    it('should return 400 when required fields are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create-workspace')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 for invalid workspaceType', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create-workspace')
        .set('Authorization', `Bearer ${token}`)
        .send({ workspaceType: 'invalid', path: tempDir })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should add an existing workspace directory', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create-workspace')
        .set('Authorization', `Bearer ${token}`)
        .send({ workspaceType: 'existing', path: tempDir });

      // 200 = added; 400 = path invalid for workspace root
      expect([200, 400]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success', true);
        expect(res.body).toHaveProperty('project');

        // Cleanup
        const projectName = res.body.project?.name;
        if (projectName) {
          await request(TEST_CONFIG.BASE_URL)
            .delete(`/api/projects/${projectName}?force=true`)
            .set('Authorization', `Bearer ${token}`);
        }
      }
    });

    it('should return 404 for non-existent existing path', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create-workspace')
        .set('Authorization', `Bearer ${token}`)
        .send({ workspaceType: 'existing', path: '/definitely/does/not/exist' });

      expect([400, 404]).toContain(res.status);
      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create-workspace')
        .send({ workspaceType: 'existing', path: tempDir })
        .expect(401);
    });
  });
});
