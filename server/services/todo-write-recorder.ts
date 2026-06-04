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

import { sessionTasksDb } from '@server/database/session-tasks';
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
    }
  }
}
