// server/services/conductor/hydrate.ts
//
// S5 §6.1 — recover the rich details JSON the S4 sink wrote when it created
// the stuck_signal:* row. The bus payload only carries
// { type, priority, summary, status }; details live in master_messages.
//
// Returns null if the row vanished (race between bus emit and drain; window
// is conductor.debounce_seconds). Caller drops that signal from the batch.

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { BatchedSignal, HydratedSignal } from '@server/services/conductor/types';

const log = createLogger(import.meta.url);

interface Row {
  details: string | null;
}

function parseDetails(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch (err) {
    log.warn('conductor.hydrate: details JSON parse failed', { err });
    return {};
  }
}

export function hydrateSignal(s: BatchedSignal): HydratedSignal | null {
  let row: Row | undefined;
  try {
    row = db
      .prepare('SELECT details FROM master_messages WHERE id = ?')
      .get(s.source_signal_id) as Row | undefined;
  } catch (err) {
    log.warn('conductor.hydrate: SELECT failed', { err, source_signal_id: s.source_signal_id });
    return null;
  }
  if (!row) return null;
  return { ...s, details: parseDetails(row.details) };
}
