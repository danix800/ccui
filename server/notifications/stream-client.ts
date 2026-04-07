/**
 * DingTalk Stream client manager.
 * Maintains a persistent WebSocket connection to DingTalk via dingtalk-stream SDK.
 * Used for bidirectional communication: receiving @bot messages and card callbacks.
 * Also manages access token and group conversationId for proactive messaging via OpenAPI.
 */

import { DWClient, TOPIC_ROBOT, TOPIC_CARD } from 'dingtalk-stream';

import { userDb } from '@server/database/users';
import { handleCardCallback, handleRobotMessage } from '@server/notifications/stream-handlers';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

let client: DWClient | null = null;
let connected = false;

/** Current Stream credentials (needed for access token refresh). */
let currentConfig: StreamConfig | null = null;

/** Cached access token and its expiry. */
let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;

/** Stored conversationId from the first group message (used as openConversationId for OpenAPI). */
let groupConversationId: string | null = null;

interface StreamConfig {
  appKey: string;
  appSecret: string;
  cardTemplateId?: string;
  conversationId?: string;
  userId?: number;
}

/**
 * Start the DingTalk Stream connection.
 * Idempotent — stops any existing connection first.
 */
function startStream(config: StreamConfig): void {
  stopStream();
  currentConfig = config;

  // Restore persisted conversationId if available
  if (config.conversationId) {
    groupConversationId = config.conversationId;
    log.info('DingTalk conversationId restored from DB', {
      conversationId: config.conversationId.slice(0, 16),
    });
  }

  try {
    client = new DWClient({
      clientId: config.appKey,
      clientSecret: config.appSecret,
      debug: false,
    });

    // Register robot message callback (@bot messages)
    client.registerCallbackListener(TOPIC_ROBOT, async (res) => {
      try {
        await handleRobotMessage(res, client!);
      } catch (err) {
        log.warn('Stream robot message handler error', { err });
      }
      // Must acknowledge to prevent re-delivery
      client!.socketCallBackResponse(res.headers.messageId, { status: 'OK' });
    });

    // Register card callback listener (interactive card button clicks)
    client.registerCallbackListener(TOPIC_CARD, async (res) => {
      try {
        const response = await handleCardCallback(res);
        client!.socketCallBackResponse(res.headers.messageId, response);
      } catch (err) {
        log.warn('Stream card callback handler error', { err });
        client!.socketCallBackResponse(res.headers.messageId, {
          cardUpdateAction: { cardData: {} },
        });
      }
    });

    client.connect();
    connected = true;
    log.info('DingTalk Stream connected');

    // Pre-warm access token so first notification doesn't block on a cold fetch
    getAccessToken()
      .then((token) => {
        if (token) {
          log.info('DingTalk access token pre-warmed');
        } else {
          log.warn('DingTalk access token pre-warm failed (will retry on first use)');
        }
      })
      .catch(() => {});
  } catch (err) {
    log.warn('DingTalk Stream connection failed', { err });
    connected = false;
    client = null;
  }
}

/**
 * Stop the DingTalk Stream connection.
 */
function stopStream(): void {
  if (client) {
    try {
      client.disconnect();
    } catch {
      // ignore disconnect errors
    }
    client = null;
    connected = false;
    currentConfig = null;
    cachedAccessToken = null;
    tokenExpiresAt = 0;
    // Note: groupConversationId is NOT cleared here — it's persisted in DB
    // and will be restored on next startStream()
    log.info('DingTalk Stream disconnected');
  }
}

/**
 * Check if Stream is currently connected.
 */
function isStreamConnected(): boolean {
  return connected;
}

/**
 * Get the DWClient instance (for sending cards).
 * Returns null if not connected.
 */
function getStreamClient(): DWClient | null {
  return client;
}

/**
 * Store the group's conversationId (captured from the first @bot message).
 */
function setGroupConversationId(conversationId: string): void {
  if (groupConversationId !== conversationId) {
    log.info('DingTalk group conversationId registered', { conversationId });
    groupConversationId = conversationId;

    // Persist to DB so it survives server restarts
    try {
      const config = userDb.getFirstDingTalkStreamConfig();
      if (config?.id) {
        userDb.updateDingTalkConversationId(config.id, conversationId);
        log.info('DingTalk conversationId persisted to DB');
      }
    } catch (err) {
      log.warn('Failed to persist conversationId to DB', { err });
    }
  }
}

/**
 * Get the stored group conversationId.
 */
function getGroupConversationId(): string | null {
  return groupConversationId;
}

/**
 * Get the current Stream config (appKey/appSecret).
 */
function getStreamConfig(): StreamConfig | null {
  return currentConfig;
}

/**
 * Get a valid DingTalk access token, refreshing if expired.
 * Uses AppKey/AppSecret from the current Stream config.
 */
async function getAccessToken(): Promise<string | null> {
  if (!currentConfig) {
    log.warn('getAccessToken: no currentConfig');
    return null;
  }

  // Return cached token if still valid (with 5-minute buffer)
  if (cachedAccessToken && Date.now() < tokenExpiresAt - 5 * 60 * 1000) {
    const remaining = Math.round((tokenExpiresAt - Date.now()) / 1000 / 60);
    log.debug('getAccessToken: using cached token', { expiresInMin: remaining });
    return cachedAccessToken;
  }

  const MAX_RETRIES = 2;
  const TIMEOUT_MS = 15_000;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    log.debug('getAccessToken: fetching', { attempt, maxRetries: MAX_RETRIES });

    try {
      const response = await fetch('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appKey: currentConfig.appKey,
          appSecret: currentConfig.appSecret,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (!response.ok) {
        log.warn('getAccessToken: bad HTTP response', {
          status: response.status,
          attempt,
          maxRetries: MAX_RETRIES,
        });
        if (attempt < MAX_RETRIES) continue;
        return null;
      }

      const json = (await response.json()) as { accessToken?: string; expireIn?: number };
      if (!json.accessToken) {
        log.warn('DingTalk access token response missing token');
        return null;
      }

      cachedAccessToken = json.accessToken;
      tokenExpiresAt = Date.now() + (json.expireIn || 7200) * 1000;
      log.info('getAccessToken: token acquired', { attempt, expiresIn: json.expireIn });
      return cachedAccessToken;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown error';
      log.warn('getAccessToken: attempt failed', { attempt, maxRetries: MAX_RETRIES, error: msg });
      if (attempt < MAX_RETRIES) continue;
      return null;
    }
  }

  return null;
}

/**
 * Get the card template ID from config.
 */
function getCardTemplateId(): string | undefined {
  return currentConfig?.cardTemplateId || undefined;
}

export {
  startStream,
  stopStream,
  isStreamConnected,
  getStreamClient,
  setGroupConversationId,
  getGroupConversationId,
  getStreamConfig,
  getAccessToken,
  getCardTemplateId,
};
export type { StreamConfig };
