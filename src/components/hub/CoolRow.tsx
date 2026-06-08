// src/components/hub/CoolRow.tsx
//
// S5b §3.2 / §7 — "cool" bucket row. Single dense line: rank + origin
// pill + task_ref + a single mark-seen action. Cool rows intentionally
// omit rationale (the agent doesn't emit one for cool tasks, per
// AgentRawOutput.buckets.cool entries which carry no rationale field)
// and are not expandable.

import React from 'react';
import { useTranslation } from 'react-i18next';

import { createLogger } from '@/utils/logger';

import type { HubTaskCard, TaskOrigin } from '@/types/hub';

const log = createLogger('Hub.CoolRow');

export interface CoolRowProps {
  card: HubTaskCard;
  onMarkSeen: (taskRef: string) => void;
}

const ORIGIN_DOT_CLASS: Record<TaskOrigin, string> = {
  pge: 'bg-purple-400',
  session: 'bg-blue-400',
  scheduled: 'bg-amber-400',
};

const CoolRow: React.FC<CoolRowProps> = ({ card, onMarkSeen }) => {
  const { t } = useTranslation('conductor');
  const handleMarkSeen = (): void => {
    log.debug('cool.markSeen', { task_ref: card.task_ref });
    onMarkSeen(card.task_ref);
  };

  return (
    <div
      data-testid="hub-cool-row"
      className="flex items-center gap-2 rounded border border-zinc-200/70 bg-zinc-50/50 px-2.5 py-1 text-xs dark:border-zinc-700/40 dark:bg-zinc-800/40"
    >
      <span
        data-testid="hub-cool-rank"
        className="w-6 text-right font-mono text-[11px] text-muted-foreground"
      >
        #{card.rank_in_bucket}
      </span>
      <span
        aria-label={t('hub.aria.origin', { name: card.task_origin })}
        className={`h-2 w-2 rounded-full ${ORIGIN_DOT_CLASS[card.task_origin]}`}
      />
      <span
        data-testid="hub-cool-taskref"
        className="truncate font-mono text-xs text-foreground"
        title={card.task_ref}
      >
        {card.task_ref}
      </span>
      <button
        type="button"
        onClick={handleMarkSeen}
        className="ml-auto rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-zinc-100 dark:hover:bg-zinc-800"
      >
        {t('hub.actions.markSeen')}
      </button>
    </div>
  );
};

export default CoolRow;
