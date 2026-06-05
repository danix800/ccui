// src/__tests__/regressions/hub-Page.test.tsx
//
// S5b Task 4.6 — Hub page integration:
//   - Mounts and immediately fetches GET /api/hub/state (REST snapshot
//     is always the first visible payload — resilient view, spec §2)
//   - Opens a WebSocket via connectHubWs; subsequent frames replace the
//     visible snapshot
//   - Hot bucket renders HotCard, warm renders WarmRow, cool renders
//     CoolRow (per task brief — MUST not accidentally use HotCard for all)
//   - Pin/snooze/mark_seen click → POST /api/hub/user-signal with
//     task_ref + signal_type body

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import Hub from '@/pages/Hub';

import type { HubSnapshot } from '@/types/hub';

// --- mocks ---------------------------------------------------------------

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

const wsCallbacks: Array<(snap: unknown) => void> = [];
const closeMock = vi.fn();
vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: (cb: (snap: unknown) => void) => {
    wsCallbacks.push(cb);
    return { close: closeMock, isOpen: () => true };
  },
}));

beforeEach(() => {
  fetchMock.mockReset();
  wsCallbacks.length = 0;
  closeMock.mockReset();
});

function makeSnapshot(overrides: Partial<HubSnapshot> = {}): HubSnapshot {
  return {
    version: 1,
    ranked_at: Date.now(),
    buckets: {
      hot: [
        {
          task_ref: 'pge:hot-1',
          task_origin: 'pge',
          task_id: 'fl-hot-1',
          session_id: null,
          project_path: null,
          bucket: 'hot',
          rank_in_bucket: 1,
          rationale: 'Hot rationale',
        },
      ],
      warm: [
        {
          task_ref: 'session:warm-1',
          task_origin: 'session',
          task_id: 'sess-warm-1',
          session_id: 'app-warm-1',
          project_path: '/warm',
          bucket: 'warm',
          rank_in_bucket: 1,
          rationale: 'Warm rationale',
        },
      ],
      cool: [
        {
          task_ref: 'scheduled:cool-1',
          task_origin: 'scheduled',
          task_id: 'cool-1',
          session_id: null,
          project_path: null,
          bucket: 'cool',
          rank_in_bucket: 1,
          rationale: null,
        },
      ],
    },
    ...overrides,
  };
}

function arrangeStateFetch(snapshot: HubSnapshot | null): void {
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/hub/state')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ snapshot }),
      });
    }
    if (url === '/api/hub/user-signal') {
      return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
    }
    return Promise.resolve({ ok: false, status: 404 });
  });
}

// --- tests ---------------------------------------------------------------

describe('regression: Hub page', () => {
  it('renders REST snapshot on mount and uses HotCard / WarmRow / CoolRow per bucket', async () => {
    arrangeStateFetch(makeSnapshot());
    render(<Hub />);

    await waitFor(() => {
      expect(screen.getByTestId('hub-hot-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('hub-warm-row')).toBeInTheDocument();
    expect(screen.getByTestId('hub-cool-row')).toBeInTheDocument();
    // Sanity: no HotCard leakage into warm/cool sections.
    expect(screen.getAllByTestId('hub-hot-card')).toHaveLength(1);
  });

  it('renders empty-state when REST returns null snapshot', async () => {
    arrangeStateFetch(null);
    render(<Hub />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText(/no ranked tasks yet/i)).toBeInTheDocument();
  });

  it('updates the rendered snapshot when the WS pushes a new frame', async () => {
    arrangeStateFetch(makeSnapshot());
    render(<Hub />);
    await waitFor(() => expect(screen.getByText('pge:hot-1')).toBeInTheDocument());

    // Push a v2 snapshot via WS
    const v2 = makeSnapshot({
      version: 2,
      buckets: {
        hot: [
          {
            task_ref: 'pge:hot-2',
            task_origin: 'pge',
            task_id: 'fl-hot-2',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 1,
            rationale: 'New hot rationale',
          },
        ],
        warm: [],
        cool: [],
      },
    });
    wsCallbacks[0](v2);

    await waitFor(() => expect(screen.getByText('pge:hot-2')).toBeInTheDocument());
    expect(screen.queryByText('pge:hot-1')).toBeNull();
  });

  it('posts /api/hub/user-signal when user clicks Pin on a hot card', async () => {
    arrangeStateFetch(makeSnapshot());
    render(<Hub />);
    await waitFor(() => expect(screen.getByTestId('hub-hot-card')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^pin$/i }));

    await waitFor(() => {
      const userSignalCall = fetchMock.mock.calls.find((c) => c[0] === '/api/hub/user-signal');
      expect(userSignalCall).toBeDefined();
      const body = JSON.parse(userSignalCall![1].body as string);
      expect(body).toMatchObject({ task_ref: 'pge:hot-1', signal_type: 'pin' });
    });
  });

  it('HK-1: snooze click posts a non-null payload.until_ts > now (backend requires it)', async () => {
    arrangeStateFetch(makeSnapshot());
    render(<Hub />);
    await waitFor(() => expect(screen.getByTestId('hub-hot-card')).toBeInTheDocument());

    const before = Date.now();
    fireEvent.click(screen.getByRole('button', { name: /^snooze$/i }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => c[0] === '/api/hub/user-signal');
      expect(call).toBeDefined();
      const body = JSON.parse(call![1].body as string);
      expect(body.task_ref).toBe('pge:hot-1');
      expect(body.signal_type).toBe('snooze');
      expect(body.payload).toBeDefined();
      const until = body.payload.until_ts;
      expect(typeof until).toBe('number');
      // until must be strictly in the future (backend rejects otherwise).
      expect(until).toBeGreaterThan(before);
      // sanity: default of 60 minutes; allow a 1-second jitter window.
      const expected = before + 60 * 60 * 1000;
      expect(Math.abs(until - expected)).toBeLessThan(2000);
    });
  });

  it('closes the WS handle on unmount', async () => {
    arrangeStateFetch(makeSnapshot());
    const { unmount } = render(<Hub />);
    await waitFor(() => expect(wsCallbacks.length).toBe(1));
    unmount();
    expect(closeMock).toHaveBeenCalled();
  });

  it('drops stale REST snapshot when newer WS frame already landed (race regression)', async () => {
    // Stale-write race: WS frame v=5 lands first (t=100ms), REST response v=4
    // arrives later (t=500ms). Pre-fix, the REST handler called setSnapshot
    // unconditionally so the older v=4 snapshot would overwrite the newer v=5
    // until the next WS frame self-healed. Post-fix, setSnapshot is
    // version-monotonic — older snapshots are dropped silently.
    //
    // We hold the REST promise via a deferred we control, fire the WS frame
    // first, then resolve REST and assert the v=5 hot task is still rendered.

    let resolveRest!: (value: { ok: true; json: () => Promise<unknown> }) => void;
    const restPromise = new Promise<{ ok: true; json: () => Promise<unknown> }>((resolve) => {
      resolveRest = resolve;
    });

    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/hub/state')) {
        return restPromise;
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    render(<Hub />);

    // Wait until the WS subscription is wired (the WS useEffect fires
    // independently of REST, so this resolves immediately after mount).
    await waitFor(() => expect(wsCallbacks.length).toBe(1));

    // Newer WS frame lands first: v=5 with task "pge:ws-v5".
    const v5: HubSnapshot = {
      version: 5,
      ranked_at: Date.now(),
      buckets: {
        hot: [
          {
            task_ref: 'pge:ws-v5',
            task_origin: 'pge',
            task_id: 'fl-ws-v5',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 1,
            rationale: 'Newer WS frame',
          },
        ],
        warm: [],
        cool: [],
      },
    };
    wsCallbacks[0](v5);

    // v=5 visible.
    await waitFor(() => expect(screen.getByText('pge:ws-v5')).toBeInTheDocument());

    // Now the slow REST response lands with an older v=4.
    const v4: HubSnapshot = {
      version: 4,
      ranked_at: Date.now() - 1000,
      buckets: {
        hot: [
          {
            task_ref: 'pge:rest-v4',
            task_origin: 'pge',
            task_id: 'fl-rest-v4',
            session_id: null,
            project_path: null,
            bucket: 'hot',
            rank_in_bucket: 1,
            rationale: 'Older REST snapshot',
          },
        ],
        warm: [],
        cool: [],
      },
    };
    resolveRest({ ok: true, json: async () => ({ snapshot: v4 }) });

    // Flush promise queue so the REST .then handlers run and setSnapshot
    // is called (or, post-fix, called-but-rejected by the version guard).
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    // v=5 must STILL be the rendered snapshot; the older v=4 was dropped.
    expect(screen.getByText('pge:ws-v5')).toBeInTheDocument();
    expect(screen.queryByText('pge:rest-v4')).toBeNull();
  });
});
