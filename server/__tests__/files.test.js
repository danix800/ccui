import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
const { promises: fsPromises } = fs;
const { TEST_CONFIG } = global.testUtils;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Files API', () => {
  let token;
  let testProjectPath;
  let testProjectName;

  beforeAll(async () => {
    token = await global.testUtils.getAuthToken();
    testProjectName = 'test-files-project';
    testProjectPath = path.join(__dirname, '../../test-files-temp');

    // Create a temporary test project directory with files
    try {
      await fsPromises.mkdir(testProjectPath, { recursive: true });
      await fsPromises.mkdir(path.join(testProjectPath, 'subdir'), { recursive: true });

      // Create test files
      await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Hello World!');
      await fsPromises.writeFile(path.join(testProjectPath, 'README.md'), '# Test Project\n\nThis is a test.');
      await fsPromises.writeFile(path.join(testProjectPath, 'subdir', 'nested.js'), 'console.log("nested");');

      // Create test project
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName,
          path: testProjectPath
        });
    } catch (error) {
      console.warn('Setup warning:', error.message);
    }
  });

  afterAll(async () => {
    // Cleanup test project and directory
    try {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}`)
        .set('Authorization', `Bearer ${token}`);
      await fsPromises.rmdir(testProjectPath, { recursive: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  describe('GET /api/projects/:projectName/files', () => {
    it('should return file tree with valid authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThan(0);

      // Check file tree structure
      const testFile = response.body.find(item => item.name === 'test.txt');
      expect(testFile).toBeDefined();
      expect(testFile).toHaveProperty('type', 'file');
      expect(testFile).toHaveProperty('size');
      expect(testFile).toHaveProperty('modified');
      expect(testFile).toHaveProperty('permissions');

      const subdir = response.body.find(item => item.name === 'subdir');
      expect(subdir).toBeDefined();
      expect(subdir).toHaveProperty('type', 'directory');
      expect(subdir).toHaveProperty('children');
      expect(Array.isArray(subdir.children)).toBe(true);
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/nonexistent-project/files')
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(response.status);
      if (response.status !== 200) {
        expect(response.body).toHaveProperty('error');
      }
    });

    it('should support path parameter for subdirectories', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files`)
        .query({ path: 'subdir' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);

      if (response.body.length > 0) {
        const nestedFile = response.body.find(item => item.name === 'nested.js');
        expect(nestedFile).toBeDefined();
        expect(nestedFile).toHaveProperty('type', 'file');
      }
    });
  });

  describe('GET /api/projects/:projectName/file', () => {
    it('should read file content with valid path', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'test.txt' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.text).toBe('Hello World!');
    });

    it('should read markdown file content', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'README.md' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.text).toContain('# Test Project');
      expect(response.text).toContain('This is a test.');
    });

    it('should read nested file content', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'subdir/nested.js' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.text).toContain('console.log("nested");');
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'test.txt' })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle missing path parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toContain('path');
    });

    it('should handle non-existent file', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'nonexistent.txt' })
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(response.status);
      if (response.status !== 200) {
        expect(response.body).toHaveProperty('error');
      }
    });

    it('should handle attempt to read directory as file', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/file`)
        .query({ path: 'subdir' })
        .set('Authorization', `Bearer ${token}`);

      expect([400, 500]).toContain(response.status);
      if (response.status !== 200) {
        expect(response.body).toHaveProperty('error');
      }
    });
  });

  describe('PUT /api/projects/:projectName/file', () => {
    const testContent = 'Updated content from test';

    afterEach(async () => {
      // Restore original content
      try {
        await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Hello World!');
      } catch (error) {
        // Ignore restore errors
      }
    });

    it('should save file content with valid data', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${testProjectName}/file`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          path: 'test.txt',
          content: testContent
        })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);

      // Verify content was saved
      const fileContent = await fsPromises.readFile(path.join(testProjectPath, 'test.txt'), 'utf8');
      expect(fileContent).toBe(testContent);
    });

    it('should create new file when saving to non-existent path', async () => {
      const newFilePath = 'newfile.txt';
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${testProjectName}/file`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          path: newFilePath,
          content: testContent
        })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);

      // Verify new file was created
      const fileContent = await fsPromises.readFile(path.join(testProjectPath, newFilePath), 'utf8');
      expect(fileContent).toBe(testContent);

      // Cleanup
      await fsPromises.unlink(path.join(testProjectPath, newFilePath));
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${testProjectName}/file`)
        .send({
          path: 'test.txt',
          content: testContent
        })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle missing path parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${testProjectName}/file`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          content: testContent
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle missing content parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${testProjectName}/file`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          path: 'test.txt'
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/projects/:projectName/files/content', () => {
    it('should serve binary file content', async () => {
      // Create a simple binary-like file
      const binaryPath = path.join(testProjectPath, 'binary.bin');
      const binaryContent = Buffer.from([0x48, 0x65, 0x6C, 0x6C, 0x6F]); // "Hello" in hex
      await fsPromises.writeFile(binaryPath, binaryContent);

      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files/content`)
        .query({ path: 'binary.bin' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.length).toBeGreaterThan(0);

      // Cleanup
      await fsPromises.unlink(binaryPath);
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files/content`)
        .query({ path: 'test.txt' })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle missing path parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files/content`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle non-existent file', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/files/content`)
        .query({ path: 'nonexistent.bin' })
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(response.status);
    });
  });
});