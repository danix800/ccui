// src/components/hub/HubSidebarEntry.tsx
//
// S5b §11.3 / acceptance vc-14 — Sidebar entry to the Hub page. The
// entry is gated on the `conductor_hub.enabled` boolean config exposed
// by GET /api/settings/knowledge (see server/utils/knowledge-config.ts).
// We do NOT render anything until the config has been fetched, to avoid
// a flash of the link before realising it should be hidden.

import { Flame } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('Hub.SidebarEntry');

interface ConfigItem {
  key: string;
  intValue?: number;
  stringValue?: string;
}

interface ConfigResponse {
  configs: ConfigItem[];
}

function isConfigResponse(value: unknown): value is ConfigResponse {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return Array.isArray(rec.configs);
}

const HubSidebarEntry: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const res = await authenticatedFetch('/api/settings/knowledge');
        if (!res.ok) {
          log.warn('hub.sidebar: config fetch failed', { status: res.status });
          if (!cancelled) setEnabled(false);
          return;
        }
        const data: unknown = await res.json();
        if (!isConfigResponse(data)) {
          log.warn('hub.sidebar: malformed config response');
          if (!cancelled) setEnabled(false);
          return;
        }
        const entry = data.configs.find((c) => c.key === 'conductor_hub.enabled');
        const isEnabled = (entry?.intValue ?? 0) === 1;
        if (!cancelled) setEnabled(isEnabled);
      } catch (err) {
        log.warn('hub.sidebar: config fetch threw', { err });
        if (!cancelled) setEnabled(false);
      }
    })();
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
