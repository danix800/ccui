import express from 'express';

import { apiKeysDb, credentialsDb, userDb } from '@server/database/db';
import { sendTestDingTalkNotification, sendTestNotification } from '@server/notifications/events';
import { sendDingTalkCard } from '@server/notifications/stream-card-sender';
import {
  getCardTemplateId,
  getGroupConversationId,
  isStreamConnected,
  startStream,
  stopStream,
} from '@server/notifications/stream-client';
import {
  getAllConfigWithDefaults,
  setConfigValue,
  invalidateConfigCache,
  resetAllConfig,
} from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';
import { toAPIKeyViewModel } from '@shared/models/core/settings';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

// Inline default; mirrors DEFAULT_STREAM_EVENTS in @server/notifications/events.
// Keep these two in sync until/unless extracted to a shared constants module.
const STREAM_EVENTS_DEFAULT = {
  session_completed: true,
  session_error: true,
  permission_request: false,
  permission_card: true,
};
type StreamEventsShape = typeof STREAM_EVENTS_DEFAULT;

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
    log.error('Error fetching API keys', { err: error });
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
    log.error('Error creating API key', { err: error });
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
    log.error('Error deleting API key', { err: error });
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
    log.error('Error toggling API key', { err: error });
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
    log.error('Error fetching credentials', { err: error });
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
    log.error('Error creating credential', { err: error });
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
    log.error('Error deleting credential', { err: error });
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
      log.error('Error toggling credential', { err: error });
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
    log.error('Error fetching ntfy config', { err: error });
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
    log.error('Error saving ntfy config', { err: error });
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
    log.error('Error toggling ntfy enabled', { err: error });
    res.status(500).json({ error: 'Failed to toggle ntfy' });
  }
});

// Send test notification
router.post('/ntfy/test', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const body = req.body as {
      server_url?: string;
      topic?: string;
      auth_token?: string;
    };

    // Prefer values from request body (unsaved form), fall back to DB
    const dbConfig = userDb.getNtfyConfig(user.id);
    const topic = body.topic || dbConfig?.ntfy_topic;
    const serverUrl = body.server_url ?? dbConfig?.ntfy_server_url ?? null;
    const authToken = body.auth_token ?? dbConfig?.ntfy_auth_token ?? null;

    if (!topic) {
      res.status(400).json({ error: 'ntfy topic is not configured' });
      return;
    }

    const result = await sendTestNotification(serverUrl, topic, authToken);

    if (result.success) {
      res.json({ success: true, message: 'Test notification sent' });
    } else {
      res.status(502).json({
        error: `ntfy server error: ${result.error || 'unknown'}`,
      });
    }
  } catch (error) {
    log.error('Error sending test notification', { err: error });
    res.status(500).json({ error: 'Failed to send test notification' });
  }
});

// ===============================
// DingTalk Notification Settings
// ===============================

// Get DingTalk configuration (never returns secret plaintext)
router.get('/dingtalk', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const config = userDb.getDingTalkConfig(user.id);
    res.json({
      enabled: !!config?.dingtalk_enabled,
      webhook_url: config?.dingtalk_webhook_url || '',
      has_secret: !!config?.dingtalk_secret,
      events: config?.dingtalk_events
        ? JSON.parse(config.dingtalk_events)
        : {
            permission_request: true,
            session_completed: true,
            session_error: true,
          },
    });
  } catch (error) {
    log.error('Error fetching DingTalk config', { err: error });
    res.status(500).json({ error: 'Failed to fetch DingTalk configuration' });
  }
});

// Save DingTalk configuration
router.post('/dingtalk', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { webhook_url, secret, events } = req.body as {
      webhook_url?: string;
      secret?: string | null;
      events?: Record<string, boolean>;
    };

    // If secret is undefined, preserve existing secret
    let secretToSave: string | null;
    if (secret === undefined) {
      const existing = userDb.getDingTalkConfig(user.id);
      secretToSave = existing?.dingtalk_secret ?? null;
    } else {
      secretToSave = secret || null;
    }

    userDb.updateDingTalkConfig(
      user.id,
      webhook_url || null,
      secretToSave,
      events ? JSON.stringify(events) : null
    );

    res.json({ success: true });
  } catch (error) {
    log.error('Error saving DingTalk config', { err: error });
    res.status(500).json({ error: 'Failed to save DingTalk configuration' });
  }
});

// Toggle DingTalk enabled/disabled
router.patch('/dingtalk/enabled', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { enabled } = req.body as { enabled?: boolean };

    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean' });
      return;
    }

    userDb.updateDingTalkEnabled(user.id, enabled);
    res.json({ success: true, enabled });
  } catch (error) {
    log.error('Error toggling DingTalk enabled', { err: error });
    res.status(500).json({ error: 'Failed to toggle DingTalk' });
  }
});

// Send DingTalk test notification
router.post('/dingtalk/test', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const body = req.body as {
      webhook_url?: string;
      secret?: string;
    };

    // Prefer values from request body (unsaved form), fall back to DB
    const dbConfig = userDb.getDingTalkConfig(user.id);
    const webhookUrl = body.webhook_url || dbConfig?.dingtalk_webhook_url;
    const secret = body.secret ?? dbConfig?.dingtalk_secret ?? null;

    if (!webhookUrl) {
      res.status(400).json({ error: 'DingTalk webhook URL is not configured' });
      return;
    }

    const result = await sendTestDingTalkNotification({
      webhookUrl,
      secret,
    });

    if (result.success) {
      res.json({ success: true, message: 'Test notification sent' });
    } else {
      res.status(502).json({
        error: `DingTalk error: ${result.error || 'unknown'}`,
      });
    }
  } catch (error) {
    log.error('Error sending DingTalk test notification', { err: error });
    res.status(500).json({ error: 'Failed to send test notification' });
  }
});

// ===============================
// DingTalk Stream Settings
// ===============================

// Get DingTalk Stream configuration
router.get('/dingtalk/stream', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const config = userDb.getDingTalkStreamConfig(user.id);

    let events: StreamEventsShape = { ...STREAM_EVENTS_DEFAULT };
    if (config?.dingtalk_stream_events) {
      try {
        const parsed = JSON.parse(config.dingtalk_stream_events) as Partial<StreamEventsShape>;
        events = { ...STREAM_EVENTS_DEFAULT, ...parsed };
      } catch {
        // Use defaults on malformed JSON
      }
    }

    res.json({
      app_key: config?.dingtalk_app_key || '',
      has_app_secret: !!config?.dingtalk_app_secret,
      stream_enabled: !!config?.dingtalk_stream_enabled,
      connected: isStreamConnected(),
      card_template_id: config?.dingtalk_card_template_id || '',
      events,
      // Runtime diagnostics
      runtime: {
        hasConversationId: !!getGroupConversationId(),
        hasCardTemplateId: !!getCardTemplateId(),
        cardTemplateIdInMemory: getCardTemplateId() || null,
        conversationIdInDb: !!config?.dingtalk_conversation_id,
      },
    });
  } catch (error) {
    log.error('Error fetching DingTalk Stream config', { err: error });
    res.status(500).json({ error: 'Failed to fetch DingTalk Stream configuration' });
  }
});

// Save DingTalk Stream configuration
router.post('/dingtalk/stream', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { app_key, app_secret, card_template_id, events } = req.body as {
      app_key?: string;
      app_secret?: string | null;
      card_template_id?: string | null;
      events?: unknown;
    };

    // If app_secret is undefined, preserve existing
    let secretToSave: string | null;
    if (app_secret === undefined) {
      const existing = userDb.getDingTalkStreamConfig(user.id);
      secretToSave = existing?.dingtalk_app_secret ?? null;
    } else {
      secretToSave = app_secret || null;
    }

    // Validate the events field: undefined=preserve, null=reset, object=validate shape
    let eventsToSave: string | null | undefined;
    if (events === undefined) {
      eventsToSave = undefined; // preserve existing
    } else if (events === null) {
      eventsToSave = null; // reset to default
    } else if (typeof events === 'object') {
      const e = events as Record<string, unknown>;
      const keys: Array<keyof StreamEventsShape> = [
        'session_completed',
        'session_error',
        'permission_request',
        'permission_card',
      ];
      if (keys.every((k) => typeof e[k] === 'boolean')) {
        const normalised: StreamEventsShape = {
          session_completed: e.session_completed as boolean,
          session_error: e.session_error as boolean,
          permission_request: e.permission_request as boolean,
          permission_card: e.permission_card as boolean,
        };
        eventsToSave = JSON.stringify(normalised);
      } else {
        res.status(400).json({ error: 'events must contain all four boolean keys' });
        return;
      }
    } else {
      res.status(400).json({ error: 'events must be an object or null' });
      return;
    }

    userDb.updateDingTalkStreamConfig(
      user.id,
      app_key || null,
      secretToSave,
      card_template_id,
      eventsToSave
    );

    // If Stream is currently connected, restart it to pick up the new config (especially cardTemplateId)
    if (isStreamConnected()) {
      const updatedConfig = userDb.getDingTalkStreamConfig(user.id);
      if (updatedConfig?.dingtalk_app_key && updatedConfig?.dingtalk_app_secret) {
        startStream({
          appKey: updatedConfig.dingtalk_app_key,
          appSecret: updatedConfig.dingtalk_app_secret,
          cardTemplateId: updatedConfig.dingtalk_card_template_id || undefined,
          conversationId: updatedConfig.dingtalk_conversation_id || undefined,
          userId: user.id,
        });
      }
    }

    res.json({ success: true });
  } catch (error) {
    log.error('Error saving DingTalk Stream config', { err: error });
    res.status(500).json({ error: 'Failed to save DingTalk Stream configuration' });
  }
});

// Toggle DingTalk Stream enabled/disabled
router.patch('/dingtalk/stream/enabled', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { enabled } = req.body as { enabled?: boolean };

    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean' });
      return;
    }

    userDb.updateDingTalkStreamEnabled(user.id, enabled);

    // Start or stop stream based on new state
    if (enabled) {
      const config = userDb.getDingTalkStreamConfig(user.id);
      if (config?.dingtalk_app_key && config?.dingtalk_app_secret) {
        startStream({
          appKey: config.dingtalk_app_key,
          appSecret: config.dingtalk_app_secret,
          cardTemplateId: config.dingtalk_card_template_id || undefined,
          conversationId: config.dingtalk_conversation_id || undefined,
          userId: user.id,
        });
      }
    } else {
      stopStream();
    }

    res.json({ success: true, enabled, connected: isStreamConnected() });
  } catch (error) {
    log.error('Error toggling DingTalk Stream', { err: error });
    res.status(500).json({ error: 'Failed to toggle DingTalk Stream' });
  }
});

// Test DingTalk Stream connection
router.post('/dingtalk/stream/test', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const body = req.body as { app_key?: string; app_secret?: string };

    const dbConfig = userDb.getDingTalkStreamConfig(user.id);
    const appKey = body.app_key || dbConfig?.dingtalk_app_key;
    const appSecret = body.app_secret ?? dbConfig?.dingtalk_app_secret ?? null;

    if (!appKey || !appSecret) {
      res.status(400).json({ error: 'AppKey and AppSecret are required' });
      return;
    }

    // Try to connect briefly to verify credentials
    try {
      startStream({
        appKey,
        appSecret,
        cardTemplateId: dbConfig?.dingtalk_card_template_id || undefined,
        conversationId: dbConfig?.dingtalk_conversation_id || undefined,
        userId: user.id,
      });
      // Give it a moment to connect
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const connected = isStreamConnected();
      if (!connected) {
        stopStream();
        res.status(502).json({ error: 'Stream connection failed — check AppKey/AppSecret' });
        return;
      }
      // If not previously enabled, stop the test connection
      if (!dbConfig?.dingtalk_stream_enabled) {
        stopStream();
      }
      res.json({ success: true, message: 'Stream connection successful' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'connection error';
      res.status(502).json({ error: `Stream connection failed: ${msg}` });
    }
  } catch (error) {
    log.error('Error testing DingTalk Stream', { err: error });
    res.status(500).json({ error: 'Failed to test DingTalk Stream' });
  }
});

// Test DingTalk Stream card sending (diagnostic endpoint)
router.post('/dingtalk/stream/test-card', async (_req: Request, res: Response): Promise<void> => {
  try {
    // Gather runtime state for diagnostics
    const diagnostics = {
      streamConnected: isStreamConnected(),
      hasConversationId: !!getGroupConversationId(),
      conversationIdPrefix: getGroupConversationId()?.slice(0, 16) || null,
      cardTemplateId: getCardTemplateId() || null,
    };

    // Check preconditions
    if (!diagnostics.streamConnected) {
      res.json({ success: false, error: 'Stream not connected', diagnostics });
      return;
    }
    if (!diagnostics.hasConversationId) {
      res.json({
        success: false,
        error: 'No conversationId — @bot in the group first',
        diagnostics,
      });
      return;
    }
    if (!diagnostics.cardTemplateId) {
      res.json({ success: false, error: 'No card template ID configured', diagnostics });
      return;
    }

    // Try sending a test card
    const result = await sendDingTalkCard(null, {
      requestId: `test-${Date.now()}`,
      sessionTitle: 'Stream Card Test',
      projectName: 'test-project',
      toolName: 'TestTool',
      toolInput: 'echo "hello"',
      type: 'permission',
    });

    res.json({ ...result, diagnostics });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'unknown error';
    res.status(500).json({ success: false, error: msg });
  }
});

// ===============================
// Provider Permission Settings
// ===============================

// Get provider settings (permission rules for Claude, Cursor, Codex)
router.get('/provider-settings', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const settings = userDb.getProviderSettings(user.id);
    res.json({ settings: settings || null });
  } catch (error) {
    log.error('Error fetching provider settings', { err: error });
    res.status(500).json({ error: 'Failed to fetch provider settings' });
  }
});

// Save provider settings
router.post('/provider-settings', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { settings } = req.body as { settings?: unknown };

    if (!settings || typeof settings !== 'object') {
      res.status(400).json({ error: 'Missing settings object in request body' });
      return;
    }

    userDb.saveProviderSettings(user.id, settings as Record<string, unknown>);
    res.json({ success: true, settings });
  } catch (error) {
    log.error('Error saving provider settings', { err: error });
    res.status(500).json({ error: 'Failed to save provider settings' });
  }
});

// ===============================
// Knowledge Injection Config
// ===============================

router.get('/knowledge', async (_req: Request, res: Response): Promise<void> => {
  try {
    const configs = getAllConfigWithDefaults();
    res.json({ configs });
  } catch (error) {
    log.error('Error fetching knowledge config', { err: error });
    res.status(500).json({ error: 'Failed to fetch knowledge config' });
  }
});

router.put('/knowledge', async (req: Request, res: Response): Promise<void> => {
  try {
    const { configs } = req.body as { configs?: Record<string, number | string> };
    if (!configs || typeof configs !== 'object') {
      res.status(400).json({ error: 'Missing configs object in request body' });
      return;
    }

    for (const [key, value] of Object.entries(configs)) {
      if (typeof value !== 'number' && typeof value !== 'string') {
        res
          .status(400)
          .json({ error: `Invalid value for ${key}: must be a number or string`, key, value });
        return;
      }
      const err = setConfigValue(key, value);
      if (err) {
        res.status(400).json({ error: err, key, value });
        return;
      }
    }

    invalidateConfigCache();
    const updated = getAllConfigWithDefaults();
    res.json({ configs: updated });
  } catch (error) {
    log.error('Error updating knowledge config', { err: error });
    res.status(500).json({ error: 'Failed to update knowledge config' });
  }
});

router.delete('/knowledge', async (_req: Request, res: Response): Promise<void> => {
  try {
    resetAllConfig();
    const configs = getAllConfigWithDefaults();
    res.json({ configs });
  } catch (error) {
    log.error('Error resetting knowledge config', { err: error });
    res.status(500).json({ error: 'Failed to reset knowledge config' });
  }
});

export default router;
