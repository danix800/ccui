/**
 * useShareApi — owner-side hook for /api/session-share/:appSessionId.
 *
 * State-machine:
 *   1. Mount → GET /:appSessionId → 200 hydrates currentShare, 404 leaves null.
 *   2. createOrRenew() → POST /:appSessionId → currentShare updated.
 *   3. rotate()         → POST /:appSessionId/rotate → currentShare updated.
 *   4. revoke()         → DELETE /:appSessionId → currentShare cleared.
 *   5. refresh()        → GET /:appSessionId (idempotent).
 *
 * Errors (network / 5xx) surface via `error` string; 404 on the initial GET
 * is treated as "no share yet" and does NOT set error.
 *
 * Authorization: mirrors `src/utils/api.ts` — reads localStorage `auth-token`
 * and adds `Authorization: Bearer <token>`. On VITE_IS_PLATFORM=true the
 * header is omitted (platform provides its own).
 */
import { useCallback, useEffect, useState } from 'react';

import { createLogger } from '@/utils/logger';

const log = createLogger('useShareApi');

export interface ShareContext {
  shareUrl: string;
  token: string;
  expiresAt: number;
}

export interface UseShareApiResult {
  currentShare: ShareContext | null;
  loading: boolean;
  error: string | null;
  createOrRenew: () => Promise<ShareContext>;
  rotate: () => Promise<ShareContext>;
  revoke: () => Promise<void>;
  refresh: () => Promise<void>;
}

function shareUrl(appSessionId: string, suffix = ''): string {
  return `/api/session-share/${encodeURIComponent(appSessionId)}${suffix}`;
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const isPlatform = import.meta.env?.VITE_IS_PLATFORM === 'true';
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('auth-token') : null;
  if (!isPlatform && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data?.error || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export function useShareApi(appSessionId: string): UseShareApiResult {
  const [currentShare, setCurrentShare] = useState<ShareContext | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    if (!appSessionId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(shareUrl(appSessionId), {
        method: 'GET',
        headers: buildHeaders(),
      });
      if (res.status === 404) {
        // "No share yet" is a normal state, not an error.
        setCurrentShare(null);
        return;
      }
      if (!res.ok) {
        const msg = await readError(res);
        throw new Error(msg);
      }
      const payload = (await res.json()) as ShareContext;
      setCurrentShare(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn('refresh failed', { appSessionId, msg });
      setError(msg);
      setCurrentShare(null);
    } finally {
      setLoading(false);
    }
  }, [appSessionId]);

  const createOrRenew = useCallback(async (): Promise<ShareContext> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(shareUrl(appSessionId), {
        method: 'POST',
        headers: buildHeaders(),
      });
      if (!res.ok) throw new Error(await readError(res));
      const payload = (await res.json()) as ShareContext;
      setCurrentShare(payload);
      return payload;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('createOrRenew failed', { appSessionId, msg });
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [appSessionId]);

  const rotate = useCallback(async (): Promise<ShareContext> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(shareUrl(appSessionId, '/rotate'), {
        method: 'POST',
        headers: buildHeaders(),
      });
      if (!res.ok) throw new Error(await readError(res));
      const payload = (await res.json()) as ShareContext;
      setCurrentShare(payload);
      return payload;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('rotate failed', { appSessionId, msg });
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [appSessionId]);

  const revoke = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(shareUrl(appSessionId), {
        method: 'DELETE',
        headers: buildHeaders(),
      });
      if (!res.ok) throw new Error(await readError(res));
      setCurrentShare(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('revoke failed', { appSessionId, msg });
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [appSessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { currentShare, loading, error, createOrRenew, rotate, revoke, refresh };
}
