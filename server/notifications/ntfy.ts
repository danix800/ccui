/**
 * ntfy HTTP client for sending push notifications
 * Topic is treated as a credential and never logged.
 */

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const DEFAULT_NTFY_SERVER = 'https://ntfy.sh';

interface NtfyMessage {
  topic: string;
  title?: string;
  message: string;
  priority?: 1 | 2 | 3 | 4 | 5;
  tags?: string[];
}

interface NtfySendOptions {
  serverUrl?: string | null;
  authToken?: string | null;
}

interface NtfyResult {
  success: boolean;
  error?: string;
}

/**
 * Build the Authorization header value from a user-provided token.
 * Accepts: raw token, "Bearer xxx", "Basic xxx", or "tk_xxx" formats.
 */
function buildAuthHeader(token: string): string {
  const trimmed = token.trim();
  // Already has a scheme prefix
  if (/^(Bearer|Basic)\s+/i.test(trimmed)) {
    return trimmed;
  }
  return `Bearer ${trimmed}`;
}

/**
 * Send a notification to an ntfy endpoint.
 * Async, non-blocking — errors are silently caught so they never
 * disrupt the caller's flow.
 */
async function sendNotification(
  ntfyMessage: NtfyMessage,
  options: NtfySendOptions = {}
): Promise<NtfyResult> {
  const { serverUrl, authToken } = options;
  const baseUrl = (serverUrl || DEFAULT_NTFY_SERVER).replace(/\/+$/, '');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (authToken) {
    headers['Authorization'] = buildAuthHeader(authToken);
  }

  // ntfy JSON publish: POST to base URL with topic in the body
  const body: Record<string, unknown> = {
    topic: ntfyMessage.topic,
    message: ntfyMessage.message,
  };
  if (ntfyMessage.title) body.title = ntfyMessage.title;
  if (ntfyMessage.priority) body.priority = ntfyMessage.priority;
  if (ntfyMessage.tags && ntfyMessage.tags.length > 0) body.tags = ntfyMessage.tags;

  try {
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        // ignore
      }
      const errorMsg = `HTTP ${response.status}${detail ? ': ' + detail.slice(0, 200) : ''}`;
      log.warn(`ntfy push failed (${errorMsg}) to server [REDACTED]`);
      return { success: false, error: errorMsg };
    }
    return { success: true };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'network error';
    log.warn(`ntfy push failed (${errorMsg}) to server [REDACTED]`);
    return { success: false, error: errorMsg };
  }
}

export { sendNotification };
export type { NtfyMessage, NtfySendOptions, NtfyResult };
