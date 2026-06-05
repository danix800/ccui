// server/services/conductor/dedup.ts
//
// S5 §7 — pre-LLM dedup.
//
// batchHash: sha1 of a stable JSON serialization of details[], sorted by
//   source_signal_id. Spec §7 patch: hash the WHOLE batch sorted, not just
//   the last signal — otherwise a stand-alone re-raise would never match a
//   prior multi-signal hash and dedup would silently never fire.
//
// findPriorTriageHash: looks up the most recent triage:* row for a given
//   source_signal_id within the dedup window and returns its stored hash.
//   datetime('now', ?) requires a string like '-300 seconds', NOT a unix ts.

import { createHash } from 'node:crypto';

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { HydratedSignal } from '@server/services/conductor/types';

const log = createLogger(import.meta.url);

/** Deterministic stringify — sorts object keys for stable hash input. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Sorted full-batch hash. Members are sorted by source_signal_id ascending
 * so that {a,b} and {b,a} hash to the same string.
 */
export function batchHash(batch: readonly HydratedSignal[]): string {
  const sorted = [...batch].sort((a, b) => a.source_signal_id - b.source_signal_id);
  const payload = sorted.map((s) => ({
    source_signal_id: s.source_signal_id,
    payload_type: s.payload_type,
    details: s.details,
  }));
  return createHash('sha1').update(stableStringify(payload)).digest('hex');
}

interface PriorRow {
  details: string | null;
}

/**
 * Return the source_signal_hash stored on the most recent triage:* row for
 * `source_signal_id` whose created_at is within `windowSeconds` of now.
 * Returns null if none.
 */
export function findPriorTriageHash(
  source_signal_id: number,
  windowSeconds: number
): string | null {
  try {
    const sinceClause = `-${windowSeconds} seconds`;
    const row = db
      .prepare(
        `SELECT details FROM master_messages
         WHERE type LIKE 'triage:%'
           AND json_extract(details, '$.source_signal_id') = ?
           AND created_at > datetime('now', ?)
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(source_signal_id, sinceClause) as PriorRow | undefined;
    if (!row || !row.details) return null;
    const parsed = JSON.parse(row.details) as { source_signal_hash?: unknown };
    return typeof parsed.source_signal_hash === 'string' ? parsed.source_signal_hash : null;
  } catch (err) {
    log.warn('conductor.dedup: prior triage lookup failed', { err, source_signal_id });
    return null;
  }
}
