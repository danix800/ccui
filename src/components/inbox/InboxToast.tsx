// src/components/inbox/InboxToast.tsx
//
// S6 spec §8.2 — visual host that renders the singleton queue
// owned by `inbox-toast-queue.ts`.

import { AlertTriangle, Flame } from 'lucide-react';
import React, { useEffect, useState } from 'react';

import { dismissToast, subscribeToasts } from '@/components/inbox/inbox-toast-queue';

import type { InboxItem } from '@/types/inbox';

interface InboxToastHostProps {
  onClickItem: (item: InboxItem) => void;
}

const InboxToastHost: React.FC<InboxToastHostProps> = ({ onClickItem }) => {
  const [visible, setVisible] = useState<InboxItem[]>([]);
  useEffect(() => subscribeToasts(setVisible), []);

  if (visible.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-80 flex-col gap-2">
      {visible.map((item) => {
        const isCritical = item.severity_effective === 'critical';
        const Icon = isCritical ? Flame : AlertTriangle;
        const color = isCritical
          ? 'text-rose-600 bg-rose-500/10 border-rose-500/40'
          : 'text-orange-600 bg-orange-500/10 border-orange-500/40';
        return (
          <button
            key={item.id}
            type="button"
            data-testid="inbox-toast"
            onClick={() => {
              onClickItem(item);
              dismissToast(item.id);
            }}
            className={`pointer-events-auto rounded-md border px-3 py-2 text-left shadow-md ${color}`}
          >
            <div className="flex items-center gap-2">
              <Icon className="h-4 w-4" />
              <div className="text-sm font-semibold">{item.recommended_action}</div>
            </div>
            <div className="mt-1 line-clamp-2 text-xs text-foreground">{item.summary}</div>
          </button>
        );
      })}
    </div>
  );
};

export default InboxToastHost;
