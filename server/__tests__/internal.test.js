import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
const { promises: fsPromises } = fs;
const { TEST_CONFIG } = global.testUtils;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Internal API (Localhost Only)', () => {
  let testProjectPath;
  let testProjectName;

  beforeAll(async () => {
    testProjectName = 'test-internal-project';
    testProjectPath = path.join(__dirname, '../../test-internal-temp');

    // Create a temporary test project directory
    try {
      await fsPromises.mkdir(testProjectPath, { recursive: true });
      await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Internal test file');
    } catch (error) {
      console.warn('Setup warning:', error.message);
    }
  });

  afterAll(async () => {
    // Cleanup test directory
    try {
      await fsPromises.rmdir(testProjectPath, { recursive: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  describe('Project Management - Internal', () => {
    describe('GET /api/internal/projects', () => {
      it('should return list of projects (localhost only)', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/projects')
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);

        // Each project should have expected properties
        response.body.forEach(project => {
          expect(project).toHaveProperty('name');
          expect(project).toHaveProperty('displayName');
          expect(project).toHaveProperty('fullPath');
          expect(project).toHaveProperty('sessionCount');
          expect(project).toHaveProperty('lastActivity');
        });
      });
    });

    describe('POST /api/internal/projects/add', () => {
      afterEach(async () => {
        // Cleanup test project
        try {
          await request(TEST_CONFIG.BASE_URL)
            .delete(`/api/internal/projects/${testProjectName}`)
            .expect([200, 404]);
        } catch (error) {
          // Ignore cleanup errors
        }
      });

      it('should add project successfully', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({
            projectPath: testProjectPath
          })
          .expect(200);

        expect(response.body).toHaveProperty('success', true);
        expect(response.body).toHaveProperty('project');
        expect(response.body.project).toHaveProperty('fullPath', testProjectPath);
      });

      it('should reject invalid project path', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({
            projectPath: '/nonexistent/invalid/path'
          });

        expect(response.status).toBeGreaterThanOrEqual(400);
        expect(response.body).toHaveProperty('error');
      });

      it('should handle missing projectPath parameter', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({})
          .expect(400);

        expect(response.body).toHaveProperty('error');
      });
    });

    describe('GET /api/internal/projects/:projectName/sessions', () => {
      beforeAll(async () => {
        // Add test project
        await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({ projectPath: testProjectPath });
      });

      afterAll(async () => {
        // Cleanup test project
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/internal/projects/${testProjectName}`);
      });

      it('should return sessions for existing project', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get(`/api/internal/projects/${testProjectName}/sessions`)
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);

        // Each session should have expected properties
        response.body.forEach(session => {
          expect(session).toHaveProperty('id');
          expect(session).toHaveProperty('timestamp');
          expect(session).toHaveProperty('messageCount');
          expect(session).toHaveProperty('preview');
        });
      });

      it('should return empty array for non-existent project', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/projects/nonexistent-project/sessions')
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
        expect(response.body).toHaveLength(0);
      });
    });

    describe('DELETE /api/internal/projects/:projectName', () => {
      beforeEach(async () => {
        // Add test project
        await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({ projectPath: testProjectPath });
      });

      it('should delete project successfully', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/internal/projects/${testProjectName}`)
          .expect(200);

        expect(response.body).toHaveProperty('success', true);
      });

      it('should handle deletion of non-existent project', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .delete('/api/internal/projects/nonexistent-project');

        expect([200, 404]).toContain(response.status);
      });
    });
  });

  describe('Session Management - Internal', () => {
    describe('GET /api/internal/active-sessions', () => {
      it('should return active sessions structure', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/active-sessions')
          .expect(200);

        expect(response.body).toHaveProperty('claude');
        expect(response.body).toHaveProperty('cursor');
        expect(response.body).toHaveProperty('codex');
        expect(Array.isArray(response.body.claude)).toBe(true);
        expect(Array.isArray(response.body.cursor)).toBe(true);
        expect(Array.isArray(response.body.codex)).toBe(true);
      });
    });

    describe('POST /api/internal/sessions/create', () => {
      beforeAll(async () => {
        // Add test project
        await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/projects/add')
          .send({ projectPath: testProjectPath });
      });

      afterAll(async () => {
        // Cleanup test project
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/internal/projects/${testProjectName}`);
      });

      it('should handle session creation request', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/create')
          .send({
            projectPath: testProjectPath,
            initialMessage: 'Hello from internal API test',
            model: 'claude-sonnet-4-20250514',
            permissionMode: 'auto_safe'
          });

        // Session creation might succeed or fail depending on Claude API availability
        expect([200, 400, 500]).toContain(response.status);

        if (response.status === 200) {
          expect(response.body).toHaveProperty('requestId');
          expect(response.body).toHaveProperty('status');
        } else {
          expect(response.body).toHaveProperty('error');
        }
      });

      it('should reject creation with missing parameters', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/create')
          .send({
            initialMessage: 'Hello'
            // Missing projectPath
          })
          .expect(400);

        expect(response.body).toHaveProperty('error');
      });
    });

    describe('POST /api/internal/sessions/:sessionId/abort', () => {
      it('should handle abort request for non-existent session', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/nonexistent-session/abort');

        expect([200, 404]).toContain(response.status);
      });

      it('should accept abort request with valid format', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/test-session-789/abort');

        expect([200, 404]).toContain(response.status);
      });
    });

    describe('POST /api/internal/sessions/:sessionId/summary', () => {
      it('should handle summary update for non-existent session', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/nonexistent-session/summary')
          .send({
            summary: 'Test summary'
          });

        expect([200, 404]).toContain(response.status);
      });

      it('should reject summary update with missing data', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/sessions/test-session/summary')
          .send({})
          .expect(400);

        expect(response.body).toHaveProperty('error');
      });
    });
  });

  describe('Master Messages - Internal', () => {
    describe('POST /api/internal/master/messages', () => {
      it('should create master message successfully', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/master/messages')
          .send({
            fromSessionId: 'test-session-123',
            fromProjectPath: testProjectPath,
            type: 'status_update',
            summary: 'Test message from internal API',
            priority: 'normal'
          })
          .expect(200);

        expect(response.body).toHaveProperty('success', true);
        expect(response.body).toHaveProperty('messageId');
        expect(typeof response.body.messageId).toBe('number');
      });

      it('should reject message with missing required fields', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/master/messages')
          .send({
            type: 'status_update',
            summary: 'Test message'
            // Missing fromSessionId and fromProjectPath
          })
          .expect(400);

        expect(response.body).toHaveProperty('error');
      });
    });

    describe('GET /api/internal/master/messages/pending', () => {
      it('should return pending messages structure', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/master/messages/pending')
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);

        // Each message should have expected properties
        response.body.forEach(message => {
          expect(message).toHaveProperty('id');
          expect(message).toHaveProperty('type');
          expect(message).toHaveProperty('summary');
          expect(message).toHaveProperty('priority');
          expect(message).toHaveProperty('status');
          expect(message).toHaveProperty('createdAt');
        });
      });

      it('should support query parameters', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/master/messages/pending')
          .query({ limit: 10, priority: 'high' })
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
      });
    });

    describe('GET /api/internal/master/messages/stats', () => {
      it('should return message statistics', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/master/messages/stats')
          .expect(200);

        expect(response.body).toHaveProperty('total');
        expect(response.body).toHaveProperty('pending');
        expect(response.body).toHaveProperty('handled');
        expect(typeof response.body.total).toBe('number');
        expect(typeof response.body.pending).toBe('number');
        expect(typeof response.body.handled).toBe('number');
      });
    });
  });

  describe('Orchestration Tasks - Internal', () => {
    const testTaskId = 'test-task-123';

    afterEach(async () => {
      // Cleanup test task
      try {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/internal/orchestration/tasks/${testTaskId}`);
      } catch (error) {
        // Ignore cleanup errors
      }
    });

    describe('POST /api/internal/orchestration/tasks', () => {
      it('should create orchestration task successfully', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/orchestration/tasks')
          .send({
            taskId: testTaskId,
            title: 'Test Orchestration Task',
            description: 'This is a test task for the internal API',
            priority: 'normal',
            phase: 1,
            projectPath: testProjectPath
          })
          .expect(200);

        expect(response.body).toHaveProperty('success', true);
        expect(response.body).toHaveProperty('task');
        expect(response.body.task).toHaveProperty('taskId', testTaskId);
        expect(response.body.task).toHaveProperty('title', 'Test Orchestration Task');
        expect(response.body.task).toHaveProperty('status', 'pending');
      });

      it('should reject task creation with missing taskId', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/orchestration/tasks')
          .send({
            title: 'Test Task',
            description: 'Test description'
            // Missing taskId
          })
          .expect(400);

        expect(response.body).toHaveProperty('error');
      });
    });

    describe('GET /api/internal/orchestration/tasks', () => {
      beforeEach(async () => {
        // Create test task
        await request(TEST_CONFIG.BASE_URL)
          .post('/api/internal/orchestration/tasks')
          .send({
            taskId: testTaskId,
            title: 'Test Task',
            description: 'Test task for listing',
            priority: 'normal'
          });
      });

      it('should return list of orchestration tasks', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/orchestration/tasks')
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);

        const testTask = response.body.find(task => task.taskId === testTaskId);
        if (testTask) {
          expect(testTask).toHaveProperty('taskId', testTaskId);
          expect(testTask).toHaveProperty('title', 'Test Task');
          expect(testTask).toHaveProperty('status');
          expect(testTask).toHaveProperty('priority');
          expect(testTask).toHaveProperty('createdAt');
        }
      });

      it('should support query parameters', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/orchestration/tasks')
          .query({ status: 'pending', phase: 1 })
          .expect(200);

        expect(Array.isArray(response.body)).toBe(true);
      });
    });

    describe('GET /api/internal/orchestration/stats', () => {
      it('should return orchestration statistics', async () => {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get('/api/internal/orchestration/stats')
          .expect(200);

        expect(response.body).toHaveProperty('totalTasks');
        expect(response.body).toHaveProperty('pendingTasks');
        expect(response.body).toHaveProperty('completedTasks');
        expect(response.body).toHaveProperty('failedTasks');
        expect(typeof response.body.totalTasks).toBe('number');
        expect(typeof response.body.pendingTasks).toBe('number');
        expect(typeof response.body.completedTasks).toBe('number');
        expect(typeof response.body.failedTasks).toBe('number');
      });
    });
  });
});