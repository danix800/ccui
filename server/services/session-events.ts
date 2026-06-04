// S3 Event Bus — session lifecycle helpers (Task 2.5).
//
// Three thin wrappers around emitEvent so the call-sites in
// session-orchestrator, claude-sdk/core, and claude-sdk/message-loop
// can stay one-liners without re-declaring payload structure or
// the try/catch error isolation pattern.
//
// Each helper is best-effort: emit failures are logged and swallowed
// so a Bus-side problem never poisons the underlying source path
// (session create / abort / completion handling).

import { emitEvent } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface SessionLifecycleContext {
  appSessionId: string;
  projectPath: string | null;
  model?: string | null;
}

function safeEmit(eventType: string, ctx: SessionLifecycleContext): void {
  try {
    emitEvent({
      source: 'session',
      event_type: eventType,
      session_id: ctx.appSessionId,
      project_path: ctx.projectPath ?? null,
      source_pk: ctx.appSessionId,
      payload: {
        app_session_id: ctx.appSessionId,
        model: ctx.model ?? null,
        project_path: ctx.projectPath ?? null,
      },
    });
  } catch (err) {
    log.warn('event-bus session lifecycle emit failed (continuing)', {
      err,
      eventType,
      appSessionId: ctx.appSessionId,
    });
  }
}

export function emitSessionCreated(ctx: SessionLifecycleContext): void {
  safeEmit('session_created', ctx);
}

export function emitSessionAborted(ctx: SessionLifecycleContext): void {
  safeEmit('session_aborted', ctx);
}

export function emitSessionCompleted(ctx: SessionLifecycleContext): void {
  safeEmit('session_completed', ctx);
}
