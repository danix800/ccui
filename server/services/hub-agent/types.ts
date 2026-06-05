// server/services/hub-agent/types.ts
//
// S5b Conductor Hub — shared types. No runtime values except literal
// enums (HUB_BUCKETS, USER_SIGNAL_TYPES).
//
// Spec cross-refs:
//   §4.1  RankingRow / HubTaskCard / HubSnapshot
//   §4.2  HistoryRow
//   §4.3  UserSignal / UserSignalType
//   §7    BatchEvent / VirtualUserSignalEvent
//   §6    HubAgentConfig re-exported from knowledge-config

import type { EventRow } from '@server/services/event-bus';

export type HubBucket = 'hot' | 'warm' | 'cool';
export const HUB_BUCKETS: readonly HubBucket[] = ['hot', 'warm', 'cool'] as const;

export type TaskOrigin = 'pge' | 'session' | 'scheduled';

export type UserSignalType = 'pin' | 'snooze' | 'mark_seen' | 'unpin' | 'unsnooze';
export const USER_SIGNAL_TYPES: readonly UserSignalType[] = [
  'pin',
  'snooze',
  'mark_seen',
  'unpin',
  'unsnooze',
] as const;

// Row as stored in conductor_hub_rankings.
export interface RankingRow {
  id?: number;
  version: number;
  task_ref: string; // S1 taskRefString output
  task_origin: TaskOrigin;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: HubBucket;
  rank_in_bucket: number;
  rationale: string | null;
  signals_summary: string | null; // JSON string
  ranked_at: number;
}

// Row in conductor_hub_history.
export interface HistoryRow {
  id?: number;
  version: number;
  ran_at: number;
  model_used: string;
  trigger_batch_size: number;
  trigger_event_ids: string | null; // JSON array
  input_signal_ids: string | null; // JSON array
  ranking_summary: string; // JSON
  duration_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  notes: string; // REQUIRED (NOT NULL)
}

// Row in conductor_hub_user_signals.
export interface UserSignal {
  id?: number;
  task_ref: string;
  signal_type: UserSignalType;
  payload: string | null; // JSON
  created_at: number;
  expires_at: number | null;
}

// What the agent returns and the WS pushes to the frontend.
export interface HubTaskCard {
  task_ref: string;
  task_origin: TaskOrigin;
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  bucket: HubBucket;
  rank_in_bucket: number;
  rationale: string | null;
}

export interface HubSnapshot {
  version: number;
  ranked_at: number;
  buckets: {
    hot: HubTaskCard[];
    warm: HubTaskCard[];
    cool: HubTaskCard[];
  };
}

// Batch-router input wrapper.
export interface BatchEvent {
  source: 'event_bus' | 'virtual_user_signal' | 'cold_start';
  event_row: EventRow | null; // null for virtual / cold_start
  received_at: number;
}

export interface VirtualUserSignalEvent {
  task_ref: string;
  signal_type: UserSignalType;
  inserted_user_signal_id: number;
}

// Raw JSON output shape from agent.ts BEFORE validation.
export interface AgentRawOutput {
  buckets: {
    hot: Array<{ task_ref: string; rank_in_bucket: number; rationale?: string }>;
    warm: Array<{ task_ref: string; rank_in_bucket: number; rationale?: string }>;
    cool: Array<{ task_ref: string; rank_in_bucket: number }>;
  };
  signals_summary: Array<string | number>;
  notes: string;
}
