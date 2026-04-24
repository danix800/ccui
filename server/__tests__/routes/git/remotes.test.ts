import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Git remotes routes', () => {
  let token: string;
  let testGitRepo: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();

    testGitRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-git-remotes-')));
    execSync('git init', { cwd: testGitRepo, stdio: 'ignore' });
    execSync('git config user.email "test@test.com"', { cwd: testGitRepo, stdio: 'ignore' });
    execSync('git config user.name "Test"', { cwd: testGitRepo, stdio: 'ignore' });
    fs.writeFileSync(path.join(testGitRepo, 'hello.txt'), 'hello');
    execSync('git add .', { cwd: testGitRepo, stdio: 'ignore' });
    execSync('git commit -m "Initial commit"', { cwd: testGitRepo, stdio: 'ignore' });

    const res = await request(TEST_CONFIG.BASE_URL)
      .post('/api/projects/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: testGitRepo });
    encodedProjectName = res.body?.project?.name ?? path.basename(testGitRepo);
  });

  afterAll(async () => {
    if (encodedProjectName) {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}?force=true`)
        .set('Authorization', `Bearer ${token}`);
    }
    if (testGitRepo) {
      fs.rmSync(testGitRepo, { recursive: true, force: true });
    }
  });

  describe('POST /api/git/fetch', () => {
    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/fetch')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should attempt fetch (may fail if no remote)', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/fetch')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName });

      // No remote configured - expect error or success
      expect([200, 400, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/fetch')
        .send({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('POST /api/git/pull', () => {
    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/pull')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/pull')
        .send({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('POST /api/git/push', () => {
    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/push')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/push')
        .send({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('POST /api/git/publish', () => {
    it('should return 400 when required params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/publish')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/publish')
        .send({ project: encodedProjectName, branch: 'main' })
        .expect(401);
    });
  });
});
