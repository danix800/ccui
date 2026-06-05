// server/services/inbox/conductor-hook.ts
//
// S6 spec §5.5 #3 — passive observer on the S3 event bus that
// re-broadcasts the per-user inbox snapshot whenever a triage:* row
// is written.

import { broadcastInboxToAll } from '@server/index/ws-inbox-handler';
import { subscribe } from '@server/services/event-bus/subscribe';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

let started = false;
let subscription: { unsubscribe: () => void } | null = null;

interface MaybeTriagePayload {
  type?: unknown;
}

function isTriagePayload(p: unknown): p is { type: string } {
  if (!p || typeof p !== 'object') return false;
  const rec = p as MaybeTriagePayload;
  return typeof rec.type === 'string' && rec.type.startsWith('triage:');
}

export function startInboxConductorHook(): void {
  if (started) return;
  started = true;
  subscription = subscribe({ sources: ['messages'] }, (row) => {
    if (!isTriagePayload((row as { payload?: unknown }).payload)) return;
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.hook: broadcast failed', { err });
    }
  });
  log.info('inbox.hook: started');
}

/** TEST-ONLY: re-arm so a fresh subscribe call happens. */
export function __test_resetConductorHook(): void {
  if (subscription) {
    try {
      subscription.unsubscribe();
    } catch {
      /* ignored */
    }
  }
  subscription = null;
  started = false;
}
