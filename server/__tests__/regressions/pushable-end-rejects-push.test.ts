/**
 * Regression: Pushable used to silently accept items after end(), so callers
 * pushing into a reaped persistent-query input would have no signal that the
 * message was being dropped (the PGE Planner deadlock symptom). After fix,
 * Pushable exposes isDone() and push() throws after end().
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { Pushable } = await import('@server/claude-sdk/utilities');

describe('Pushable end semantics', () => {
  it('isDone() returns false initially and true after end()', () => {
    const p = new Pushable<number>();
    expect(p.isDone()).toBe(false);
    p.end();
    expect(p.isDone()).toBe(true);
  });

  it('push() throws after end()', () => {
    const p = new Pushable<number>();
    p.end();
    expect(() => p.push(42)).toThrow(/closed|done|ended/i);
  });

  it('iterator drains queued items before reporting done', async () => {
    const p = new Pushable<number>();
    p.push(1);
    p.push(2);
    p.end();

    const it = p[Symbol.asyncIterator]();
    expect(await it.next()).toEqual({ value: 1, done: false });
    expect(await it.next()).toEqual({ value: 2, done: false });
    expect(await it.next()).toEqual({ value: undefined, done: true });
  });
});
