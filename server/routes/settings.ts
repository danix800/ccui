import express from 'express';

import { apiKeysDb, credentialsDb } from '../database/db.js';

import type { Request, Response } from 'express';

const router = express.Router();

// Helper type to access user from request (set by auth middleware)
type UserInfo = {
  id: number;
  username: string;
};

// ===============================
// API Keys Management
// ===============================

// Get all API keys for the authenticated user
router.get('/api-keys', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const apiKeys = apiKeysDb.getApiKeys(user.id);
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
router.post('/api-keys', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { keyName } = req.body as { keyName?: string };

    if (!keyName || !keyName.trim()) {
      res.status(400).json({ error: 'Key name is required' });
      return;
    }

    const result = apiKeysDb.createApiKey(user.id, keyName.trim());
    res.json({
      success: true,
      apiKey: result,
    });
  } catch (error) {
    console.error('Error creating API key:', error);
    res.status(500).json({ error: 'Failed to create API key' });
  }
});

// Delete an API key
router.delete('/api-keys/:keyId', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { keyId } = req.params;
    const success = apiKeysDb.deleteApiKey(user.id, parseInt(keyId));

    if (success) {
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'API key not found' });
    }
  } catch (error) {
    console.error('Error deleting API key:', error);
    res.status(500).json({ error: 'Failed to delete API key' });
  }
});

// Toggle API key active status
router.patch('/api-keys/:keyId/toggle', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { keyId } = req.params;
    const { isActive } = req.body as { isActive?: boolean };

    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'isActive must be a boolean' });
      return;
    }

    const success = apiKeysDb.toggleApiKey(user.id, parseInt(keyId), isActive);

    if (success) {
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'API key not found' });
    }
  } catch (error) {
    console.error('Error toggling API key:', error);
    res.status(500).json({ error: 'Failed to toggle API key' });
  }
});

// ===============================
// Generic Credentials Management
// ===============================

// Get all credentials for the authenticated user (optionally filtered by type)
router.get('/credentials', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { type } = req.query as { type?: string };
    const credentials = credentialsDb.getCredentials(user.id, type || null);
    // Don't send the actual credential values for security
    res.json({ credentials });
  } catch (error) {
    console.error('Error fetching credentials:', error);
    res.status(500).json({ error: 'Failed to fetch credentials' });
  }
});

// Create a new credential
router.post('/credentials', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { credentialName, credentialType, credentialValue, description } = req.body as {
      credentialName?: string;
      credentialType?: string;
      credentialValue?: string;
      description?: string;
    };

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
      user.id,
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
});

// Delete a credential
router.delete('/credentials/:credentialId', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { credentialId } = req.params;
    const success = credentialsDb.deleteCredential(user.id, parseInt(credentialId));

    if (success) {
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'Credential not found' });
    }
  } catch (error) {
    console.error('Error deleting credential:', error);
    res.status(500).json({ error: 'Failed to delete credential' });
  }
});

// Toggle credential active status
router.patch(
  '/credentials/:credentialId/toggle',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const { credentialId } = req.params;
      const { isActive } = req.body as { isActive?: boolean };

      if (typeof isActive !== 'boolean') {
        res.status(400).json({ error: 'isActive must be a boolean' });
        return;
      }

      const success = credentialsDb.toggleCredential(user.id, parseInt(credentialId), isActive);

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
