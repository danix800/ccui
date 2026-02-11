import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '../../../types/domain';

interface PaginationIndicatorsProps {
  chatMessagesCount?: number;
  hasMoreMessages?: boolean;
  isLoadingMoreMessages?: boolean;
  onLoadEarlierMessages?: () => void;
  sessionMessagesCount?: number;
  totalMessages?: number;
  visibleMessageCount?: number;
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
  chatMessagesCount,
  visibleMessageCount,
  onLoadEarlierMessages,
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

      {/* Legacy message count indicator (for non-paginated view only) */}
      {!hasMoreMessages &&
        (totalMessages ?? 0) <= MESSAGES_PER_PAGE &&
        (chatMessagesCount ?? 0) > (visibleMessageCount ?? 0) && (
          <div className="text-center text-gray-500 dark:text-gray-400 text-sm py-2 border-b border-gray-200 dark:border-gray-700">
            {t('session.messages.showingLast', {
              count: visibleMessageCount,
              total: chatMessagesCount,
            })}{' '}
            •
            <button
              className="ml-1 text-blue-600 hover:text-blue-700 underline"
              onClick={onLoadEarlierMessages}
            >
              {t('session.messages.loadEarlier')}
            </button>
          </div>
        )}
    </>
  );
};

export default React.memo(PaginationIndicators);
