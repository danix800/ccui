// src/utils/hub-ws.ts
//
// S5b §10.3 — Hub WebSocket client. Opens a single connection to
// /ws/hub?token=<auth-token>, parses `hub.snapshot` frames, and
// pushes them through the supplied callback. On unexpected close,
// reconnects with exponential backoff (1s → 2s → 4s → 8s → 15s max)
// to keep the Hub page resilient while the user is idle.
//
// Design notes:
//   - We mirror the existing app convention of carrying the JWT in
//     a `?token=` querystring (see `src/utils/websocket.ts`). The
//     server's ws-connection-manager strips it before dispatch.
//   - The module is deliberately tiny and stateless from the caller's
//     perspective; the returned handle owns lifecycle (close()) and
//     introspection (isOpen()).
//   - We do NOT auto-reconnect after handle.close() — caller-initiated
//     teardown is final. Only network-driven closes trigger backoff.

import { createLogger } from '@/utils/logger';

const log = createLogger('hub-ws');

const PATH = '/ws/hub';
const BACKOFF_SCHEDULE_MS = [1000, 2000, 4000, 8000, 15000] as const;

export interface HubWsHandle {
  /** Close the socket and stop reconnecting. Idempotent. */
  close(): void;
  /** Returns true while the underlying socket is OPEN. */
  isOpen(): boolean;
}

type SnapshotListener = (snapshot: unknown) => void;

interface HubSnapshotFrame {
  type: 'hub.snapshot';
  snapshot: unknown;
}

function isHubSnapshotFrame(value: unknown): value is HubSnapshotFrame {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return rec.type === 'hub.snapshot' && 'snapshot' in rec;
}

function buildUrl(token: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  return `${protocol}//${host}${PATH}?token=${encodeURIComponent(token)}`;
}

/**
 * Open a /ws/hub connection. The first frame the backend pushes after
 * accept is the current snapshot (or nothing, if no rankings yet);
 * subsequent frames replace it. The supplied callback is invoked once
 * per parsed `hub.snapshot` frame.
 *
 * @returns a handle exposing `close()` (caller-initiated teardown,
 *   no reconnect) and `isOpen()` for diagnostic UI.
 */
export function connectHubWs(onSnapshot: SnapshotListener): HubWsHandle {
  const token = (typeof localStorage !== 'undefined' && localStorage.getItem('auth-token')) || '';
  if (!token) {
    log.warn('connectHubWs: no auth-token in localStorage, not opening socket');
    return { close: () => {}, isOpen: () => false };
  }

  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let backoffTimer: ReturnType<typeof setTimeout> | null = null;

  const open = (): void => {
    if (closed) return;
    const url = buildUrl(token);
    log.debug('connectHubWs: opening', { url: url.replace(/token=[^&]+/, 'token=***') });
    const ws = new WebSocket(url);
    socket = ws;

    ws.onopen = () => {
      attempt = 0;
      log.info('connectHubWs: connected');
    };

    ws.onmessage = (evt: MessageEvent) => {
      if (closed) return;
      const raw = typeof evt.data === 'string' ? evt.data : '';
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        log.warn('connectHubWs: malformed JSON frame', { err });
        return;
      }
      if (!isHubSnapshotFrame(parsed)) {
        log.debug('connectHubWs: ignoring non-snapshot frame', {
          type: (parsed as { type?: unknown })?.type,
        });
        return;
      }
      onSnapshot(parsed.snapshot);
    };

    ws.onclose = (evt: CloseEvent) => {
      socket = null;
      if (closed) return;
      const delay = BACKOFF_SCHEDULE_MS[Math.min(attempt, BACKOFF_SCHEDULE_MS.length - 1)];
      attempt += 1;
      log.warn('connectHubWs: closed, scheduling reconnect', {
        code: evt.code,
        attempt,
        delay,
      });
      backoffTimer = setTimeout(open, delay);
    };

    ws.onerror = (e) => {
      log.warn('connectHubWs: socket error', { err: String(e) });
      // Let onclose fire and drive the reconnect.
    };
  };

  open();

  return {
    close: (): void => {
      if (closed) return;
      closed = true;
      if (backoffTimer) {
        clearTimeout(backoffTimer);
        backoffTimer = null;
      }
      if (socket) {
        try {
          socket.close(1000, 'client-shutdown');
        } catch (err) {
          log.debug('connectHubWs: close() threw (ignored)', { err });
        }
        socket = null;
      }
    },
    isOpen: (): boolean => socket?.readyState === WebSocket.OPEN,
  };
}
