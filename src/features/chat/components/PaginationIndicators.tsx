import React from 'react';
import { useTranslation } from 'react-i18next';

interface PaginationIndicatorsProps {
  chatMessagesCount?: number;
  hasMoreMessages?: boolean;
  isLoadingMoreMessages?: boolean;
  sessionMessagesCount?: number;
  totalMessages?: number;
}

/**
 * PaginationIndicators - Shows loading states and message count indicators
 * for paginated message loading
 */

const MESSAGES_PER_PAGE = 100;

const PaginationIndicators: React.FC<PaginationIndicatorsProps> = ({
  isLoadingMoreMessages,
  hasMoreMessages,
  totalMessages,
  sessionMessagesCount,
}) => {
  const { t } = useTranslation('chat');

  return (
    <>
      {/* Loading indicator for older messages */}
      {isLoadingMoreMessages && (
        <div className="text-center text-gray-500 dark:text-gray-400 py-3">
          <div className="flex items-center justify-center space-x-2">
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-400"></div>
            <p className="text-sm">{t('session.loading.olderMessages')}</p>
          </div>
        </div>
      )}

      {/* Indicator showing there are more messages to load */}
      {hasMoreMessages && !isLoadingMoreMessages && (
        <div className="text-center text-gray-500 dark:text-gray-400 text-sm py-2 border-b border-gray-200 dark:border-gray-700">
          {(totalMessages ?? 0) > 0 && (
            <span>
              {t('session.messages.showingOf', {
                shown: sessionMessagesCount,
                total: totalMessages,
              })}{' '}
              •<span className="text-xs">{t('session.messages.scrollToLoad')}</span>
            </span>
          )}
        </div>
      )}

      {/* Indicator when pagination completed (all messages loaded) */}
      {!hasMoreMessages && (totalMessages ?? 0) > MESSAGES_PER_PAGE && (
        <div className="text-center text-gray-500 dark:text-gray-400 text-sm py-2 border-b border-gray-200 dark:border-gray-700">
          <span>
            {t('session.messages.showingOf', { shown: sessionMessagesCount, total: totalMessages })}
          </span>
        </div>
      )}
    </>
  );
};

export default React.memo(PaginationIndicators);
