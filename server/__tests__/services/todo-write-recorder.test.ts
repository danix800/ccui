/**
 * Unit tests for the TodoWrite recorder helper.
 *
 * The recorder is the single chokepoint that turns a Claude SDK assistant
 * frame containing a `tool_use` block named `TodoWrite` into a call to
 * `sessionTasksDb.upsertFrame`. It must be a no-op for any other frame
 * shape and best-effort (never throw) on DAO failure.
 *
 * Backend tests run under jest. The plan was originally drafted against
 * vitest; the assertions / fixtures are the same — only the mock API
 * differs (jest.fn / jest.unstable_mockModule + dynamic import).
 */
import { jest } from '@jest/globals';

const upsertFrame = jest.fn();
jest.unstable_mockModule('@server/database/session-tasks', () => ({
  sessionTasksDb: { upsertFrame },
}));

// Dynamic import after mock registration (ESM requirement)
const { recordTodoWriteIfPresent } = await import('@server/services/todo-write-recorder');

function mkToolUseFrame(name: string, input: unknown, id = 'tu_1') {
  return {
    type: 'assistant',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id, name, input }],
    },
  };
}

describe('recordTodoWriteIfPresent', () => {
  beforeEach(() => {
    upsertFrame.mockReset();
  });

  it('forwards TodoWrite frames to upsertFrame', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', {
        todos: [
          { content: 'a', status: 'pending', activeForm: 'doing a' },
          { content: 'b', status: 'in_progress', activeForm: 'doing b' },
        ],
      }),
      'sess-1',
      '/proj/x'
    );
    expect(upsertFrame).toHaveBeenCalledTimes(1);
    const arg = upsertFrame.mock.calls[0][0] as {
      session_id: string;
      project_path: string;
      frame_id: string;
      items: Array<{ ordinal: number; content: string; status: string }>;
    };
    expect(arg.session_id).toBe('sess-1');
    expect(arg.project_path).toBe('/proj/x');
    expect(arg.items).toHaveLength(2);
    expect(arg.items[0].ordinal).toBe(0);
    expect(arg.items[1].ordinal).toBe(1);
    // frame_id is derived from the tool_use id for idempotency
    expect(arg.frame_id).toBe('tu_1');
  });

  it('tolerates partial frames missing status (defaults to pending)', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', {
        todos: [{ content: 'partial', activeForm: 'doing partial' }], // no status
      }),
      'sess-1',
      '/proj/x'
    );
    const arg = upsertFrame.mock.calls[0][0] as {
      items: Array<{ status: string }>;
    };
    expect(arg.items[0].status).toBe('pending');
  });

  it('ignores non-TodoWrite tool_use frames', () => {
    recordTodoWriteIfPresent(mkToolUseFrame('Bash', { command: 'ls' }), 's', '/p');
    expect(upsertFrame).not.toHaveBeenCalled();
  });

  it('ignores user / system / text-only assistant frames', () => {
    recordTodoWriteIfPresent({ type: 'user', message: { role: 'user', content: 'hi' } }, 's', '/p');
    recordTodoWriteIfPresent(
      {
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] },
      },
      's',
      '/p'
    );
    expect(upsertFrame).not.toHaveBeenCalled();
  });

  it('swallows malformed input.todos shape without throwing', () => {
    expect(() =>
      recordTodoWriteIfPresent(mkToolUseFrame('TodoWrite', { not_todos: 'wat' }), 's', '/p')
    ).not.toThrow();
    expect(upsertFrame).not.toHaveBeenCalled();
  });

  it('no-ops when session_id or project_path is missing', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', { todos: [{ content: 'x', status: 'pending', activeForm: '' }] }),
      '',
      '/p'
    );
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', { todos: [{ content: 'x', status: 'pending', activeForm: '' }] }),
      's',
      ''
    );
    expect(upsertFrame).not.toHaveBeenCalled();
  });

  it('catches DAO throws and never re-throws (best-effort)', () => {
    upsertFrame.mockImplementationOnce(() => {
      throw new Error('db gone');
    });
    expect(() =>
      recordTodoWriteIfPresent(
        mkToolUseFrame('TodoWrite', {
          todos: [{ content: 'x', status: 'pending', activeForm: '' }],
        }),
        's',
        '/p'
      )
    ).not.toThrow();
  });
});
