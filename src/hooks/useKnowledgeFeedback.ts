import { useCallback, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

export interface SessionKnowledgeRef {
  entry: KnowledgeEntry;
  refType: string;
  clientMessageId: string | null;
  createdAt: string;
  clearedAt: string | null;
}

interface UseKnowledgeFeedbackReturn {
  refs: SessionKnowledgeRef[];
  loading: boolean;
  feedbackLoading: Record<string, boolean>;
  fetchSessionRefs: (sessionId: string) => Promise<void>;
  submitFeedback: (
    entryId: string,
    rating: 'good' | 'poor',
    refType: string,
    sessionId: string
  ) => Promise<number | undefined>;
}

export function useKnowledgeFeedback(): UseKnowledgeFeedbackReturn {
  const [refs, setRefs] = useState<SessionKnowledgeRef[]>([]);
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
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const submitFeedback = useCallback(
    async (
      entryId: string,
      rating: 'good' | 'poor',
      refType: string,
      sessionId: string
    ): Promise<number | undefined> => {
      setFeedbackLoading((prev) => ({ ...prev, [entryId]: true }));
      try {
        const res = await authenticatedFetch(`/api/internal/knowledge/${entryId}/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, rating, refType }),
        });
        if (res.ok) {
          const data = await res.json();
          // Update confidence in refs
          setRefs((prev) =>
            prev.map((r) =>
              r.entry.id === entryId
                ? { ...r, entry: { ...r.entry, confidence: data.confidence } }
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

  return { refs, loading, feedbackLoading, fetchSessionRefs, submitFeedback };
}
