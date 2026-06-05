// server/index/ws-hub-handler.ts
//
// S5b §10 — WebSocket broadcaster for /ws/hub clients. ws-connection-manager
// (Task 3.2) dispatches new connections here; ranking-writer (Task 2.4) calls
// broadcastSnapshot after every successful tx commit.
//
// Design notes:
//   - clients is a module-level Set<WebSocket>; this matches the simplicity
//     of other ws-*-handler files in this codebase.
//   - We accept a nullable initial snapshot in handleHubConnection so the
//     connection-time send is parameter-driven (caller passes
//     getCurrentSnapshot() from hub-agent/index.ts). This keeps the handler
//     test-friendly: no DB read, no module coupling.
//   - readyState check uses the constant `1` (OPEN). Importing WebSocket
//     types from `ws` is left to ws-connection-manager; this module accepts
//     a structural type so it can be exercised without ws/jsdom.

import { createLogger } from '@server/utils/logger';

import type { HubSnapshot } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

interface MinimalWs {
  readonly readyState: number;
  send(data: string): void;
  on(event: 'close', listener: () => void): void;
}

const clients = new Set<MinimalWs>();

const WS_OPEN = 1;

export function handleHubConnection(ws: MinimalWs, initial: HubSnapshot | null): void {
  clients.add(ws);
  ws.on('close', () => {
    clients.delete(ws);
  });
  if (initial) {
    try {
      ws.send(JSON.stringify({ type: 'hub.snapshot', snapshot: initial }));
    } catch (err) {
      log.warn('hub.ws: initial send failed', { err });
    }
  }
  log.debug('hub.ws: client connected', { total: clients.size });
}

export function broadcastSnapshot(snapshot: HubSnapshot): void {
  if (clients.size === 0) return;
  const payload = JSON.stringify({ type: 'hub.snapshot', snapshot });
  let sent = 0;
  for (const ws of clients) {
    if (ws.readyState !== WS_OPEN) continue;
    try {
      ws.send(payload);
      sent++;
    } catch (err) {
      log.warn('hub.ws: send failed (client will be pruned on close)', { err });
    }
  }
  log.debug('hub.ws: broadcast', { sent, total: clients.size, version: snapshot.version });
}

export function clientCount(): number {
  return clients.size;
}

/** TEST-ONLY: drop all client registrations between assertions. */
export function __test_resetClients(): void {
  clients.clear();
}
