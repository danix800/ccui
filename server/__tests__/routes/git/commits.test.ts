import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Git commits routes', () => {
  let token: string;
  let testGitRepo: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();

    testGitRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-git-commits-')));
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

  describe('GET /api/git/commits', () => {
    it('should return commit history', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commits')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName })
        .expect(200);

      expect(res.body).toHaveProperty('commits');
      expect(Array.isArray(res.body.commits)).toBe(true);
      expect(res.body.commits.length).toBeGreaterThan(0);
      expect(res.body.commits[0]).toHaveProperty('hash');
      expect(res.body.commits[0]).toHaveProperty('message');
    });

    it('should respect limit param', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commits')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName, limit: 1 })
        .expect(200);

      expect(res.body.commits.length).toBeLessThanOrEqual(1);
    });

    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commits')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commits')
        .query({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('GET /api/git/commit-diff', () => {
    it('should return diff for a commit hash', async () => {
      const commitsRes = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commits')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName });

      const hash = commitsRes.body.commits?.[0]?.hash;
      if (!hash) return;

      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commit-diff')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName, commit: hash })
        .expect(200);

      expect(res.body).toHaveProperty('diff');
    });

    it('should return 400 when params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/commit-diff')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('POST /api/git/commit', () => {
    it('should return 400 when required params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/commit')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/commit')
        .send({ project: encodedProjectName, message: 'test', files: ['hello.txt'] })
        .expect(401);
    });
  });

  describe('POST /api/git/generate-commit-message', () => {
    it('should return 400 when required params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/generate-commit-message')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 for invalid provider', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/generate-commit-message')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName, files: ['hello.txt'], provider: 'invalid' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });
});
