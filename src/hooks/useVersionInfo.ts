import { useState, useEffect } from 'react';

import { createLogger } from '@/utils/logger';

const log = createLogger('useVersionInfo');

interface VersionInfo {
  branch: string;
  startedCommit: string;
  headCommit: string;
  dirty: boolean;
  drifted: boolean;
  tag?: string;
}

export function useVersionInfo() {
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const fetchVersion = async () => {
      try {
        const response = await fetch('/api/version');
        if (!response.ok) {
          throw new Error('Failed to fetch version info');
        }
        const data = await response.json();
        setVersionInfo(data);
      } catch (err) {
        setError(err as Error);
        log.error('Failed to fetch version info', { err });
      }
    };

    fetchVersion();
  }, []);

  return { versionInfo, error };
}
