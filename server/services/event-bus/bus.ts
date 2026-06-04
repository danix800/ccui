// S3 Event Bus — in-process EventEmitter singleton.
//
// One global bus per Node process. Subscribers attach via subscribe() and
// emitters fan out via emitEvent(). Listener count is unbounded because the
// number of subscribers grows with the number of orchestration consumers.

import { EventEmitter } from 'node:events';

import type { EventRow } from '@server/services/event-bus/types';

class EventBus extends EventEmitter {
  constructor() {
    super();
    // Many consumers (Conductor, Stuck-Signals, debug HTTP) may attach
    // simultaneously; the default 10-listener warning is noise here.
    this.setMaxListeners(0);
  }
}

export const bus = new EventBus();

export type EventListener = (row: EventRow) => void | Promise<void>;
