/**
 * Regression: orchestrator.sendMessage used to push blindly into
 * activeSessions[sid].input. If that Pushable was reaped (5-min idle
 * timeout), the push was silently swallowed and the Planner never woke up.
 *
 * After fix:
 *  - Pushable.isDone() lets callers detect a dead stream.
 *  - sendMessage treats a done Pushable as a cache miss and falls through
 *    to the fresh-query branch (or rejects, depending on policy).
 *
 * Uses jest fake timers to advance BROWSER_SESSION_KEEP_ALIVE_MS (default
 * 300 000 ms) without sleeping in real time.
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');
const { addSession, removeSession } = await import('@server/claude-sdk/session-management');
const { createPersistentQuery, resetQueryTimeout } =
  await import('@server/claude-sdk/persistent-queries');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('detects a done Pushable instead of silently swallowing a push', () => {
  const sid = 'planner-stale-sid';
  const sessionKey = `/tmp/proj-${sid}`;
  const input = new Pushable();
  const fakeQuery = { interrupt: jest.fn(), close: jest.fn() } as never;

  try {
    addSession(sid, fakeQuery, [], null, '/tmp/proj', null, null, input as never);
    createPersistentQuery(sessionKey, fakeQuery, input as never, {} as never, sid);
    resetQueryTimeout(sessionKey);

    // Advance past the 5-minute idle window — setTimeout fires,
    // closePersistentQuery runs, wrapper.input.end() is called.
    jest.advanceTimersByTime(300_001);

    // The Pushable is now done.
    expect(input.isDone()).toBe(true);

    // Callers MUST detect this and not silently lose the message.
    expect(() =>
      input.push({ type: 'user', message: { role: 'user', content: 'x' } } as never)
    ).toThrow(/closed|done|ended/i);
  } finally {
    removeSession(sid);
  }
});
