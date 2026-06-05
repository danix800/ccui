// server/services/hub-agent/batch-router.ts
//
// S5b §7 — debounce + min-gap + single-flight scheduler for Hub Agent.
//
// Lifecycle:
//   start() — schedule no events yet; caller invokes acceptEvent on each
//             event_bus row + triggerColdStart for the initial run.
//   stop()  — cancel pending timer; do NOT race in-flight runFn (agent.ts
//             owns its AbortController; index.ts ties the two on shutdown).
//
// State machine:
//   - windowTimer: open whenever events sit in pending and no run is in
//     flight. Each acceptEvent restarts it. When it fires we either drain
//     (gap ok) or defer (gap not yet) and reschedule.
//   - pendingRun: the in-flight runFn promise; new windows wait until it
//     resolves before draining the next batch. This is the single-flight
//     mutex.
//   - lastRunStartedAt: epoch ms for gap math.
//
// payload filter (decision 13):
//   - drop event_type === 'message_status_changed' (user clicking handled
//     in Inbox writes this; would re-trigger Hub forever)
//   - drop payload.details.source === 'conductor_hub' (defense-in-depth
//     in case some downstream learns to emit events on our behalf)

import { createLogger } from '@server/utils/logger';

import type { EventRow, Subscription } from '@server/services/event-bus';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const log = createLogger(import.meta.url);

export type RunFn = (batch: EventRow[]) => Promise<void>;

export class BatchRouter {
  private windowTimer: NodeJS.Timeout | null = null;
  private gapTimer: NodeJS.Timeout | null = null;
  private pending: EventRow[] = [];
  private pendingRun: Promise<void> | null = null;
  private lastRunStartedAt = 0;
  private subscription: Subscription | null = null;
  private stopped = false;

  constructor(
    private readonly cfg: HubAgentConfig,
    private readonly runFn: RunFn
  ) {}

  /**
   * Test-friendly start: registers nothing on the bus by default. The
   * production wiring in hub-agent/index.ts calls attachSubscription(sub)
   * to hand in a subscription that the router can unsubscribe in stop().
   */
  start(): void {
    this.stopped = false;
    log.info('hub.router: started', {
      merge_window_seconds: this.cfg.merge_window_seconds,
      min_gap_seconds: this.cfg.min_gap_seconds,
    });
  }

  attachSubscription(sub: Subscription): void {
    this.subscription = sub;
  }

  stop(): void {
    this.stopped = true;
    this.subscription?.unsubscribe();
    this.subscription = null;
    if (this.windowTimer) {
      clearTimeout(this.windowTimer);
      this.windowTimer = null;
    }
    if (this.gapTimer) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
    this.pending = [];
    log.info('hub.router: stopped');
  }

  acceptEvent(row: EventRow): void {
    if (this.stopped) return;
    if (!this.passFilter(row)) return;
    this.pending.push(row);
    this.armWindow();
  }

  /**
   * Fire one run with an empty batch, regardless of pending state. Used by
   * startHubAgent() to populate the initial snapshot (§14).
   */
  triggerColdStart(): void {
    if (this.stopped) return;
    if (this.pendingRun) return; // already running — cold start would be a no-op
    void this.runWith([]);
  }

  /**
   * Inject a synthetic event (e.g. REST POST /api/hub/user-signal) that
   * should provoke a rerank without going through event_bus. The fake
   * EventRow uses source='messages' so downstream code shape-checks pass;
   * we mark payload.details.source='hub_virtual' for traceability.
   */
  injectVirtualEvent(task_ref: string, signal_id: number): void {
    if (this.stopped) return;
    const row: EventRow = {
      id: signal_id,
      source: 'messages',
      event_type: 'message_created',
      session_id: null,
      project_path: null,
      source_pk: null,
      payload: {
        type: 'hub:user_signal_changed',
        task_ref,
        details: { source: 'hub_virtual' },
      },
      created_at: Date.now(),
    };
    this.pending.push(row);
    this.armWindow();
  }

  private passFilter(row: EventRow): boolean {
    if (row.event_type === 'message_status_changed') return false;
    const p = row.payload as { details?: { source?: string } | null } | null | undefined;
    if (p?.details?.source === 'conductor_hub') return false;
    return true;
  }

  private armWindow(): void {
    if (this.windowTimer) clearTimeout(this.windowTimer);
    const t = setTimeout(() => this.onWindowExpire(), this.cfg.merge_window_seconds * 1000);
    t.unref?.();
    this.windowTimer = t;
  }

  private onWindowExpire(): void {
    this.windowTimer = null;
    this.tryDrain();
  }

  private tryDrain(): void {
    if (this.stopped) return;
    if (this.pending.length === 0) return;
    if (this.pendingRun) return; // single-flight; finished run will retry

    const now = Date.now();
    const since = now - this.lastRunStartedAt;
    const gapMs = this.cfg.min_gap_seconds * 1000;
    if (this.lastRunStartedAt > 0 && since < gapMs) {
      const remaining = gapMs - since;
      log.debug('hub.router: gap not elapsed; deferring drain', { remaining_ms: remaining });
      if (this.gapTimer) clearTimeout(this.gapTimer);
      const t = setTimeout(() => {
        this.gapTimer = null;
        this.tryDrain();
      }, remaining);
      t.unref?.();
      this.gapTimer = t;
      return;
    }

    const batch = this.pending;
    this.pending = [];
    void this.runWith(batch);
  }

  private async runWith(batch: EventRow[]): Promise<void> {
    this.lastRunStartedAt = Date.now();
    const p = (async () => {
      try {
        await this.runFn(batch);
      } catch (err) {
        log.warn('hub.router: runFn threw (swallowed)', { err });
      } finally {
        this.pendingRun = null;
        // If new events arrived during this run, drain or schedule.
        if (!this.stopped && this.pending.length > 0) this.tryDrain();
      }
    })();
    this.pendingRun = p;
    await p;
  }
}
