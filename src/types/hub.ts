// src/types/hub.ts
//
// S5b — frontend mirror of server-side HubSnapshot / HubTaskCard /
// UserSignalType types. Kept under `src/types/` (vs. `shared/`) so
// the backend remains the source of truth: any payload change there
// MUST be reflected here, and tests assert the shapes line up.
//
// Reference: server/services/hub-agent/types.ts.

export type HubBucket = 'hot' | 'warm' | 'cool';

export const HUB_BUCKETS: readonly HubBucket[] = ['hot', 'warm', 'cool'] as const;

export type TaskOrigin = 'pge' | 'session' | 'scheduled';

export type UserSignalType = 'pin' | 'snooze' | 'mark_seen' | 'unpin' | 'unsnooze';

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

export interface UserSignalActions {
  onPin: (taskRef: string) => void;
  onSnooze: (taskRef: string) => void;
  onMarkSeen: (taskRef: string) => void;
}
