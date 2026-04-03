/**
 * DingTalk Stream client manager.
 * Maintains a persistent WebSocket connection to DingTalk via dingtalk-stream SDK.
 * Used for bidirectional communication: receiving @bot messages and card callbacks.
 */

import { DWClient, TOPIC_ROBOT, EventAck } from 'dingtalk-stream';

import { handleCardCallback, handleRobotMessage } from '@server/notifications/stream-handlers';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

let client: DWClient | null = null;
let connected = false;

interface StreamConfig {
  appKey: string;
  appSecret: string;
}

/**
 * Start the DingTalk Stream connection.
 * Idempotent — stops any existing connection first.
 */
function startStream(config: StreamConfig): void {
  stopStream();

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

    // Register all event listeners (card callbacks come through here)
    client.registerAllEventListener((message) => {
      try {
        handleCardCallback(message);
      } catch (err) {
        log.warn('Stream event handler error', { err });
      }
      return { status: EventAck.SUCCESS };
    });

    client.connect();
    connected = true;
    log.info('DingTalk Stream connected');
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

export { startStream, stopStream, isStreamConnected, getStreamClient };
export type { StreamConfig };
