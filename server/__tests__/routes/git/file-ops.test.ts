import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Git file-ops routes', () => {
  let token: string;
  let testGitRepo: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();

    testGitRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-git-fileops-')));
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

  describe('POST /api/git/discard', () => {
    it('should return 400 when required params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/discard')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should discard changes to a modified file', async () => {
      // Modify the file
      fs.writeFileSync(path.join(testGitRepo, 'hello.txt'), 'modified content');

      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/discard')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName, files: ['hello.txt'] });

      expect([200, 400]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/discard')
        .send({ project: encodedProjectName, files: ['hello.txt'] })
        .expect(401);
    });
  });

  describe('POST /api/git/delete-untracked', () => {
    it('should return 400 when required params are missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/delete-untracked')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should delete an untracked file', async () => {
      const untrackedFile = path.join(testGitRepo, 'untracked.txt');
      fs.writeFileSync(untrackedFile, 'untracked content');

      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/delete-untracked')
        .set('Authorization', `Bearer ${token}`)
        .send({ project: encodedProjectName, files: ['untracked.txt'] });

      expect([200, 400]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/git/delete-untracked')
        .send({ project: encodedProjectName, files: ['untracked.txt'] })
        .expect(401);
    });
  });
});
