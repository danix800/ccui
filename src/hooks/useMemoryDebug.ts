import { useState, useEffect, useCallback, useRef } from 'react';

// ── Types ────────────────────────────────────────────────────────────────────

export interface ProcessMemory {
  rss: number;
  heapTotal: number;
  heapUsed: number;
  external: number;
  arrayBuffers: number;
}

export interface V8Heap {
  totalHeapSize: number;
  totalHeapSizeExecutable: number;
  totalPhysicalSize: number;
  totalAvailableSize: number;
  usedHeapSize: number;
  heapSizeLimit: number;
  mallocedMemory: number;
  peakMallocedMemory: number;
  numberOfNativeContexts: number;
  numberOfDetachedContexts: number;
}

export interface MemorySnapshot {
  timestamp: number;
  processMemory: ProcessMemory;
  v8Heap: V8Heap;
  uptime: number;
}

export interface MemorySample {
  timestamp: number;
  rss: number;
  heapUsed: number;
  heapTotal: number;
}

export interface GCResult {
  before: { rss: number; heapUsed: number; heapTotal: number };
  after: { rss: number; heapUsed: number; heapTotal: number };
  freed: { rss: number; heapUsed: number; heapTotal: number };
}

export interface HeapSnapshotResult {
  path: string;
  filename: string;
  size: number;
}

export interface ProcessListenerStats {
  totalListeners: number;
  events: Record<string, number>;
  maxListeners: number;
}

export interface WebSocketListenerStats {
  totalListeners: number;
  events: Record<string, number>;
  connectedClients: number;
}

export interface PtySessionInfo {
  key: string;
  status: string;
  hasWebSocket: boolean;
}

export interface EventListenerStats {
  process: ProcessListenerStats;
  websocketServer?: WebSocketListenerStats;
  ptySessions: {
    activeCount: number;
    sessions: PtySessionInfo[];
  };
  defaultMaxListeners: number;
}

export interface StressTestResult {
  scenario: string;
  before: { rss: number; heapUsed: number };
  after: { rss: number; heapUsed: number };
  delta: { rss: number; heapUsed: number };
  duration: number;
}

export type RefreshInterval = 0 | 5 | 10 | 30;

// ── Helper ───────────────────────────────────────────────────────────────────

export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h}h ${m}m ${s}s`;
}

// ── API calls ────────────────────────────────────────────────────────────────

async function fetchJSON<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

// ── Hook: useMemoryDebugAvailable ────────────────────────────────────────────

export function useMemoryDebugAvailable(): boolean {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/debug/memory')
      .then((r) => {
        if (!cancelled) setAvailable(r.ok);
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return available;
}

// ── Hook: useMemoryDebug ─────────────────────────────────────────────────────

export function useMemoryDebug(active: boolean) {
  const [snapshot, setSnapshot] = useState<MemorySnapshot | null>(null);
  const [samples, setSamples] = useState<MemorySample[]>([]);
  const [refreshInterval, setRefreshInterval] = useState<RefreshInterval>(5);
  const [loading, setLoading] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchMemory = useCallback(async () => {
    try {
      const [snap, samplesRes] = await Promise.all([
        fetchJSON<MemorySnapshot>('/api/debug/memory'),
        fetchJSON<{ samples: MemorySample[]; current: MemorySample }>('/api/debug/memory/samples'),
      ]);
      setSnapshot(snap);
      setSamples(samplesRes.samples);
    } catch {
      // silently ignore — the panel will show stale data
    }
  }, []);

  // Initial fetch + polling
  useEffect(() => {
    if (!active) return;

    fetchMemory();

    if (refreshInterval > 0) {
      intervalRef.current = setInterval(fetchMemory, refreshInterval * 1000);
    }

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [active, refreshInterval, fetchMemory]);

  return {
    snapshot,
    samples,
    refreshInterval,
    setRefreshInterval,
    loading,
    setLoading,
    fetchMemory,
  };
}

// ── Hook: useGCActions ───────────────────────────────────────────────────────

export function useGCActions() {
  const [gcResult, setGCResult] = useState<GCResult | null>(null);
  const [snapshotResult, setSnapshotResult] = useState<HeapSnapshotResult | null>(null);
  const [gcLoading, setGCLoading] = useState(false);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const triggerGC = useCallback(async () => {
    setGCLoading(true);
    setError(null);
    try {
      const result = await fetchJSON<GCResult>('/api/debug/memory/gc', { method: 'POST' });
      setGCResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGCLoading(false);
    }
  }, []);

  const takeHeapSnapshot = useCallback(async () => {
    setSnapshotLoading(true);
    setError(null);
    try {
      const result = await fetchJSON<HeapSnapshotResult>('/api/debug/memory/heap-snapshot', {
        method: 'POST',
      });
      setSnapshotResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSnapshotLoading(false);
    }
  }, []);

  return {
    gcResult,
    snapshotResult,
    gcLoading,
    snapshotLoading,
    error,
    triggerGC,
    takeHeapSnapshot,
  };
}

// ── Hook: useEventListeners ──────────────────────────────────────────────────

export function useEventListeners() {
  const [stats, setStats] = useState<EventListenerStats | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchJSON<EventListenerStats>('/api/debug/memory/event-listeners');
      setStats(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  return { stats, loading, refresh };
}

// ── Hook: useStressTest ──────────────────────────────────────────────────────

export function useStressTest() {
  const [results, setResults] = useState<StressTestResult[]>([]);
  const [running, setRunning] = useState<string | null>(null);

  const getMemoryQuick = async () => {
    const snap = await fetchJSON<MemorySnapshot>('/api/debug/memory');
    return { rss: snap.processMemory.rss, heapUsed: snap.processMemory.heapUsed };
  };

  const runScenario = useCallback(async (scenario: string) => {
    setRunning(scenario);
    try {
      const before = await getMemoryQuick();
      const start = Date.now();

      if (scenario === 'burst-http') {
        // Fire 50 concurrent GET requests
        await Promise.all(
          Array.from({ length: 50 }, () => fetch('/api/debug/memory').then((r) => r.json()))
        );
      } else if (scenario === 'ws-churn') {
        // Open and close 20 WebSocket connections
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const token = localStorage.getItem('auth-token');
        const wsUrl = token
          ? `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
          : `${protocol}//${window.location.host}/ws`;
        await Promise.all(
          Array.from(
            { length: 20 },
            () =>
              new Promise<void>((resolve) => {
                const ws = new WebSocket(wsUrl);
                ws.onopen = () => {
                  ws.close();
                  resolve();
                };
                ws.onerror = () => resolve();
                setTimeout(resolve, 3000); // safety timeout
              })
          )
        );
      } else if (scenario === 'hammer') {
        // 100 rapid sequential requests
        for (let i = 0; i < 100; i++) {
          await fetch('/api/debug/memory');
        }
      }

      const duration = Date.now() - start;
      const after = await getMemoryQuick();

      const result: StressTestResult = {
        scenario,
        before,
        after,
        delta: {
          rss: after.rss - before.rss,
          heapUsed: after.heapUsed - before.heapUsed,
        },
        duration,
      };

      setResults((prev) => [...prev, result]);
    } catch {
      // ignore
    } finally {
      setRunning(null);
    }
  }, []);

  const runAll = useCallback(async () => {
    for (const scenario of ['burst-http', 'ws-churn', 'hammer']) {
      await runScenario(scenario);
    }
  }, [runScenario]);

  const clearResults = useCallback(() => setResults([]), []);

  return { results, running, runScenario, runAll, clearResults };
}
