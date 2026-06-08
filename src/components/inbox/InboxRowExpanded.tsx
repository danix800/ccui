// src/components/inbox/InboxRowExpanded.tsx
//
// S6 spec §6.1 — the inner content shown when an InboxRow expands.

import React from 'react';
import { useTranslation } from 'react-i18next';

import type { InboxItem } from '@/types/inbox';

interface Props {
  item: InboxItem;
  onHandle: (id: number) => void;
  onDismiss: (id: number) => void;
  onGotoSession: (sessionId: string) => void;
}

const InboxRowExpanded: React.FC<Props> = ({ item, onHandle, onDismiss, onGotoSession }) => {
  const { t } = useTranslation('conductor');
  const isTerminal = item.status === 'handled' || item.status === 'dismissed';
  return (
    <div
      className="border-t border-border bg-muted/30 px-4 py-3"
      id={`item-${item.id}-expanded`}
      data-testid={`inbox-row-expanded-${item.id}`}
    >
      <p className="text-sm text-foreground whitespace-pre-line">{item.rationale}</p>

      {item.next_steps.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase text-muted-foreground">
            {t('inbox.row.nextSteps')}
          </div>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {item.next_steps.map((s, i) => (
              <li key={i}>
                <span className="font-medium">
                  [{s.owner}/{s.urgency}]
                </span>{' '}
                {s.step}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 text-xs text-muted-foreground">
        {t('inbox.row.source', { sigId: item.source_signal_id, batchSize: item.batch_size })}
        {!item.target_session_exists && (
          <span className="ml-2 rounded bg-rose-500/15 px-2 py-0.5 text-rose-600">
            {t('inbox.row.sessionRemoved')}
          </span>
        )}
      </div>

      {!isTerminal && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onHandle(item.id)}
            data-testid={`inbox-row-action-handle-${item.id}`}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
          >
            {t('inbox.row.actions.handle')}
          </button>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            data-testid={`inbox-row-action-dismiss-${item.id}`}
            className="rounded-md bg-muted px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            {t('inbox.row.actions.dismiss')}
          </button>
          <button
            type="button"
            disabled={!item.target_session_exists}
            onClick={() => onGotoSession(item.target_session_id)}
            className="ml-auto rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50"
          >
            {t('inbox.row.actions.goto')}
          </button>
        </div>
      )}
    </div>
  );
};

export default InboxRowExpanded;
