// src/hooks/useHubEnabled.ts
//
// Reusable boolean-or-null hook over the `conductor_hub.enabled` config.
// Backed by the existing module-level cache in hubSidebarConfigCache.ts,
// so multiple consumers (sidebar entry, FAB button) share a single fetch.

import { useEffect, useState } from 'react';

import { fetchConductorHubEnabled } from '@/components/hub/hubSidebarConfigCache';

/**
 * Returns:
 *   - `null` while the initial config fetch is in flight
 *   - `true`  when `conductor_hub.enabled === 1`
 *   - `false` otherwise (including fetch failure)
 */
export function useHubEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchConductorHubEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return (): void => {
      cancelled = true;
    };
  }, []);
  return enabled;
}
