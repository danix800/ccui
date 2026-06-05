// server/services/hub-agent/router-bridge.ts
//
// S5b helper — `routes/hub.ts` should not import the BatchRouter type
// directly. Instead it calls into this thin bridge, which the lifecycle
// (index.ts) re-attaches whenever the router is constructed.
//
// When the bridge is unbound (router not running), injectVirtualUserSignal
// is a no-op + logs at debug level.

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

type Injector = (task_ref: string, signal_id: number) => void;

let currentInjector: Injector | null = null;

export function bindInjector(fn: Injector): void {
  currentInjector = fn;
}

export function unbindInjector(): void {
  currentInjector = null;
}

export function injectVirtualUserSignal(task_ref: string, signal_id: number): void {
  if (!currentInjector) {
    log.debug('hub.bridge: no injector bound; signal persisted only');
    return;
  }
  currentInjector(task_ref, signal_id);
}
