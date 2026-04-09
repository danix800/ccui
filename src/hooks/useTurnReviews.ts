import { useCallback, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useTurnReviews');

export type TurnRating = 'good' | 'poor';

export interface TurnReview {
  id: number;
  sessionId: string;
  turnIndex: number;
  rating: TurnRating;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface UseTurnReviewsReturn {
  reviews: Record<number, TurnReview>;
  loading: boolean;
  submitting: Record<number, boolean>;
  fetchReviews: (sessionId: string) => Promise<void>;
  submitReview: (
    sessionId: string,
    turnIndex: number,
    rating: TurnRating,
    reason?: string
  ) => Promise<void>;
  deleteReview: (sessionId: string, turnIndex: number) => Promise<void>;
}

export function useTurnReviews(): UseTurnReviewsReturn {
  const [reviews, setReviews] = useState<Record<number, TurnReview>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState<Record<number, boolean>>({});

  const fetchReviews = useCallback(async (sessionId: string) => {
    setLoading(true);
    try {
      const res = await authenticatedFetch(`/api/turn-reviews/${encodeURIComponent(sessionId)}`);
      if (res.ok) {
        const data = (await res.json()) as { success: boolean; reviews: TurnReview[] };
        if (data.success) {
          const map: Record<number, TurnReview> = {};
          for (const r of data.reviews) {
            map[r.turnIndex] = r;
          }
          setReviews(map);
        }
      }
    } catch (error) {
      log.error('Failed to fetch turn reviews', { err: error });
    } finally {
      setLoading(false);
    }
  }, []);

  const submitReview = useCallback(
    async (sessionId: string, turnIndex: number, rating: TurnRating, reason?: string) => {
      setSubmitting((prev) => ({ ...prev, [turnIndex]: true }));
      try {
        const res = await authenticatedFetch(
          `/api/turn-reviews/${encodeURIComponent(sessionId)}/${turnIndex}`,
          {
            method: 'POST',
            body: JSON.stringify({ rating, reason }),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { success: boolean; review: TurnReview };
          if (data.success) {
            setReviews((prev) => ({ ...prev, [turnIndex]: data.review }));
          }
        }
      } catch (error) {
        log.error('Failed to submit turn review', { err: error });
      } finally {
        setSubmitting((prev) => ({ ...prev, [turnIndex]: false }));
      }
    },
    []
  );

  const deleteReview = useCallback(async (sessionId: string, turnIndex: number) => {
    setSubmitting((prev) => ({ ...prev, [turnIndex]: true }));
    try {
      const res = await authenticatedFetch(
        `/api/turn-reviews/${encodeURIComponent(sessionId)}/${turnIndex}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setReviews((prev) => {
          const next = { ...prev };
          delete next[turnIndex];
          return next;
        });
      }
    } catch (error) {
      log.error('Failed to delete turn review', { err: error });
    } finally {
      setSubmitting((prev) => ({ ...prev, [turnIndex]: false }));
    }
  }, []);

  return { reviews, loading, submitting, fetchReviews, submitReview, deleteReview };
}
