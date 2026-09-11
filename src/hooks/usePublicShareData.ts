/**
 * usePublicShareData — React hook for fetching a public shared-session payload.
 *
 * Zero-coupling public viewer contract (spec §6.4/§6.5, task brief):
 *   - Fetches GET /api/public/share/:token/session with NO Authorization header
 *   - Never touches useAuth / useApi / auth store — public visitors are unauthenticated
 *   - Maps HTTP status codes to a small, view-friendly error enum:
 *       200               → data set
 *       410               → 'gone' (share revoked, expired, or missing)
 *       400               → 'invalid_token' (malformed token)
 *       any other status  → 'network'
 *       fetch rejection   → 'network'
 *
 * If `token` is undefined (e.g. useParams returned nothing) the hook stays
 * idle: loading=false, data/error=null, and no network request is made.
 */

import { useEffect, useRef, useState } from 'react';

import { createLogger } from '@/utils/logger';
import { convertSessionMessages, type RawMessage } from '@/utils/messageConverter';

import type { AppChatMessage } from '@/types/ui-message';

const log = createLogger('usePublicShareData');

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PublicSessionMetadata {
  project_path: string | null;
  title: string | null;
  summary: string | null;
  created_at: string | null;
  last_activity: string | null;
  message_count: number | null;
  model: string | null;
}

/**
 * Anonymous-viewer-facing session payload (spec §2.1#2, Heal-1 H-2a).
 *
 * `messages` is the transcript normalized into `AppChatMessage`-shape so the
 * public page can mount `<PresentationOverlay>` without further conversion.
 * The server returns raw provider-JSONL / message_index rows (shape
 * `{ message: { role, content }, timestamp, id }`); the hook is responsible
 * for running them through `convertSessionMessages` before exposing them.
 */
export interface PublicShareData {
  app_session_id: string;
  shared_by: string;
  expires_at: string;
  session_metadata: PublicSessionMetadata;
  messages: AppChatMessage[];
}

export type PublicShareError = 'invalid_token' | 'gone' | 'network';

export interface UsePublicShareDataResult {
  data: PublicShareData | null;
  error: PublicShareError | null;
  loading: boolean;
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Fetch a public share payload for `/share/:token` viewers.
 *
 * @param token 32-hex share token from useParams(); undefined means no route match yet.
 */
export function usePublicShareData(token: string | undefined): UsePublicShareDataResult {
  const [data, setData] = useState<PublicShareData | null>(null);
  const [error, setError] = useState<PublicShareError | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(token));
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    // No token → idle state. Do NOT fetch.
    if (!token) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setData(null);
    setError(null);
    setLoading(true);

    const controller = new AbortController();
    const url = `/api/public/share/${encodeURIComponent(token)}/session`;

    log.debug('fetching public share', { token: `${token.slice(0, 8)}…`, url });

    // IMPORTANT: use plain global fetch and do NOT attach any Authorization
    // header. Public viewers are unauthenticated by design (spec §6.4).
    fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      credentials: 'omit',
    })
      .then(async (res) => {
        if (cancelled || !mountedRef.current) return;
        if (res.status === 200) {
          const raw = (await res.json()) as Omit<PublicShareData, 'messages'> & {
            messages?: unknown[];
          };
          // Heal-1 H-2b: normalize raw provider/index rows into AppChatMessage
          // shape via the same pipeline the authenticated chat interface uses.
          // The double-cast mirrors ChatInterface.tsx:2838 — ConvertedMessage is
          // a structural superset of AppChatMessage at runtime.
          const rawMessages: RawMessage[] = Array.isArray(raw.messages)
            ? (raw.messages as RawMessage[])
            : [];
          const messages = convertSessionMessages(rawMessages) as unknown as AppChatMessage[];
          const body: PublicShareData = {
            app_session_id: raw.app_session_id,
            shared_by: raw.shared_by,
            expires_at: raw.expires_at,
            session_metadata: raw.session_metadata,
            messages,
          };
          setData(body);
          setError(null);
          setLoading(false);
          log.info('public share loaded', {
            app_session_id: body.app_session_id,
            messageCount: messages.length,
          });
          return;
        }
        if (res.status === 410) {
          setData(null);
          setError('gone');
          setLoading(false);
          log.info('public share gone (410)');
          return;
        }
        if (res.status === 400) {
          setData(null);
          setError('invalid_token');
          setLoading(false);
          log.info('public share invalid token (400)');
          return;
        }
        // 404 (dangling app_session) and any other status collapse to
        // 'network' — from the viewer's perspective the resource cannot
        // be shown and a friendly generic error is the right response.
        setData(null);
        setError('network');
        setLoading(false);
        log.warn('public share unexpected status', { status: res.status });
      })
      .catch((err) => {
        if (cancelled || !mountedRef.current) return;
        // AbortError just means the effect re-ran; ignore silently.
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setData(null);
        setError('network');
        setLoading(false);
        log.warn('public share fetch failed', {
          err: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token]);

  return { data, error, loading };
}

export default usePublicShareData;
