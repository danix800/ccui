// src/components/inbox/InboxTabs.tsx
//
// S6 spec §2 + §15 #5 — Active | History tab switcher.

import React from 'react';
import { useTranslation } from 'react-i18next';

export type InboxTab = 'active' | 'history';

interface Props {
  value: InboxTab;
  onChange: (next: InboxTab) => void;
  activeCount: number;
}

const InboxTabs: React.FC<Props> = ({ value, onChange, activeCount }) => {
  const { t } = useTranslation('conductor');
  return (
    <div className="flex gap-1 border-b border-border" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={value === 'active'}
        onClick={() => onChange('active')}
        data-testid="inbox-tabs-active"
        className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
          value === 'active'
            ? 'border-foreground text-foreground'
            : 'border-transparent text-muted-foreground'
        }`}
      >
        {t('inbox.tabs.active')}
        {activeCount > 0 ? ` (${activeCount})` : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'history'}
        onClick={() => onChange('history')}
        data-testid="inbox-tabs-history"
        className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
          value === 'history'
            ? 'border-foreground text-foreground'
            : 'border-transparent text-muted-foreground'
        }`}
      >
        {t('inbox.tabs.history')}
      </button>
    </div>
  );
};

export default InboxTabs;
