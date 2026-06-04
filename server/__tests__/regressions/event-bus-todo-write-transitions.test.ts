// S3 Event Bus regression — Task 2.3.
//
// Asserts that recordTodoWriteIfPresent emits a todo_* event per
// status transition: new task → todo_created, status flip → mapped
// event, dropped task (replace semantics) → todo_abandoned.

import { db } from '@server/database/connection';
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';

const TEST_SESSION_ID = `evbus-todo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_PROJECT_PATH = `/tmp/evbus-todo-${Math.random().toString(36).slice(2, 8)}`;

interface EventsRow {
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
}

function rows(): EventsRow[] {
  return db
    .prepare(
      "SELECT event_type, session_id, project_path, source_pk, payload FROM events WHERE source = 'tasks' AND session_id = ? ORDER BY id ASC"
    )
    .all(TEST_SESSION_ID) as EventsRow[];
}

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);
  db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(TEST_SESSION_ID);
}

function frame(todos: Array<{ content: string; activeForm?: string; status: string }>): unknown {
  return {
    type: 'assistant',
    message: {
      content: [
        {
          type: 'tool_use',
          id: `tu_${Math.random().toString(36).slice(2, 8)}`,
          name: 'TodoWrite',
          input: { todos },
        },
      ],
    },
  };
}

describe('regression: todo-write-recorder → tasks events', () => {
  beforeAll(cleanup);
  afterAll(cleanup);
  beforeEach(() => {
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);
    db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(TEST_SESSION_ID);
  });

  it('emits todo_created for each new task on first frame', () => {
    recordTodoWriteIfPresent(
      frame([
        { content: 'Task A', activeForm: 'Doing A', status: 'pending' },
        { content: 'Task B', activeForm: 'Doing B', status: 'pending' },
      ]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    const r = rows();
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.event_type === 'todo_created')).toBe(true);
    expect(r.every((x) => x.project_path === TEST_PROJECT_PATH)).toBe(true);
    expect(new Set(r.map((x) => x.source_pk)).size).toBe(2);
  });

  it('emits todo_in_progress when a task flips pending→in_progress', () => {
    recordTodoWriteIfPresent(
      frame([{ content: 'Task A', activeForm: 'Doing A', status: 'pending' }]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    recordTodoWriteIfPresent(
      frame([{ content: 'Task A', activeForm: 'Doing A', status: 'in_progress' }]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('todo_in_progress');
  });

  it('emits todo_completed when a task flips to completed', () => {
    recordTodoWriteIfPresent(
      frame([{ content: 'Task A', activeForm: 'Doing A', status: 'in_progress' }]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    recordTodoWriteIfPresent(
      frame([{ content: 'Task A', activeForm: 'Doing A', status: 'completed' }]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('todo_completed');
  });

  it('emits todo_abandoned when a task is dropped from the frame (replace semantics)', () => {
    recordTodoWriteIfPresent(
      frame([
        { content: 'Task A', activeForm: 'Doing A', status: 'pending' },
        { content: 'Task B', activeForm: 'Doing B', status: 'pending' },
      ]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    // Frame B drops "Task B" entirely.
    recordTodoWriteIfPresent(
      frame([{ content: 'Task A', activeForm: 'Doing A', status: 'pending' }]),
      TEST_SESSION_ID,
      TEST_PROJECT_PATH
    );
    const r = rows();
    // Only "Task B" was dropped; A unchanged → no event for A.
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('todo_abandoned');
  });

  it('emits no events when nothing changes between identical frames', () => {
    const f = frame([{ content: 'Task A', activeForm: 'Doing A', status: 'pending' }]);
    recordTodoWriteIfPresent(f, TEST_SESSION_ID, TEST_PROJECT_PATH);
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    recordTodoWriteIfPresent(f, TEST_SESSION_ID, TEST_PROJECT_PATH);
    expect(rows()).toHaveLength(0);
  });
});
