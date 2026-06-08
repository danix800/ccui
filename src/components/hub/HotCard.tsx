// src/components/hub/HotCard.tsx
//
// S5b §3.2 / §7 — "hot" bucket card. Card-style row: prominent rank,
// task_ref + origin pill, project path, full untruncated rationale,
// and pin / snooze / mark-seen action buttons. Matches the high-priority
// density called for in the spec — most vertical space, no hover-to-reveal.

import React from 'react';
import { useTranslation } from 'react-i18next';

import { formatAgo } from '@/components/hub/relativeTime';
import { createLogger } from '@/utils/logger';

import type { HubTaskCard, UserSignalActions } from '@/types/hub';

const log = createLogger('Hub.HotCard');

export interface HotCardProps extends UserSignalActions {
  card: HubTaskCard;
  /** UNIX-ms timestamp of the snapshot the card was drawn from. */
  rankedAt?: number;
}

const ORIGIN_PILL_CLASS: Record<HubTaskCard['task_origin'], string> = {
  pge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  session: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  scheduled: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
};

const HotCard: React.FC<HotCardProps> = ({ card, rankedAt, onPin, onSnooze, onMarkSeen }) => {
  const { t } = useTranslation('conductor');
  const agoLabel = formatAgo(rankedAt);
  const handlePin = (): void => {
    log.debug('hot.pin', { task_ref: card.task_ref });
    onPin(card.task_ref);
  };
  const handleSnooze = (): void => {
    log.debug('hot.snooze', { task_ref: card.task_ref });
    onSnooze(card.task_ref);
  };
  const handleMarkSeen = (): void => {
    log.debug('hot.markSeen', { task_ref: card.task_ref });
    onMarkSeen(card.task_ref);
  };

  return (
    <article
      data-testid="hub-hot-card"
      className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm dark:border-rose-700/40 dark:bg-rose-900/15"
    >
      <header className="flex flex-wrap items-center gap-2">
        <span
          data-testid="hub-hot-rank"
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-rose-600 px-1 text-xs font-semibold text-white"
        >
          #{card.rank_in_bucket}
        </span>
        <span
          data-testid="hub-hot-taskref"
          className="font-mono text-sm text-foreground"
          title={card.task_ref}
        >
          {card.task_ref}
        </span>
        <span
          data-testid="hub-hot-origin"
          className={`rounded-full px-2 py-0.5 text-xs font-medium uppercase ${ORIGIN_PILL_CLASS[card.task_origin]}`}
        >
          {card.task_origin}
        </span>
        {agoLabel ? (
          <span data-testid="hub-hot-ago" className="ml-auto text-xs text-muted-foreground">
            {agoLabel}
          </span>
        ) : null}
      </header>

      {card.project_path ? (
        <div
          data-testid="hub-hot-project"
          className="mt-2 truncate font-mono text-xs text-muted-foreground"
          title={card.project_path}
        >
          {card.project_path}
        </div>
      ) : null}

      <p
        data-testid="hub-hot-rationale"
        className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground"
      >
        {card.rationale ?? (
          <span className="italic text-muted-foreground">{t('hub.noRationale')}</span>
        )}
      </p>

      <footer className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handlePin}
          className="rounded border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-transparent dark:text-rose-300 dark:hover:bg-rose-900/30"
        >
          {t('hub.actions.pin')}
        </button>
        <button
          type="button"
          onClick={handleSnooze}
          className="rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {t('hub.actions.snooze')}
        </button>
        <button
          type="button"
          onClick={handleMarkSeen}
          className="rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {t('hub.actions.markSeen')}
        </button>
      </footer>
    </article>
  );
};

export default HotCard;
