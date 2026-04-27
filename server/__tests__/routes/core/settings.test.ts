import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Settings routes', () => {
  let token: string;
  let createdApiKeyId: string;
  let createdCredentialId: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/settings/api-keys', () => {
    it('should return list of API keys', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/api-keys')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('apiKeys');
      expect(Array.isArray(res.body.apiKeys)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/settings/api-keys').expect(401);
    });
  });

  describe('POST /api/settings/api-keys', () => {
    it('should create a new API key', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/api-keys')
        .set('Authorization', `Bearer ${token}`)
        .send({ keyName: 'Test Key' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('apiKey');
      createdApiKeyId = res.body.apiKey?.id;
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/api-keys')
        .send({ keyName: 'Test Key' })
        .expect(401);
    });
  });

  describe('PATCH /api/settings/api-keys/:keyId/toggle', () => {
    it('should toggle API key status', async () => {
      expect(createdApiKeyId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .patch(`/api/settings/api-keys/${createdApiKeyId}/toggle`)
        .set('Authorization', `Bearer ${token}`)
        .send({ isActive: false })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .patch('/api/settings/api-keys/123/toggle')
        .send({ isActive: true })
        .expect(401);
    });
  });

  describe('DELETE /api/settings/api-keys/:keyId', () => {
    it('should delete an API key', async () => {
      expect(createdApiKeyId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/settings/api-keys/${createdApiKeyId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/settings/api-keys/123')
        .expect(401);
    });
  });

  describe('GET /api/settings/credentials', () => {
    it('should return credentials list', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/credentials')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('credentials');
      expect(Array.isArray(res.body.credentials)).toBe(true);
    });

    it('should filter by type', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/credentials')
        .set('Authorization', `Bearer ${token}`)
        .query({ type: 'api_key' })
        .expect(200);

      expect(res.body).toHaveProperty('credentials');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/settings/credentials').expect(401);
    });
  });

  describe('POST /api/settings/credentials', () => {
    it('should create a new credential', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/credentials')
        .set('Authorization', `Bearer ${token}`)
        .send({
          credentialName: 'Test Credential',
          credentialType: 'api_key',
          credentialValue: 'test-value-123',
        })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('credential');
      createdCredentialId = res.body.credential?.id;
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/credentials')
        .send({ credentialName: 'Test', credentialType: 'api_key', credentialValue: 'val' })
        .expect(401);
    });
  });

  describe('DELETE /api/settings/credentials/:credentialId', () => {
    it('should delete a credential', async () => {
      expect(createdCredentialId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/settings/credentials/${createdCredentialId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/settings/credentials/123')
        .expect(401);
    });
  });

  describe('GET /api/settings/ntfy', () => {
    it('should return ntfy configuration', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/ntfy')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('enabled');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/settings/ntfy').expect(401);
    });
  });

  describe('GET /api/settings/provider-settings', () => {
    it('should return provider settings (possibly null if not yet saved)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/provider-settings')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('settings');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/provider-settings')
        .expect(401);
    });
  });

  describe('POST /api/settings/provider-settings', () => {
    it('should save and return provider settings', async () => {
      const settings = {
        claude: {
          allowedTools: ['Bash(npm:*)', 'Read'],
          disallowedTools: ['Bash(rm:*)'],
          skipPermissions: false,
        },
        cursor: { allowedCommands: [], disallowedCommands: [], skipPermissions: false },
        codex: { permissionMode: 'normal' },
      };

      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/provider-settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ settings })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('settings');
      expect(res.body.settings.claude.allowedTools).toEqual(['Bash(npm:*)', 'Read']);
    });

    it('should persist settings across GET requests', async () => {
      // Read back what we just saved
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/provider-settings')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body.settings).toBeDefined();
      expect(res.body.settings.claude.allowedTools).toContain('Bash(npm:*)');
      expect(res.body.settings.claude.disallowedTools).toContain('Bash(rm:*)');
    });

    it('should return 400 when settings object is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/provider-settings')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 when settings is not an object', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/provider-settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ settings: 'not-an-object' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/settings/provider-settings')
        .send({ settings: {} })
        .expect(401);
    });
  });

  describe('GET /api/settings/dingtalk', () => {
    it('should return DingTalk configuration', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/dingtalk')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('enabled');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/settings/dingtalk').expect(401);
    });
  });

  describe('GET /api/settings/dingtalk/stream', () => {
    it('should return DingTalk Stream configuration', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/dingtalk/stream')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/dingtalk/stream')
        .expect(401);
    });
  });

  describe('GET /api/settings/knowledge', () => {
    it('should return knowledge injection config', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/settings/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('configs');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/settings/knowledge').expect(401);
    });
  });

  describe('PUT /api/settings/knowledge', () => {
    it('should update knowledge config', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/settings/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .send({ configs: {} })
        .expect(200);

      expect(res.body).toHaveProperty('configs');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/settings/knowledge')
        .send({ configs: {} })
        .expect(401);
    });
  });

  describe('DELETE /api/settings/knowledge', () => {
    it('should reset knowledge config to defaults', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/settings/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('configs');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).delete('/api/settings/knowledge').expect(401);
    });
  });
});
