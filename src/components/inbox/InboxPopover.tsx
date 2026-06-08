// src/components/inbox/InboxPopover.tsx
//
// S6 spec §15 #7 — compact popover; click navigates directly,
// never expands an accordion.

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

import type { InboxItem } from '@/types/inbox';

interface Props {
  items: InboxItem[];
  onClose: () => void;
}

function targetRouteFor(item: InboxItem): string {
  // Mirror the rest of CCUI — sessions are routed under /session/:id.
  // Inspect the actual route in App.tsx if this differs.
  return `/session/${encodeURIComponent(item.target_session_id)}`;
}

const InboxPopover: React.FC<Props> = ({ items, onClose }) => {
  const { t } = useTranslation('conductor');
  const navigate = useNavigate();
  const visible = items.slice(0, 5);

  return (
    <div className="absolute z-40 mt-2 w-80 rounded-md border border-border bg-background p-2 shadow-lg">
      {visible.length === 0 ? (
        <div className="px-2 py-6 text-center text-sm text-muted-foreground">
          {t('inbox.popover.empty')}
        </div>
      ) : (
        <ul className="flex flex-col">
          {visible.map((it) => (
            <li key={it.id}>
              <button
                type="button"
                onClick={() => {
                  if (it.target_session_exists) navigate(targetRouteFor(it));
                  onClose();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="grow truncate">{it.summary}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {it.recommended_action}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 border-t border-border pt-2 text-center">
        <Link
          to="/inbox"
          onClick={onClose}
          className="text-sm font-medium text-foreground hover:underline"
        >
          {t('inbox.popover.viewAll')}
        </Link>
      </div>
    </div>
  );
};

export default InboxPopover;
