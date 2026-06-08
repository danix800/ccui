// src/components/inbox/InboxHeaderEntry.tsx
//
// Header-bar inbox icon + unread badge + popover (replaces the former
// sidebar entry). Snapshot logic lives in useInboxSnapshot (shared
// singleton WS); this file is pure UI + popover toggle + mark-seen POST
// on open.

import { Inbox as InboxIcon } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import InboxPopover from '@/components/inbox/InboxPopover';
import { useInboxSnapshot } from '@/hooks/useInboxSnapshot';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('Inbox.HeaderEntry');

function displayBadge(n: number): string {
  if (n <= 0) return '';
  if (n > 99) return '99+';
  return String(n);
}

const InboxHeaderEntry: React.FC = () => {
  const { t } = useTranslation('conductor');
  const { items, unreadCount } = useInboxSnapshot();
  const [open, setOpen] = useState(false);

  const badge = displayBadge(unreadCount);

  const handleClick = (): void => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    void Promise.resolve(authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' })).catch(
      (err) => {
        log.warn('inbox.header: mark-seen threw', { err });
      }
    );
  };

  return (
    <div className="relative" data-testid="inbox-header-entry">
      <button
        type="button"
        data-testid="inbox-header-button"
        onClick={handleClick}
        aria-label={t('inbox.header.aria')}
        title={t('inbox.header.title')}
        className="relative p-2 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        <InboxIcon className="w-4 h-4" />
        {badge && (
          <span
            data-testid="inbox-header-badge"
            className="absolute -top-0.5 -right-0.5 min-w-[1rem] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none"
          >
            {badge}
          </span>
        )}
      </button>
      {open && <InboxPopover items={items} onClose={() => setOpen(false)} />}
    </div>
  );
};

export default InboxHeaderEntry;
