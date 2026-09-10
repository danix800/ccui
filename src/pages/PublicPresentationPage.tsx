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
 *        - success   → PublicShareHeader + read-only session metadata block
 *
 * i18n keys live in the `share` namespace (see src/i18n/locales/&lt;lng&gt;/share.json).
 */

import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { PublicShareHeader } from '@/components/PublicShareHeader';
import { usePublicShareData, type PublicShareData } from '@/hooks/usePublicShareData';
import { createLogger } from '@/utils/logger';

const log = createLogger('PublicPresentationPage');

// ─── Local helpers ───────────────────────────────────────────────────────────

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  try {
    return new Date(t).toLocaleString();
  } catch {
    return iso;
  }
}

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

function SessionMetadataView({ data }: { data: PublicShareData }): JSX.Element {
  const { t } = useTranslation('share');
  const meta = data.session_metadata;
  const title = meta.title || t('publicPage.titleFallback');

  const rows = useMemo(
    () => [
      { key: 'project', label: t('publicPage.meta.project'), value: meta.project_path || '—' },
      {
        key: 'created',
        label: t('publicPage.meta.created'),
        value: formatTimestamp(meta.created_at),
      },
      {
        key: 'lastActivity',
        label: t('publicPage.meta.lastActivity'),
        value: formatTimestamp(meta.last_activity),
      },
      {
        key: 'messageCount',
        label: t('publicPage.meta.messageCount'),
        value: meta.message_count == null ? '—' : String(meta.message_count),
      },
      { key: 'model', label: t('publicPage.meta.model'), value: meta.model || '—' },
    ],
    [meta, t]
  );

  return (
    <main className="mx-auto max-w-3xl px-6 py-8" data-testid="public-share-content">
      <h1 className="mb-2 text-2xl font-semibold text-gray-900 dark:text-gray-100">{title}</h1>
      {meta.summary ? (
        <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">{meta.summary}</p>
      ) : null}
      <dl className="grid grid-cols-1 gap-y-3 sm:grid-cols-[max-content_1fr] sm:gap-x-6">
        {rows.map((row) => (
          <div key={row.key} className="contents">
            <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {row.label}
            </dt>
            <dd
              className="break-all text-sm text-gray-900 dark:text-gray-100"
              data-testid={`public-share-meta-${row.key}`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </main>
  );
}

// ─── Main page component ─────────────────────────────────────────────────────

export function PublicPresentationPage(): JSX.Element {
  const { token } = useParams<{ token: string }>();
  const { t } = useTranslation('share');
  const { data, error, loading } = usePublicShareData(token);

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
        <SessionMetadataView data={data} />
      </div>
    );
  }

  // Fallback — should not normally be reached (loading covers this).
  return <LoadingBlock label={t('publicPage.loading')} />;
}

export default PublicPresentationPage;
