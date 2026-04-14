import { serverLogAdapter } from '@server/harness/observability/server-log-adapter';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ObservabilityQuery {
  source?: string; // adapter name, e.g. 'server-log'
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
 *
 * Supported sources:
 * - 'server-log' (or omitted): query CCUI's own server.log file
 *
 * Unknown sources return an error message in data.
 */
export async function queryObservability(query: ObservabilityQuery): Promise<ObservabilityResult> {
  const source = query.source ?? 'server-log';
  log.info('observability query', { source, queryType: query.queryType });

  if (source === 'server-log') {
    const entries = serverLogAdapter.query({
      query: query.query,
      timeRange: query.timeRange,
    });
    return {
      source,
      data: entries,
      timestamp: new Date().toISOString(),
    };
  }

  // Unknown adapter
  log.warn('unknown observability adapter', { source });
  return {
    source,
    data: { message: `Unknown adapter: '${source}'. Supported adapters: server-log` },
    timestamp: new Date().toISOString(),
  };
}
