import { useCallback, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

export interface SessionKnowledgeRef {
  entry: KnowledgeEntry;
  refType: string;
  feedback: 'good' | 'neutral' | 'poor' | null;
}

interface UseKnowledgeFeedbackReturn {
  refs: SessionKnowledgeRef[];
  feedbacks: Record<string, 'good' | 'poor'>;
  loading: boolean;
  feedbackLoading: Record<string, boolean>;
  fetchSessionRefs: (sessionId: string) => Promise<void>;
  submitFeedback: (
    entryId: string,
    rating: 'good' | 'poor' | null,
    refType: string,
    sessionId: string
  ) => Promise<number | undefined>;
}

export function useKnowledgeFeedback(): UseKnowledgeFeedbackReturn {
  const [refs, setRefs] = useState<SessionKnowledgeRef[]>([]);
  const [feedbacks, setFeedbacks] = useState<Record<string, 'good' | 'poor'>>({});
  const [loading, setLoading] = useState(false);
  const [feedbackLoading, setFeedbackLoading] = useState<Record<string, boolean>>({});

  const fetchSessionRefs = useCallback(async (sessionId: string) => {
    setLoading(true);
    try {
      const res = await authenticatedFetch(`/api/internal/knowledge/session-refs/${sessionId}`);
      if (res.ok) {
        const data = await res.json();
        const fetchedRefs = (data.refs ?? []) as SessionKnowledgeRef[];
        setRefs(fetchedRefs);
        // Build feedbacks map from existing ratings
        const fb: Record<string, 'good' | 'poor'> = {};
        for (const ref of fetchedRefs) {
          if (ref.feedback === 'good' || ref.feedback === 'poor') {
            fb[ref.entry.id] = ref.feedback;
          }
        }
        setFeedbacks(fb);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const submitFeedback = useCallback(
    async (
      entryId: string,
      rating: 'good' | 'poor' | null,
      refType: string,
      sessionId: string
    ): Promise<number | undefined> => {
      // Optimistic update
      setFeedbacks((prev) => {
        const next = { ...prev };
        if (rating === null) {
          delete next[entryId];
        } else {
          next[entryId] = rating;
        }
        return next;
      });

      setFeedbackLoading((prev) => ({ ...prev, [entryId]: true }));
      try {
        const actualRating = rating ?? 'neutral';
        const res = await authenticatedFetch(`/api/internal/knowledge/${entryId}/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, rating: actualRating, refType }),
        });
        if (res.ok) {
          const data = await res.json();
          // Update confidence in refs
          setRefs((prev) =>
            prev.map((r) =>
              r.entry.id === entryId
                ? {
                    ...r,
                    entry: { ...r.entry, confidence: data.confidence },
                    feedback: actualRating as 'good' | 'neutral' | 'poor',
                  }
                : r
            )
          );
          return data.confidence as number;
        }
      } finally {
        setFeedbackLoading((prev) => ({ ...prev, [entryId]: false }));
      }
    },
    []
  );

  return { refs, feedbacks, loading, feedbackLoading, fetchSessionRefs, submitFeedback };
}
