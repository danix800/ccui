/**
 * ntfy HTTP client for sending push notifications
 * Topic is treated as a credential and never logged.
 */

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

/**
 * Send a notification to an ntfy endpoint.
 * Async, non-blocking — errors are silently caught so they never
 * disrupt the caller's flow.
 */
async function sendNotification(
  ntfyMessage: NtfyMessage,
  options: NtfySendOptions = {}
): Promise<boolean> {
  const { serverUrl, authToken } = options;
  const baseUrl = (serverUrl || DEFAULT_NTFY_SERVER).replace(/\/+$/, '');
  const url = `${baseUrl}/${encodeURIComponent(ntfyMessage.topic)}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const body: Record<string, unknown> = {
    message: ntfyMessage.message,
  };
  if (ntfyMessage.title) body.title = ntfyMessage.title;
  if (ntfyMessage.priority) body.priority = ntfyMessage.priority;
  if (ntfyMessage.tags && ntfyMessage.tags.length > 0) body.tags = ntfyMessage.tags;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.warn(`[WARN] ntfy push failed (HTTP ${response.status}) to server [REDACTED]`);
      return false;
    }
    return true;
  } catch {
    console.warn('[WARN] ntfy push failed (network error) to server [REDACTED]');
    return false;
  }
}

export { sendNotification };
export type { NtfyMessage, NtfySendOptions };
