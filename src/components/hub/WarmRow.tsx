// src/components/hub/WarmRow.tsx
//
// S5b §3.2 — "warm" bucket row. Single-line dense row showing rank +
// task_ref + truncated rationale. A toggle expands the row to reveal
// project_path and pin / snooze / mark-seen actions. The collapsed form
// is intentionally action-less to keep the warm list scannable; users
// drop into the row only when triaging.

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { createLogger } from '@/utils/logger';

import type { HubTaskCard, UserSignalActions } from '@/types/hub';

const log = createLogger('Hub.WarmRow');

export interface WarmRowProps extends UserSignalActions {
  card: HubTaskCard;
}

const ORIGIN_BADGE_CLASS: Record<HubTaskCard['task_origin'], string> = {
  pge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  session: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  scheduled: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
};

const WarmRow: React.FC<WarmRowProps> = ({ card, onPin, onSnooze, onMarkSeen }) => {
  const { t } = useTranslation('conductor');
  const [expanded, setExpanded] = useState(false);

  const toggle = (): void => {
    log.debug('warm.toggle', { task_ref: card.task_ref, expanded: !expanded });
    setExpanded((v) => !v);
  };

  const rationaleText = card.rationale ?? '';
  const placeholder = (
    <span className="italic text-muted-foreground">{t('hub.noRationale')}</span>
  );

  return (
    <div
      data-testid="hub-warm-row"
      className="rounded border border-amber-200/70 bg-amber-50/40 px-3 py-1.5 dark:border-amber-700/30 dark:bg-amber-900/10"
    >
      <div className="flex items-center gap-2">
        <span
          data-testid="hub-warm-rank"
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold text-white"
        >
          #{card.rank_in_bucket}
        </span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${ORIGIN_BADGE_CLASS[card.task_origin]}`}
        >
          {card.task_origin}
        </span>
        <span
          data-testid="hub-warm-taskref"
          className="truncate font-mono text-xs text-foreground"
          title={card.task_ref}
        >
          {card.task_ref}
        </span>
        <span
          data-testid="hub-warm-rationale"
          className="ml-2 truncate text-xs text-muted-foreground"
          title={rationaleText || undefined}
        >
          {rationaleText ? rationaleText : placeholder}
        </span>
        <button
          type="button"
          onClick={toggle}
          aria-label={expanded ? t('hub.aria.collapseRow') : t('hub.aria.expandRow')}
          className="ml-auto rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-amber-100 dark:hover:bg-amber-900/30"
        >
          {expanded ? '▾' : '▸'}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2 space-y-2 border-t border-amber-200/60 pt-2 dark:border-amber-700/30">
          {card.project_path ? (
            <div
              data-testid="hub-warm-project"
              className="truncate font-mono text-[11px] text-muted-foreground"
              title={card.project_path}
            >
              {card.project_path}
            </div>
          ) : null}
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground">
            {card.rationale ?? placeholder}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onPin(card.task_ref)}
              className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:bg-transparent dark:text-amber-300 dark:hover:bg-amber-900/30"
            >
              {t('hub.actions.pin')}
            </button>
            <button
              type="button"
              onClick={() => onSnooze(card.task_ref)}
              className="rounded border border-zinc-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {t('hub.actions.snooze')}
            </button>
            <button
              type="button"
              onClick={() => onMarkSeen(card.task_ref)}
              className="rounded border border-zinc-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {t('hub.actions.markSeen')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default WarmRow;
