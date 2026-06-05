// src/components/hub/HubSidebarEntry.tsx
//
// S5b §11.3 / acceptance vc-14 — Sidebar entry to the Hub page. The
// entry is gated on the `conductor_hub.enabled` boolean config exposed
// by GET /api/settings/knowledge (see server/utils/knowledge-config.ts).
// We do NOT render anything until the config has been fetched, to avoid
// a flash of the link before realising it should be hidden.
//
// HK-3: the actual fetch + caching lives in ./hubSidebarConfigCache so
// this file stays a pure component (fast-refresh friendly).

import { Flame } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchConductorHubEnabled } from '@/components/hub/hubSidebarConfigCache';

const HubSidebarEntry: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchConductorHubEnabled().then((isEnabled) => {
      if (!cancelled) setEnabled(isEnabled);
    });
    return (): void => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;

  return (
    <div className="border-b border-border px-3 py-2 md:px-2">
      <Link
        to="/hub"
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
      >
        <Flame className="h-4 w-4 text-rose-500" />
        <span>Hub</span>
      </Link>
    </div>
  );
};

export default HubSidebarEntry;
