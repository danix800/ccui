// server/services/conductor/debouncer.ts
//
// S5 §6 — per-session batching window.
//
// Map<session_id, Bucket>. On enqueue: append signal to the session's bucket
// and reset its timer to `windowSeconds`. On timer fire: remove the bucket
// from the Map FIRST (atomic drain — guards against a new signal arriving
// during the async drain callback being merged into the wrong batch), then
// invoke the drain callback with the captured array.
//
// Signals with empty session_id all collapse into a single __no_session__
// bucket — current S4 emits a session_id for every stuck_signal, but the
// type system allows null/empty so we handle it defensively.

import { createLogger } from '@server/utils/logger';

import type { BatchedSignal } from '@server/services/conductor/types';

const log = createLogger(import.meta.url);

const NO_SESSION_KEY = '__no_session__';

interface Bucket {
  timer: NodeJS.Timeout;
  signals: BatchedSignal[];
  firstReceivedAt: number;
}

export type DrainFn = (batch: BatchedSignal[]) => Promise<void>;

export class Debouncer {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly windowSeconds: number,
    private readonly drain: DrainFn
  ) {}

  enqueue(signal: BatchedSignal): void {
    const key = signal.session_id || NO_SESSION_KEY;
    const existing = this.buckets.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      existing.signals.push(signal);
      existing.timer = this.armTimer(key);
      existing.timer.unref?.();
      return;
    }
    const timer = this.armTimer(key);
    timer.unref?.();
    this.buckets.set(key, {
      timer,
      signals: [signal],
      firstReceivedAt: Date.now(),
    });
  }

  /** Cancel all pending timers; pending signals are discarded. */
  cancelAll(): void {
    for (const b of this.buckets.values()) {
      clearTimeout(b.timer);
    }
    this.buckets.clear();
  }

  /** Visible for tests — number of pending buckets. */
  size(): number {
    return this.buckets.size;
  }

  private armTimer(key: string): NodeJS.Timeout {
    return setTimeout(() => {
      const bucket = this.buckets.get(key);
      if (!bucket) return;
      this.buckets.delete(key); // atomic drain BEFORE async call
      this.drain(bucket.signals).catch((err) => {
        log.warn('conductor.debouncer: drain rejected (swallowed)', { err, key });
      });
    }, this.windowSeconds * 1000);
  }
}
