// src/components/hub/ViewSegment.tsx
//
// S5b §11.4 (decision 15) — segmented control letting the user pick
// the Hub view window: today / week / all. Three buttons, aria-pressed
// reflects active state, click on the active segment is a no-op.

import React from 'react';
import { useTranslation } from 'react-i18next';

import { createLogger } from '@/utils/logger';

const log = createLogger('Hub.ViewSegment');

export type HubView = 'today' | 'week' | 'all';

export const HUB_VIEWS: readonly HubView[] = ['today', 'week', 'all'] as const;

export interface ViewSegmentProps {
  value: HubView;
  onChange: (next: HubView) => void;
}

const ViewSegment: React.FC<ViewSegmentProps> = ({ value, onChange }) => {
  const { t } = useTranslation('conductor');
  const labelFor = (view: HubView): string => {
    switch (view) {
      case 'today':
        return t('hub.view.today');
      case 'week':
        return t('hub.view.week');
      case 'all':
        return t('hub.view.all');
    }
  };

  const click = (next: HubView): void => {
    if (next === value) return; // no-op when already active
    log.debug('view.change', { from: value, to: next });
    onChange(next);
  };

  return (
    <div
      role="group"
      aria-label={t('hub.view.groupLabel')}
      className="inline-flex rounded-md border border-zinc-300 bg-white p-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
    >
      {HUB_VIEWS.map((view) => {
        const active = view === value;
        return (
          <button
            key={view}
            type="button"
            aria-pressed={active}
            onClick={() => click(view)}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              active
                ? 'bg-zinc-900 text-white dark:bg-zinc-200 dark:text-zinc-900'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
            }`}
          >
            {labelFor(view)}
          </button>
        );
      })}
    </div>
  );
};

export default ViewSegment;
