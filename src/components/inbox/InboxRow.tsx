// src/components/inbox/InboxRow.tsx
//
// S6 spec §6.1 — accordion row. Click toggles expansion.

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import InboxRowExpanded from '@/components/inbox/InboxRowExpanded';

import type { InboxItem, InboxSeverityEffective } from '@/types/inbox';

interface Props {
  item: InboxItem;
  onHandle: (id: number) => void;
  onDismiss: (id: number) => void;
  onGotoSession: (sessionId: string) => void;
  defaultExpanded?: boolean;
}

const SEVERITY_COLOR: Record<InboxSeverityEffective, string> = {
  low: 'bg-slate-400',
  medium: 'bg-sky-500',
  high: 'bg-orange-500',
  critical: 'bg-rose-600',
};

const InboxRow: React.FC<Props> = ({
  item,
  onHandle,
  onDismiss,
  onGotoSession,
  defaultExpanded = false,
}) => {
  const { t } = useTranslation('conductor');
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <div className="rounded-md border border-border" id={`item-${item.id}`}>
      {/* finding (d): data-testid moved from the outer container <div> down
          onto the clickable <button> so `agent-browser click
          [data-testid=inbox-row-<id>]` toggles the accordion directly,
          without callers needing to drill into a nested `… button` selector.
          The id={`item-<id>`} stays on the outer div for hash-anchor
          scrolling and to keep the expanded panel inside the same row
          container. */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        data-testid={`inbox-row-${item.id}`}
        aria-expanded={expanded}
        aria-controls={`item-${item.id}-expanded`}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50"
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${SEVERITY_COLOR[item.severity_effective]}`}
          aria-hidden
        />
        <span className="grow truncate text-sm font-medium text-foreground">{item.summary}</span>
        {item.is_unread && (
          <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-700">
            {t('inbox.row.isNew')}
          </span>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">{item.recommended_action}</span>
      </button>
      {expanded && (
        <InboxRowExpanded
          item={item}
          onHandle={onHandle}
          onDismiss={onDismiss}
          onGotoSession={onGotoSession}
        />
      )}
    </div>
  );
};

export default InboxRow;
