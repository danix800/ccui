import express from 'express';

import { apiKeysDb, credentialsDb, userDb } from '@server/database/db';
import { sendTestNotification } from '@server/notifications/events';
import { toAPIKeyViewModel } from '@shared/models/core/settings';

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
    // Use view model for sanitized response
    const sanitizedKeys = apiKeys.map(toAPIKeyViewModel);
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
    // Credentials are already sanitized by the view model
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

// ===============================
// Ntfy Notification Settings
// ===============================

// Get ntfy configuration (never returns auth_token plaintext)
router.get('/ntfy', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const config = userDb.getNtfyConfig(user.id);
    res.json({
      enabled: !!config?.ntfy_enabled,
      server_url: config?.ntfy_server_url || '',
      topic: config?.ntfy_topic || '',
      has_token: !!config?.ntfy_auth_token,
      events: config?.ntfy_events
        ? JSON.parse(config.ntfy_events)
        : {
            permission_request: true,
            session_completed: true,
            session_error: true,
          },
    });
  } catch (error) {
    console.error('Error fetching ntfy config:', error);
    res.status(500).json({ error: 'Failed to fetch ntfy configuration' });
  }
});

// Save ntfy configuration
router.post('/ntfy', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { server_url, topic, auth_token, events } = req.body as {
      server_url?: string;
      topic?: string;
      auth_token?: string | null;
      events?: Record<string, boolean>;
    };

    // If auth_token is undefined, preserve existing token
    let tokenToSave: string | null;
    if (auth_token === undefined) {
      const existing = userDb.getNtfyConfig(user.id);
      tokenToSave = existing?.ntfy_auth_token ?? null;
    } else {
      tokenToSave = auth_token || null;
    }

    userDb.updateNtfyConfig(
      user.id,
      server_url || null,
      topic || null,
      tokenToSave,
      events ? JSON.stringify(events) : null
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error saving ntfy config:', error);
    res.status(500).json({ error: 'Failed to save ntfy configuration' });
  }
});

// Toggle ntfy enabled/disabled
router.patch('/ntfy/enabled', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { enabled } = req.body as { enabled?: boolean };

    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean' });
      return;
    }

    userDb.updateNtfyEnabled(user.id, enabled);
    res.json({ success: true, enabled });
  } catch (error) {
    console.error('Error toggling ntfy enabled:', error);
    res.status(500).json({ error: 'Failed to toggle ntfy' });
  }
});

// Send test notification
router.post('/ntfy/test', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const config = userDb.getNtfyConfig(user.id);

    if (!config?.ntfy_topic) {
      res.status(400).json({ error: 'ntfy topic is not configured' });
      return;
    }

    const result = await sendTestNotification(
      config.ntfy_server_url ?? null,
      config.ntfy_topic,
      config.ntfy_auth_token ?? null
    );

    if (result.success) {
      res.json({ success: true, message: 'Test notification sent' });
    } else {
      res.status(502).json({
        error: `ntfy server error: ${result.error || 'unknown'}`,
      });
    }
  } catch (error) {
    console.error('Error sending test notification:', error);
    res.status(500).json({ error: 'Failed to send test notification' });
  }
});

export default router;
