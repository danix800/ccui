/**
 * Regression: PGE deadlock — when a persistent SDK query is reaped after
 * BROWSER_SESSION_KEEP_ALIVE_MS of idle time, activeSessions[sid].input
 * must be cleared, so a subsequent orchestrator.sendMessage cannot push to
 * a dead Pushable. Without this, send_msg from a sibling Generator
 * silently queues into a buffer that no consumer is reading from, and the
 * Planner never wakes.
 */
import { jest } from '@jest/globals';

import type { SDKUserMessage } from '@server/claude-sdk/message-handling';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');
const { addSession, getSession, getSessionInput, removeSession } =
  await import('@server/claude-sdk/session-management');
const { createPersistentQuery, closePersistentQuery } =
  await import('@server/claude-sdk/persistent-queries');

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

it('clears activeSessions input when the persistent query is reaped', async () => {
  const sid = 'planner-test-sid';
  const sessionKey = `/tmp/proj-${sid}`;
  const input = new Pushable<SDKUserMessage>();
  const fakeQuery = { interrupt: jest.fn(), close: jest.fn() } as never;

  try {
    addSession(sid, fakeQuery, [], null, '/tmp/proj', null, null, input);
    // Pass appSessionId so the wrapper can drive cleanup on reap.
    // SDKUserMessage is re-declared locally in message-handling.ts, so the
    // nominal type seen by session-management.ts differs from the SDK's own
    // SDKUserMessage seen by persistent-queries.ts. Cast through unknown to
    // share one Pushable across both module boundaries.
    createPersistentQuery(
      sessionKey,
      fakeQuery,
      input as unknown as Parameters<typeof createPersistentQuery>[2],
      {} as never,
      sid
    );

    // Sanity: input is reachable
    expect(getSessionInput(sid)).toBe(input);

    // Simulate the 5-minute idle reap
    await closePersistentQuery(sessionKey);

    // After reap, the registry MUST NOT hand back a dead Pushable.
    expect(getSessionInput(sid)).toBeUndefined();
    expect(getSession(sid)?.input).toBeUndefined();
  } finally {
    removeSession(sid);
  }
});
