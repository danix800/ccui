// src/components/hub/HubBoard.tsx
//
// Conductor Hub board widget. Owns:
//   - REST `/api/hub/state` initial paint
//   - `/ws/hub` live snapshot subscription
//   - `view` toggle (today/week/all) — currently UI-only, see HK-§
//   - hot/warm/cool bucket rendering + user-signal dispatch
//
// Extracted from src/pages/Hub.tsx so the same widget can be embedded
// inside the FloatingHub FAB without instantiating a second route page
// (and a second WS connection). Hub.tsx is now a thin wrapper that
// renders <HubBoard /> for the /hub route.

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CoolRow from '@/components/hub/CoolRow';
import HotCard from '@/components/hub/HotCard';
import ViewSegment, { type HubView } from '@/components/hub/ViewSegment';
import WarmRow from '@/components/hub/WarmRow';
import { authenticatedFetch } from '@/utils/api';
import { connectHubWs, type HubWsHandle } from '@/utils/hub-ws';
import { createLogger } from '@/utils/logger';

import type { HubSnapshot, UserSignalType } from '@/types/hub';

const log = createLogger('Hub.Board');

// HK-1: snooze without an explicit until_ts defaults to this many minutes.
// Backend POST /api/hub/user-signal rejects snooze unless payload.until_ts > now.
const SNOOZE_DEFAULT_MINUTES = 60;

function isHubSnapshot(value: unknown): value is HubSnapshot {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.version !== 'number') return false;
  const b = rec.buckets as Record<string, unknown> | undefined;
  if (!b || typeof b !== 'object') return false;
  return Array.isArray(b.hot) && Array.isArray(b.warm) && Array.isArray(b.cool);
}

// Version-monotonic merge: keep the snapshot with the strictly higher
// `version`. The REST first-paint and WS subscription effects race
// intentionally (see HK-2 below); without this guard a slow REST response
// can land after a newer WS frame and silently overwrite it with stale
// state. We accept any incoming snapshot when `prev === null` (first paint)
// and otherwise require `incoming.version > prev.version`.
function mergeSnapshot(prev: HubSnapshot | null, incoming: HubSnapshot): HubSnapshot {
  if (prev === null) return incoming;
  return incoming.version > prev.version ? incoming : prev;
}

const HubBoard: React.FC = () => {
  const { t } = useTranslation('conductor');
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<HubView>('today');

  // Initial REST paint
  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const res = await authenticatedFetch('/api/hub/state');
        if (!res.ok) {
          log.warn('hub.board: state fetch failed', { status: res.status });
          if (!cancelled) setLoaded(true);
          return;
        }
        const data = (await res.json()) as { snapshot?: unknown };
        if (cancelled) return;
        if (data.snapshot && isHubSnapshot(data.snapshot)) {
          const incoming = data.snapshot;
          setSnapshot((prev) => mergeSnapshot(prev, incoming));
        }
        setLoaded(true);
      } catch (err) {
        log.warn('hub.board: state fetch threw', { err });
        if (!cancelled) setLoaded(true);
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, []);

  // Live WS subscription
  //
  // HK-2: the REST GET above and this WS open intentionally race; the REST
  // call provides a guaranteed first paint while the WS handshake (which can
  // take longer due to upgrade) lands. Either snapshot is valid — both
  // effects funnel through `mergeSnapshot`, which keeps only the strictly
  // higher `version`. So whichever effect lands later only wins if its
  // snapshot is actually newer; an older REST response arriving after a
  // newer WS frame is dropped silently (no UI flicker, no self-heal wait).
  // We do NOT gate the WS open on REST completion because:
  //   1. REST may fail (offline, 5xx) but WS can still deliver fresh data
  //   2. Gating would add latency for users whose REST is slow
  // Test harnesses should expect both effects to fire independently on mount.
  useEffect(() => {
    const handle: HubWsHandle = connectHubWs((snap: unknown) => {
      if (!isHubSnapshot(snap)) {
        log.warn('hub.board: WS snapshot failed shape check');
        return;
      }
      log.debug('hub.board: ws snapshot received', { version: snap.version });
      setSnapshot((prev) => mergeSnapshot(prev, snap));
    });
    return (): void => handle.close();
  }, []);

  const sendSignal = useCallback(
    async (
      taskRef: string,
      signal: UserSignalType,
      payload?: Record<string, unknown>
    ): Promise<void> => {
      log.info('hub.board: sending user-signal', { taskRef, signal });
      try {
        const body: Record<string, unknown> = { task_ref: taskRef, signal_type: signal };
        if (payload) body.payload = payload;
        const res = await authenticatedFetch('/api/hub/user-signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          log.warn('hub.board: user-signal failed', { status: res.status, taskRef, signal });
        }
      } catch (err) {
        log.warn('hub.board: user-signal threw', { err, taskRef, signal });
      }
    },
    []
  );

  const onPin = useCallback((tr: string) => void sendSignal(tr, 'pin'), [sendSignal]);
  // HK-1: backend rejects snooze without payload.until_ts > now. Default to
  // SNOOZE_DEFAULT_MINUTES from now so the button is operative without a UI
  // picker. A future duration picker can override this by calling sendSignal
  // directly with an explicit until_ts.
  const onSnooze = useCallback(
    (tr: string) =>
      void sendSignal(tr, 'snooze', {
        until_ts: Date.now() + SNOOZE_DEFAULT_MINUTES * 60 * 1000,
      }),
    [sendSignal]
  );
  const onMarkSeen = useCallback((tr: string) => void sendSignal(tr, 'mark_seen'), [sendSignal]);

  const rankedAt = snapshot?.ranked_at;

  return (
    <main className="mx-auto h-full max-w-3xl overflow-y-auto p-4">
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">{t('hub.title')}</h1>
          <p className="text-xs text-muted-foreground">{t('hub.subtitle')}</p>
        </div>
        <ViewSegment value={view} onChange={setView} />
      </header>

      {loaded && !snapshot ? (
        <div
          data-testid="hub-empty"
          className="rounded border border-dashed border-zinc-300 p-8 text-center text-sm text-muted-foreground dark:border-zinc-700"
        >
          {t('hub.empty')}
        </div>
      ) : null}

      {snapshot ? (
        <div className="space-y-6">
          <section data-testid="hub-section-hot">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              {t('hub.buckets.hot')} ({snapshot.buckets.hot.length})
            </h2>
            <div className="space-y-2">
              {snapshot.buckets.hot.map((card) => (
                <HotCard
                  key={card.task_ref}
                  card={card}
                  rankedAt={rankedAt}
                  onPin={onPin}
                  onSnooze={onSnooze}
                  onMarkSeen={onMarkSeen}
                />
              ))}
              {snapshot.buckets.hot.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('hub.bucketEmpty')}</p>
              ) : null}
            </div>
          </section>

          <section data-testid="hub-section-warm">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {t('hub.buckets.warm')} ({snapshot.buckets.warm.length})
            </h2>
            <div className="space-y-1.5">
              {snapshot.buckets.warm.map((card) => (
                <WarmRow
                  key={card.task_ref}
                  card={card}
                  onPin={onPin}
                  onSnooze={onSnooze}
                  onMarkSeen={onMarkSeen}
                />
              ))}
              {snapshot.buckets.warm.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('hub.bucketEmpty')}</p>
              ) : null}
            </div>
          </section>

          <section data-testid="hub-section-cool">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {t('hub.buckets.cool')} ({snapshot.buckets.cool.length})
            </h2>
            <div className="space-y-1">
              {snapshot.buckets.cool.map((card) => (
                <CoolRow key={card.task_ref} card={card} onMarkSeen={onMarkSeen} />
              ))}
              {snapshot.buckets.cool.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('hub.bucketEmpty')}</p>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
};

export default HubBoard;
