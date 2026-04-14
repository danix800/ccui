import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ObservabilityQuery {
  source?: string; // adapter name, e.g. 'stripe', 'github'
  queryType: string; // 'logs' | 'metrics' | 'events'
  query: string; // free-form query
  timeRange?: string; // e.g. '1h', '24h', '7d'
}

export interface ObservabilityResult {
  source: string;
  data: unknown;
  timestamp: string;
}

/**
 * Route observability queries to the appropriate adapter.
 * Phase 1: stub implementation — returns a "not configured" message.
 * Phase 2: will load adapter configs and route to external APIs.
 */
export async function queryObservability(query: ObservabilityQuery): Promise<ObservabilityResult> {
  log.info('observability query', { source: query.source, queryType: query.queryType });

  // Stub: no adapters configured yet
  return {
    source: query.source || 'none',
    data: {
      message:
        'No observability adapters configured. Add adapter configs to enable external data queries.',
    },
    timestamp: new Date().toISOString(),
  };
}
