// server/index/ws-inbox-handler.ts
//
// S6 spec §5 — per-user WS broadcaster for /ws/inbox.
// Mirrors ws-hub-handler.ts but fans out by userId.

import { userDb } from '@server/database/users';
import { buildInboxSnapshotForUser } from '@server/services/inbox/snapshot';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface MinimalWs {
  readonly readyState: number;
  send(data: string): void;
  on(event: 'close', listener: () => void): void;
}

const WS_OPEN = 1;
const clientsByUser = new Map<number, Set<MinimalWs>>();
let versionCounter = 0;

function nextVersion(): number {
  versionCounter += 1;
  return versionCounter;
}

export function handleInboxConnection(ws: MinimalWs, userId: number): void {
  let set = clientsByUser.get(userId);
  if (!set) {
    set = new Set();
    clientsByUser.set(userId, set);
  }
  set.add(ws);

  ws.on('close', () => {
    set?.delete(ws);
    if (set && set.size === 0) clientsByUser.delete(userId);
  });

  try {
    const snap = buildInboxSnapshotForUser(userId);
    const versioned = { ...snap, version: nextVersion() };
    ws.send(JSON.stringify({ type: 'inbox.snapshot', snapshot: versioned }));
  } catch (err) {
    log.warn('inbox.ws: initial send failed', { err });
  }
  log.debug('inbox.ws: client connected', { userId, total: clientCount() });
}

export function broadcastInboxToAll(): void {
  if (clientsByUser.size === 0) return;
  let users: number[] = [];
  try {
    users = userDb.listAllUsers().map((u) => u.id);
  } catch (err) {
    log.warn('inbox.ws: listAllUsers failed', { err });
  }
  // Always include users with active sockets, even if listAllUsers omitted them.
  for (const uid of clientsByUser.keys()) if (!users.includes(uid)) users.push(uid);

  for (const userId of users) {
    const sockets = clientsByUser.get(userId);
    if (!sockets || sockets.size === 0) continue;
    let snap;
    try {
      snap = buildInboxSnapshotForUser(userId);
    } catch (err) {
      log.warn('inbox.ws: snapshot build failed', { userId, err });
      continue;
    }
    const versioned = { ...snap, version: nextVersion() };
    const payload = JSON.stringify({ type: 'inbox.snapshot', snapshot: versioned });
    for (const ws of sockets) {
      if (ws.readyState !== WS_OPEN) continue;
      try {
        ws.send(payload);
      } catch (err) {
        log.warn('inbox.ws: send failed (client will prune on close)', { err });
      }
    }
  }
}

export function notifyUserMarkedSeen(userId: number): void {
  const sockets = clientsByUser.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ type: 'inbox.unread', unread_count: 0 });
  for (const ws of sockets) {
    if (ws.readyState !== WS_OPEN) continue;
    try {
      ws.send(payload);
    } catch (err) {
      log.warn('inbox.ws: unread send failed', { err });
    }
  }
}

export function clientCount(): number {
  let total = 0;
  for (const s of clientsByUser.values()) total += s.size;
  return total;
}

/** TEST-ONLY: drop all client registrations + reset version counter. */
export function __test_resetClients(): void {
  clientsByUser.clear();
  versionCounter = 0;
}
