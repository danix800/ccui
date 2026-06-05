// src/utils/inbox-ws.ts
//
// S6 spec §5 + §6.4 — singleton WS connection for /ws/inbox with
// ref-counted subscribers. Mirrors hub-ws.ts but adds a per-tab
// shared connection (the sidebar entry and the Inbox page both
// subscribe; we should not open two sockets).

import { createLogger } from '@/utils/logger';

import type { InboxWsFrame } from '@/types/inbox';

const log = createLogger('inbox-ws');

const PATH = '/ws/inbox';
const BACKOFF_SCHEDULE_MS = [1000, 2000, 4000, 8000, 15000] as const;

type FrameListener = (frame: InboxWsFrame) => void;

interface InboxWsHandle {
  unsubscribe: () => void;
}

interface SingletonState {
  ws: WebSocket | null;
  listeners: Set<FrameListener>;
  closedByCaller: boolean;
  retryIdx: number;
  retryTimer: number | null;
}

const state: SingletonState = {
  ws: null,
  listeners: new Set(),
  closedByCaller: false,
  retryIdx: 0,
  retryTimer: null,
};

function buildUrl(token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const host = window.location.host;
  return `${proto}://${host}${PATH}?token=${encodeURIComponent(token)}`;
}

function isFrame(value: unknown): value is InboxWsFrame {
  if (!value || typeof value !== 'object') return false;
  const rec = value as { type?: unknown };
  return rec.type === 'inbox.snapshot' || rec.type === 'inbox.unread';
}

function getToken(): string {
  try {
    return window.localStorage.getItem('auth-token') ?? '';
  } catch {
    return '';
  }
}

function ensureSocket(): void {
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  const ws = new WebSocket(buildUrl(getToken()));
  state.ws = ws;
  state.closedByCaller = false;

  ws.onopen = (): void => {
    log.info('inbox-ws: open');
    state.retryIdx = 0;
  };
  ws.onmessage = (evt): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof evt.data === 'string' ? evt.data : '');
    } catch (err) {
      log.warn('inbox-ws: malformed frame', { err });
      return;
    }
    if (!isFrame(parsed)) {
      log.warn('inbox-ws: unknown frame shape');
      return;
    }
    for (const l of state.listeners) {
      try {
        l(parsed);
      } catch (err) {
        log.warn('inbox-ws: listener threw', { err });
      }
    }
  };
  ws.onclose = (): void => {
    log.info('inbox-ws: close');
    state.ws = null;
    if (state.closedByCaller || state.listeners.size === 0) return;
    const delay = BACKOFF_SCHEDULE_MS[Math.min(state.retryIdx, BACKOFF_SCHEDULE_MS.length - 1)];
    state.retryIdx += 1;
    state.retryTimer = window.setTimeout(() => {
      ensureSocket();
    }, delay);
  };
  ws.onerror = (e): void => {
    log.warn('inbox-ws: error', { e });
  };
}

export function getOrCreateInboxConnection(listener: FrameListener): InboxWsHandle {
  state.listeners.add(listener);
  ensureSocket();

  return {
    unsubscribe: (): void => {
      state.listeners.delete(listener);
      if (state.listeners.size === 0) {
        state.closedByCaller = true;
        if (state.retryTimer !== null) {
          window.clearTimeout(state.retryTimer);
          state.retryTimer = null;
        }
        try {
          state.ws?.close();
        } catch (err) {
          log.warn('inbox-ws: close threw', { err });
        }
        state.ws = null;
      }
    },
  };
}

/** TEST-ONLY: drop all listeners + force close. */
export function __test_resetInboxWs(): void {
  state.listeners.clear();
  state.closedByCaller = true;
  if (state.retryTimer !== null) {
    window.clearTimeout(state.retryTimer);
    state.retryTimer = null;
  }
  try {
    state.ws?.close();
  } catch {
    /* ignored */
  }
  state.ws = null;
  state.retryIdx = 0;
}
