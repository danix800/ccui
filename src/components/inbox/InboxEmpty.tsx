// src/components/inbox/InboxEmpty.tsx
//
// S6 spec §9.4 — empty state when the active tab has zero items.

import React from 'react';
import { useTranslation } from 'react-i18next';

const InboxEmpty: React.FC = () => {
  const { t } = useTranslation('conductor');
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      <div className="text-lg font-medium text-foreground">{t('inbox.empty.title')}</div>
      <div className="text-sm text-muted-foreground">{t('inbox.empty.subtitle')}</div>
    </div>
  );
};

export default InboxEmpty;
