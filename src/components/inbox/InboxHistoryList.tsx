// src/components/inbox/InboxHistoryList.tsx
//
// S6 spec §4.2 + §6.3 — cursor-paginated infinite scroll for the
// History tab. Owns its own fetched state — does NOT consume the WS
// snapshot (per spec §6.3).

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import InboxRow from '@/components/inbox/InboxRow';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { InboxItem } from '@/types/inbox';

const log = createLogger('Inbox.HistoryList');
const PAGE = 50;

interface Props {
  onGotoSession: (sessionId: string) => void;
}

interface PageResponse {
  items: InboxItem[];
  next_cursor: string | null;
}

function isPage(value: unknown): value is PageResponse {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    Array.isArray(rec.items) && (rec.next_cursor === null || typeof rec.next_cursor === 'string')
  );
}

const InboxHistoryList: React.FC<Props> = ({ onGotoSession }) => {
  const { t } = useTranslation('conductor');
  const [items, setItems] = useState<InboxItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadNext = useCallback(
    async (resetCursor: string | null = cursor): Promise<void> => {
      if (loading || done) return;
      setLoading(true);
      try {
        const q =
          resetCursor === null
            ? `?limit=${PAGE}`
            : `?cursor=${encodeURIComponent(resetCursor)}&limit=${PAGE}`;
        const res = await authenticatedFetch(`/api/inbox/history${q}`);
        if (!res.ok) {
          log.warn('history fetch failed', { status: res.status });
          return;
        }
        const data: unknown = await res.json();
        if (!isPage(data)) {
          log.warn('history fetch returned malformed shape');
          return;
        }
        setItems((prev) => [...prev, ...data.items]);
        setCursor(data.next_cursor);
        if (data.next_cursor === null) setDone(true);
      } finally {
        setLoading(false);
      }
    },
    [cursor, done, loading]
  );

  useEffect(() => {
    void loadNext(null); /* first page */
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-2">
      {items.map((it) => (
        <InboxRow
          key={it.id}
          item={it}
          onHandle={() => {
            /* terminal — hidden in InboxRow */
          }}
          onDismiss={() => {
            /* terminal — hidden in InboxRow */
          }}
          onGotoSession={onGotoSession}
        />
      ))}
      {!done && (
        <button
          type="button"
          onClick={() => void loadNext()}
          disabled={loading}
          className="self-center rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
        >
          {loading ? t('inbox.history.loading') : t('inbox.history.loadMore')}
        </button>
      )}
      {done && items.length === 0 && (
        <div className="py-6 text-center text-sm text-muted-foreground">
          {t('inbox.history.empty')}
        </div>
      )}
    </div>
  );
};

export default InboxHistoryList;
