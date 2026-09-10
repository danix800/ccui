/**
 * PublicShareHeader — top-of-page header for the public /share/:token viewer.
 *
 * Displays three pieces of information for unauthenticated viewers:
 *   1. Who shared the session (`Shared by <name>`)
 *   2. When the share expires (formatted local timestamp)
 *   3. A "Read-only" badge to make clear no interactions are allowed
 *
 * i18n keys (share namespace):
 *   share:publicHeader.sharedBy   (Shared by {{name}})
 *   share:publicHeader.expiresAt  (Expires at {{time}})
 *   share:publicHeader.readOnly   (Read-only)
 */

import { useTranslation } from 'react-i18next';

import { createLogger } from '@/utils/logger';

const log = createLogger('PublicShareHeader');

export interface PublicShareHeaderProps {
  sharedBy: string;
  expiresAt: string; // ISO 8601 string
}

/**
 * Format an ISO timestamp for human display; falls back to the raw string
 * if parsing fails (e.g. malformed backend response).
 */
function formatExpiry(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    log.warn('unparseable expiresAt', { iso });
    return iso;
  }
  try {
    return new Date(t).toLocaleString();
  } catch (err) {
    log.warn('toLocaleString failed', {
      err: err instanceof Error ? err.message : String(err),
    });
    return iso;
  }
}

export function PublicShareHeader({ sharedBy, expiresAt }: PublicShareHeaderProps): JSX.Element {
  const { t } = useTranslation('share');
  const formatted = formatExpiry(expiresAt);

  return (
    <header
      className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-800 dark:bg-gray-900"
      data-testid="public-share-header"
    >
      <div className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-900 dark:text-gray-100">
          {t('publicHeader.sharedBy', { name: sharedBy })}
        </span>
        <span className="text-xs text-gray-600 dark:text-gray-400">
          {t('publicHeader.expiresAt', { time: formatted })}
        </span>
      </div>
      <span
        className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
        data-testid="public-share-readonly-badge"
      >
        {t('publicHeader.readOnly')}
      </span>
    </header>
  );
}

export default PublicShareHeader;
