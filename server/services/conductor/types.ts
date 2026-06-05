// server/services/conductor/types.ts
//
// S5 Conductor — shared types. No runtime values except the literal enums the
// parser checks against (SEVERITIES, RECOMMENDED_ACTIONS).
//
// Cross-references the spec:
//   §6  Debouncer  -> BatchedSignal
//   §6.1 Hydration -> HydratedSignal
//   §8  Context    -> ConductorContext, FLSnapshot, ChatMessage
//   §10 Parser     -> TriagePayload, TriageNextStep, Severity, RecommendedAction

import type { EventRow } from '@server/services/event-bus';

export type Subtype = 'idle' | 'retry_loop' | 'timed_out' | 'error_storm';

export type Severity = 'high' | 'normal' | 'low';
export const SEVERITIES: readonly Severity[] = ['high', 'normal', 'low'] as const;

export type RecommendedAction =
  | 'wait'
  | 'abort_session'
  | 'escalate_to_user'
  | 'investigate'
  | 'merge_anyway'
  | 'other';
export const RECOMMENDED_ACTIONS: readonly RecommendedAction[] = [
  'wait',
  'abort_session',
  'escalate_to_user',
  'investigate',
  'merge_anyway',
  'other',
] as const;

// What the debouncer holds. Built from the bus row alone.
export interface BatchedSignal {
  source_signal_id: number; // Number(row.source_pk) — master_messages.id
  session_id: string;
  project_path: string;
  payload_type: string; // e.g. 'stuck_signal:idle'
  priority: string; // payload.priority
  summary: string; // payload.summary
  received_at: number; // epoch ms
}

// What we get after looking up the source master_messages row to recover
// the rich details JSON S4's sink wrote.
export interface HydratedSignal extends BatchedSignal {
  details: Record<string, unknown>;
}

export interface FLSnapshot {
  feature_list_id: string;
  status: string;
  total_items: number;
  pending: number;
  in_progress: number;
  completed: number;
  failed: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  ts: number | null;
  text: string;
}

export interface ConductorContext {
  batch: HydratedSignal[];
  target_session_id: string;
  target_project_path: string;
  recent_events: EventRow[];
  fl_snapshot: FLSnapshot | null;
  chat_tail: ChatMessage[];
  bus_snapshot: { subscriber_count: number; recent_events_count: number };
  session_missing: boolean;
}

export interface TriageNextStep {
  step: string;
  owner: 'user' | 'agent' | 'system';
  urgency: 'now' | 'soon' | 'later';
}

export interface TriagePayload {
  severity: Severity;
  recommended_action: RecommendedAction;
  target_session_id: string;
  source_signal_id: number; // echo of the latest signal id in the batch
  rationale: string;
  next_steps: TriageNextStep[];
}
