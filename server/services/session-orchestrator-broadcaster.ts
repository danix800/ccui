// server/services/session-orchestrator-broadcaster.ts
import { WebSocket } from 'ws';

import { transformToContractEvents } from '@server/ws/adapters/index';
import { isPlainRecord } from '@shared/utils/record';

import type { WebSocketServer } from 'ws';

/**
 * The orchestrator publishes "events" — opaque objects coming from the SDK
 * writer — to clients via this contract. Caller passes the appSessionId so
 * the broadcaster can rewrite provider sessionId on outgoing events.
 */
export type Broadcaster = (data: unknown, appSessionId: string) => void;

/**
 * Build the global broadcaster from the running WebSocket server. Mirrors the
 * `broadcastToClients` closure that used to live inside routes/internal/sessions.ts:
 *   - If `data.sessionId` is a string and differs from the appSessionId, rewrite
 *     it (the existing handlers do this so the frontend can route events back to
 *     the app-level session).
 *   - Translate to contract events via `transformToContractEvents`.
 *   - Send each contract event with `_contract: true` to every open client.
 */
export function buildGlobalBroadcaster(wss: WebSocketServer): Broadcaster {
  return (data: unknown, appSessionId: string): void => {
    let rewrittenData = data;
    if (isPlainRecord(data) && typeof data.sessionId === 'string') {
      const providerSessionId = data.sessionId as string;
      if (providerSessionId !== appSessionId) {
        rewrittenData = {
          ...data,
          sessionId: appSessionId,
          providerSessionId,
          appSessionId,
        };
      }
    }
    const contractEvents = transformToContractEvents(rewrittenData);
    if (contractEvents.length === 0) return;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        for (const evt of contractEvents) {
          client.send(JSON.stringify({ ...evt, _contract: true }));
        }
      }
    }
  };
}
