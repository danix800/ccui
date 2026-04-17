import { useState, useEffect, useRef } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useHarnessExists');

export interface HarnessExistsResult {
  hasData: boolean;
  isChecking: boolean;
}

export function useHarnessExists(sessionId: string | null): HarnessExistsResult {
  const [hasData, setHasData] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const latestSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setHasData(false);
      setIsChecking(false);
      return;
    }

    latestSessionRef.current = sessionId;
    let cancelled = false;

    setIsChecking(true);
    setHasData(false);

    api.harness
      .hasData(sessionId)
      .then((res) => res.json())
      .then((json: { success: boolean; data: { hasData: boolean } }) => {
        if (cancelled || latestSessionRef.current !== sessionId) return;
        const result = json?.data?.hasData ?? false;
        log.debug('harnessExists result', { sessionId, hasData: result });
        setHasData(result);
      })
      .catch((err: unknown) => {
        if (cancelled || latestSessionRef.current !== sessionId) return;
        log.warn('harnessExists fetch failed', { sessionId, err });
        setHasData(false);
      })
      .finally(() => {
        if (!cancelled && latestSessionRef.current === sessionId) {
          setIsChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  return { hasData, isChecking };
}
