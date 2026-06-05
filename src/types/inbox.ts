// src/types/inbox.ts
//
// S6 spec §4.6 — shared types for the Inbox surface.

export type InboxSeverityRaw = 'low' | 'normal' | 'high';
export type InboxSeverityEffective = 'low' | 'medium' | 'high' | 'critical';
export type InboxStatus = 'pending' | 'processing' | 'handled' | 'dismissed';

export interface InboxNextStep {
  step: string;
  owner: string;
  urgency: string;
}

export interface InboxItem {
  id: number;
  type: string;
  recommended_action: string;
  severity_raw: InboxSeverityRaw;
  severity_effective: InboxSeverityEffective;
  priority: string;
  summary: string;
  rationale: string;
  next_steps: InboxNextStep[];
  target_session_id: string;
  target_session_exists: boolean;
  source_signal_id: number;
  batch_size: number;
  status: InboxStatus;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
  created_at_ms: number;
  is_unread: boolean;
}

export interface InboxSnapshot {
  version: number;
  fetched_at: number;
  unread_count: number;
  items: InboxItem[];
}

export interface InboxSnapshotFrame {
  type: 'inbox.snapshot';
  snapshot: InboxSnapshot;
}

export interface InboxUnreadFrame {
  type: 'inbox.unread';
  unread_count: number;
}

export type InboxWsFrame = InboxSnapshotFrame | InboxUnreadFrame;
