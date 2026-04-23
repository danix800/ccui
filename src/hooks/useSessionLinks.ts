import { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useSessionLinks');

export interface SessionLink {
  linkedSessionId: string;
  linkType: string;
  direction: string;
  createdAt: string;
  summary: string | null;
}

interface UseSessionLinksReturn {
  links: SessionLink[];
  loading: boolean;
  createLink: (targetSessionId: string) => Promise<void>;
  removeLink: (targetSessionId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useSessionLinks(sessionId: string | null): UseSessionLinksReturn {
  const [links, setLinks] = useState<SessionLink[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchLinks = useCallback(async () => {
    if (!sessionId) {
      setLinks([]);
      return;
    }
    setLoading(true);
    try {
      const resp = await authenticatedFetch(`/api/internal/knowledge/session-links/${sessionId}`);
      if (resp.ok) {
        const data = (await resp.json()) as { success: boolean; links: SessionLink[] };
        setLinks(data.links ?? []);
      } else {
        log.warn('Failed to fetch session links', { status: resp.status });
        setLinks([]);
      }
    } catch (err) {
      log.error('Error fetching session links', { err });
      setLinks([]);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void fetchLinks();
  }, [fetchLinks]);

  const createLink = useCallback(
    async (targetSessionId: string) => {
      if (!sessionId) return;
      try {
        const resp = await authenticatedFetch('/api/internal/knowledge/session-links', {
          method: 'POST',
          body: JSON.stringify({
            sourceSessionId: sessionId,
            targetSessionId,
            bidirectional: true,
          }),
        });
        if (resp.ok) {
          log.info('Session link created', { source: sessionId, target: targetSessionId });
          await fetchLinks();
        } else {
          log.warn('Failed to create session link', { status: resp.status });
        }
      } catch (err) {
        log.error('Error creating session link', { err });
      }
    },
    [sessionId, fetchLinks]
  );

  const removeLink = useCallback(
    async (targetSessionId: string) => {
      if (!sessionId) return;
      try {
        const resp = await authenticatedFetch(
          `/api/internal/knowledge/session-links/${sessionId}/${targetSessionId}`,
          { method: 'DELETE' }
        );
        if (resp.ok) {
          log.info('Session link removed', { source: sessionId, target: targetSessionId });
          await fetchLinks();
        } else {
          log.warn('Failed to remove session link', { status: resp.status });
        }
      } catch (err) {
        log.error('Error removing session link', { err });
      }
    },
    [sessionId, fetchLinks]
  );

  return { links, loading, createLink, removeLink, refresh: fetchLinks };
}
