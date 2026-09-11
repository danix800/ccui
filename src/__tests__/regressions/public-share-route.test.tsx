/**
 * Regression test — public share route wiring.
 *
 * Verifies task brief P3-3:
 *   1. `/share/:token` renders <PublicPresentationPage> WITHOUT going
 *      through <ProtectedRoute> (unauthenticated visitors reach the page).
 *   2. While the page is mounted, a <meta name="robots" content="noindex">
 *      element is present in <head>, keeping the shared URL out of
 *      search-engine indices.
 *
 * We render the exported `<AppRoutes>` — the top-level routes tree used by
 * <App/> — inside a MemoryRouter. This mirrors production routing exactly
 * without pulling in the real AuthProvider or WebSocket stack, which would
 * make outbound requests during the test.
 */

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ── Mocks ───────────────────────────────────────────────────────────────

// If <ProtectedRoute> wraps the share route, we'll see this marker and
// the assertion will fail.
vi.mock('@/components/ProtectedRoute', () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="protected-wrapper">{children}</div>
  ),
}));

// Heavy authenticated-side subtrees — replaced with tiny stubs so this
// test doesn't require the full app to boot.
vi.mock('@/AppContent', () => ({
  default: () => <div data-testid="app-content">app-content</div>,
}));
vi.mock('@/pages/Hub', () => ({ default: () => <div>hub</div> }));
vi.mock('@/pages/Inbox', () => ({ default: () => <div>inbox</div> }));
vi.mock('@/components/inbox/InboxToast', () => ({ default: () => null }));

// Provide deterministic data so PublicPresentationPage lands in the
// success branch without a real fetch.
vi.mock('@/hooks/usePublicShareData', () => ({
  usePublicShareData: () => ({
    loading: false,
    error: null,
    data: {
      app_session_id: 'app-x',
      shared_by: 'alice',
      expires_at: '2030-01-01T00:00:00.000Z',
      session_metadata: {
        project_path: '/tmp/demo',
        title: 'Shared demo',
        summary: null,
        created_at: '2026-09-01T00:00:00.000Z',
        last_activity: '2026-09-01T00:00:00.000Z',
        message_count: 3,
        model: 'claude-opus-4-7',
      },
      // Heal-1 H-2a: hook now surfaces normalized messages. This route-level
      // wiring test only checks route mounting + noindex, so an empty
      // transcript is fine — PresentationOverlay's empty state renders a
      // placeholder rather than crashing on undefined.
      messages: [],
    },
  }),
}));

// AppRoutes is what we're actually testing. Import AFTER the mocks above
// so the module graph resolves against the stubbed dependencies.
import { AppRoutes } from '@/App';

afterEach(() => {
  document.querySelectorAll('meta[name="robots"]').forEach((m) => m.remove());
  document.title = '';
});

const TOKEN = 'a'.repeat(32);

describe('Public share route (App-level wiring)', () => {
  it('renders <PublicPresentationPage> at /share/:token without <ProtectedRoute>', () => {
    render(
      <MemoryRouter initialEntries={[`/share/${TOKEN}`]}>
        <AppRoutes />
      </MemoryRouter>
    );

    // Share page marker is present.
    expect(screen.getByTestId('public-share-header')).toBeInTheDocument();

    // Auth wrapper must NOT be present — the share route bypasses it.
    expect(screen.queryByTestId('protected-wrapper')).not.toBeInTheDocument();

    // And the authenticated app must not have rendered.
    expect(screen.queryByTestId('app-content')).not.toBeInTheDocument();
  });

  it('adds <meta name="robots" content="noindex"> while the share page is mounted', () => {
    render(
      <MemoryRouter initialEntries={[`/share/${TOKEN}`]}>
        <AppRoutes />
      </MemoryRouter>
    );

    const meta = document.querySelector('meta[name="robots"]');
    expect(meta).not.toBeNull();
    expect(meta?.getAttribute('content')).toBe('noindex');
  });

  it('non-share routes still go through <ProtectedRoute>', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(screen.getByTestId('protected-wrapper')).toBeInTheDocument();
    expect(screen.getByTestId('app-content')).toBeInTheDocument();
  });
});
