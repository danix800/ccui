// server/services/stuck-signals/index.ts
//
// S4 Stuck Signals — boot singleton.
//
// startStuckSignals():
//   1. Build the 4 detectors.
//   2. subscribe({ sources: ['harness','scheduler','tasks','session'] }) —
//      WHITELIST is explicit and excludes 'messages' to avoid the
//      raise→emit→re-detect feedback loop (spec §3 #10).
//   3. Drive setInterval(60s) tick on the time-based detectors (idle, timed_out).
//
// Idempotent — second call is a no-op (mirrors event-bus/cleanup.ts pattern).
// stopStuckSignals() releases both the subscription and the interval.

import { subscribe } from '@server/services/event-bus';
import { getStuckSignalsConfig } from '@server/services/stuck-signals/config';
import { dispatchEvent, dispatchTick } from '@server/services/stuck-signals/detector';
import { createErrorStormDetector } from '@server/services/stuck-signals/error-storm';
import { createIdleDetector } from '@server/services/stuck-signals/idle';
import { createRetryLoopDetector } from '@server/services/stuck-signals/retry-loop';
import { createTimedOutDetector } from '@server/services/stuck-signals/timed-out';
import { createLogger } from '@server/utils/logger';

import type { EventSource, Subscription } from '@server/services/event-bus';
import type { Detector } from '@server/services/stuck-signals/types';

const log = createLogger(import.meta.url);

// Hard whitelist — code review checklist item.
export const SUBSCRIBED_SOURCES: readonly EventSource[] = [
  'harness',
  'scheduler',
  'tasks',
  'session',
] as const;

const TICK_INTERVAL_MS = 60_000;

let started = false;
let subscription: Subscription | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let detectors: readonly Detector[] = [];

export function startStuckSignals(): void {
  if (started) return;
  started = true;

  detectors = [
    createIdleDetector(),
    createRetryLoopDetector(),
    createTimedOutDetector(),
    createErrorStormDetector(),
  ];

  try {
    subscription = subscribe({ sources: [...SUBSCRIBED_SOURCES] }, (row) => {
      try {
        const cfg = getStuckSignalsConfig();
        dispatchEvent(detectors, row, cfg);
      } catch (err) {
        log.warn('stuck-signals event dispatch failed (swallowed)', { err });
      }
    });
  } catch (err) {
    log.error('stuck-signals subscribe failed at boot — running degraded', { err });
    started = false;
    return;
  }

  tickTimer = setInterval(() => {
    try {
      const cfg = getStuckSignalsConfig();
      dispatchTick(detectors, Date.now(), cfg);
    } catch (err) {
      log.warn('stuck-signals tick failed (swallowed)', { err });
    }
  }, TICK_INTERVAL_MS);
  tickTimer.unref?.();

  log.info('stuck-signals started', {
    sources: SUBSCRIBED_SOURCES,
    tickIntervalMs: TICK_INTERVAL_MS,
  });
}

export function stopStuckSignals(): void {
  if (!started) return;
  started = false;
  if (subscription) {
    try {
      subscription.unsubscribe();
    } catch (err) {
      log.warn('stuck-signals unsubscribe threw (continuing)', { err });
    }
    subscription = null;
  }
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  detectors = [];
  log.info('stuck-signals stopped');
}
