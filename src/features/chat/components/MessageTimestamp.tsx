import { Bookmark, BookmarkCheck, Loader2, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import TTSButton from '@/components/shared/TTSButton';
import MessageMetadataTooltip from '@/features/chat/components/MessageMetadataTooltip';
import { formatTtft, formatTps } from '@/hooks/useResponseMetrics';
import { formatMessageTimestamp } from '@/utils/dateUtils';

import type { TurnReview } from '@/hooks/useTurnReviews';
import type { AppChatMessage, UiMessage } from '@/types/ui-message';

type CopyButtonComponent = React.ComponentType<{
  text?: unknown;
  variant?: 'default' | 'message' | 'user' | 'ghost';
  className?: string;
}>;

interface MessageTimestampProps {
  CopyButton?: CopyButtonComponent;
  message?: UiMessage;
  jumpLink?: string | null;
  /** Cache TTL remaining ms — shown as countdown next to timestamp */
  cacheTtlMs?: number | null;
  /** Response speed metrics attached to this message */
  responseMetrics?: AppChatMessage['responseMetrics'];
  // Turn review props (only set when this message is the last in a turn)
  turnIndex?: number;
  turnReview?: TurnReview;
  turnReviewSubmitting?: boolean;
  onTurnReviewSubmit?: (turnIndex: number, rating: 'good' | 'poor', reason?: string) => void;
  onTurnReviewDelete?: (turnIndex: number) => void;
  // Bookmark props
  isBookmarked?: boolean;
  bookmarkToggling?: boolean;
  onBookmarkToggle?: () => void;
}

/**
 * MessageTimestamp component - Displays timestamp, copy button, and optional turn review
 * @component
 */
const MessageTimestamp: React.FC<MessageTimestampProps> = ({
  message,
  CopyButton,
  jumpLink,
  cacheTtlMs,
  responseMetrics,
  turnIndex,
  turnReview,
  turnReviewSubmitting,
  onTurnReviewSubmit,
  onTurnReviewDelete,
  isBookmarked,
  bookmarkToggling,
  onBookmarkToggle,
}: MessageTimestampProps) => {
  const { t } = useTranslation('chat');
  const yesterdayLabel = t('common:time.yesterday');
  const [pendingRating, setPendingRating] = useState<'good' | 'poor' | null>(null);
  const [reason, setReason] = useState('');
  const [showInput, setShowInput] = useState(false);

  const hasTurnReview = turnIndex !== undefined && onTurnReviewSubmit;

  const handleRate = useCallback((rating: 'good' | 'poor') => {
    setPendingRating(rating);
    setReason('');
    setShowInput(true);
  }, []);

  const handleConfirm = useCallback(() => {
    if (pendingRating !== null && turnIndex !== undefined && onTurnReviewSubmit) {
      onTurnReviewSubmit(turnIndex, pendingRating, reason || undefined);
      setShowInput(false);
      setPendingRating(null);
      setReason('');
    }
  }, [pendingRating, turnIndex, reason, onTurnReviewSubmit]);

  const handleCancel = useCallback(() => {
    setShowInput(false);
    setPendingRating(null);
    setReason('');
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleConfirm();
      } else if (e.key === 'Escape') {
        handleCancel();
      }
    },
    [handleConfirm, handleCancel]
  );

  // Guard against undefined message
  if (!message) {
    return null;
  }

  return (
    <>
      <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mt-1">
        <MessageMetadataTooltip message={message}>
          <span>
            {message.timestamp ? formatMessageTimestamp(message.timestamp, yesterdayLabel) : ''}
            {cacheTtlMs != null && cacheTtlMs > 0 && (
              <span className="text-emerald-600 dark:text-emerald-400 ml-1">
                · {Math.floor(cacheTtlMs / 60000)}m
                {String(Math.ceil((cacheTtlMs % 60000) / 1000)).padStart(2, '0')}s
              </span>
            )}
            {message.type === 'assistant' && responseMetrics && responseMetrics.tps > 0 && (
              <span className="text-violet-600 dark:text-violet-400 ml-1">
                · {formatTtft(responseMetrics.ttftMs)} · {formatTps(responseMetrics.tps)}
              </span>
            )}
          </span>
        </MessageMetadataTooltip>
        <div className="flex items-center gap-0.5">
          {/* Turn review buttons — visible on hover */}
          {hasTurnReview && !showInput && (
            <>
              {turnReview ? (
                // Already reviewed: show colored icon + delete button
                <>
                  {turnReview.rating === 'good' ? (
                    <span className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity">
                      <ThumbsUp className="w-3.5 h-3.5 text-green-500" />
                    </span>
                  ) : (
                    <span className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity">
                      <ThumbsDown className="w-3.5 h-3.5 text-red-500" />
                    </span>
                  )}
                  {onTurnReviewDelete && (
                    <button
                      onClick={() => onTurnReviewDelete(turnIndex!)}
                      disabled={turnReviewSubmitting}
                      className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-red-500 dark:hover:text-red-400 disabled:opacity-30"
                      title={t('turnReview.removeReview')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              ) : (
                // Not reviewed: show both thumbs
                <>
                  <button
                    onClick={() => handleRate('good')}
                    disabled={turnReviewSubmitting}
                    className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-green-500 dark:hover:text-green-400 disabled:opacity-30"
                    title={t('turnReview.good')}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleRate('poor')}
                    disabled={turnReviewSubmitting}
                    className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-red-500 dark:hover:text-red-400 disabled:opacity-30"
                    title={t('turnReview.poor')}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </>
          )}
          {jumpLink && (
            <Link
              to={`/session/${jumpLink}`}
              title="Jump to session"
              className="p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-blue-500 dark:hover:text-blue-400"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
            </Link>
          )}
          {/* TTS button for assistant messages with content */}
          {message.type === 'assistant' && message.content && !message.isToolUse && (
            <TTSButton
              contentId={message.id || `msg-${message.timestamp}`}
              text={String(message.content)}
              className="opacity-0 group-hover:opacity-100 transition-opacity"
            />
          )}
          {/* Copy button for assistant messages with content */}
          {message.type === 'assistant' && message.content && !message.isToolUse && CopyButton && (
            <CopyButton
              text={String(message.content)}
              variant="message"
              className="opacity-0 group-hover:opacity-100 transition-opacity"
            />
          )}
          {/* Bookmark toggle button — hidden for tool-use messages */}
          {onBookmarkToggle && !message.isToolUse && (
            <button
              type="button"
              onClick={onBookmarkToggle}
              disabled={bookmarkToggling}
              className={`p-1 rounded-md transition-all ${
                isBookmarked
                  ? 'text-blue-500 dark:text-blue-400 opacity-100'
                  : 'text-gray-400 dark:text-gray-500 opacity-0 group-hover:opacity-100 hover:text-gray-600 dark:hover:text-gray-300'
              } ${bookmarkToggling ? 'opacity-50 cursor-wait' : ''}`}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Add bookmark'}
            >
              {bookmarkToggling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isBookmarked ? (
                <BookmarkCheck className="w-3.5 h-3.5" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Reason input — appears below timestamp row when rating is clicked */}
      {hasTurnReview && showInput && (
        <div className="flex items-center gap-1.5 mt-1 text-xs">
          {pendingRating === 'good' ? (
            <ThumbsUp className="w-3 h-3 text-green-500 shrink-0" />
          ) : (
            <ThumbsDown className="w-3 h-3 text-red-500 shrink-0" />
          )}
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('turnReview.reasonPlaceholder')}
            className="flex-1 px-2 py-0.5 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
            autoFocus
            disabled={turnReviewSubmitting}
          />
          <button
            onClick={handleConfirm}
            disabled={turnReviewSubmitting}
            className="px-2 py-0.5 rounded bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 transition-colors"
          >
            {t('turnReview.submit')}
          </button>
          <button
            onClick={handleCancel}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
          >
            {t('turnReview.cancel')}
          </button>
        </div>
      )}
    </>
  );
};

export default MessageTimestamp;
