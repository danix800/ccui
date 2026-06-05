// server/__tests__/regressions/conductor-debouncer.test.ts
//
// S5 Task 2.1 — per-session debouncer (§6).

import { jest } from '@jest/globals';

import { Debouncer } from '@server/services/conductor/debouncer';

import type { BatchedSignal } from '@server/services/conductor/types';

function mk(
  session_id: string,
  source_signal_id: number,
  payload_type = 'stuck_signal:idle'
): BatchedSignal {
  return {
    source_signal_id,
    session_id,
    project_path: '/tmp',
    payload_type,
    priority: 'normal',
    summary: '',
    received_at: Date.now(),
  };
}

describe('regression: conductor debouncer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('drains a single session bucket after debounce window', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(1, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue(mk('s1', 1));
    expect(drained).toHaveLength(0);
    jest.advanceTimersByTime(1100);
    expect(drained).toHaveLength(1);
    expect(drained[0].map((s) => s.source_signal_id)).toEqual([1]);
  });

  it('resets the timer on a subsequent signal to the same session', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(2, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue(mk('s1', 1));
    jest.advanceTimersByTime(1500);
    deb.enqueue(mk('s1', 2)); // resets — should now fire 2s later, not 0.5s
    jest.advanceTimersByTime(1500);
    expect(drained).toHaveLength(0);
    jest.advanceTimersByTime(600);
    expect(drained).toHaveLength(1);
    expect(drained[0].map((s) => s.source_signal_id)).toEqual([1, 2]);
  });

  it('keeps separate buckets per session_id', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(1, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue(mk('s1', 1));
    deb.enqueue(mk('s2', 2));
    jest.advanceTimersByTime(1100);
    expect(drained).toHaveLength(2);
    const sessions = drained.map((b) => b[0].session_id).sort();
    expect(sessions).toEqual(['s1', 's2']);
  });

  it('signal with empty session_id falls into __no_session__ bucket', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(1, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue({ ...mk('', 1) });
    jest.advanceTimersByTime(1100);
    expect(drained).toHaveLength(1);
  });

  it('cancelAll clears all pending timers without firing the callback', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(1, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue(mk('s1', 1));
    deb.enqueue(mk('s2', 2));
    deb.cancelAll();
    jest.advanceTimersByTime(5000);
    expect(drained).toHaveLength(0);
  });

  it('drain removes bucket atomically — subsequent enqueue starts a fresh bucket', () => {
    const drained: BatchedSignal[][] = [];
    const deb = new Debouncer(1, async (batch) => {
      drained.push([...batch]);
    });
    deb.enqueue(mk('s1', 1));
    jest.advanceTimersByTime(1100);
    expect(drained).toHaveLength(1);
    deb.enqueue(mk('s1', 2));
    jest.advanceTimersByTime(1100);
    expect(drained).toHaveLength(2);
    expect(drained[1].map((s) => s.source_signal_id)).toEqual([2]); // NOT [1, 2]
  });
});
