/**
 * Regression test — PublicPresentationPage.
 *
 * Covers the four required branches (task brief P3-2):
 *   1. success — renders <PublicShareHeader> + <PresentationOverlay> transcript
 *   2. 'gone' — friendly full-screen "no longer available" message
 *   3. 'invalid_token' — full-screen "invalid link" (404) message
 *   4. 'network' — error message + Retry button
 *
 * Heal-1 H-2b: the success path now mounts <PresentationOverlay> so the
 * anonymous viewer can read the full transcript (spec §2.1#2) rather than a
 * metadata-only receipt.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PublicPresentationPage from '@/pages/PublicPresentationPage';

// Mock the data hook so we don't have to mock global fetch here — the
// hook's contract is already exercised in usePublicShareData.test.ts.
vi.mock('@/hooks/usePublicShareData', () => {
  return {
    usePublicShareData: (...args: unknown[]) => hookImpl(...args),
  };
});

// We swap `hookImpl` between tests to simulate loading/error/success states.
let hookImpl: (...args: unknown[]) => {
  data: unknown;
  error: 'invalid_token' | 'gone' | 'network' | null;
  loading: boolean;
} = () => ({ data: null, error: null, loading: false });

function renderAt(token: string) {
  return render(
    <MemoryRouter initialEntries={[`/share/${token}`]}>
      <Routes>
        <Route path="/share/:token" element={<PublicPresentationPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const originalTitle = document.title;

beforeEach(() => {
  hookImpl = () => ({ data: null, error: null, loading: false });
});

afterEach(() => {
  document.title = originalTitle;
  // Clean up any noindex meta the page may have added.
  document.querySelectorAll('meta[name="robots"]').forEach((m) => m.remove());
});

describe('PublicPresentationPage', () => {
  it('renders the transcript via PresentationOverlay on success', async () => {
    hookImpl = () => ({
      loading: false,
      error: null,
      data: {
        app_session_id: 'app-1',
        shared_by: 'alice',
        expires_at: '2030-01-01T00:00:00.000Z',
        session_metadata: {
          project_path: '/tmp/demo',
          title: 'A shared demo',
          summary: 'summary text',
          created_at: '2026-09-01T10:00:00.000Z',
          last_activity: '2026-09-10T10:00:00.000Z',
          message_count: 42,
          model: 'claude-opus-4-7',
        },
        // Heal-1 H-2b: hook already normalized these into AppChatMessage-shape.
        messages: [
          {
            id: 'm-user',
            type: 'user',
            content: 'Hello Heal-1 from the user',
            timestamp: new Date('2026-09-11T00:00:00.000Z'),
          },
          {
            id: 'm-assistant',
            type: 'assistant',
            content: 'Assistant reply for Heal-1',
            timestamp: new Date('2026-09-11T00:00:01.000Z'),
          },
        ],
      },
    });

    renderAt('a'.repeat(32));

    // Public header must remain in the DOM even though the overlay covers it —
    // it carries the "read-only" badge and the "shared by" attribution.
    expect(await screen.findByTestId('public-share-header')).toBeInTheDocument();
    expect(screen.getByTestId('public-share-readonly-badge')).toHaveTextContent(/read-only/i);

    // Overlay renders the transcript: both turns must be reachable by their
    // rendered text. Markdown wraps content in <p>, so a substring match works.
    expect(screen.getByText(/Hello Heal-1 from the user/)).toBeInTheDocument();
    expect(screen.getByText(/Assistant reply for Heal-1/)).toBeInTheDocument();
  });

  it("renders 'gone' full-screen when share is expired/revoked", () => {
    hookImpl = () => ({ loading: false, error: 'gone', data: null });
    renderAt('b'.repeat(32));

    const status = screen.getByTestId('public-share-status');
    expect(status).toBeInTheDocument();
    // "no longer available" copy comes from share:publicPage.gone.
    expect(status.textContent || '').toMatch(/no longer available|不可用/i);
  });

  it("renders 'invalid_token' 404 message", () => {
    hookImpl = () => ({ loading: false, error: 'invalid_token', data: null });
    renderAt('c'.repeat(32));

    const status = screen.getByTestId('public-share-status');
    expect(status.textContent || '').toMatch(/404/);
    expect(status.textContent || '').toMatch(/invalid|无效/i);
  });

  it("renders 'network' error + retry button, and reload fires on click", async () => {
    hookImpl = () => ({ loading: false, error: 'network', data: null });

    // Spy on reload. happy-dom exposes location.reload as a plain function
    // that we can replace for the duration of the test.
    const reloadSpy = vi.fn();
    const origReload = window.location.reload;
    Object.defineProperty(window.location, 'reload', {
      configurable: true,
      value: reloadSpy,
    });

    renderAt('d'.repeat(32));

    const retry = screen.getByTestId('public-share-retry-button');
    expect(retry).toBeInTheDocument();
    fireEvent.click(retry);
    await waitFor(() => expect(reloadSpy).toHaveBeenCalledTimes(1));

    // Restore original reload.
    Object.defineProperty(window.location, 'reload', {
      configurable: true,
      value: origReload,
    });
  });
});
