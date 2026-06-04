/**
 * TodoWrite recorder — single-purpose helper called from message-loop.ts.
 *
 * Parses one Claude SDK frame; if it carries an assistant `tool_use` block
 * named `TodoWrite`, forwards its `input.todos` to
 * `sessionTasksDb.upsertFrame`. Otherwise no-ops.
 *
 * Best-effort by design: every error path (malformed input, DAO throw,
 * missing context) is logged at warn/debug and swallowed so the
 * surrounding message-loop iteration is never aborted.
 */

import { createHash } from 'node:crypto';

import { db } from '@server/database/connection';
import { sessionTasksDb } from '@server/database/session-tasks';
import { emitEvent } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface ToolUseBlock {
  type: string;
  id?: string;
  name?: string;
  input?: { todos?: unknown };
}

interface AssistantLikeFrame {
  type?: string;
  message?: { content?: ToolUseBlock[] };
}

interface IncomingTodo {
  content?: string;
  status?: 'pending' | 'in_progress' | 'completed';
  activeForm?: string;
}

function normalizeStatus(s: unknown): 'pending' | 'in_progress' | 'completed' {
  // Mirror commit e25b67bd: partial streaming frames may arrive without status.
  if (s === 'in_progress' || s === 'completed' || s === 'pending') return s;
  return 'pending';
}

/** Mirror of session-tasks.stableId — must stay in sync. */
function taskStableId(session_id: string, ordinal: number, content: string): string {
  return createHash('sha1')
    .update(`${session_id}|${ordinal}|${content}`)
    .digest('hex')
    .slice(0, 24);
}

/** S3 Event Bus mapping: new status → events.event_type. */
function eventTypeForNewStatus(status: 'pending' | 'in_progress' | 'completed'): string {
  return status === 'in_progress'
    ? 'todo_in_progress'
    : status === 'completed'
      ? 'todo_completed'
      : 'todo_created'; // pending (back to pending counts as a re-creation)
}

/**
 * If the frame is an `assistant` message containing a `tool_use` block named
 * `TodoWrite`, forward its todos to `sessionTasksDb.upsertFrame`.
 *
 * Best-effort: never throws. Errors are logged and swallowed so the
 * message-loop keeps delivering the frame to the client.
 */
export function recordTodoWriteIfPresent(
  frame: unknown,
  sessionId: string,
  projectPath: string
): void {
  if (!sessionId || !projectPath) {
    log.warn('recordTodoWriteIfPresent: missing session_id or project_path', {
      sessionId,
      projectPath,
    });
    return;
  }
  const f = frame as AssistantLikeFrame;
  if (f?.type !== 'assistant') return;
  const blocks = f.message?.content;
  if (!Array.isArray(blocks)) return;

  for (const block of blocks) {
    if (block?.type !== 'tool_use' || block.name !== 'TodoWrite') continue;
    const todos = block.input?.todos;
    if (!Array.isArray(todos)) {
      log.debug('TodoWrite frame had non-array todos; skipping', { sessionId });
      continue;
    }
    const items = (todos as IncomingTodo[]).map((t, idx) => ({
      ordinal: idx,
      content: typeof t.content === 'string' ? t.content : '',
      active_form: typeof t.activeForm === 'string' ? t.activeForm : undefined,
      status: normalizeStatus(t.status),
    }));

    // S3 Event Bus — snapshot prior status per stable id, then upsert, then
    // diff to emit one event per transition.
    let priorStatus: Map<string, string> = new Map();
    try {
      const prior = db
        .prepare(
          `SELECT id, status FROM session_tasks WHERE session_id = ? AND source = 'todowrite'`
        )
        .all(sessionId) as Array<{ id: string; status: string }>;
      priorStatus = new Map(prior.map((r) => [r.id, r.status]));
    } catch (err) {
      log.warn('event-bus: failed to snapshot prior todowrite rows (continuing)', {
        err,
        sessionId,
      });
    }

    try {
      sessionTasksDb.upsertFrame({
        session_id: sessionId,
        project_path: projectPath,
        frame_id: block.id ?? `tu_${Date.now()}`, // tool_use id is stable per frame
        items,
      });
    } catch (err) {
      // CRITICAL: never let DB failures break the message-loop.
      log.warn('upsertFrame failed (continuing message-loop)', {
        err,
        sessionId,
        frame_id: block.id,
      });
      continue;
    }

    try {
      const seenIds = new Set<string>();
      // New / changed
      for (const it of items) {
        const id = taskStableId(sessionId, it.ordinal, it.content);
        seenIds.add(id);
        const before = priorStatus.get(id);
        if (before === it.status) continue;
        const evtType = before === undefined ? 'todo_created' : eventTypeForNewStatus(it.status);
        emitEvent({
          source: 'tasks',
          event_type: evtType,
          session_id: sessionId,
          project_path: projectPath,
          source_pk: id,
          payload: {
            task_id: id,
            content: it.content,
            from_status: before ?? null,
            to_status: it.status,
          },
        });
      }
      // Dropped — replace semantics → abandoned
      for (const [id, beforeStatus] of priorStatus) {
        if (seenIds.has(id)) continue;
        emitEvent({
          source: 'tasks',
          event_type: 'todo_abandoned',
          session_id: sessionId,
          project_path: projectPath,
          source_pk: id,
          payload: { task_id: id, from_status: beforeStatus, to_status: 'abandoned' },
        });
      }
    } catch (err) {
      log.warn('event-bus emit failed for todo transitions (continuing)', { err, sessionId });
    }
  }
}
