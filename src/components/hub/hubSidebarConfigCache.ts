// src/components/hub/hubSidebarConfigCache.ts
//
// HK-3: module-level cache for the `conductor_hub.enabled` flag. The
// HubSidebarEntry mounts on every Sidebar render, so caching the
// fetch promise prevents redundant /api/settings/knowledge round-trips
// on app navigation. Lives in a separate file (not in HubSidebarEntry.tsx)
// so the React fast-refresh boundary stays clean.

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('Hub.SidebarConfigCache');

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

let enabledPromise: Promise<boolean> | null = null;

export function fetchConductorHubEnabled(): Promise<boolean> {
  if (enabledPromise) return enabledPromise;
  enabledPromise = (async (): Promise<boolean> => {
    try {
      const res = await authenticatedFetch('/api/settings/knowledge');
      if (!res.ok) {
        log.warn('hub.sidebar: config fetch failed', { status: res.status });
        return false;
      }
      const data: unknown = await res.json();
      if (!isConfigResponse(data)) {
        log.warn('hub.sidebar: malformed config response');
        return false;
      }
      const entry = data.configs.find((c) => c.key === 'conductor_hub.enabled');
      return (entry?.intValue ?? 0) === 1;
    } catch (err) {
      log.warn('hub.sidebar: config fetch threw', { err });
      return false;
    }
  })();
  // Defensive: if the promise rejects later (it shouldn't — we catch above),
  // drop the cache so the next mount retries.
  void enabledPromise.catch(() => {
    enabledPromise = null;
  });
  return enabledPromise;
}

/** TEST-ONLY: drop the module-level cache between assertions. */
export function resetHubSidebarConfigCache(): void {
  enabledPromise = null;
}
