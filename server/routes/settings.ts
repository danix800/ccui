import express, { Request, Response } from 'express';
import { apiKeysDb, credentialsDb } from '../database/db.js';

const router = express.Router();

interface AuthenticatedRequest extends Request {
  user: {
    id: number;
    username: string;
  };
}

interface CreateApiKeyRequestBody {
  keyName: string;
}

interface ToggleApiKeyRequestBody {
  isActive: boolean;
}

interface CreateCredentialRequestBody {
  credentialName: string;
  credentialType: string;
  credentialValue: string;
  description?: string;
}

interface ToggleCredentialRequestBody {
  isActive: boolean;
}

interface CredentialsQueryParams {
  type?: string;
}

// ===============================
// API Keys Management
// ===============================

// Get all API keys for the authenticated user
router.get('/api-keys', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const apiKeys = apiKeysDb.getApiKeys(req.user.id);
    // Don't send the full API key in the list for security
    const sanitizedKeys = apiKeys.map((key) => ({
      ...key,
      api_key: key.api_key.substring(0, 10) + '...',
    }));
    res.json({ apiKeys: sanitizedKeys });
  } catch (error) {
    console.error('Error fetching API keys:', error);
    res.status(500).json({ error: 'Failed to fetch API keys' });
  }
});

// Create a new API key
router.post(
  '/api-keys',
  async (
    req: AuthenticatedRequest<
      Record<string, unknown>,
      Record<string, unknown>,
      CreateApiKeyRequestBody
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { keyName } = req.body;

      if (!keyName || !keyName.trim()) {
        res.status(400).json({ error: 'Key name is required' });
        return;
      }

      const result = apiKeysDb.createApiKey(req.user.id, keyName.trim());
      res.json({
        success: true,
        apiKey: result,
      });
    } catch (error) {
      console.error('Error creating API key:', error);
      res.status(500).json({ error: 'Failed to create API key' });
    }
  }
);

// Delete an API key
router.delete(
  '/api-keys/:keyId',
  async (req: AuthenticatedRequest<{ keyId: string }>, res: Response): Promise<void> => {
    try {
      const { keyId } = req.params;
      const success = apiKeysDb.deleteApiKey(req.user.id, parseInt(keyId));

      if (success) {
        res.json({ success: true });
      } else {
        res.status(404).json({ error: 'API key not found' });
      }
    } catch (error) {
      console.error('Error deleting API key:', error);
      res.status(500).json({ error: 'Failed to delete API key' });
    }
  }
);

// Toggle API key active status
router.patch(
  '/api-keys/:keyId/toggle',
  async (
    req: AuthenticatedRequest<{ keyId: string }, Record<string, unknown>, ToggleApiKeyRequestBody>,
    res: Response
  ): Promise<void> => {
    try {
      const { keyId } = req.params;
      const { isActive } = req.body;

      if (typeof isActive !== 'boolean') {
        res.status(400).json({ error: 'isActive must be a boolean' });
        return;
      }

      const success = apiKeysDb.toggleApiKey(req.user.id, parseInt(keyId), isActive);

      if (success) {
        res.json({ success: true });
      } else {
        res.status(404).json({ error: 'API key not found' });
      }
    } catch (error) {
      console.error('Error toggling API key:', error);
      res.status(500).json({ error: 'Failed to toggle API key' });
    }
  }
);

// ===============================
// Generic Credentials Management
// ===============================

// Get all credentials for the authenticated user (optionally filtered by type)
router.get(
  '/credentials',
  async (
    req: AuthenticatedRequest<
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
      CredentialsQueryParams
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { type } = req.query;
      const credentials = credentialsDb.getCredentials(req.user.id, type || null);
      // Don't send the actual credential values for security
      res.json({ credentials });
    } catch (error) {
      console.error('Error fetching credentials:', error);
      res.status(500).json({ error: 'Failed to fetch credentials' });
    }
  }
);

// Create a new credential
router.post(
  '/credentials',
  async (
    req: AuthenticatedRequest<
      Record<string, unknown>,
      Record<string, unknown>,
      CreateCredentialRequestBody
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { credentialName, credentialType, credentialValue, description } = req.body;

      if (!credentialName || !credentialName.trim()) {
        res.status(400).json({ error: 'Credential name is required' });
        return;
      }

      if (!credentialType || !credentialType.trim()) {
        res.status(400).json({ error: 'Credential type is required' });
        return;
      }

      if (!credentialValue || !credentialValue.trim()) {
        res.status(400).json({ error: 'Credential value is required' });
        return;
      }

      const result = credentialsDb.createCredential(
        req.user.id,
        credentialName.trim(),
        credentialType.trim(),
        credentialValue.trim(),
        description?.trim() || null
      );

      res.json({
        success: true,
        credential: result,
      });
    } catch (error) {
      console.error('Error creating credential:', error);
      res.status(500).json({ error: 'Failed to create credential' });
    }
  }
);

// Delete a credential
router.delete(
  '/credentials/:credentialId',
  async (req: AuthenticatedRequest<{ credentialId: string }>, res: Response): Promise<void> => {
    try {
      const { credentialId } = req.params;
      const success = credentialsDb.deleteCredential(req.user.id, parseInt(credentialId));

      if (success) {
        res.json({ success: true });
      } else {
        res.status(404).json({ error: 'Credential not found' });
      }
    } catch (error) {
      console.error('Error deleting credential:', error);
      res.status(500).json({ error: 'Failed to delete credential' });
    }
  }
);

// Toggle credential active status
router.patch(
  '/credentials/:credentialId/toggle',
  async (
    req: AuthenticatedRequest<
      { credentialId: string },
      Record<string, unknown>,
      ToggleCredentialRequestBody
    >,
    res: Response
  ): Promise<void> => {
    try {
      const { credentialId } = req.params;
      const { isActive } = req.body;

      if (typeof isActive !== 'boolean') {
        res.status(400).json({ error: 'isActive must be a boolean' });
        return;
      }

      const success = credentialsDb.toggleCredential(req.user.id, parseInt(credentialId), isActive);

      if (success) {
        res.json({ success: true });
      } else {
        res.status(404).json({ error: 'Credential not found' });
      }
    } catch (error) {
      console.error('Error toggling credential:', error);
      res.status(500).json({ error: 'Failed to toggle credential' });
    }
  }
);

export default router;
