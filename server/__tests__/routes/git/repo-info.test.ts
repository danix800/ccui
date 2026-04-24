import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Git repo-info routes', () => {
  let token: string;
  let testGitRepo: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();

    // Use realpathSync: on macOS /var is a symlink to /private/var
    // git rev-parse returns the canonical path, but path.resolve does not
    testGitRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-git-test-')));
    execSync('git init', { cwd: testGitRepo, stdio: 'ignore' });
    execSync('git config user.email "test@test.com"', { cwd: testGitRepo, stdio: 'ignore' });
    execSync('git config user.name "Test"', { cwd: testGitRepo, stdio: 'ignore' });
    fs.writeFileSync(path.join(testGitRepo, 'hello.txt'), 'hello world');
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

  describe('GET /api/git/status', () => {
    it('should return git status for a valid git project', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/status')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName })
        .expect(200);

      expect(res.body).toHaveProperty('branch');
      expect(res.body).toHaveProperty('modified');
      expect(res.body).toHaveProperty('untracked');
      expect(Array.isArray(res.body.modified)).toBe(true);
      expect(Array.isArray(res.body.untracked)).toBe(true);
    });

    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/status')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/status')
        .query({ project: encodedProjectName })
        .expect(401);
    });
  });

  describe('GET /api/git/diff', () => {
    it('should return diff for a modified file', async () => {
      fs.writeFileSync(path.join(testGitRepo, 'hello.txt'), 'hello world modified');

      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/diff')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName, file: 'hello.txt' })
        .expect(200);

      expect(res.body).toHaveProperty('diff');
    });

    it('should return 400 when params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/diff')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/git/file-with-diff', () => {
    it('should return file content and diff info', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/file-with-diff')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName, file: 'hello.txt' })
        .expect(200);

      expect(res.body).toHaveProperty('currentContent');
      expect(res.body).toHaveProperty('isDeleted');
      expect(res.body).toHaveProperty('isUntracked');
    });

    it('should return 400 when params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/file-with-diff')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/git/remote-status', () => {
    it('should return remote status info for git project', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/remote-status')
        .set('Authorization', `Bearer ${token}`)
        .query({ project: encodedProjectName })
        .expect(200);

      expect(res.body).toHaveProperty('branch');
      expect(res.body).toHaveProperty('hasRemote');
    });

    it('should return 400 when project param is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/git/remote-status')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });
});
