/**
 * Unified Task Layer S0 — repository for session_tasks.
 *
 * Persists the latest TodoWrite snapshot per session using a stable id keyed
 * on (session_id, ordinal, content). Frames are applied with replace
 * semantics — items missing from a later frame are removed (within the same
 * source='todowrite').
 *
 * NOTE: in-process module; uses the shared better-sqlite3 connection from
 * `@server/database/connection`. The id is short (24 hex chars of SHA-1) so
 * it stays under typical key limits while remaining unique enough for a
 * single user/session scope.
 */

import { createHash } from 'node:crypto';

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'abandoned';
export type TaskSource = 'todowrite' | 'archaeology' | 'manual';

export interface SessionTaskRow {
  id: string;
  session_id: string;
  project_path: string;
  source: TaskSource;
  external_ref: string | null;
  content: string;
  active_form: string | null;
  status: TaskStatus;
  parent_task_id: string | null;
  feature_item_id: string | null;
  ordinal: number;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

interface UpsertItem {
  ordinal: number;
  content: string;
  active_form?: string;
  status: 'pending' | 'in_progress' | 'completed';
}

interface UpsertFrameArgs {
  session_id: string;
  project_path: string;
  frame_id: string;
  items: UpsertItem[];
}

// Stable id: hash of (session_id, ordinal, content). Same todo, same id across frames.
function stableId(session_id: string, ordinal: number, content: string): string {
  return createHash('sha1')
    .update(`${session_id}|${ordinal}|${content}`)
    .digest('hex')
    .slice(0, 24);
}

export const sessionTasksDb = {
  upsertFrame(args: UpsertFrameArgs): void {
    const { session_id, project_path, frame_id, items } = args;
    log.debug('upsertFrame', { session_id, frame_id, itemCount: items.length });
    const now = Date.now();

    const tx = db.transaction(() => {
      // Replace semantics within source='todowrite': remove items no longer in this frame.
      const keepIds = new Set(items.map((it) => stableId(session_id, it.ordinal, it.content)));
      const existing = db
        .prepare(`SELECT id FROM session_tasks WHERE session_id = ? AND source = 'todowrite'`)
        .all(session_id) as { id: string }[];
      for (const row of existing) {
        if (!keepIds.has(row.id)) {
          db.prepare('DELETE FROM session_tasks WHERE id = ?').run(row.id);
        }
      }
      // Upsert each item. completed_at is sticky — set once when status flips to completed.
      const upsert = db.prepare(`
        INSERT INTO session_tasks (
          id, session_id, project_path, source, external_ref,
          content, active_form, status, ordinal,
          created_at, updated_at, completed_at
        )
        VALUES (
          @id, @session_id, @project_path, 'todowrite', @external_ref,
          @content, @active_form, @status, @ordinal,
          @now, @now, @completed_at
        )
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          active_form = excluded.active_form,
          ordinal = excluded.ordinal,
          external_ref = excluded.external_ref,
          updated_at = excluded.updated_at,
          completed_at = CASE
            WHEN excluded.status = 'completed' AND session_tasks.completed_at IS NULL
            THEN excluded.updated_at
            ELSE session_tasks.completed_at
          END
      `);
      for (const it of items) {
        upsert.run({
          id: stableId(session_id, it.ordinal, it.content),
          session_id,
          project_path,
          external_ref: frame_id,
          content: it.content,
          active_form: it.active_form ?? null,
          status: it.status,
          ordinal: it.ordinal,
          now,
          completed_at: it.status === 'completed' ? now : null,
        });
      }
    });
    tx();
  },

  listBySession(session_id: string): SessionTaskRow[] {
    return db
      .prepare('SELECT * FROM session_tasks WHERE session_id = ? ORDER BY ordinal ASC')
      .all(session_id) as SessionTaskRow[];
  },
};
