// server/routes/hub.ts
//
// S5b Task 3.1 — REST surface for the Conductor Hub:
//
//   GET  /api/hub/state         → { snapshot: HubSnapshot | null }
//   POST /api/hub/user-signal   → { id: number }
//
// The POST handler persists the signal first (so the row is durable even
// if the agent is offline) and then asks the router-bridge to inject a
// virtual event so a rerank is provoked through the SAME path natural
// events flow through (spec §11.2). The bridge is a no-op when the router
// is not running — the persisted row will be picked up next time the
// agent boots (cold-start prompt reads active user signals via the DAO).
//
// All inputs are validated up-front; malformed bodies return 400.

import express from 'express';

import { insertUserSignal } from '@server/database/conductor-hub-memory';
import { getCurrentSnapshot } from '@server/services/hub-agent';
import { injectVirtualUserSignal } from '@server/services/hub-agent/router-bridge';
import { USER_SIGNAL_TYPES } from '@server/services/hub-agent/types';
import { getHubAgentConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type { UserSignalType } from '@server/services/hub-agent/types';

const log = createLogger(import.meta.url);

const router = express.Router();

function isUserSignalType(v: unknown): v is UserSignalType {
  return typeof v === 'string' && (USER_SIGNAL_TYPES as readonly string[]).includes(v);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

// ---- GET /api/hub/state -----------------------------------------------------

router.get('/state', (_req, res) => {
  try {
    const snapshot = getCurrentSnapshot();
    res.json({ snapshot });
  } catch (err) {
    log.error('hub.rest: GET /state failed', { err });
    res.status(500).json({ error: 'snapshot_failed' });
  }
});

// ---- POST /api/hub/user-signal ---------------------------------------------

interface UserSignalRequestBody {
  task_ref?: unknown;
  signal_type?: unknown;
  payload?: unknown;
}

router.post('/user-signal', (req, res) => {
  const body = (req.body ?? {}) as UserSignalRequestBody;
  const task_ref = typeof body.task_ref === 'string' ? body.task_ref.trim() : '';
  if (!task_ref) {
    res.status(400).json({ error: 'task_ref required' });
    return;
  }
  // HK-4: defence-in-depth bound. task_ref is opaque to this layer but
  // unbounded length would balloon DB rows + WS frames; 256 is well above
  // any legitimate `<origin>:<id>` shape S1 emits today.
  if (task_ref.length > 256) {
    res.status(400).json({ error: 'task_ref too long (max 256 chars)' });
    return;
  }

  const signal_type_in = body.signal_type ?? 'pin';
  if (!isUserSignalType(signal_type_in)) {
    res.status(400).json({
      error: `signal_type must be one of ${USER_SIGNAL_TYPES.join(', ')}`,
    });
    return;
  }
  const signal_type: UserSignalType = signal_type_in;

  const payload = asRecord(body.payload);
  const now = Date.now();

  // Derive expires_at based on signal type + payload.
  let expires_at: number | null = null;
  if (signal_type === 'snooze') {
    const until = payload?.until_ts;
    if (typeof until === 'number' && Number.isFinite(until) && until > now) {
      expires_at = until;
    } else {
      res.status(400).json({ error: 'snooze requires payload.until_ts > now (number, ms epoch)' });
      return;
    }
  } else if (signal_type === 'mark_seen') {
    const cfg = getHubAgentConfig();
    expires_at = now + cfg.mark_seen_ttl_minutes * 60 * 1000;
  }
  // pin / unpin / unsnooze: expires_at = null (persistent until cleared)

  let id: number;
  try {
    id = insertUserSignal({
      task_ref,
      signal_type,
      payload: payload ? JSON.stringify(payload) : null,
      created_at: now,
      expires_at,
    });
  } catch (err) {
    log.error('hub.rest: insertUserSignal failed', { err, task_ref, signal_type });
    res.status(500).json({ error: 'persist_failed' });
    return;
  }

  // Inject a virtual event so the rerank flows through the standard
  // batch-router pipeline (no-op if router is not running).
  try {
    injectVirtualUserSignal(task_ref, id);
  } catch (err) {
    log.warn('hub.rest: injectVirtualUserSignal threw (signal still persisted)', {
      err,
      id,
    });
  }

  log.debug('hub.rest: user signal accepted', { id, task_ref, signal_type, expires_at });
  res.json({ id });
});

export default router;
