// S3 Event Bus — public types.
//
// Six event sources covering harness, scheduler, tasks, messages, session
// lifecycle, and feature_item transitions. See
// docs/superpowers/specs/2026-06-04-s3-event-bus-design.md §2.

export type EventSource =
  | 'harness'
  | 'scheduler'
  | 'tasks'
  | 'messages'
  | 'session'
  | 'feature_item';

export const EVENT_SOURCES: readonly EventSource[] = [
  'harness',
  'scheduler',
  'tasks',
  'messages',
  'session',
  'feature_item',
] as const;

export interface EventRow {
  id: number;
  source: EventSource;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: unknown;
  created_at: number;
}

export interface NewEvent {
  source: EventSource;
  event_type: string;
  session_id?: string | null;
  project_path?: string | null;
  source_pk?: string | null;
  payload?: unknown;
}

export interface SubscribeOptions {
  sources?: EventSource[];
  sessionId?: string;
  projectPath?: string;
  since?: number;
  signal?: AbortSignal;
}

export interface Subscription {
  unsubscribe(): void;
  readonly cursor: number;
}
