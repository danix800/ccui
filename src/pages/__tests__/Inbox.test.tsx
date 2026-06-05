// src/pages/__tests__/Inbox.test.tsx
//
// S6 Task 6.1 — Inbox page integration tests.
// Covers vc-04 (route surface), vc-13 (mark-seen on mount),
// vc-15 (toast suppression while on /inbox), vc-17 (REST+WS merge),
// vc-18 (history tab switch).

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatchInboxSnapshotForToast } from '@/components/inbox/inbox-toast-queue';
import Inbox from '@/pages/Inbox';
import { authenticatedFetch } from '@/utils/api';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';

import type { InboxItem } from '@/types/inbox';

// vitest hoists `vi.mock` calls above all imports, so module-level placement
// here is purely stylistic and does not affect runtime ordering.
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: vi.fn(),
}));

// Override-1: real module path is `@/components/inbox/inbox-toast-queue`,
// NOT `@/utils/inbox-toast` (plan referred to a non-existent module).
vi.mock('@/components/inbox/inbox-toast-queue', () => ({
  showInboxToast: vi.fn(),
  dispatchInboxSnapshotForToast: vi.fn(),
}));

const fakeItem: InboxItem = {
  id: 1,
  type: 'triage.pause',
  recommended_action: 'pause',
  severity_raw: 'high',
  severity_effective: 'critical',
  priority: 'P1',
  summary: 'Critical fail',
  rationale: 'Build red',
  next_steps: [{ step: 'Look at logs', owner: 'user', urgency: 'high' }],
  target_session_id: 'sess-1',
  target_session_exists: true,
  source_signal_id: 42,
  batch_size: 1,
  status: 'pending',
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-05T10:00:00Z',
  created_at_ms: Date.now(),
  is_unread: true,
};

describe('Inbox page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Override-3: return the InboxWsHandle shape (not a bare function).
    (getOrCreateInboxConnection as ReturnType<typeof vi.fn>).mockReturnValue({
      unsubscribe: (): void => {},
    });
  });

  it('paints REST snapshot and dispatches mark-seen', async () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/inbox/active') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ version: 1, fetched_at: 0, unread_count: 1, items: [fakeItem] }),
        });
      }
      if (url === '/api/inbox/mark-seen') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, marked_at: 'now' }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );

    expect(await screen.findByText('Critical fail')).toBeInTheDocument();
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((c) => c[0]);
      expect(calls).toContain('/api/inbox/mark-seen');
    });
  });

  it('switches to history tab and fetches /history', async () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/inbox/active') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ version: 0, fetched_at: 0, unread_count: 0, items: [] }),
        });
      }
      if (url === '/api/inbox/mark-seen')
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      if (url.startsWith('/api/inbox/history')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              items: [{ ...fakeItem, id: 9, status: 'handled', is_unread: false }],
              next_cursor: null,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );

    // Tolerate dynamic `Active (N)` label.
    await screen.findByText(/Active/);
    // InboxTabs renders <button role="tab"> — explicit role overrides implicit button.
    await userEvent.click(screen.getByRole('tab', { name: /History/ }));
    expect(await screen.findByText('Critical fail')).toBeInTheDocument();
  });

  it('suppresses toast when on /inbox (onInboxPage=true)', async () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ version: 0, fetched_at: 0, unread_count: 0, items: [] }),
    });

    render(
      <MemoryRouter initialEntries={['/inbox']}>
        <Inbox />
      </MemoryRouter>
    );

    const wsMock = getOrCreateInboxConnection as ReturnType<typeof vi.fn>;
    await waitFor(() => {
      expect(wsMock).toHaveBeenCalled();
    });
    const cb = wsMock.mock.calls[0][0] as (frame: unknown) => void;
    // Override-2: WS frame is wrapped — push the snapshot frame shape.
    cb({
      type: 'inbox.snapshot',
      snapshot: { version: 2, fetched_at: 1, unread_count: 1, items: [fakeItem] },
    });
    // setSnapshot updater runs asynchronously; wait for dispatch side-effect.
    await waitFor(() => {
      expect(
        (dispatchInboxSnapshotForToast as ReturnType<typeof vi.fn>).mock.calls[0]
      ).toBeDefined();
    });
    expect((dispatchInboxSnapshotForToast as ReturnType<typeof vi.fn>).mock.calls[0][2]).toBe(true);
  });
});
