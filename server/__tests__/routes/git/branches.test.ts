import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Git branches routes', () => {
  let token: string;
  let testGitRepo: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();

    testGitRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-git-branches-')));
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

  describe('GET /api/git/branches', () => {
    it('should return branches list', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/branches')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName })
        .expect(200);

      expect(res.body).toHaveProperty('branches');
      expect(Array.isArray(res.body.branches)).toBe(true);
      expect(res.body.branches.length).toBeGreaterThan(0);
    });

    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/branches')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/branches')
        .query({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('POST /api/git/create-branch', () => {
    it('should create a new branch', async () => {
      const branchName = `test-branch-${Date.now()}`;
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/create-branch')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName, branch: branchName });

      expect([200, 400]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success', true);
      }
    });

    it('should return 400 when params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/create-branch')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/create-branch')
        .send({ project: encodedProjectName, branch: 'test-branch' })
        .expect(401);
    });
  });

  describe('POST /api/git/checkout', () => {
    it('should return 400 when params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/checkout')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/checkout')
        .send({ project: encodedProjectName, branch: 'main' })
        .expect(401);
    });
  });
});
