/**
 * POST /api/_debug/events:emit — NODE_ENV-gated dev-only event emitter.
 *
 * Bridges trial fixtures to the in-process event bus. Subprocess emits
 * (e.g. `npx tsx -e 'emitEvent(...)'`) never reach in-server detector
 * listeners because the bus is a per-process EventEmitter — see
 * docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md.
 *
 * Auth: none. The NODE_ENV gate at registration time (api-routes.ts) is the
 * security boundary; the route is never mounted in production.
 */
import express from 'express';

import { EVENT_SOURCES } from '@server/services/event-bus';
import { emitEvent } from '@server/services/event-bus/emit';
import { createLogger } from '@server/utils/logger';

import type { EventSource, NewEvent } from '@server/services/event-bus/types';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();
const SOURCES = new Set<EventSource>(EVENT_SOURCES);

// path-to-regexp 0.1.x (Express 4) reads `:` as a param prefix, so the literal
// Google-API-style `/events:emit` URL goes through a RegExp route.
router.post(/^\/events:emit$/, (req: Request, res: Response): void => {
  const b = (req.body ?? {}) as Partial<NewEvent>;
  log.debug('debug emit: in', { source: b.source, event_type: b.event_type });
  const ok =
    typeof b.source === 'string' &&
    SOURCES.has(b.source as EventSource) &&
    typeof b.event_type === 'string' &&
    b.event_type.length > 0;
  if (!ok) {
    log.warn('debug emit: 400 invalid body');
    res.status(400).json({ error: 'source (enum) and non-empty event_type are required' });
    return;
  }
  try {
    const row = emitEvent(b as NewEvent);
    log.info('debug emit: 202', { id: row.id, source: row.source, type: row.event_type });
    res.status(202).json({ id: row.id });
  } catch (err) {
    log.error('debug emit: 500', { err: err as Error });
    res.status(500).json({ error: 'emit failed' });
  }
});

export default router;
