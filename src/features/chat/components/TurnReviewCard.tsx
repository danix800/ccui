import { MessageCircle, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { TurnRating, TurnReview } from '@/hooks/useTurnReviews';

interface TurnReviewCardProps {
  turnIndex: number;
  review: TurnReview | undefined;
  submitting: boolean;
  onSubmit: (turnIndex: number, rating: TurnRating, reason?: string) => void;
  onDelete: (turnIndex: number) => void;
}

export const TurnReviewCard: React.FC<TurnReviewCardProps> = ({
  turnIndex,
  review,
  submitting,
  onSubmit,
  onDelete,
}) => {
  const { t } = useTranslation('chat');
  const [showReasonInput, setShowReasonInput] = useState(false);
  const [pendingRating, setPendingRating] = useState<TurnRating | null>(null);
  const [reason, setReason] = useState('');

  const handleRate = useCallback((rating: TurnRating) => {
    setPendingRating(rating);
    setShowReasonInput(true);
    setReason('');
  }, []);

  const handleConfirm = useCallback(() => {
    if (pendingRating) {
      onSubmit(turnIndex, pendingRating, reason || undefined);
      setShowReasonInput(false);
      setPendingRating(null);
      setReason('');
    }
  }, [turnIndex, pendingRating, reason, onSubmit]);

  const handleCancel = useCallback(() => {
    setShowReasonInput(false);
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

  // Already reviewed — show the existing review
  if (review) {
    return (
      <div className="mx-4 mb-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
        {review.rating === 'good' ? (
          <ThumbsUp className="w-3.5 h-3.5 text-green-500" />
        ) : (
          <ThumbsDown className="w-3.5 h-3.5 text-red-500" />
        )}
        <span>
          {review.rating === 'good' ? t('turnReview.ratedGood') : t('turnReview.ratedPoor')}
        </span>
        {review.reason && (
          <span
            className="text-gray-400 dark:text-gray-500 truncate max-w-[200px]"
            title={review.reason}
          >
            — {review.reason}
          </span>
        )}
        <button
          onClick={() => onDelete(turnIndex)}
          disabled={submitting}
          className="ml-1 text-gray-400 hover:text-red-500 dark:hover:text-red-400 transition-colors"
          title={t('turnReview.removeReview')}
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    );
  }

  // Reason input mode
  if (showReasonInput) {
    return (
      <div className="mx-4 mb-2">
        <div className="flex items-center gap-2">
          {pendingRating === 'good' ? (
            <ThumbsUp className="w-3.5 h-3.5 text-green-500 shrink-0" />
          ) : (
            <ThumbsDown className="w-3.5 h-3.5 text-red-500 shrink-0" />
          )}
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('turnReview.reasonPlaceholder')}
            className="flex-1 text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
            autoFocus
            disabled={submitting}
          />
          <button
            onClick={handleConfirm}
            disabled={submitting}
            className="text-xs px-2 py-1 rounded bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 transition-colors"
          >
            {t('turnReview.submit')}
          </button>
          <button
            onClick={handleCancel}
            className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
          >
            {t('turnReview.cancel')}
          </button>
        </div>
      </div>
    );
  }

  // Default: show rating buttons
  return (
    <div className="mx-4 mb-2 flex items-center gap-2 text-xs text-gray-400 dark:text-gray-500">
      <MessageCircle className="w-3.5 h-3.5" />
      <span>{t('turnReview.rateTurn')}</span>
      <button
        onClick={() => handleRate('good')}
        disabled={submitting}
        className="p-0.5 rounded hover:bg-green-100 dark:hover:bg-green-900/30 hover:text-green-600 dark:hover:text-green-400 transition-colors disabled:opacity-50"
        title={t('turnReview.good')}
      >
        <ThumbsUp className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => handleRate('poor')}
        disabled={submitting}
        className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
        title={t('turnReview.poor')}
      >
        <ThumbsDown className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
