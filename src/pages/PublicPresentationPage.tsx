/**
 * PublicPresentationPage — public read-only viewer at `/share/:token`.
 *
 * Zero-coupling: unauthenticated visitors reach this page without a login.
 * The component:
 *   1. Reads the token from useParams()
 *   2. Fetches the share payload via usePublicShareData (no auth header)
 *   3. Renders one of five states:
 *        - loading   → spinner/skeleton
 *        - 'gone'    → friendly "no longer available" message (spec §6.5)
 *        - 'invalid_token' → 404-style "invalid link" message
 *        - 'network' → error + Retry button
 *        - success   → PublicShareHeader + <PresentationOverlay> transcript
 *
 * Heal-1 H-2b: the success path mounts <PresentationOverlay> so anonymous
 * viewers can read the full transcript (spec §2.1#2) rather than a metadata
 * "receipt" view. Filter/font local state persists for the mount lifetime;
 * onExit navigates home because a public visitor has no chat surface to
 * return to. PublicShareHeader stays in the DOM (though visually occluded by
 * the overlay's `fixed inset-0`) so it can carry the read-only attribution
 * meta and remain findable by tests.
 *
 * i18n keys live in the `share` namespace (see src/i18n/locales/&lt;lng&gt;/share.json).
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';

import { PublicShareHeader } from '@/components/PublicShareHeader';
import { PresentationOverlay } from '@/features/presentation';
import { usePublicShareData } from '@/hooks/usePublicShareData';
import { createLogger } from '@/utils/logger';

import type { FilterLevel, FontSize } from '@/features/presentation/types';

const log = createLogger('PublicPresentationPage');

// ─── Local helpers ───────────────────────────────────────────────────────────

/**
 * Set document.title and a robots=noindex meta tag while this page is mounted;
 * restore both on unmount. This intentionally avoids adding a new dependency
 * (react-helmet-async is not part of the project) and instead uses the
 * standard DOM API.
 */
function usePublicPageMeta(title: string | null): void {
  useEffect(() => {
    const prevTitle = document.title;
    if (title) document.title = title;

    // Ensure <meta name="robots" content="noindex"> exists for the duration
    // of the mount, so search engines won't index shared session URLs.
    const existing = document.querySelector('meta[name="robots"]');
    let inserted: HTMLMetaElement | null = null;
    if (!existing) {
      inserted = document.createElement('meta');
      inserted.setAttribute('name', 'robots');
      inserted.setAttribute('content', 'noindex');
      document.head.appendChild(inserted);
    } else if (existing.getAttribute('content') !== 'noindex') {
      existing.setAttribute('data-prev-content', existing.getAttribute('content') || '');
      existing.setAttribute('content', 'noindex');
    }

    return () => {
      document.title = prevTitle;
      if (inserted && inserted.parentNode) {
        inserted.parentNode.removeChild(inserted);
      } else if (existing && existing.hasAttribute('data-prev-content')) {
        existing.setAttribute('content', existing.getAttribute('data-prev-content') || '');
        existing.removeAttribute('data-prev-content');
      }
    };
  }, [title]);
}

// ─── Presentational blocks ───────────────────────────────────────────────────

function StatusBlock({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: JSX.Element;
}): JSX.Element {
  return (
    <div
      className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center"
      data-testid="public-share-status"
    >
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{title}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-400">{body}</p>
      {action}
    </div>
  );
}

function LoadingBlock({ label }: { label: string }): JSX.Element {
  return (
    <div
      className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-6"
      data-testid="public-share-loading"
    >
      <div
        aria-label={label}
        className="h-10 w-10 animate-spin rounded-full border-2 border-gray-300 border-t-blue-500 dark:border-gray-700 dark:border-t-blue-400"
      />
      <span className="text-sm text-gray-600 dark:text-gray-400">{label}</span>
    </div>
  );
}

// ─── Main page component ─────────────────────────────────────────────────────

export function PublicPresentationPage(): JSX.Element {
  const { token } = useParams<{ token: string }>();
  const { t } = useTranslation('share');
  const navigate = useNavigate();
  const { data, error, loading } = usePublicShareData(token);

  // PresentationOverlay is stateless with respect to filter/font — the owner
  // keeps that state so it survives filter toggles inside the toolbar.
  // Defaults ('smart', 'normal') mirror the authenticated presentation entry
  // point (see src/features/presentation/usePresentationMode.ts).
  const [filterLevel, setFilterLevel] = useState<FilterLevel>('smart');
  const [fontSize, setFontSize] = useState<FontSize>('normal');

  // Retry simply reloads the current URL — the hook's effect key is `token`,
  // so a full reload is the least-surprising way to reset transient network
  // errors without adding a stateful refetch API. `window.location.reload()`
  // is a no-op in test environments that don't implement it.
  const handleRetry = () => {
    try {
      if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
        window.location.reload();
      }
    } catch (err) {
      log.warn('reload failed', { err: err instanceof Error ? err.message : String(err) });
    }
  };

  // Public visitors have no chat surface to fall back to, so the overlay's
  // exit gesture (Escape or the toolbar close button) sends them to the
  // application root. In test environments MemoryRouter handles this without
  // touching window.location.
  const handleExit = () => {
    log.debug('presentation exit → /');
    navigate('/');
  };

  const docTitle = data ? t('publicPage.documentTitle', { name: data.shared_by }) : null;
  usePublicPageMeta(docTitle);

  useEffect(() => {
    log.debug('render state', {
      hasToken: Boolean(token),
      loading,
      error,
      hasData: Boolean(data),
    });
  }, [token, loading, error, data]);

  if (loading) {
    return <LoadingBlock label={t('publicPage.loading')} />;
  }

  if (error === 'gone') {
    return <StatusBlock title={t('publicHeader.readOnly')} body={t('publicPage.gone')} />;
  }

  if (error === 'invalid_token' || !token) {
    return <StatusBlock title="404" body={t('publicPage.invalid')} />;
  }

  if (error === 'network') {
    return (
      <StatusBlock
        title={t('publicPage.retry')}
        body={t('publicPage.network')}
        action={
          <button
            type="button"
            onClick={handleRetry}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            data-testid="public-share-retry-button"
          >
            {t('publicPage.retry')}
          </button>
        }
      />
    );
  }

  if (data) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-950">
        <PublicShareHeader sharedBy={data.shared_by} expiresAt={data.expires_at} />
        <PresentationOverlay
          messages={data.messages}
          filterLevel={filterLevel}
          fontSize={fontSize}
          toolbarVisible
          onExit={handleExit}
          onFilterChange={setFilterLevel}
          onFontSizeChange={setFontSize}
        />
      </div>
    );
  }

  // Fallback — should not normally be reached (loading covers this).
  return <LoadingBlock label={t('publicPage.loading')} />;
}

export default PublicPresentationPage;
